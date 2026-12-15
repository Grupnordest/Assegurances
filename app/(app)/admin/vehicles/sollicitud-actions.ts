"use server";

import { revalidatePath } from "next/cache";
import { missatgeErrorSollicitud, rebuigSchema } from "@/lib/sollicituds-baixa/regles";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, obtenirUsuariActual } from "@/lib/usuari-actual";

export type EstatSollicitudAccio = { error?: string; ok?: string };

/** Administració rebutja la sol·licitud de baixa d'un responsable. */
export async function rebutjaSollicitud(_prev: EstatSollicitudAccio, formData: FormData): Promise<EstatSollicitudAccio> {
  if (!esAdmin(await obtenirUsuariActual())) return { error: t.elsMeusVehicles.errors.permis };
  const parsed = rebuigSchema.safeParse({ id: formData.get("id"), comentari: formData.get("comentari") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t.elsMeusVehicles.errors.generic };

  const supabase = await createClient();
  const { error } = await supabase.rpc("rebutja_sollicitud_baixa", {
    p_sollicitud: parsed.data.id,
    p_comentari: parsed.data.comentari,
  });
  if (error) {
    console.error("Error rebutjant la sol·licitud de baixa", error);
    return { error: missatgeErrorSollicitud(error) };
  }
  revalidatePath("/admin/vehicles");
  revalidatePath("/els-meus-vehicles");
  return { ok: t.elsMeusVehicles.admin.rebutjada };
}
