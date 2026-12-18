"use server";

import { revalidatePath } from "next/cache";
import { baixesALaRelacio, dataEnviament, mimeRelacio } from "@/lib/baixes/regles";
import { enviaBaixaAmbRelacio, enviaBaixesDeRelacio, relacioVal } from "@/lib/baixes/relacio";
import { destinataris, destinatarisProassa } from "@/lib/correu/config";
import { configCorreu, enviaCorreu, ErrorCorreu } from "@/lib/correu/graph";
import { calConfirmar, previsualitza, type Previsualitzacio } from "@/lib/correu/previsualitzacio";
import { correuAnullacio, correuBaixa, dataCurta } from "@/lib/correu/plantilles";
import { decideixEnviament } from "@/lib/enviaments/programats";
import { altaFlotaAxa, faltaExcelAltaFlota } from "@/lib/flota/alta-flota-axa";
import {
  confirmaRegistreAlta,
  descartaRegistreAlta,
  llegeixBaseFlota,
  preparaRegistreAlta,
  registreDeLaBaixa,
} from "@/lib/flota/registre-alta";
import { avuiMadrid } from "@/lib/dies-laborables";
import { descarregaPdf, esborraPdf, pujaPdf } from "@/lib/documents";
import { extornEsperat } from "@/lib/extorns/calcula";
import { extreuTextPdf } from "@/lib/flota/llegeix-relacio";
import { registraRelacioDesDeBytes } from "@/lib/flota/registra-relacio";
import { matriculesDelText } from "@/lib/polisses/matricula";
import { esPdf, tipusDocument } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, obtenirUsuariActual } from "@/lib/usuari-actual";
import {
  anullacioSchema,
  baixaSchema,
  MIDA_PDF,
  missatgeErrorRelacio,
  missatgeErrorVehicles,
  resolucioSchema,
} from "./regles";

export type EstatAccio = {
  error?: string;
  ok?: string;
  previsualitzacio?: Previsualitzacio;
  /** Llista de Flota (flota_enviaments) de la previsualització: torna al formulari com a camp ocult. */
  base?: string;
};

const e = t.vehicles.errors;

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Llegeix un PDF del formulari. null si falta; string si és un error. */
async function pdfDelFormulari(valor: FormDataEntryValue | null): Promise<Uint8Array | string | null> {
  if (!(valor instanceof File) || valor.size === 0) return null;
  if (valor.size > MIDA_PDF) return e.pdfMida;
  const bytes = new Uint8Array(await valor.arrayBuffer());
  return esPdf(bytes) ? bytes : e.pdf;
}

/** Crida una funció de reversió i en registra l'error (no es pot fer res més si falla). */
async function revertir(supabase: Supabase, fn: string, args: Record<string, unknown>) {
  try {
    const { error } = await supabase.rpc(fn, args);
    if (error) console.error(`Error a ${fn}`, args, error);
  } catch (err) {
    console.error(`Error a ${fn}`, args, err);
  }
}

/** Missatge si no es pot reservar el registre a flota_enviaments. */
function missatgeRegistreFlota(err: { message?: string }): string {
  const m = err.message ?? "";
  if (m.includes("pendent_confirmar")) return t.vehicles.baixa.flotaPendent;
  if (m.includes("sense_base")) return t.vehicles.baixa.senseBaseFlota;
  if (m.includes("base_canviada")) return t.vehicles.baixa.baseFlotaCanviada;
  return e.generic;
}

/** Valor de `programada` que ha desat la BD (trigger de la 0042). En cas de dubte, programada: mai s'envia abans d'hora. */
async function baixaProgramada(supabase: Supabase, baixaId: string): Promise<boolean> {
  const { data, error } = await supabase.from("baixes").select("programada").eq("id", baixaId).maybeSingle<{ programada: boolean }>();
  if (error || !data) {
    console.error("No s'ha pogut llegir si la baixa és programada", baixaId, error);
    return true;
  }
  return data.programada;
}

