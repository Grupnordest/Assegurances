import { z } from "zod";
import { esDataReal } from "@/app/(app)/admin/vehicles/regles";
import { t } from "@/lib/textos";

const e = t.elsMeusVehicles.errors;

export type EstatSollicitud = "pendent" | "aprovada" | "rebutjada" | "cancelada";
export type Sollicitud = {
  id: string;
  vehicle_id: string;
  data_baixa: string;
  motiu: string | null;
  estat: EstatSollicitud;
  comentari: string | null;
  created_at: string;
  resolt_at: string | null;
};

export const sollicitudSchema = z.object({
  id: z.string().uuid(e.noTrobat),
  dataBaixa: z.string().refine(esDataReal, e.data),
  motiu: z.string().max(500, e.motiu).optional().default(""),
});

export const idSchema = z.object({ id: z.string().uuid(e.noTrobat) });
export const rebuigSchema = z.object({
  id: z.string().uuid(e.noTrobat),
  comentari: z.string().max(500, e.motiu).optional().default(""),
});

/** Què es mostra a la fila del validador. Una baixa en curs mana sobre qualsevol sol·licitud. */
export type SituacioVehicle =
  | { tipus: "baixa_en_curs"; data: string }
  | { tipus: "pendent"; sollicitud: Sollicitud }
  | { tipus: "pot_demanar"; rebutjada: Sollicitud | null }
  | { tipus: "no_pot" };

/**
 * @param sollicituds les del vehicle, de la més nova a la més antiga.
 * Una rebutjada només es mostra si és l'última i no hi ha res més nou.
 */
export function situacioVehicle(
  estatVehicle: string,
  baixaEnCurs: { data_baixa: string } | null,
  sollicituds: Sollicitud[],
): SituacioVehicle {
  if (baixaEnCurs) return { tipus: "baixa_en_curs", data: baixaEnCurs.data_baixa };
  const pendent = sollicituds.find((s) => s.estat === "pendent");
  if (pendent) return { tipus: "pendent", sollicitud: pendent };
  if (estatVehicle !== "assegurat") return { tipus: "no_pot" };
  const ultima = sollicituds[0];
  return { tipus: "pot_demanar", rebutjada: ultima?.estat === "rebutjada" ? ultima : null };
}

/** Missatge per a un error de les funcions de sol·licitud. */
export function missatgeErrorSollicitud(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return e.generic;
  if (error.code === "42501") return e.permis;
  const m = error.message ?? "";
  if (m.includes("data_passada")) return e.data;
  if (m.includes("ja_baixa")) return e.jaBaixa;
  if (m.includes("ja_sollicitada")) return e.jaSollicitada;
  if (m.includes("estat_baixa")) return e.estat;
  if (m.includes("sollicitud_resolta")) return e.resolta;
  return e.generic;
}
