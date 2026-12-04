"use server";

import { revalidatePath } from "next/cache";
import { destinataris } from "@/lib/correu/config";
import { configCorreu, enviaCorreu, ErrorCorreu, type Adjunt } from "@/lib/correu/graph";
import { calConfirmar, previsualitza, type Previsualitzacio } from "@/lib/correu/previsualitzacio";
import { correuAnullacio, correuBaixa, dataCurta } from "@/lib/correu/plantilles";
import { avuiMadrid } from "@/lib/dies-laborables";
import { descarregaPdf, esborraPdf, pujaPdf } from "@/lib/documents";
import { extornEsperat } from "@/lib/extorns/calcula";
import { extreuTextPdf, llegeixRelacioExcel, llegeixRelacioPdf } from "@/lib/flota/llegeix-relacio";
import { matriculesDelText } from "@/lib/polisses/matricula";
import { esPdf, MIME, tipusDocument } from "@/lib/pdf";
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

export type EstatAccio = { error?: string; ok?: string; previsualitzacio?: Previsualitzacio };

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

/** Puja la Relació de Flota VO (PDF d'AXA o Excel de Proassa). La vigent és la de data d'AXA més recent. */
export async function carregaRelacio(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };

  const fitxer = formData.get("fitxer");
  if (!(fitxer instanceof File) || fitxer.size === 0) return { error: e.senseFitxer };
  if (fitxer.size > MIDA_PDF) return { error: e.pdfMida };
  const bytes = new Uint8Array(await fitxer.arrayBuffer());
  const tipus = tipusDocument(bytes);
  if (!tipus) return { error: e.relacioTipus };

  const lectura = tipus === "pdf" ? await llegeixRelacioPdf(bytes) : llegeixRelacioExcel(bytes, fitxer.name);
  if (!lectura.ok) return { error: missatgeErrorRelacio(lectura.error) };

  const path = `relacions/${crypto.randomUUID()}.${tipus}`;
  try {
    await pujaPdf(path, bytes, MIME[tipus]);
  } catch (err) {
    console.error("Error pujant la relació", err);
    return { error: e.document };
  }
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("registra_relacio", {
      p_data: lectura.data,
      p_fitxer: path,
      p_nom_fitxer: fitxer.name,
      p_matricules: lectura.matricules,
    });
    if (error) {
      console.error("Error registrant la relació", error);
      await esborraPdf(path);
      return { error: missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error("Error registrant la relació", err);
    await esborraPdf(path);
    return { error: e.generic };
  }

  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.relacio.ok(dataCurta(lectura.data), lectura.matricules.length) };
}

