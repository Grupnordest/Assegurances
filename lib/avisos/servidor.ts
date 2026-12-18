import "server-only";
import { destinatarisAvis } from "../correu/config";
import { configCorreu, enviaCorreu, ErrorCorreu } from "../correu/graph";
import {
  correuAltaFlotaAvis,
  correuAvis,
  correuResumIncidencies,
  type Correu,
} from "../correu/plantilles";
import type { Rol } from "../acces";
import { dataMaximaAssessor, teLimitAssessor, type Carrec } from "../carrecs";
import { avuiMadrid } from "../dies-laborables";
import { t } from "../textos";
import { llistaIncidencies, NOM_TIPUS } from "../incidencies/llista";
import { extornEsperat } from "../extorns/calcula";
import { createAdminClient } from "../supabase/admin";
import { enviaProgramats, type ResultatProgramats } from "../enviaments/servidor";
import { enviaAltaFlotaAmbRegistre } from "../flota/registre-alta";
import {
  avisConfirmaBaixaQueToca,
  avisQueToca,
  esDataMante,
  esDataReal,
  passaEscalat,
  respostesDe,
  type AvisPrevi,
  type Resposta,
  type TipusAvis,
} from "./regles";
import { nouTestimoni } from "./testimoni";

type Admin = ReturnType<typeof createAdminClient>;
type Usuari = { id: string; email: string; nom: string; admin: boolean };

/** Adreça pública de l'eina (per als enllaços dels correus de la revisió diària). */
export function urlApp(): string {
  const u = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (!u) throw new Error("Falta la variable APP_URL");
  return u;
}

async function usuarisActius(admin: Admin): Promise<Map<string, Usuari>> {
  const { data, error } = await admin
    .from("usuaris")
    .select("id, email, nom, usuari_rols(rol)")
    .eq("actiu", true)
    .returns<{ id: string; email: string; nom: string; usuari_rols: { rol: string }[] }[]>();
  if (error) throw error;
  return new Map(
    data.map((u) => [u.id, { id: u.id, email: u.email, nom: u.nom, admin: u.usuari_rols.some((r) => r.rol === "administracio") }]),
  );
}

/** Envia un correu a un usuari (en proves, a l'adreça de proves). No llança: registra l'error. */
async function envia(correu: Correu, a: Usuari): Promise<boolean> {
  try {
    const dest = destinatarisAvis(configCorreu(), [a.email]);
    if (!dest) return false;
    await enviaCorreu(correu, [], dest);
    return true;
  } catch (err) {
    console.error("No s'ha pogut enviar l'avís", correu.assumpte, a.email, err);
    return false;
  }
}

/** Màxim d'Avisos nous per execució: la primera revisió pot trobar molts vehicles; la resta, l'endemà. */
export const MAX_NOUS_PER_REVISIO = 20;

/** Crea un enllaç personal per a cada destinatari i li envia l'Avís. Retorna quants correus han sortit. */
async function enviaAvisA(
  admin: Admin,
  avisId: string,
  destinataris: Usuari[],
  correu: (enllac: string) => Correu,
): Promise<number> {
  let enviats = 0;
  for (const u of destinataris) {
    const t = nouTestimoni();
    const { error } = await admin
      .from("avis_enllacos")
      .insert({ avis_id: avisId, usuari_id: u.id, testimoni_hash: t.hash, caduca: t.caduca });
    if (error) {
      console.error("No s'ha pogut crear l'enllaç de l'avís", avisId, error);
      continue;
    }
    if (await envia(correu(`${urlApp()}/avis/${t.testimoni}`), u)) enviats++;
  }
  return enviats;
}

type VehicleRevisio = {
  id: string;
  matricula: string;
  marca_model: string | null;
  motiu: string | null;
  estat: string;
  data_alta: string | null;
  data_prevista_baixa: string | null;
  responsable_efectiu_id: string | null;
  validat_per: string | null;
};

