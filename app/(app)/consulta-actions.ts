"use server";

import { interpretaConsulta, type RespostaRpc, type Resultat } from "@/lib/consulta/resultat";
import { esMatriculaValida, normalitzaMatricula } from "@/lib/estoc/matricula";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { obtenirUsuariActual } from "@/lib/usuari-actual";

export type ResultatConsulta = { error: string } | ({ matricula: string } & Resultat);

/** "Està assegurat?": qualsevol usuari actiu, una sola matrícula. */
export async function consultaAssegurat(valor: string): Promise<ResultatConsulta> {
  if (!(await obtenirUsuariActual())?.actiu) return { error: t.consulta.errors.permis };
  const matricula = normalitzaMatricula(valor).slice(0, 10);
  if (!esMatriculaValida(matricula)) return { error: t.consulta.errors.matricula };
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("consulta_assegurat", { p_matricula: matricula });
    if (error) throw error;
    return { matricula, ...interpretaConsulta(data as RespostaRpc) };
  } catch (err) {
    console.error("Error consultant si està assegurat", err);
    return { error: t.consulta.errors.generic };
  }
}