/**
 * Baixa real (FR-11 + FR-9 + FR-23). Dues fases perquè correu i estat no es desquadrin:
 * prepara (reserva) → envia → confirma. Si és segur que el correu no ha sortit, es descarta;
 * si no se sap (timeout, o el correu ha sortit però no s'ha pogut desar), la reserva es queda
 * "pendent de confirmar" i Administració ho resol a la fila del vehicle.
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
      .select("matricula, estat, prima_total, polissa_path")
      .eq("id", id)
      .maybeSingle<{ matricula: string; estat: string; prima_total: number | null; polissa_path: string | null }>();
    if (errV) throw errV;
    if (!vehicle) return { error: e.noTrobat };
    if (vehicle.estat === "baixa_enviada" || vehicle.estat === "donat_de_baixa") return { error: e.jaBaixa };
    if (vehicle.estat !== "assegurat") return { error: e.estatBaixa };

    // Adjunt: la pòlissa AXA del vehicle. Si se'n puja una al formulari, es desa al vehicle (substitueix l'anterior).
    const pdfNou = await pdfDelFormulari(formData.get("polissa"));
    if (typeof pdfNou === "string") return { error: pdfNou };
    if (pdfNou === null && !vehicle.polissa_path) return { error: e.polissa };

    const config = configCorreu();
    const correu = correuBaixa({ matricula: vehicle.matricula, dataBaixa, signatura: config.signatura });
    const nomAdjunt = `POL. ${vehicle.matricula}.pdf`;
    // Res no es desa ni s'envia fins que l'usuari ha vist aquest correu exacte.
    const vista = previsualitza(config, correu, destinataris(config), [nomAdjunt]);
    if (calConfirmar(formData, vista)) return { previsualitzacio: vista };

    let polissaPath = vehicle.polissa_path!;
    let contingut: Uint8Array;
    if (pdfNou) {
      polissaPath = `polisses/${id}.pdf`;
      await pujaPdf(polissaPath, pdfNou);
      const { error: errPol } = await supabase.rpc("desa_polissa", { p_vehicle: id, p_path: polissaPath });
      if (errPol) throw errPol;
      contingut = pdfNou;
    } else {
      contingut = await descarregaPdf(polissaPath);
    }
    const adjunt: Adjunt = { nom: nomAdjunt, contingut, tipus: "application/pdf" };

    const { data: reserva, error: errP } = await supabase.rpc("prepara_baixa", {
      p_vehicle: id,
      p_data: dataBaixa,
      p_tipus: "polissa",
      p_extorn: extornEsperat(vehicle.prima_total === null ? null : Number(vehicle.prima_total), dataBaixa),
    });
    if (errP) {
      console.error("Error preparant la baixa", errP);
      return { error: errP.message?.includes("data_passada") ? e.dataBaixa : missatgeErrorVehicles(errP) };
    }
    baixaId = String(reserva);

    // El document adjunt queda lligat a la baixa abans d'enviar: si l'enviament queda incert, "Sí, ha sortit" el conserva.
    const justificantPath = polissaPath;
    const { error: errJ } = await supabase.rpc("desa_justificant", { p_baixa: baixaId, p_justificant: justificantPath });
    if (errJ) throw errJ;

    try {
      await enviaCorreu(correu, [adjunt]);
    } catch (err) {
      console.error("Error enviant el correu de baixa", baixaId, err);
      if (err instanceof ErrorCorreu && err.incert) {
        revalidatePath("/admin/vehicles");
        return { error: e.correuIncert };
      }
      await revertir(supabase, "descarta_baixa", { p_baixa: baixaId });
      return { error: e.correu };
    }

    // A partir d'aquí el correu ha sortit: mai es descarta la reserva.
    baixaId = null;
    try {
      const { error: errC } = await supabase.rpc("confirma_baixa", {
        p_baixa: String(reserva),
        p_justificant: justificantPath,
      });
      if (errC) throw errC;
    } catch (err) {
      console.error("Correu de baixa enviat però no confirmat", reserva, err);
      revalidatePath("/admin/vehicles");
      return { error: e.correuEnviatSenseDesar };
    }
  } catch (err) {
    // Errors abans d'enviar el correu: és segur desfer la reserva.
    console.error("Error a la baixa", err);
    if (baixaId) await revertir(supabase, "descarta_baixa", { p_baixa: baixaId });
    return { error: err instanceof ErrorCorreu ? e.correu : e.generic };
  }

  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.ok };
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

  const crida =
    tipus === "baixa"
      ? resultat === "enviat"
        ? { fn: "confirma_baixa", args: { p_baixa: id, p_justificant: null } }
        : { fn: "descarta_baixa", args: { p_baixa: id } }
      : resultat === "enviat"
        ? { fn: "anula_baixa", args: { p_baixa: id } }
        : { fn: "reverteix_anullacio", args: { p_baixa: id } };

  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc(crida.fn, crida.args);
    if (error) {
      console.error(`Error a ${crida.fn}`, error);
      return { error: missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error(`Error a ${crida.fn}`, err);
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
  const pdf = await pdfDelFormulari(formData.get("polissa"));
  if (pdf === null) return { error: e.polissa };
  if (typeof pdf === "string") return { error: pdf };

  // Camí únic: una segona pujada (dues pestanyes) no pot trepitjar ni esborrar la pòlissa ja desada.
  const path = `polisses/${id}-${crypto.randomUUID()}.pdf`;
  try {
    await pujaPdf(path, pdf);
    const supabase = await createClient();
    const { error } = await supabase.rpc("marca_assegurat", { p_id: id, p_polissa: path });
    if (error) {
      console.error("Error marcant assegurat", error);
      await esborraPdf(path);
      return { error: error.message?.includes("estat_alta") ? t.vehicles.assegurat.error : missatgeErrorVehicles(error) };
    }
  } catch (err) {
    console.error("Error marcant assegurat", err);
    return { error: e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.assegurat.ok };
}

/** Previsualització del correu d'una baixa pendent: la BD porta una data ja passada a avui. */
function vistaBaixaPendent(config: ReturnType<typeof configCorreu>, matricula: string, dataBaixa: string): Previsualitzacio {
  const avui = avuiMadrid();
  const data = dataBaixa < avui ? avui : dataBaixa;
  return previsualitza(config, correuBaixa({ matricula, dataBaixa: data, signatura: config.signatura }), destinataris(config), [
    `POL. ${matricula}.pdf`,
  ]);
}