export type ResultatRevisio = {
  creats: number;
  escalats: number;
  excepcions: number;
  errors: number;
  /** Enviaments programats (altes i baixes amb data d'efecte avui) que s'han fet en aquesta revisió. */
  programats?: { enviats: number; fallits: number; incerts: number };
};

/** Baixa programada (data futura, alta a Flota AXA encara no enviada), per a la reconfirmació. */
type BaixaProgramadaRevisio = { id: string; vehicle_id: string; data_baixa: string; created_at: string };

/** Revisió diària (FR-13, FR-14, FR-15, FR-16, FR-32). Idempotent: es pot executar diverses vegades. */
export async function revisaAvisos(ara = new Date()): Promise<ResultatRevisio> {
  const admin = createAdminClient();
  const avui = avuiMadrid(ara);
  const r: ResultatRevisio = { creats: 0, escalats: 0, excepcions: 0, errors: 0 };
  const usuaris = await usuarisActius(admin);
  const admins = [...usuaris.values()].filter((u) => u.admin);

  // 0. Enviaments programats: altes i baixes amb data d'efecte avui (o d'abans, si una revisió no es va fer).
  try {
    const p: ResultatProgramats = await enviaProgramats(admin, avui, (c) => avisaAdmins(c, admin), `${urlApp()}/admin/vehicles?veure=tots`);
    const tots = [...p.altes, ...p.baixes];
    r.programats = {
      enviats: tots.filter((x) => x.resultat === "enviada").length,
      fallits: tots.filter((x) => x.resultat === "fallida").length,
      incerts: tots.filter((x) => x.resultat === "incerta").length,
    };
  } catch (err) {
    console.error("Error als enviaments programats", err);
    r.errors++;
  }

  const [{ data: vehicles, error: errV }, { data: baixes, error: errB }, { data: avisos, error: errA }] = await Promise.all([
    admin
      .from("vehicles_llista")
      .select("id, matricula, marca_model, motiu, estat, data_alta, data_prevista_baixa, responsable_efectiu_id, validat_per")
      .eq("estat", "assegurat")
      .returns<VehicleRevisio[]>(),
    admin
      .from("baixes")
      .select("vehicle_id")
      .in("estat", ["esperant_flota", "enviant", "enviada", "anullant"])
      .returns<{ vehicle_id: string }[]>(),
    admin
      .from("avisos")
      .select("id, vehicle_id, tipus, clau, estat, resposta, resolt_at, nivell, enviat_at, escalat_at, baixa_id")
      .returns<
        (AvisPrevi & {
          id: string;
          vehicle_id: string;
          nivell: number;
          enviat_at: string;
          escalat_at: string | null;
          baixa_id: string | null;
        })[]
      >(),
  ]);
  if (errV) throw errV;
  if (errB) throw errB;
  if (errA) throw errA;
  const { data: programades, error: errP } = await admin
    .from("baixes")
    .select("id, vehicle_id, data_baixa, created_at")
    .eq("estat", "esperant_flota")
    .eq("programada", true)
    .is("alta_flota_at", null)
    .returns<BaixaProgramadaRevisio[]>();
  if (errP) throw errP;
  const programadaPerId = new Map(programades.map((b) => [b.id, b]));
  const perId = new Map(vehicles.map((v) => [v.id, v]));
  const ambBaixa = new Set(baixes.map((b) => b.vehicle_id));

  // 1. Escalat dels Avisos pendents sense resposta.
  for (const a of avisos.filter((x) => x.estat === "pendent")) {
    try {
      const v = perId.get(a.vehicle_id);
      const accio = passaEscalat(a, ara);
      if (!accio) continue;
      // Reconfirmació d'una baixa programada: només té sentit mentre la baixa continua programada.
      const programada = a.tipus === "confirma_baixa" && a.baixa_id ? programadaPerId.get(a.baixa_id) : undefined;
      // Si el vehicle ja no està assegurat o té baixa en curs, l'Avís ja no té sentit.
      if (!v || (a.tipus === "confirma_baixa" ? !programada : ambBaixa.has(a.vehicle_id))) {
        await admin.from("avisos").update({ estat: "cancelat" }).eq("id", a.id).eq("estat", "pendent");
        continue;
      }
      if (accio === "escala") {
        const validador = v.validat_per ? usuaris.get(v.validat_per) : undefined;
        const responsable = v.responsable_efectiu_id ? usuaris.get(v.responsable_efectiu_id) : undefined;
        const dest = validador && validador.id !== responsable?.id ? [validador] : admins;
        // Si el primer avís ja va anar a Administració (sense Responsable), no se'ls torna a enviar.
        const jaElsTenien = !responsable && dest === admins;
        const { data: ok, error } = await admin
          .from("avisos")
          .update({ nivell: 1, escalat_at: ara.toISOString() })
          .eq("id", a.id)
          .eq("estat", "pendent")
          .eq("nivell", 0)
          .select("id");
        if (error) throw error;
        if (!ok?.length) continue;
        if (!jaElsTenien)
          await enviaAvisA(admin, a.id, dest, (enllac) =>
          correuAvis({
            tipus: a.tipus as TipusAvis,
            matricula: v.matricula,
            marcaModel: v.marca_model,
            dataAlta: v.data_alta,
            dataPrevista: v.data_prevista_baixa,
            dataBaixa: programada?.data_baixa ?? null,
            senseResposta: responsable?.nom ?? "El Responsable",
            enllac,
          }),
        );
        r.escalats++;
      } else {
        const { data: ok, error } = await admin
          .from("avisos")
          .update({ estat: "excepcio" })
          .eq("id", a.id)
          .eq("estat", "pendent")
          .select("id");
        if (error) throw error;
        if (!ok?.length) continue;
        // Ja no s'envia cap correu solt: surt a Incidències i al resum diari.
        r.excepcions++;
      }
    } catch (err) {
      console.error("Error escalant l'avís", a.id, err);
      r.errors++;
    }
  }

  // 2. Avisos nous.
  const { data: actuals, error: errA2 } = await admin
    .from("avisos")
    .select("vehicle_id, tipus, clau, estat, resposta, resolt_at")
    .returns<(AvisPrevi & { vehicle_id: string })[]>();
  if (errA2) throw errA2;
  for (const v of vehicles) {
    if (r.creats >= MAX_NOUS_PER_REVISIO) break;
    try {
      const previs = actuals.filter((a) => a.vehicle_id === v.id);
      const toca = avisQueToca({ ...v, baixaEnCurs: ambBaixa.has(v.id) }, previs, avui);
      if (!toca) continue;
      const responsable = v.responsable_efectiu_id ? usuaris.get(v.responsable_efectiu_id) : undefined;
      const dest = responsable ? [responsable] : admins;
      const { data: nou, error } = await admin
        .from("avisos")
        .insert({ vehicle_id: v.id, tipus: toca.tipus, clau: toca.clau, enviat_at: ara.toISOString() })
        .select("id")
        .single<{ id: string }>();
      if (error) {
        if (error.code === "23505") continue; // ja creat (execució simultània) o ja n'hi ha un de pendent
        throw error;
      }
      const enviats = await enviaAvisA(admin, nou.id, dest, (enllac) =>
        correuAvis({
          tipus: toca.tipus,
          matricula: v.matricula,
          marcaModel: v.marca_model,
          dataAlta: v.data_alta,
          dataPrevista: v.data_prevista_baixa,
          enllac,
        }),
      );
      if (enviats === 0) {
        // Ningú l'ha rebut: s'esborra perquè la revisió següent el torni a crear (i no s'escali en fals).
        await admin.from("avisos").delete().eq("id", nou.id);
        r.errors++;
        continue;
      }
      r.creats++;
    } catch (err) {
      console.error("Error creant l'avís", v.matricula, err);
      r.errors++;
    }
  }

  // 3. Reconfirmació de baixes programades: uns dies abans de la data es torna a preguntar al responsable.
  //    Si confirma (o no respon), la baixa surt aquell dia; si no, tria una data nova i continua programada.
  for (const b of programades) {
    if (r.creats >= MAX_NOUS_PER_REVISIO) break;
    try {
      const v = perId.get(b.vehicle_id);
      if (!v) continue;
      const previs = actuals.filter((a) => a.vehicle_id === b.vehicle_id);
      const toca = avisConfirmaBaixaQueToca(
        { id: b.id, data_baixa: b.data_baixa, programada: true, creada: avuiMadrid(new Date(b.created_at)) },
        // Les reconfirmacions d'aquesta baixa (clau amb l'id) i qualsevol avís pendent del vehicle.
        previs.filter((a) => a.clau.startsWith(`confirma_baixa:${b.id}:`) || a.estat === "pendent"),
        avui,
      );
      if (!toca) continue;
      const responsable = v.responsable_efectiu_id ? usuaris.get(v.responsable_efectiu_id) : undefined;
      const dest = responsable ? [responsable] : admins;
      const { data: nou, error } = await admin
        .from("avisos")
        .insert({ vehicle_id: v.id, tipus: toca.tipus, clau: toca.clau, baixa_id: b.id, enviat_at: ara.toISOString() })
        .select("id")
        .single<{ id: string }>();
      if (error) {
        if (error.code === "23505") continue;
        throw error;
      }
      const enviats = await enviaAvisA(admin, nou.id, dest, (enllac) =>
        correuAvis({
          tipus: "confirma_baixa",
          matricula: v.matricula,
          marcaModel: v.marca_model,
          dataAlta: v.data_alta,
          dataPrevista: v.data_prevista_baixa,
          dataBaixa: b.data_baixa,
          enllac,
        }),
      );
      if (enviats === 0) {
        await admin.from("avisos").delete().eq("id", nou.id);
        r.errors++;
        continue;
      }
      r.creats++;
    } catch (err) {
      console.error("Error creant la reconfirmació de baixa", b.id, err);
      r.errors++;
    }
  }
  return r;
}

