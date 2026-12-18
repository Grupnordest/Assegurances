import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { correuDeAlta, fitxersAlta, type DadesAlta } from "../altes/correu-alta";
import { extensio, MIME_ADJUNT } from "../altes/fitxers";
import { MIDA_TOTAL_ADJUNTS } from "../altes/regles";
import { dataEnviament } from "../baixes/regles";
import { configCorreu, enviaCorreu, ErrorCorreu, type Adjunt } from "../correu/graph";
import { correuEnviamentsProgramats, type Correu } from "../correu/plantilles";
import { descarregaPdf } from "../documents";
import { enviaAltaFlotaAmbRegistre } from "../flota/registre-alta";
import { enviaEnDuesFases, programatsQueToquen, type ResultatEnviament } from "./programats";

/**
 * Enviament programat (migració 0042): la revisió diària envia el dia de la data d'efecte les altes (a Masnou)
 * i les altes a Flota AXA per baixa de tot risc (a Proassa) que van quedar programades. Dues fases per a cadascuna:
 * reserva → correu → confirma; si segur que no ha sortit, torna a quedar programada (es reintenta demà);
 * si no se sap, queda pendent de resoldre a mà, com els enviaments al moment.
 */

type Resultat = { matricula: string; resultat: Exclude<ResultatEnviament, "en_curs"> };
export type ResultatProgramats = { altes: Resultat[]; baixes: Resultat[] };

type AltaProgramada = DadesAlta & { id: string };
type BaixaProgramada = { id: string; data_baixa: string; vehicles_assegurats: { matricula: string; marca_model: string | null } };

const esIncert = (err: unknown) => err instanceof ErrorCorreu && err.incert;

async function rpc(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw error;
  return data;
}

/** Adjunts de l'alta (fotos, PC, FT). Llança si no es poden descarregar o ocupen massa. */
async function adjuntsAlta(alta: AltaProgramada): Promise<Adjunt[]> {
  const adjunts = await Promise.all(
    fitxersAlta(alta).map(async (f) => ({ nom: f.nom, contingut: await descarregaPdf(f.p), tipus: MIME_ADJUNT[extensio(f.p)] })),
  );
  if (adjunts.reduce((s, a) => s + a.contingut.length, 0) > MIDA_TOTAL_ADJUNTS) throw new Error("adjunts massa grans");
  return adjunts;
}

/**
 * Envia els programats que toquen (data <= avui). `avisa` fa arribar el resum a Administració (avisaAdmins);
 * es rep per paràmetre per no crear una dependència circular amb lib/avisos/servidor. Llança només si no pot llegir.
 */
export async function enviaProgramats(
  admin: SupabaseClient,
  avui: string,
  avisa: (correu: Correu) => Promise<void>,
  enllac: string,
): Promise<ResultatProgramats> {
  const r: ResultatProgramats = { altes: [], baixes: [] };

  const [{ data: altes, error: errA }, { data: baixes, error: errB }] = await Promise.all([
    admin
      .from("vehicles_assegurats")
      .select("id, matricula, marca_model, color, vin, cobertura, data_alta, fotos, pc_path, ft_path")
      .eq("estat", "sollicitat")
      .eq("enviament_alta", "programat")
      .lte("data_alta", avui)
      .returns<AltaProgramada[]>(),
    admin
      .from("baixes")
      .select("id, data_baixa, vehicles_assegurats!inner(matricula, marca_model)")
      .eq("estat", "esperant_flota")
      .eq("programada", true)
      .is("alta_flota_at", null)
      .lte("data_baixa", avui)
      .returns<BaixaProgramada[]>(),
  ]);
  if (errA) throw errA;
  if (errB) throw errB;
  if (!altes.length && !baixes.length) return r;

  configCorreu(); // sense configuració de correu, que no es reservi res

  // Altes a la corredoria (Masnou), amb les fotos i els documents.
  for (const a of programatsQueToquen(altes, (x) => x.data_alta, avui)) {
    let adjunts: Adjunt[] = [];
    const res = await enviaEnDuesFases({
      reserva: async () => Boolean(await rpc(admin, "reserva_alta_programada", { p_id: a.id })),
      envia: async () => {
        adjunts = await adjuntsAlta(a);
        await enviaCorreu(correuDeAlta(a), adjunts);
      },
      confirma: async () => void (await rpc(admin, "confirma_alta_programada", { p_id: a.id })),
      descarta: async () => void (await rpc(admin, "torna_programar_alta", { p_id: a.id })),
      esIncert,
    });
    if (res !== "en_curs") r.altes.push({ matricula: a.matricula, resultat: res });
  }

  // Altes a Flota AXA (Proassa) de les baixes de tot risc, sempre amb l'Excel (flota enviada + vehicle).
  for (const b of programatsQueToquen(baixes, (x) => x.data_baixa, avui)) {
    const v = b.vehicles_assegurats;
    let registrat = true;
    const res = await enviaEnDuesFases({
      reserva: async () => Boolean(await rpc(admin, "reserva_baixa_programada", { p_baixa: b.id })),
      // Excel amb l'última llista enviada més el vehicle, i registre a flota_enviaments.
      envia: async () => {
        ({ registrat } = await enviaAltaFlotaAmbRegistre(admin, {
          baixaId: b.id,
          matricula: v.matricula,
          marcaModel: v.marca_model,
          data: dataEnviament(b.data_baixa, avui),
        }));
      },
      confirma: async () => {
        // El correu ha sortit però el registre a flota_enviaments no s'ha pogut confirmar: incerta.
        if (!registrat) throw new Error("Alta a Flota AXA enviada però no registrada");
        await rpc(admin, "marca_alta_flota", { p_baixa: b.id });
        // La reconfirmació ja no té sentit: la baixa ha sortit.
        await admin.from("avisos").update({ estat: "cancelat" }).eq("baixa_id", b.id).in("estat", ["pendent", "excepcio"]);
      },
      descarta: async () => void (await rpc(admin, "torna_programar_baixa", { p_baixa: b.id })),
      esIncert,
    });
    if (res !== "en_curs") r.baixes.push({ matricula: v.matricula, resultat: res });
  }

  if (r.altes.length + r.baixes.length > 0) {
    await avisa(correuEnviamentsProgramats({ altes: r.altes, baixes: r.baixes, enllac }));
  }
  return r;
}