/**
 * Envia una baixa `pendent_polissa` amb la pòlissa ja desada al vehicle (dues fases):
 * activa → correu → confirma. Retorna {} si s'ha enviat i confirmat.
 */
async function enviaBaixaAmbPolissa(
  supabase: Supabase,
  b: { baixaId: string; matricula: string; dataBaixa: string; path: string; pdf: Uint8Array; signatura: string },
): Promise<EstatAccio> {
  // Si la data demanada ja ha passat, la BD la porta a avui.
  const { data: dataFinal, error: errA } = await supabase.rpc("activa_baixa_pendent", { p_baixa: b.baixaId, p_polissa: b.path });
  if (errA) {
    console.error("Error activant la baixa pendent", errA);
    return { error: missatgeErrorVehicles(errA) };
  }
  const dataBaixa = String(dataFinal ?? b.dataBaixa);

  try {
    await enviaCorreu(correuBaixa({ matricula: b.matricula, dataBaixa, signatura: b.signatura }), [
      { nom: `POL. ${b.matricula}.pdf`, contingut: b.pdf, tipus: "application/pdf" },
    ]);
  } catch (err) {
    console.error("Error enviant la baixa pendent", b.baixaId, err);
    if (err instanceof ErrorCorreu && err.incert) {
      revalidatePath("/admin/vehicles");
      return { error: e.correuIncert };
    }
    await revertir(supabase, "descarta_baixa", { p_baixa: b.baixaId });
    revalidatePath("/admin/vehicles");
    return { error: e.correu };
  }
  try {
    const { error: errC } = await supabase.rpc("confirma_baixa", { p_baixa: b.baixaId, p_justificant: b.path });
    if (errC) throw errC;
  } catch (err) {
    console.error("Baixa pendent enviada però no confirmada", b.baixaId, err);
    revalidatePath("/admin/vehicles");
    return { error: e.correuEnviatSenseDesar };
  }
  return {};
}