export type AvisObert = {
  id: string;
  tipus: TipusAvis;
  vehicle: { id: string; matricula: string; marca_model: string | null; data_alta: string | null; data_prevista_baixa: string | null };
};

/** Avís pendent a partir del testimoni d'un enllaç vigent. null si no existeix, ha caducat o ja s'ha resolt. */
export async function avisDelTestimoni(hash: string): Promise<{ avis: AvisObert; usuariId: string } | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("avis_enllacos")
    .select(
      "usuari_id, caduca, avisos!inner(id, tipus, estat, vehicles_assegurats!inner(id, matricula, marca_model, data_alta, data_prevista_baixa))",
    )
    .eq("testimoni_hash", hash)
    .maybeSingle<{
      usuari_id: string;
      caduca: string;
      avisos: { id: string; tipus: TipusAvis; estat: string; vehicles_assegurats: AvisObert["vehicle"] };
    }>();
  if (error) throw error;
  // Un Avís en excepció (ningú ha respost a temps) encara el pot respondre qui en té l'enllaç.
  if (!data || !["pendent", "excepcio"].includes(data.avisos.estat) || new Date(data.caduca) < new Date()) return null;
  const { data: u } = await admin.from("usuaris").select("actiu").eq("id", data.usuari_id).single<{ actiu: boolean }>();
  if (!u?.actiu) return null;
  return {
    usuariId: data.usuari_id,
    avis: { id: data.avisos.id, tipus: data.avisos.tipus, vehicle: data.avisos.vehicles_assegurats },
  };
}

