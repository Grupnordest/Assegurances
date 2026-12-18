"use server";

import { revalidatePath } from "next/cache";
import { avuiMadrid } from "@/lib/dies-laborables";
import { idSchema, missatgeErrorSollicitud, sollicitudSchema } from "@/lib/sollicituds-baixa/regles";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { obtenirUsuariActual } from "@/lib/usuari-actual";

export type EstatAccio = { error?: string; ok?: string };

const e = t.elsMeusVehicles.errors;

/** El validador responsable demana la baixa anticipada; Administració la tramitarà o la rebutjarà. */
export async function sollicitaBaixa(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  const usuari = await obtenirUsuariActual();
  if (!usuari?.actiu || !usuari.rols.includes("validador")) return { error: e.permis };
  const parsed = sollicitudSchema.safeParse({
    id: formData.get("id"),
    dataBaixa: formData.get("dataBaixa") ?? "",
    motiu: formData.get("motiu") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? e.generic };
  if (parsed.data.dataBaixa < avuiMadrid()) return { error: e.data };

  const supabase = await createClient();
  const { error } = await supabase.rpc("sollicita_baixa", {
    p_vehicle: parsed.data.id,
    p_data: parsed.data.dataBaixa,
    p_motiu: parsed.data.motiu,
  });
  if (error) {
    console.error("Error sol·licitant la baixa", error);
    return { error: missatgeErrorSollicitud(error) };
  }
  revalidatePath("/els-meus-vehicles");
  revalidatePath("/admin/vehicles");
  return { ok: t.elsMeusVehicles.ok };
}

/** El sol·licitant retira la seva sol·licitud mentre és pendent. */
export async function retiraSollicitud(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  const usuari = await obtenirUsuariActual();
  if (!usuari?.actiu) return { error: e.permis };
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { error: e.noTrobat };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancela_sollicitud_baixa", { p_sollicitud: parsed.data.id });
  if (error) {
    console.error("Error retirant la sol·licitud de baixa", error);
    return { error: missatgeErrorSollicitud(error) };
  }
  revalidatePath("/els-meus-vehicles");
  revalidatePath("/admin/vehicles");
  return { ok: t.elsMeusVehicles.retirada };
}

/** El responsable canvia directament la data prevista de baixa. */
export async function canviaDataPrevista(_prev: EstatAccio, formData: FormData): Promise<EstatAccio> {
  const usuari = await obtenirUsuariActual();
  if (!usuari?.actiu || !usuari.rols.includes("validador")) return { error: e.permis };
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  const data = formData.get("data");
  if (!parsed.success) return { error: e.noTrobat };
  if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data) || data <= avuiMadrid()) return { error: e.dataFutura };

  const supabase = await createClient();
  const { error } = await supabase.rpc("canvia_data_prevista_baixa", { p_vehicle: parsed.data.id, p_data: data });
  if (error) {
    console.error("Error canviant la data prevista de baixa", error);
    return { error: error.message.includes("data_passada") ? e.dataFutura : missatgeErrorSollicitud(error) };
  }
  revalidatePath("/els-meus-vehicles");
  revalidatePath("/admin/vehicles");
  return { ok: t.elsMeusVehicles.dataCanviada };
}