/** Baixa demanada des d'un Avís sense pòlissa: Administració la puja i la baixa s'envia (dues fases). */
export async function enviaBaixaPendent(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: e.permis };
  const baixaId = String(formData.get("baixa") ?? "");
  const vehicleId = String(formData.get("vehicle") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(baixaId) || !/^[0-9a-f-]{36}$/i.test(vehicleId)) return { error: e.noTrobat };
  const pdf = await pdfDelFormulari(formData.get("polissa"));
  if (pdf === null) return { error: e.polissa };
  if (typeof pdf === "string") return { error: pdf };

  const supabase = await createClient();
  const path = `polisses/${vehicleId}-${crypto.randomUUID()}.pdf`;
  let baixa: { data_baixa: string; matricula: string };
  try {
    const { data, error: errB } = await supabase
      .from("baixes")
      .select("data_baixa, estat, vehicles_assegurats!inner(id, matricula)")
      .eq("id", baixaId)
      .single<{ data_baixa: string; estat: string; vehicles_assegurats: { id: string; matricula: string } }>();
    if (errB) throw errB;
    if (data.estat !== "pendent_polissa" || data.vehicles_assegurats.id !== vehicleId) return { error: e.estatBaixa };
    baixa = { data_baixa: data.data_baixa, matricula: data.vehicles_assegurats.matricula };

    const config = configCorreu();
    const vista = vistaBaixaPendent(config, baixa.matricula, baixa.data_baixa);
    if (calConfirmar(formData, vista)) return { previsualitzacio: vista };
    await pujaPdf(path, pdf);
    const { error: errP } = await supabase.rpc("desa_polissa", { p_vehicle: vehicleId, p_path: path });
    if (errP) throw errP;
    const r = await enviaBaixaAmbPolissa(supabase, {
      baixaId,
      matricula: baixa.matricula,
      dataBaixa: baixa.data_baixa,
      path,
      pdf,
      signatura: config.signatura,
    });
    if (r.error) return r;
  } catch (err) {
    console.error("Error a la baixa pendent", err);
    return { error: err instanceof ErrorCorreu ? e.correu : e.generic };
  }
  revalidatePath("/admin/vehicles");
  return { ok: t.vehicles.baixa.ok };
}

/** Anul·la una baixa pendent de pòlissa (encara no s'ha enviat res a la corredoria). */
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

export type ResultatPolissaLot =
  | { error: string }
  | { ok: true; matricula: string; baixaEnviada: boolean }
  /** El vehicle té una baixa pendent: cal confirmar el correu i tornar a cridar amb `empremta`. */
  | { previsualitzacio: Previsualitzacio; matricula: string };

/**
 * Pujada massiva de pòlisses: un fitxer per crida (límit de mida de les Server Actions).
 * El vehicle arriba triat per la vista prèvia (matrícula del nom); si no, es busca al text del PDF.
 * Si el vehicle té una baixa pendent de pòlissa, s'envia a la corredoria.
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

    const { data: pendent, error: errB } = await supabase
      .from("baixes")
      .select("id, data_baixa")
      .eq("vehicle_id", vehicle.id)
      .eq("estat", "pendent_polissa")
      .maybeSingle<{ id: string; data_baixa: string }>();
    if (errB) throw errB;
    // Si cal enviar la baixa, que falli abans de pujar res si el correu no està configurat.
    const config = pendent ? configCorreu() : null;
    if (pendent && config) {
      const vista = vistaBaixaPendent(config, vehicle.matricula, pendent.data_baixa);
      if (calConfirmar(formData, vista)) return { previsualitzacio: vista, matricula: vehicle.matricula };
    }

    const path = `polisses/${vehicle.id}-${crypto.randomUUID()}.pdf`;
    await pujaPdf(path, pdf);
    const { error: errP } = await supabase.rpc("desa_polissa", { p_vehicle: vehicle.id, p_path: path });
    if (errP) {
      await esborraPdf(path);
      throw errP;
    }

    if (pendent && config) {
      const r = await enviaBaixaAmbPolissa(supabase, {
        baixaId: pendent.id,
        matricula: vehicle.matricula,
        dataBaixa: pendent.data_baixa,
        path,
        pdf,
        signatura: config.signatura,
      });
      if (r.error) return { error: `${vehicle.matricula}: ${r.error}` };
    }
    return { ok: true, matricula: vehicle.matricula, baixaEnviada: !!pendent };
  } catch (err) {
    console.error("Error desant la pòlissa", err);
    return { error: err instanceof ErrorCorreu ? e.correu : e.generic };
  }
}

/** Refresca la pantalla un cop acabada la pujada massiva. */
export async function acabaPujadaPolisses(): Promise<void> {
  if (!esAdmin(await obtenirUsuariActual())) return;
  revalidatePath("/admin/vehicles");
}