/** Pot respondre des de la safata (amb sessió): té un enllaç de l'Avís, o és Administració. */
export async function usuariPotRespondre(avisId: string, usuariId: string, esAdministracio = false): Promise<boolean> {
  if (esAdministracio) return true;
  const { data, error } = await createAdminClient()
    .from("avis_enllacos")
    .select("id")
    .eq("avis_id", avisId)
    .eq("usuari_id", usuariId)
    .limit(1);
  if (error) throw error;
  return data.length > 0;
}

/**
 * Data màxima de "Es manté fins al" per a qui respon: alta + 7 dies si és Assessor de venda sense rol
 * de validació ni Administració; null si no té límit (l'RPC ho torna a comprovar).
 */
export async function dataMaximaResposta(usuariId: string, dataAlta: string | null): Promise<string | null> {
  if (!dataAlta) return null;
  const { data, error } = await createAdminClient()
    .from("usuaris")
    .select("carrec, usuari_rols(rol)")
    .eq("id", usuariId)
    .maybeSingle<{ carrec: Carrec | null; usuari_rols: { rol: Rol }[] }>();
  if (error) throw error;
  if (!data || !teLimitAssessor(data.carrec, data.usuari_rols.map((r) => r.rol))) return null;
  return dataMaximaAssessor(dataAlta);
}

