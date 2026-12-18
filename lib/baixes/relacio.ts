import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisaAdmins, urlApp } from "../avisos/servidor";
import { configCorreu, enviaCorreu, ErrorCorreu, type Adjunt } from "../correu/graph";
import { correuBaixa, correuBaixesRelacio } from "../correu/plantilles";
import { avuiMadrid } from "../dies-laborables";
import { descarregaPdf } from "../documents";
import { baixesALaRelacio, mimeRelacio, relacioValidaPerBaixa } from "./regles";

/**
 * Enviament a la corredoria (Masnou) de les baixes que esperen Flota AXA quan entra una Relació de Flota VO.
 * Sense previsualització (decisió d'en Roger, 11/12): surt sola i s'avisa Administració amb un resum.
 *
 * Reutilitzable per la futura lectura de la bústia: rep el client (Administració amb sessió, o el client admin
 * amb la clau de servei en un cron) i l'id de la relació ja registrada. Les RPC que fa servir
 * (activa_baixa_pendent, torna_esperant_flota, confirma_baixa) accepten tots dos (migració 0032).
 */

export type RelacioDesada = { fitxer: string; nom_fitxer: string; data_relacio: string; matricules: string[] };
type BaixaEsperant = { id: string; data_baixa: string; matricula: string; alta_flota_at: string | null };

/** La relació (data a Madrid) val per a la baixa: alta enviada i relació del dia de l'alta o posterior. */
export const relacioVal = (b: Pick<BaixaEsperant, "alta_flota_at">, dataRelacio: string) =>
  relacioValidaPerBaixa(b.alta_flota_at ? avuiMadrid(new Date(b.alta_flota_at)) : null, dataRelacio);

/**
 * enviada: ha sortit i s'ha desat; fallida: no ha sortit (torna a esperar); incerta: no se sap o no s'ha pogut desar;
 * en_curs: una altra crida ja l'havia agafat (concurrència), no és cap error.
 */
export type ResultatBaixa = { resultat: "enviada"; dataBaixa: string } | { resultat: "fallida" | "incerta" | "en_curs" };

export type ResultatBaixesRelacio = {
  enviades: { matricula: string; dataBaixa: string }[];
  fallides: string[];
  incertes: string[];
  /** Ja les estava enviant una altra crida: no compten com a fallides. */
  enCurs: string[];
};

/** Crida una funció de reversió i en registra l'error (no es pot fer res més si falla). */
async function revertir(supabase: SupabaseClient, fn: string, args: Record<string, unknown>) {
  try {
    const { error } = await supabase.rpc(fn, args);
    if (error) console.error(`Error a ${fn}`, args, error);
  } catch (err) {
    console.error(`Error a ${fn}`, args, err);
  }
}

/**
 * Envia una baixa 'esperant_flota' a la corredoria amb la relació adjunta, en dues fases:
 * activa (→ 'enviant', justificant = relació, data passada → avui) → correu → confirma.
 * Si és segur que el correu no ha sortit, torna a 'esperant_flota'; si no se sap, queda 'enviant'
 * i Administració ho resol a la fila ("Sí, ha sortit" / "No ha sortit"). No llança.
 */
export async function enviaBaixaAmbRelacio(
  supabase: SupabaseClient,
  baixa: BaixaEsperant,
  relacio: Pick<RelacioDesada, "fitxer" | "nom_fitxer">,
  adjunt: Adjunt,
  signatura: string,
): Promise<ResultatBaixa> {
  let dataBaixa: string;
  try {
    const { data, error } = await supabase.rpc("activa_baixa_pendent", { p_baixa: baixa.id, p_relacio: relacio.fitxer });
    if (error) {
      if (error.message?.includes("estat_baixa")) return { resultat: "en_curs" };
      throw error;
    }
    dataBaixa = String(data ?? baixa.data_baixa);
  } catch (err) {
    console.error("Error activant la baixa", baixa.id, err);
    return { resultat: "fallida" };
  }

  try {
    await enviaCorreu(correuBaixa({ matricula: baixa.matricula, dataBaixa, signatura }), [adjunt]);
  } catch (err) {
    console.error("Error enviant la baixa a la corredoria", baixa.id, err);
    if (err instanceof ErrorCorreu && err.incert) return { resultat: "incerta" };
    await revertir(supabase, "torna_esperant_flota", { p_baixa: baixa.id });
    return { resultat: "fallida" };
  }

  // A partir d'aquí el correu ha sortit: mai es torna enrere.
  try {
    const { error } = await supabase.rpc("confirma_baixa", { p_baixa: baixa.id, p_justificant: relacio.fitxer });
    if (error) throw error;
  } catch (err) {
    console.error("Baixa enviada però no confirmada", baixa.id, err);
    return { resultat: "incerta" };
  }
  return { resultat: "enviada", dataBaixa };
}