/** Puja la Relació de Flota VO (PDF d'AXA o Excel de Proassa). La vigent és la de data d'AXA més recent. */
export async function carregaRelacio(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };

  const fitxer = formData.get("fitxer");
  if (!(fitxer instanceof File) || fitxer.size === 0) return { error: e.senseFitxer };
  if (fitxer.size > MIDA_PDF) return { error: e.pdfMida };
  const bytes = new Uint8Array(await fitxer.arrayBuffer());
  const tipus = tipusDocument(bytes);
  if (!tipus) return { error: e.relacioTipus };

  const supabase = await createClient();
  const reg = await registraRelacioDesDeBytes(supabase, { bytes, tipus, nom: fitxer.name, origen: { tipus: "manual" } });
  if (!reg.ok) {
    if (reg.error === "document") {
      console.error("Error pujant la relació", reg.detall);
      return { error: e.document };
    }
    if (reg.error === "registre") {
      console.error("Error registrant la relació", reg.detall);
      return { error: missatgeErrorVehicles(reg.detall as { code?: string; message?: string } | null) };
    }
    return { error: missatgeErrorRelacio(reg.error) };
  }
  if (!reg.nova) return { error: t.vehicles.relacio.duplicada };
  const relacioId = reg.id;
  const lectura = reg;

  // Les baixes que esperaven Flota AXA i surten a la relació s'envien soles a la corredoria.
  const ok = t.vehicles.relacio.ok(dataCurta(lectura.data), lectura.matricules.length);
  revalidatePath("/admin/vehicles");
  try {
    const r = await enviaBaixesDeRelacio(supabase, relacioId);
    return { ok: `${ok} ${t.vehicles.relacio.baixes(r.enviades.length, r.fallides.length + r.incertes.length)}` };
  } catch (err) {
    console.error("Error enviant les baixes de la relació", relacioId, err);
    return { ok, error: t.vehicles.relacio.errorBaixes };
  }
}

/**
 * Baixa des d'Administració (spec baixa via Flota AXA): s'envia l'alta a Flota AXA VO (Proassa) i la baixa
 * queda 'esperant_flota'. Dues fases: prepara (reserva) → correu → marca l'alta. Si és segur que el correu
 * no ha sortit, es descarta; si no se sap, la baixa queda amb l'alta sense marcar i es pot reenviar des de la fila.
 * La baixa a la corredoria sortirà sola quan entri una relació amb la matrícula.
 */
