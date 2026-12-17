import "server-only";
import { enviaAvis } from "../altes/avisos";
import { type Bustia, CARPETA_POLISSES } from "../correu/bustia";
import { type ConfigCorreu, esRemitentProassa } from "../correu/config";
import { avisAssegurat } from "../correu/plantilles";
import { esborraPdf, pujaPdf } from "../documents";
import { esPdf } from "../pdf";
import { createAdminClient } from "../supabase/admin";
import { matriculaDelCorreu } from "./matricula";

/** Mateix límit que la pujada a mà (MIDA_PDF de admin/vehicles). */
const MIDA_MAX = 2.5 * 1024 * 1024;
const FINESTRA_DIES = 7;

export type ResumPolisses = {
  revisats: number;
  assegurats: number;
  polissesAfegides: number;
  ignorats: number;
  errors: number;
};

type ResultatRpc = { resultat: "assegurat" | "polissa_afegida" | "sense_vehicle"; id?: string; sollicitant_id?: string | null };

/**
 * FR-10: recull les confirmacions d'alta tot risc de Masnou (correus dels gestors de ConfigCorreu amb el PDF
 * de la pòlissa). Per a cada PDF amb una matrícula reconeguda (nom → assumpte), puja el PDF i crida
 * `marca_assegurat_bustia`: 'enviat' → 'assegurat' (amb avís al Sol·licitant), o desa la pòlissa a un
 * 'assegurat' que no en tenia. El correu es mou a "Pòlisses tot risc processades" si s'ha desat algun PDF;
 * si no encaixa o falla, es queda sense llegir a la safata. Llança si no pot llegir la bústia.
 */
export async function recullPolissesDeBustia(
  bustia: Bustia,
  c: ConfigCorreu,
  origen: string,
  ara = new Date(),
): Promise<ResumPolisses> {
  const resum: ResumPolisses = { revisats: 0, assegurats: 0, polissesAfegides: 0, ignorats: 0, errors: 0 };
  const gestors = [c.gestorPrincipal, ...c.gestorSuplent].filter(Boolean);
  if (gestors.length === 0) return resum;

  const desde = new Date(ara.getTime() - FINESTRA_DIES * 86_400_000).toISOString();
  const correus = (await bustia.correusAmbAdjunts(desde)).filter((m) => esRemitentProassa(m.remitent, gestors));
  if (correus.length === 0) return resum;

  const supabase = createAdminClient();
  const { data: vehicles, error: errV } = await supabase
    .from("vehicles_assegurats")
    .select("id, matricula")
    .or("estat.eq.enviat,and(estat.eq.assegurat,polissa_path.is.null)")
    .returns<{ id: string; matricula: string }[]>();
  if (errV) throw errV;
  const idPerMatricula = new Map(vehicles.map((v) => [v.matricula, v.id]));
  const conegudes = [...idPerMatricula.keys()];
  let carpeta: string | null = null;

  for (const m of correus) {
    resum.revisats++;
    try {
      const pdfs = (await bustia.adjuntsPdf(m.id, MIDA_MAX)).filter((a) => esPdf(a.contingut));
      let desats = 0;
      let error = false;
      for (const a of pdfs) {
        const matricula = matriculaDelCorreu(a.nom, m.assumpte, conegudes);
        if (!matricula) continue;
        const path = `polisses/${idPerMatricula.get(matricula)}-${crypto.randomUUID()}.pdf`;
        let pujat = false;
        try {
          await pujaPdf(path, a.contingut);
          pujat = true;
          const { data, error: errRpc } = await supabase.rpc("marca_assegurat_bustia", {
            p_matricula: matricula,
            p_polissa: path,
          });
          if (errRpc) throw errRpc;
          const r = data as ResultatRpc;
          if (r.resultat === "sense_vehicle") {
            await esborraPdf(path);
            continue;
          }
          desats++;
          if (r.resultat === "polissa_afegida") {
            resum.polissesAfegides++;
            continue;
          }
          resum.assegurats++;
          await avisaSollicitant(r.sollicitant_id ?? null, matricula, origen);
        } catch (err) {
          error = true;
          // L'RPC pot haver fet commit tot i tornar error (timeout): només s'esborra si el vehicle no l'apunta.
          if (pujat && !(await polissaEnUs(path))) await esborraPdf(path);
          console.error("Error desant la pòlissa de la bústia", m.id, a.nom, err);
        }
      }
      if (desats === 0) {
        if (error) resum.errors++;
        else resum.ignorats++;
        continue;
      }
      if (error) {
        // Un PDF ha fallat: el correu es queda a la safata; els ja desats no es repeteixen (l'RPC és idempotent).
        resum.errors++;
        continue;
      }
      carpeta ??= await bustia.carpetaProcessats(CARPETA_POLISSES);
      await bustia.marcaLlegitIMou(m.id, carpeta);
    } catch (err) {
      resum.errors++;
      console.error("Error processant el correu de pòlissa de la bústia", m.id, err);
    }
  }
  return resum;
}

/** Si no es pot comprovar, es dona per en ús: val més un fitxer orfe que una fitxa amb l'enllaç trencat. */
async function polissaEnUs(path: string): Promise<boolean> {
  const { count, error } = await createAdminClient()
    .from("vehicles_assegurats")
    .select("id", { count: "exact", head: true })
    .eq("polissa_path", path);
  return !!error || (count ?? 0) > 0;
}

/** Mai fa fallar la recollida: el vehicle ja està assegurat. */
async function avisaSollicitant(sollicitantId: string | null, matricula: string, origen: string): Promise<void> {
  if (!sollicitantId) return;
  try {
    const { data, error } = await createAdminClient()
      .from("usuaris")
      .select("email, nom")
      .eq("id", sollicitantId)
      .maybeSingle<{ email: string; nom: string | null }>();
    if (error) throw error;
    if (!data?.email) return;
    await enviaAvis(avisAssegurat({ matricula, sollicitant: data.nom, enllac: `${origen}/altes` }), [data.email]);
  } catch (err) {
    console.error("No s'ha pogut avisar el sol·licitant de l'assegurança", matricula, err);
  }
}
