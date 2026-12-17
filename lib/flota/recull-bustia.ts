import "server-only";
import { enviaBaixesDeRelacio } from "../baixes/relacio";
import { type Bustia } from "../correu/bustia";
import { type ConfigCorreu, esRemitentProassa } from "../correu/config";
import { esPdf } from "../pdf";
import { createAdminClient } from "../supabase/admin";
import { registraRelacioDesDeBytes } from "./registra-relacio";

/** Mateix límit que la pujada a mà (MIDA_PDF de admin/vehicles). */
const MIDA_MAX = 2.5 * 1024 * 1024;
const FINESTRA_DIES = 7;

export type ResumRecollida = {
  revisats: number;
  relacions: number;
  duplicats: number;
  ignorats: number;
  errors: number;
  motiu?: string;
};

/**
 * Recull les Relacions de Flota VO que Proassa envia a la bústia (spec-relacio-flota-des-de-bustia):
 * correus dels últims 7 dies d'un remitent de CORREU_PROASSA_ENTRADA amb un PDF que es llegeix com a relació.
 * Cada relació nova es registra (origen 'bustia') i dispara `enviaBaixesDeRelacio`. El correu es marca llegit
 * i es mou a "Relacions Flota processades" si almenys un PDF s'ha registrat o ja hi era. Si el registre falla,
 * el correu es queda a la safata i es reintenta a la propera execució. Llança si no pot llegir la bústia.
 * La bústia l'obre qui crida (el cron l'obre un sol cop per a totes les recollides).
 */
export async function recullRelacionsDeBustia(bustia: Bustia, c: ConfigCorreu, ara = new Date()): Promise<ResumRecollida> {
  const resum: ResumRecollida = { revisats: 0, relacions: 0, duplicats: 0, ignorats: 0, errors: 0 };
  if (c.proassaEntrada.length === 0) return { ...resum, motiu: "CORREU_PROASSA_ENTRADA buida" };

  const desde = new Date(ara.getTime() - FINESTRA_DIES * 86_400_000).toISOString();
  const correus = (await bustia.correusAmbAdjunts(desde)).filter((m) => esRemitentProassa(m.remitent, c.proassaEntrada));
  if (correus.length === 0) return resum;

  const supabase = createAdminClient();
  let carpeta: string | null = null;

  for (const m of correus) {
    resum.revisats++;
    try {
      const pdfs = (await bustia.adjuntsPdf(m.id, MIDA_MAX)).filter((a) => esPdf(a.contingut));
      // Llegeix tots els PDF i registra'ls per data de relació ascendent: la vigent queda la més recent.
      const registrats: { nova: boolean; id: string; data: string }[] = [];
      let errorRegistre = false;
      for (const a of pdfs) {
        const r = await registraRelacioDesDeBytes(supabase, {
          bytes: a.contingut,
          tipus: "pdf",
          nom: a.nom,
          origen: { tipus: "bustia", missatgeId: m.id, remitent: m.remitent },
        });
        if (r.ok) registrats.push({ nova: r.nova, id: r.id, data: r.data });
        else if (r.error === "document" || r.error === "registre") {
          errorRegistre = true;
          console.error("Error registrant la relació de la bústia", m.id, a.nom, r.detall);
        }
        // sense-data / sense-matricules / illegible: no és una relació, s'ignora.
      }

      for (const r of [...registrats].sort((x, y) => x.data.localeCompare(y.data))) {
        if (!r.nova) {
          resum.duplicats++;
          continue;
        }
        resum.relacions++;
        try {
          await enviaBaixesDeRelacio(supabase, r.id);
        } catch (err) {
          // La relació ja hi és: les baixes es poden enviar a mà des de la fila del vehicle.
          console.error("Error enviant les baixes de la relació de la bústia", r.id, err);
        }
      }

      if (registrats.length === 0) {
        if (errorRegistre) resum.errors++;
        else resum.ignorats++;
        continue;
      }
      if (errorRegistre) {
        // Un PDF ha fallat: el correu es queda a la safata per reintentar (els registrats ja no es dupliquen).
        resum.errors++;
        continue;
      }
      carpeta ??= await bustia.carpetaProcessats();
      await bustia.marcaLlegitIMou(m.id, carpeta);
    } catch (err) {
      resum.errors++;
      console.error("Error processant el correu de la bústia", m.id, err);
    }
  }
  return resum;
}