export async function donaDeBaixa(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };

  const parsed = baixaSchema.safeParse({ id: formData.get("id"), dataBaixa: formData.get("dataBaixa") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? e.dades };
  const { id, dataBaixa } = parsed.data;
  if (dataBaixa < avuiMadrid()) return { error: e.dataBaixa };

  const supabase = await createClient();
  let baixaId: string | null = null;

  try {
    const { data: vehicle, error: errV } = await supabase
      .from("vehicles_assegurats")
      .select("matricula, marca_model, estat, prima_total")
      .eq("id", id)
      .maybeSingle<{ matricula: string; marca_model: string | null; estat: string; prima_total: number | null }>();
    if (errV) throw errV;
    if (!vehicle) return { error: e.noTrobat };
    if (vehicle.estat === "baixa_enviada" || vehicle.estat === "donat_de_baixa") return { error: e.jaBaixa };
    if (vehicle.estat !== "assegurat") return { error: e.estatBaixa };

    const config = configCorreu();
    const dest = destinatarisProassa(config);
    if (!dest) return { error: e.senseProassa };
    // L'Excel porta l'última llista enviada a Proassa més el vehicle. Sense cap llista enviada, no surt.
    const base = await llegeixBaseFlota(supabase);
    if (!base) return { error: t.vehicles.baixa.senseBaseFlota };
    const { correu, adjunts, vehicles } = altaFlotaAxa({
      matricula: vehicle.matricula,
      marcaModel: vehicle.marca_model,
      data: dataBaixa,
      signatura: config.signatura,
      flota: base.vehicles,
    });
    // Sense l'Excel amb la matrícula, Proassa no pot donar l'alta: no surt.
    if (faltaExcelAltaFlota(vehicle.matricula, adjunts)) return { error: t.vehicles.baixa.senseExcel };
    // Res no es desa ni s'envia fins que l'usuari ha vist aquest correu exacte (amb l'Excel adjunt).
    const futura = decideixEnviament(dataBaixa, avuiMadrid()) === "programa";
    const vista = previsualitza(config, correu, dest, adjunts.map((a) => a.nom), futura ? t.vehicles.baixa.sEnviara(dataBaixa) : undefined);
    if (calConfirmar(formData, vista)) return { previsualitzacio: vista };

    const { data: reserva, error: errP } = await supabase.rpc("prepara_baixa_flota", {
      p_vehicle: id,
      p_data: dataBaixa,
      p_extorn: extornEsperat(vehicle.prima_total === null ? null : Number(vehicle.prima_total), dataBaixa),
    });
    if (errP) {
      console.error("Error preparant la baixa", errP);
      return { error: errP.message?.includes("data_passada") ? e.dataBaixa : missatgeErrorVehicles(errP) };
    }
    baixaId = String(reserva);

    // Mana la BD: el trigger marca `programada` amb avui_madrid(). Es llegeix després d'inserir perquè una
    // diferència de dia (mitjanit) no deixi la baixa sense programar i sense enviar.
    if (await baixaProgramada(supabase, baixaId)) {
      const programada = baixaId;
      baixaId = null;
      const { error: errS } = await supabase.rpc("aprova_sollicituds_baixa", { p_vehicle: id, p_baixa: programada });
      if (errS) console.error("No s'ha pogut aprovar la sol·licitud de baixa", id, errS);
      revalidatePath("/admin/vehicles");
      return { ok: t.vehicles.baixa.okProgramada(dataCurta(dataBaixa)) };
    }

    // Registre a flota_enviaments (base del proper enviament manual de Flota).
    let registre: string;
    try {
      registre = await preparaRegistreAlta(supabase, {
        base: base.id,
        baixaId,
        vehicles,
        matricula: vehicle.matricula,
        nomFitxer: adjunts[0].nom,
        proves: !!config.proves,
        destinataris: [...dest.to, ...dest.cc].join(", "),
      });
    } catch (err) {
      console.error("Error reservant l'enviament de flota", baixaId, err);
      await revertir(supabase, "descarta_baixa_flota", { p_baixa: baixaId });
      baixaId = null;
      return { error: missatgeRegistreFlota(err as { message?: string }) };
    }

    try {
      await enviaCorreu(correu, adjunts, dest);
    } catch (err) {
      console.error("Error enviant l'alta a Flota AXA", baixaId, err);
      if (err instanceof ErrorCorreu && err.incert) {
        // No se sap: la baixa i l'enviament de flota queden pendents de resoldre a mà.
        revalidatePath("/admin/vehicles");
        return { error: t.vehicles.baixa.altaIncerta };
      }
      await descartaRegistreAlta(supabase, registre);
      await revertir(supabase, "descarta_baixa_flota", { p_baixa: baixaId });
      return { error: e.correuAlta };
    }
    const registrat = await confirmaRegistreAlta(supabase, registre);

    // A partir d'aquí el correu ha sortit: mai es descarta la reserva.
    const enviada = baixaId;
    baixaId = null;
    // Si el responsable n'havia demanat la baixa, la sol·licitud queda aprovada (no fa fallar la baixa).
    const { error: errS } = await supabase.rpc("aprova_sollicituds_baixa", { p_vehicle: id, p_baixa: enviada });
    if (errS) console.error("No s'ha pogut aprovar la sol·licitud de baixa", id, errS);
    const { error: errM } = await supabase.rpc("marca_alta_flota", { p_baixa: enviada });
    // estat_baixa: la baixa ja ha avançat (p. ex. ja s'ha enviat a la corredoria): l'alta ha sortit, és un èxit.
    if (errM && !errM.message?.includes("estat_baixa")) {
      console.error("Alta a Flota AXA enviada però no desada", enviada, errM);
      revalidatePath("/admin/vehicles");
      return { error: t.vehicles.baixa.altaSenseDesar };
    }
    if (!registrat) {
      revalidatePath("/admin/vehicles");
      return { ok: t.vehicles.baixa.okAlta, error: t.vehicles.baixa.registreFlotaNoDesat };
    }
  } catch (err) {
    // Errors abans d'enviar el correu: és segur desfer la reserva.
    console.error("Error a la baixa", err);
    if (baixaId) await revertir(supabase, "descarta_baixa_flota", { p_baixa: baixaId });
    return { error: err instanceof ErrorCorreu ? e.correuAlta : e.generic };
  }

  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.okAlta };
}

