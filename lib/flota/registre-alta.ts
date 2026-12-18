import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { destinatarisProassa } from "../correu/config";
import { configCorreu, enviaCorreu, ErrorCorreu } from "../correu/graph";
import { altaFlotaAxa, faltaExcelAltaFlota } from "./alta-flota-axa";
import type { VehicleFlota } from "./comunicacio";

/**
 * Registre a flota_enviaments de l'alta a Flota AXA d'una baixa de tot risc (migració 0042): l'Excel porta
 * l'última llista enviada més el vehicle, i queda com a base del proper enviament manual des de la pantalla Flota.
 */

export type BaseFlota = { id: string; vehicles: VehicleFlota[] };

/** Error sense base: encara no s'ha enviat mai cap llista a Proassa. L'alta no surt (no sabem què té Proassa). */
export class SenseBaseFlota extends Error {
  constructor() {
    super("Encara no s'ha enviat cap llista de Flota a Proassa");
  }
}

/** Últim enviament vàlid (enviat i no de proves). null si no n'hi ha cap. */
export async function llegeixBaseFlota(supabase: SupabaseClient): Promise<BaseFlota | null> {
  const { data, error } = await supabase
    .from("flota_enviaments")
    .select("id, vehicles")
    .eq("estat", "enviat")
    .eq("proves", false)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<BaseFlota>();
  if (error) throw error;
  return data ?? null;
}

/** Estat del registre de l'alta d'aquesta baixa: 'enviat' (ja ha sortit), 'enviant' (incert, es resol a Flota) o null. */
export async function registreDeLaBaixa(supabase: SupabaseClient, baixaId: string): Promise<"enviat" | "enviant" | null> {
  const { data, error } = await supabase
    .from("flota_enviaments")
    .select("estat")
    .eq("baixa_id", baixaId)
    .in("estat", ["enviat", "enviant"])
    .returns<{ estat: "enviat" | "enviant" }[]>();
  if (error) throw error;
  if (data.some((r) => r.estat === "enviat")) return "enviat";
  return data.length ? "enviant" : null;
}

/** Fase 1: reserva l'enviament ('enviant'). Llança si la base ha canviat o n'hi ha un altre pendent. */
export async function preparaRegistreAlta(
  supabase: SupabaseClient,
  p: { base: string; baixaId: string; vehicles: VehicleFlota[]; matricula: string; nomFitxer: string; proves: boolean; destinataris: string },
): Promise<string> {
  const { data, error } = await supabase.rpc("prepara_alta_flota_registre", {
    p_base: p.base,
    p_baixa: p.baixaId,
    p_vehicles: p.vehicles,
    p_matricula: p.matricula,
    p_nom_fitxer: p.nomFitxer,
    p_proves: p.proves,
    p_destinataris: p.destinataris,
  });
  if (error) throw error;
  return String(data);
}

/** El correu ha sortit. No llança: si falla, l'enviament queda 'enviant' i es resol a la pantalla Flota. */
export async function confirmaRegistreAlta(supabase: SupabaseClient, id: string): Promise<boolean> {
  const { error } = await supabase.rpc("confirma_enviament_flota", { p_id: id });
  if (error) console.error("Alta a Flota AXA enviada però no registrada a flota_enviaments", id, error);
  return !error;
}

/** Segur que el correu no ha sortit. No llança. */
export async function descartaRegistreAlta(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.rpc("descarta_enviament_flota", { p_id: id });
  if (error) console.error("No s'ha pogut descartar l'enviament de flota", id, error);
}

/**
 * Envia l'alta a Flota AXA (Proassa) sense previsualització (avís i cron), amb l'Excel de l'última llista enviada
 * més el vehicle, i la registra a flota_enviaments. Llança si no surt: si l'error és incert (ErrorCorreu.incert),
 * l'enviament de flota queda 'enviant' per resoldre'l a mà; si és segur que no ha sortit, es descarta.
 * No marca la baixa (marca_alta_flota): ho fa qui crida.
 */
export async function enviaAltaFlotaAmbRegistre(
  supabase: SupabaseClient,
  p: { baixaId: string; matricula: string; marcaModel: string | null; data: string },
): Promise<{ registrat: boolean }> {
  // Ja ha sortit (registre 'enviat'): no es torna a enviar. La confirmació ja ha marcat la baixa (0044).
  const previ = await registreDeLaBaixa(supabase, p.baixaId);
  if (previ === "enviat") return { registrat: true };
  if (previ === "enviant") throw new Error("Hi ha un enviament de Flota pendent de confirmar per a aquesta baixa");
  const config = configCorreu();
  const dest = destinatarisProassa(config);
  if (!dest) throw new Error("Falta CORREU_PROASSA");
  const base = await llegeixBaseFlota(supabase);
  if (!base) throw new SenseBaseFlota();
  const { correu, adjunts, vehicles } = altaFlotaAxa({ ...p, signatura: config.signatura, flota: base.vehicles });
  // Sempre amb l'Excel: sense, Proassa no pot donar l'alta i el correu no surt.
  if (faltaExcelAltaFlota(p.matricula, adjunts)) throw new Error("Falta l'Excel de l'alta a Flota AXA");
  const registre = await preparaRegistreAlta(supabase, {
    base: base.id,
    baixaId: p.baixaId,
    vehicles,
    matricula: p.matricula,
    nomFitxer: adjunts[0].nom,
    proves: !!config.proves,
    destinataris: [...dest.to, ...dest.cc].join(", "),
  });
  try {
    await enviaCorreu(correu, adjunts, dest);
  } catch (err) {
    if (!(err instanceof ErrorCorreu && err.incert)) await descartaRegistreAlta(supabase, registre);
    throw err;
  }
  // Si no es pot desar, qui crida ho tracta com a incert (el correu ha sortit però no consta).
  return { registrat: await confirmaRegistreAlta(supabase, registre) };
}