export type ResultatResposta = { ok: string } | { error: string };

const M = {
  resolt: "Aquest avís ja s'ha resolt o ha caducat.",
  data: "Tria una data a partir d'avui.",
  dataFutura: "Tria una data posterior a avui i com a molt d'aquí a un any.",
  jaBaixa: "Aquest vehicle ja té una baixa en curs.",
  generic: "No s'ha pogut desar la resposta. Torna-ho a provar.",
  okBaixa: (d: string) =>
    `Fet: baixa amb data ${d} registrada i alta demanada a Flota AXA. S'enviarà a la corredoria quan Flota AXA confirmi l'alta.`,
  okBaixaSenseAlta: (d: string) => `Fet: baixa amb data ${d} registrada. Administració enviarà l'alta a Flota AXA.`,
  okBaixaProgramada: (d: string) =>
    `Fet: baixa programada per al ${d}. No s'envia res fins aquell dia; uns dies abans et demanarem que la confirmis.`,
  okConfirmaBaixa: (d: string) => `Fet: la baixa es manté per al ${d}. S'enviarà aquell dia.`,
  okReprograma: (d: string) => `Fet: la baixa queda programada per al ${d}.`,
  noProgramada: "Aquesta baixa ja no està programada (s'ha enviat o anul·lat).",
  okMante: "Fet: es manté assegurat.",
  okManteFins: (d: string) => `Fet: es manté fins al ${d}. T'avisarem aquell dia.`,
};
const curta = (s: string) => s.split("-").reverse().join("/");