/** Reenvia l'alta a Flota AXA d'una baixa 'esperant_flota' que no la té marcada (avís fallit o enviament incert). */
export async function enviaAltaFlota(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const baixaId = String(formData.get("baixa") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(baixaId)) return { error: e.noTrobat };

  const supabase = await createClient();
  try {
    const { data: b, error: errB } = await supabase
      .from("baixes")
      .select("data_baixa, estat, programada, vehicles_assegurats!inner(matricula, marca_model)")
      .eq("id", baixaId)
      .single<{
        data_baixa: string;
        estat: string;
        programada: boolean;
        vehicles_assegurats: { matricula: string; marca_model: string | null };
      }>();
    if (errB) throw errB;
    if (b.estat !== "esperant_flota") return { error: e.estatBaixa };
    // Una baixa programada no es pot enviar abans d'hora: l'enviarà la revisió diària aquell dia.
    if (b.programada && decideixEnviament(b.data_baixa, avuiMadrid()) === "programa") {
      return { error: t.vehicles.baixa.programadaNoAbans(dataCurta(b.data_baixa)) };
    }

    const config = configCorreu();
    const dest = destinatarisProassa(config);
    if (!dest) return { error: e.senseProassa };
    // Ja va sortir (registre 'enviat'): no es torna a enviar, només es marca la baixa.
    const previ = await registreDeLaBaixa(supabase, baixaId);
    if (previ === "enviant") return { error: t.vehicles.baixa.flotaPendent };
    if (previ === "enviat") {
      const { error: errM } = await supabase.rpc("marca_alta_flota", { p_baixa: baixaId });
      if (errM) {
        console.error("No s'ha pogut marcar l'alta ja enviada", baixaId, errM);
        return { error: e.generic };
      }
      revalidatePath("/admin/vehicles");
      return { ok: t.vehicles.baixa.jaEnviadaMarcada };
    }
    const base = await llegeixBaseFlota(supabase);
    if (!base) return { error: t.vehicles.baixa.senseBaseFlota };
    const { correu, adjunts, vehicles } = altaFlotaAxa({
      matricula: b.vehicles_assegurats.matricula,
      marcaModel: b.vehicles_assegurats.marca_model,
      data: dataEnviament(b.data_baixa, avuiMadrid()),
      signatura: config.signatura,
      flota: base.vehicles,
    });
    if (faltaExcelAltaFlota(b.vehicles_assegurats.matricula, adjunts)) return { error: t.vehicles.baixa.senseExcel };
    const vista = previsualitza(config, correu, dest, adjunts.map((a) => a.nom));
    if (calConfirmar(formData, vista)) return { previsualitzacio: vista, base: base.id };

    let registre: string;
    try {
      registre = await preparaRegistreAlta(supabase, {
        // La llista que l'usuari ha vist: si ha canviat entretant, la RPC respon 'base_canviada'.
        base: String(formData.get("base") ?? "") || base.id,
        baixaId,
        vehicles,
        matricula: b.vehicles_assegurats.matricula,
        nomFitxer: adjunts[0].nom,
        proves: !!config.proves,
        destinataris: [...dest.to, ...dest.cc].join(", "),
      });
    } catch (err) {
      console.error("Error reservant l'enviament de flota", baixaId, err);
      return { error: missatgeRegistreFlota(err as { message?: string }) };
    }
    try {
      await enviaCorreu(correu, adjunts, dest);
    } catch (err) {
      console.error("Error reenviant l'alta a Flota AXA", baixaId, err);
      if (err instanceof ErrorCorreu && err.incert) return { error: t.vehicles.baixa.altaIncerta };
      await descartaRegistreAlta(supabase, registre);
      return { error: e.correuAlta };
    }
    if (!(await confirmaRegistreAlta(supabase, registre))) {
      revalidatePath("/admin/vehicles");
      return { ok: t.vehicles.baixa.okAlta, error: t.vehicles.baixa.registreFlotaNoDesat };
    }
    const { error: errM } = await supabase.rpc("marca_alta_flota", { p_baixa: baixaId });
    if (errM) {
      console.error("Alta a Flota AXA enviada però no desada", baixaId, errM);
      revalidatePath("/admin/vehicles");
      return { error: t.vehicles.baixa.altaSenseDesar };
    }
  } catch (err) {
    console.error("Error reenviant l'alta a Flota AXA", err);
    return { error: err instanceof ErrorCorreu ? e.correuAlta : e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.okAlta };
}

/** Anul·la una baixa enviada (abans del dia de la baixa) i ho comunica a la Corredoria. */
export async function anulaBaixa(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };

  const parsed = anullacioSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { error: e.noTrobat };
  const supabase = await createClient();
  let baixaId: string | null = null;

  try {
    const config = configCorreu();
    // Previsualització abans de reservar res: la baixa enviada del vehicle.
    const { data: actual, error: errL } = await supabase
      .from("baixes")
      .select("data_baixa, vehicles_assegurats!inner(matricula)")
      .eq("vehicle_id", parsed.data.id)
      .eq("estat", "enviada")
      .maybeSingle<{ data_baixa: string; vehicles_assegurats: { matricula: string } }>();
    if (errL) throw errL;
    if (actual) {
      const vista = previsualitza(
        config,
        correuAnullacio({ matricula: actual.vehicles_assegurats.matricula, dataBaixa: actual.data_baixa, signatura: config.signatura }),
        destinataris(config),
      );
      if (calConfirmar(formData, vista)) return { previsualitzacio: vista };
    }
    const { data: reserva, error: errI } = await supabase.rpc("comenca_anullacio", { p_vehicle: parsed.data.id });
    if (errI) {
      console.error("Error començant l'anul·lació", errI);
      return { error: missatgeErrorVehicles(errI) };
    }
    baixaId = String(reserva);

    const { data: baixa, error: errB } = await supabase
      .from("baixes")
      .select("data_baixa, vehicles_assegurats(matricula)")
      .eq("id", baixaId)
      .single<{ data_baixa: string; vehicles_assegurats: { matricula: string } }>();
    if (errB) throw errB;

    const correu = correuAnullacio({
      matricula: baixa.vehicles_assegurats.matricula,
      dataBaixa: baixa.data_baixa,
      signatura: config.signatura,
    });
    // Si el correu no és el que s'ha vist (o no s'ha vist), es desfà la reserva i es torna a mostrar.
    const vista = previsualitza(config, correu, destinataris(config));
    if (calConfirmar(formData, vista)) {
      await revertir(supabase, "reverteix_anullacio", { p_baixa: baixaId });
      baixaId = null;
      return { previsualitzacio: vista };
    }

    try {
      await enviaCorreu(correu);
    } catch (err) {
      console.error("Error enviant el correu d'anul·lació", baixaId, err);
      if (err instanceof ErrorCorreu && err.incert) {
        revalidatePath("/admin/vehicles");
        return { error: e.correuIncert };
      }
      await revertir(supabase, "reverteix_anullacio", { p_baixa: baixaId });
      return { error: e.correuAnula };
    }

    const enviada = baixaId;
    baixaId = null;
    try {
      const { error: errA } = await supabase.rpc("anula_baixa", { p_baixa: enviada });
      if (errA) throw errA;
    } catch (err) {
      console.error("Correu d'anul·lació enviat però no desat", enviada, err);
      revalidatePath("/admin/vehicles");
      return { error: e.correuEnviatSenseDesar };
    }
  } catch (err) {
    console.error("Error anul·lant la baixa", err);
    if (baixaId) await revertir(supabase, "reverteix_anullacio", { p_baixa: baixaId });
    return { error: err instanceof ErrorCorreu ? e.correuAnula : e.generic };
  }

  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.okAnula };
}

