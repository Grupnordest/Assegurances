import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { esborraPdf, pujaPdf } from "../documents";
import { MIME, type TipusDocument } from "../pdf";
import { llegeixRelacioExcel, llegeixRelacioPdf } from "./llegeix-relacio";

/**
 * Nucli comú del registre d'una Relació de Flota VO: llegeix, puja i registra (sense duplicar per hash).
 * El fa servir la pujada a mà (`carregaRelacio`, client amb sessió d'admin) i la recollida de la bústia
 * (`recullRelacionsDeBustia`, client amb la clau de servei).
 */

export type OrigenRelacio =
  | { tipus: "manual" }
  | { tipus: "bustia"; missatgeId: string; remitent: string };

export type ResultatRegistre =
  | { ok: true; id: string; nova: boolean; data: string; matricules: string[] }
  | { ok: false; error: "sense-data" | "sense-matricules" | "illegible" | "document" | "registre"; detall?: unknown };

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function registraRelacioDesDeBytes(
  supabase: SupabaseClient,
  args: { bytes: Uint8Array; tipus: TipusDocument; nom: string; origen: OrigenRelacio },
): Promise<ResultatRegistre> {
  const { bytes, tipus, nom, origen } = args;
  const lectura = tipus === "pdf" ? await llegeixRelacioPdf(bytes) : llegeixRelacioExcel(bytes, nom);
  if (!lectura.ok) return { ok: false, error: lectura.error };

  const hash = sha256(bytes);
  const path = `relacions/${crypto.randomUUID()}.${tipus}`;
  try {
    await pujaPdf(path, bytes, MIME[tipus]);
  } catch (err) {
    return { ok: false, error: "document", detall: err };
  }

  try {
    const { data, error } =
      origen.tipus === "manual"
        ? await supabase.rpc("registra_relacio", {
            p_data: lectura.data,
            p_fitxer: path,
            p_nom_fitxer: nom,
            p_matricules: lectura.matricules,
            p_sha256: hash,
          })
        : await supabase.rpc("registra_relacio_bustia", {
            p_data: lectura.data,
            p_fitxer: path,
            p_nom_fitxer: nom,
            p_matricules: lectura.matricules,
            p_sha256: hash,
            p_missatge_id: origen.missatgeId,
            p_remitent: origen.remitent,
          });
    if (error) throw error;
    const fila = (Array.isArray(data) ? data[0] : data) as { id: string; nova: boolean } | undefined;
    if (!fila?.id) throw new Error("registra_relacio sense id");
    // Duplicat: el fitxer que acabem de pujar no es fa servir.
    if (!fila.nova) await esborraPdf(path);
    return { ok: true, id: String(fila.id), nova: fila.nova, data: lectura.data, matricules: lectura.matricules };
  } catch (err) {
    await esborraPdf(path);
    return { ok: false, error: "registre", detall: err };
  }
}