/**
 * Baixes 'esperant_flota' amb la matrícula del vehicle. Les programades (data futura, migració 0042) no hi són:
 * encara no s'ha enviat l'alta a Flota AXA i la baixa no pot arribar a Masnou abans d'hora (relacioVal ja ho
 * impedeix perquè no tenen alta_flota_at; aquest filtre ho fa explícit).
 */
export async function baixesEsperantFlota(supabase: SupabaseClient): Promise<BaixaEsperant[]> {
  const { data, error } = await supabase
    .from("baixes")
    .select("id, data_baixa, alta_flota_at, vehicles_assegurats!inner(matricula)")
    .eq("estat", "esperant_flota")
    .eq("programada", false)
    .returns<{ id: string; data_baixa: string; alta_flota_at: string | null; vehicles_assegurats: { matricula: string } }[]>();
  if (error) throw error;
  return data.map((b) => ({ id: b.id, data_baixa: b.data_baixa, alta_flota_at: b.alta_flota_at, matricula: b.vehicles_assegurats.matricula }));
}

/**
 * Envia a la corredoria cada baixa 'esperant_flota' que surt a la relació. Una baixa que falla no atura les altres.
 * Si n'hi ha cap, avisa Administració amb el resum. Llança només si no pot llegir la relació o les baixes.
 */
export async function enviaBaixesDeRelacio(supabase: SupabaseClient, relacioId: string): Promise<ResultatBaixesRelacio> {
  const r: ResultatBaixesRelacio = { enviades: [], fallides: [], incertes: [], enCurs: [] };

  const { data: relacio, error } = await supabase
    .from("relacions_flota_vo")
    .select("fitxer, nom_fitxer, data_relacio, matricules")
    .eq("id", relacioId)
    .single<RelacioDesada>();
  if (error) throw error;

  const perEnviar = baixesALaRelacio(await baixesEsperantFlota(supabase), relacio.matricules).filter((b) =>
    relacioVal(b, relacio.data_relacio),
  );
  if (perEnviar.length === 0) return r;

  // Sense correu configurat o sense el fitxer, no se n'envia cap: totes continuen esperant.
  let adjunt: Adjunt | null = null;
  let signatura = "";
  try {
    signatura = configCorreu().signatura;
    adjunt = { nom: relacio.nom_fitxer, contingut: await descarregaPdf(relacio.fitxer), tipus: mimeRelacio(relacio.fitxer) };
  } catch (err) {
    console.error("No es poden enviar les baixes de la relació", relacioId, err);
  }

  for (const b of perEnviar) {
    const res = adjunt ? await enviaBaixaAmbRelacio(supabase, b, relacio, adjunt, signatura) : { resultat: "fallida" as const };
    if (res.resultat === "enviada") r.enviades.push({ matricula: b.matricula, dataBaixa: res.dataBaixa });
    else if (res.resultat === "incerta") r.incertes.push(b.matricula);
    else if (res.resultat === "en_curs") r.enCurs.push(b.matricula);
    else r.fallides.push(b.matricula);
  }

  let enllac = "";
  try {
    enllac = `${urlApp()}/admin/vehicles?veure=tots`;
  } catch {
    enllac = "/admin/vehicles?veure=tots";
  }
  // Si totes les estava enviant una altra crida, ja n'avisarà aquella.
  if (r.enviades.length + r.fallides.length + r.incertes.length === 0) return r;
  await avisaAdmins(
    correuBaixesRelacio({ dataRelacio: relacio.data_relacio, enviades: r.enviades, fallides: r.fallides, incertes: r.incertes, enllac }),
  );
  return r;
}