/** Resol a mà un enviament incert: Administració ha mirat a Elements enviats. */
export async function resolEnviament(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };

  const parsed = resolucioSchema.safeParse({
    id: formData.get("id"),
    tipus: formData.get("tipus"),
    resultat: formData.get("resultat"),
  });
  if (!parsed.success) return { error: e.dades };
  const { id, tipus, resultat } = parsed.data;

  let crida: { fn: string; args: Record<string, unknown> } | null = null;
  try {
    const supabase = await createClient();
    if (tipus === "baixa" && resultat === "no_enviat") {
      // Una baixa que venia d'una relació (flux Flota AXA) torna a esperar; la resta, com abans, es descarta.
      const { data: b, error: errB } = await supabase
        .from("baixes")
        .select("justificant_tipus")
        .eq("id", id)
        .maybeSingle<{ justificant_tipus: string }>();
      if (errB) throw errB;
      crida =
        b?.justificant_tipus === "relacio"
          ? { fn: "torna_esperant_flota", args: { p_baixa: id } }
          : { fn: "descarta_baixa", args: { p_baixa: id } };
    } else {
      crida =
        tipus === "baixa"
          ? { fn: "confirma_baixa", args: { p_baixa: id, p_justificant: null } }
          : resultat === "enviat"
            ? { fn: "anula_baixa", args: { p_baixa: id } }
            : { fn: "reverteix_anullacio", args: { p_baixa: id } };
    }
    const { error } = await supabase.rpc(crida.fn, crida.args);
    if (error) {
      console.error(`Error a ${crida.fn}`, error);
      return { error: missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error(`Error a ${crida?.fn ?? "resolEnviament"}`, err);
    return { error: e.generic };
  }

  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.desat };
}