/** Resol un Avís en nom d'un usuari (des del correu o des de la safata). */
export async function respon(
  avisId: string,
  usuariId: string,
  resposta: Resposta,
  data: string | null,
): Promise<ResultatResposta> {
  const admin = createAdminClient();
  const avui = avuiMadrid();
  try {
    const { data: a, error } = await admin
      .from("avisos")
      .select("id, tipus, estat, vehicles_assegurats!inner(id, matricula, marca_model, data_alta, prima_total)")
      .eq("id", avisId)
      .single<{
        id: string;
        tipus: TipusAvis;
        estat: string;
        vehicles_assegurats: {
          id: string;
          matricula: string;
          marca_model: string | null;
          data_alta: string | null;
          prima_total: number | null;
        };
      }>();
    if (error) throw error;
    // En excepció també respon qui en té l'enllaç (els callers ho comproven; l'RPC ho torna a comprovar).
    const obert = a.estat === "pendent" || a.estat === "excepcio";
    if (!obert || !respostesDe(a.tipus).includes(resposta)) return { error: M.resolt };
    const v = a.vehicles_assegurats;

    // Reconfirmació d'una baixa programada: es confirma la data, o es reprograma amb una data nova (futura).
    if (a.tipus === "confirma_baixa") {
      if (resposta === "baixa") {
        const { error: eC } = await admin.rpc("confirma_baixa_programada_avis", { p_avis: avisId, p_usuari: usuariId });
        if (eC) {
          if (eC.message.includes("no_programada")) return { error: M.noProgramada };
          return { error: eC.message.includes("avis_resolt") ? M.resolt : M.generic };
        }
        const { data: b } = await admin.from("avisos").select("resposta_data").eq("id", avisId).single<{ resposta_data: string }>();
        return { ok: M.okConfirmaBaixa(b?.resposta_data ? curta(b.resposta_data) : "dia previst") };
      }
      if (!esDataMante(data, avui)) return { error: M.dataFutura };
      const { error: eR } = await admin.rpc("reprograma_baixa_avis", {
        p_avis: avisId,
        p_usuari: usuariId,
        p_data: data,
        p_extorn: extornEsperat(v.prima_total === null ? null : Number(v.prima_total), data),
      });
      if (eR) {
        if (eR.message.includes("no_programada")) return { error: M.noProgramada };
        if (eR.message.includes("data_passada")) return { error: M.dataFutura };
        return { error: eR.message.includes("avis_resolt") ? M.resolt : M.generic };
      }
      return { ok: M.okReprograma(curta(data)) };
    }

    if (resposta === "mante" || resposta === "mante_fins") {
      if (resposta === "mante_fins" && !esDataMante(data, avui)) return { error: M.dataFutura };
      if (resposta === "mante_fins") {
        const maxim = await dataMaximaResposta(usuariId, v.data_alta);
        if (maxim && data! > maxim) return { error: t.avisos.limitAssessor(curta(maxim)) };
      }
      const { error: e2 } = await admin.rpc("resol_avis", {
        p_avis: avisId,
        p_usuari: usuariId,
        p_resposta: resposta,
        p_data: resposta === "mante_fins" ? data : null,
      });
      if (e2) {
        if (e2.message.includes("limit_assessor") && v.data_alta) {
          return { error: t.avisos.limitAssessor(curta(dataMaximaAssessor(v.data_alta))) };
        }
        return { error: e2.message.includes("avis_resolt") ? M.resolt : M.generic };
      }
      return { ok: resposta === "mante" ? M.okMante : M.okManteFins(curta(data!)) };
    }

    // Baixa (FR-11 des d'un Avís): crear la baixa ('esperant_flota') i resoldre l'Avís és una sola transacció.
    if (!esDataReal(data) || data < avui) return { error: M.data };
    const { data: baixaId, error: eB } = await admin.rpc("respon_baixa_avis", {
      p_avis: avisId,
      p_usuari: usuariId,
      p_data: data,
      p_extorn: extornEsperat(v.prima_total === null ? null : Number(v.prima_total), data),
    });
    if (eB) {
      if (eB.message.includes("avis_resolt")) return { error: M.resolt };
      return { error: eB.message.includes("ja_baixa") ? M.jaBaixa : M.generic };
    }

    // Data futura: la baixa ha nascut programada (BD). L'alta a Flota AXA sortirà el dia de la baixa (revisió diària).
    // Mana la BD (trigger amb avui_madrid()), no el rellotge del servidor: evita la carrera de mitjanit.
    // Si no es pot llegir, es tracta com a programada (mai s'envia abans d'hora; surt a Incidències si cal).
    const { data: desada, error: eP } = await admin
      .from("baixes")
      .select("programada")
      .eq("id", String(baixaId))
      .maybeSingle<{ programada: boolean }>();
    if (eP || !desada || desada.programada) return { ok: M.okBaixaProgramada(curta(data)) };

    // L'alta a Flota AXA (Proassa) surt directa, sense previsualització; Administració en rep l'avís.
    const resultat = await enviaAltaFlotaAvis(admin, String(baixaId), v.matricula, v.marca_model, data);
    // La baixa ja està creada: l'avís a Administració no pot fer fallar la resposta.
    try {
      const { data: qui } = await admin.from("usuaris").select("nom").eq("id", usuariId).single<{ nom: string }>();
      await avisaAdmins(
        correuAltaFlotaAvis({ matricula: v.matricula, dataBaixa: data, qui: qui?.nom ?? "—", resultat, enllac: `${urlApp()}/admin/vehicles?veure=tots` }),
        admin,
      );
    } catch (err) {
      console.error("No s'ha pogut avisar Administració de l'alta a Flota AXA", baixaId, err);
    }
    return { ok: resultat === "enviada" ? M.okBaixa(curta(data)) : M.okBaixaSenseAlta(curta(data)) };
  } catch (err) {
    console.error("Error responent l'avís", avisId, err);
    return { error: M.generic };
  }
}