/** Enviat a la corredoria → Assegurat, amb el PDF de la pòlissa (fins que hi hagi lectura de bústia, FR-10). */
export async function marcaAssegurat(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: e.noTrobat };
  // La pòlissa és opcional: Masnou de vegades confirma l'alta i envia el PDF dies després.
  const pdf = await pdfDelFormulari(formData.get("polissa"));
  if (typeof pdf === "string") return { error: pdf };

  // Camí únic: una segona pujada (dues pestanyes) no pot trepitjar ni esborrar la pòlissa ja desada.
  const path = pdf ? `polisses/${id}-${crypto.randomUUID()}.pdf` : null;
  try {
    if (pdf && path) await pujaPdf(path, pdf);
    const supabase = await createClient();
    const { error } = await supabase.rpc("marca_assegurat", { p_id: id, p_polissa: path });
    if (error) {
      console.error("Error marcant assegurat", error);
      if (path) await esborraPdf(path);
      return { error: error.message?.includes("estat_alta") ? t.vehicles.assegurat.error : missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error("Error marcant assegurat", err);
    return { error: e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: pdf ? t.vehicles.assegurat.ok : t.vehicles.assegurat.okSensePolissa };
}

/**
 * Botó manual "Envia la baixa a la corredoria" d'una baixa 'esperant_flota' quan la relació vigent ja conté
 * la matrícula (p. ex. la relació es va pujar abans de demanar la baixa). Amb previsualització.
 */
export async function enviaBaixaPendent(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const baixaId = String(formData.get("baixa") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(baixaId)) return { error: e.noTrobat };

  const supabase = await createClient();
  try {
    const [{ data: b, error: errB }, { data: relacio, error: errR }] = await Promise.all([
      supabase
        .from("baixes")
        .select("id, data_baixa, estat, alta_flota_at, vehicles_assegurats!inner(matricula)")
        .eq("id", baixaId)
        .single<{ id: string; data_baixa: string; estat: string; alta_flota_at: string | null; vehicles_assegurats: { matricula: string } }>(),
      supabase
        .from("relacio_flota_vigent")
        .select("fitxer, nom_fitxer, data_relacio, matricules")
        .maybeSingle<{ fitxer: string; nom_fitxer: string; data_relacio: string; matricules: string[] }>(),
    ]);
    if (errB) throw errB;
    if (errR) throw errR;
    if (b.estat !== "esperant_flota") return { error: t.vehicles.baixa.jaEnCurs };
    const baixa = { id: b.id, data_baixa: b.data_baixa, alta_flota_at: b.alta_flota_at, matricula: b.vehicles_assegurats.matricula };
    // Mateixa regla que l'enviament automàtic: alta enviada i relació del dia de l'alta o posterior.
    if (!relacio || baixesALaRelacio([baixa], relacio.matricules).length === 0 || !relacioVal(baixa, relacio.data_relacio)) {
      return { error: t.vehicles.baixa.senseRelacio };
    }

    const config = configCorreu();
    const vista = previsualitza(
      config,
      correuBaixa({ matricula: baixa.matricula, dataBaixa: dataEnviament(baixa.data_baixa, avuiMadrid()), signatura: config.signatura }),
      destinataris(config),
      [relacio.nom_fitxer],
    );
    if (calConfirmar(formData, vista)) return { previsualitzacio: vista };

    const adjunt = { nom: relacio.nom_fitxer, contingut: await descarregaPdf(relacio.fitxer), tipus: mimeRelacio(relacio.fitxer) };
    const r = await enviaBaixaAmbRelacio(supabase, baixa, relacio, adjunt, config.signatura);
    revalidatePath("/admin/vehicles");
    if (r.resultat === "fallida") return { error: e.correu };
    if (r.resultat === "incerta") return { error: e.correuIncert };
    if (r.resultat === "en_curs") return { error: t.vehicles.baixa.jaEnCurs };
  } catch (err) {
    console.error("Error enviant la baixa a la corredoria", err);
    return { error: err instanceof ErrorCorreu ? e.correu : e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.ok };
}

/** Anul·la una baixa que espera Flota AXA (encara no s'ha enviat res a la corredoria). */
export async function cancelaBaixaPendent(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const baixaId = String(formData.get("baixa") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(baixaId)) return { error: e.noTrobat };
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("cancela_baixa_pendent", { p_baixa: baixaId });
    if (error) {
      console.error("Error anul·lant la baixa pendent", error);
      return { error: missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error("Error anul·lant la baixa pendent", err);
    return { error: e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.okCancelaPendent };
}

export type ResultatPolissaLot = { error: string } | { ok: true; matricula: string };

/**
 * Pujada massiva de pòlisses: un fitxer per crida (límit de mida de les Server Actions).
 * El vehicle arriba triat per la vista prèvia (matrícula del nom); si no, es busca al text del PDF.
 */
export async function desaPolissaLot(formData: FormData): Promise<ResultatPolissaLot> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const pdf = await pdfDelFormulari(formData.get("fitxer"));
  if (pdf === null) return { error: e.senseFitxer };
  if (typeof pdf === "string") return { error: pdf };
  const triat = String(formData.get("vehicle") ?? "");
  if (triat && !/^[0-9a-f-]{36}$/i.test(triat)) return { error: e.noTrobat };

  const supabase = await createClient();
  try {
    const { data: vehicles, error: errV } = await supabase
      .from("vehicles_assegurats")
      .select("id, matricula")
      .not("estat", "in", "(rebutjat,tancat)")
      .returns<{ id: string; matricula: string }[]>();
    if (errV) throw errV;

    let vehicle = triat ? vehicles.find((v) => v.id === triat) : undefined;
    if (triat && !vehicle) return { error: e.noTrobat };
    if (!vehicle) {
      let text: string;
      try {
        text = await extreuTextPdf(pdf);
      } catch {
        return { error: t.vehicles.polisses.noIdentificat };
      }
      const trobades = matriculesDelText(text, vehicles.map((v) => v.matricula));
      if (trobades.length !== 1) return { error: t.vehicles.polisses.noIdentificat };
      vehicle = vehicles.find((v) => v.matricula === trobades[0])!;
      // Un altre fitxer del mateix lot ja és per a aquest vehicle: no se substitueix en silenci.
      const exclosos = String(formData.get("exclou") ?? "").split(",");
      if (exclosos.includes(vehicle.id)) return { error: t.vehicles.polisses.duplicat(vehicle.matricula) };
    }

    const path = `polisses/${vehicle.id}-${crypto.randomUUID()}.pdf`;
    await pujaPdf(path, pdf);
    const { error: errP } = await supabase.rpc("desa_polissa", { p_vehicle: vehicle.id, p_path: path });
    if (errP) {
      await esborraPdf(path);
      throw errP;
    }
    return { ok: true, matricula: vehicle.matricula };
  } catch (err) {
    console.error("Error desant la pòlissa", err);
    return { error: e.generic };
  }
}

/** Refresca la pantalla un cop acabada la pujada massiva. */
export async function acabaPujadaPolisses(): Promise<void> {
  if (!esAdmin(await obtenirUsuariActual())) return;
  revalidatePath("/admin/vehicles");
}