/**
 * Envia l'alta a Flota AXA d'una baixa creada des d'un Avís i la marca enviada. No llança:
 * si falla (o no se sap), la baixa queda amb `alta_flota_at` nul i Administració la reenvia des de la fila.
 */
async function enviaAltaFlotaAvis(
  admin: Admin,
  baixaId: string,
  matricula: string,
  marcaModel: string | null,
  dataBaixa: string,
): Promise<"enviada" | "fallida" | "incerta"> {
  try {
    // Excel amb l'última llista enviada més el vehicle, i registre a flota_enviaments.
    const { registrat } = await enviaAltaFlotaAmbRegistre(admin, { baixaId, matricula, marcaModel, data: dataBaixa });
    if (!registrat) return "incerta";
  } catch (err) {
    console.error("Error enviant l'alta a Flota AXA des d'un avís", baixaId, err);
    return err instanceof ErrorCorreu && err.incert ? "incerta" : "fallida";
  }
  const { error } = await admin.rpc("marca_alta_flota", { p_baixa: baixaId });
  if (error) {
    console.error("Alta a Flota AXA enviada però no desada", baixaId, error);
    return "incerta";
  }
  return "enviada";
}

/** Correu a tots els usuaris d'Administració actius. No llança. */
export async function avisaAdmins(correu: Correu, admin: Admin = createAdminClient()): Promise<void> {
  try {
    const usuaris = await usuarisActius(admin);
    for (const u of usuaris.values()) if (u.admin) await envia(correu, u);
  } catch (err) {
    console.error("No s'ha pogut avisar Administració", correu.assumpte, err);
  }
}

/** Administració tanca un Avís en excepció amb un comentari (Incidències). */
export async function tancaExcepcio(avisId: string, usuariId: string, comentari: string): Promise<ResultatResposta> {
  const { error } = await createAdminClient().rpc("tanca_excepcio_avis", {
    p_avis: avisId,
    p_usuari: usuariId,
    p_comentari: comentari,
  });
  if (!error) return { ok: "Fet: incidència tancada." };
  if (error.message.includes("avis_resolt")) return { error: M.resolt };
  if (error.message.includes("comentari")) return { error: "Escriu un comentari." };
  console.error("Error tancant l'excepció", avisId, error);
  return { error: M.generic };
}

/** Dilluns a divendres, a Madrid. */
function esDiaLaborable(ara: Date): boolean {
  const dia = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "Europe/Madrid" }).format(ara);
  return dia !== "Sat" && dia !== "Sun";
}

/**
 * Resum diari de les Incidències obertes a cada Administració. Un sol cop per dia laborable i només si n'hi ha:
 * es reclama el dia a `resums_incidencies` abans d'enviar (si no surt cap correu, s'allibera per reintentar).
 */
export async function enviaResumIncidencies(ara = new Date()): Promise<{ enviats: number; incidencies: number }> {
  if (!esDiaLaborable(ara)) return { enviats: 0, incidencies: 0 };
  const admin = createAdminClient();
  const incidencies = await llistaIncidencies(admin, ara);
  if (incidencies.length === 0) return { enviats: 0, incidencies: 0 };
  const dia = avuiMadrid(ara);
  const { error } = await admin.from("resums_incidencies").insert({ dia });
  if (error) {
    if (error.code === "23505") return { enviats: 0, incidencies: incidencies.length }; // ja enviat avui
    throw error;
  }
  const correu = correuResumIncidencies({
    incidencies: incidencies.map((i) => ({ tipus: NOM_TIPUS[i.tipus], matricula: i.matricula, data: avuiMadrid(new Date(i.data)) })),
    enllac: `${urlApp()}/admin/incidencies`,
  });
  let enviats = 0;
  const usuaris = await usuarisActius(admin);
  for (const u of usuaris.values()) if (u.admin && (await envia(correu, u))) enviats++;
  if (enviats === 0) await admin.from("resums_incidencies").delete().eq("dia", dia);
  return { enviats, incidencies: incidencies.length };
}
