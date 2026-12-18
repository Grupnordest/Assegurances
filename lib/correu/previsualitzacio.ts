/**
 * Previsualització obligatòria dels correus a la Corredoria i a Proassa.
 * L'acció construeix el correu; si el formulari no porta l'empremta d'aquest correu exacte,
 * retorna la previsualització en lloc d'enviar. L'usuari la confirma i el formulari es reenvia
 * amb l'empremta: si el correu ha canviat entretant, es torna a mostrar (mai s'envia res no vist).
 */
import type { ConfigCorreu, Destinataris } from "./config";
import type { Correu } from "./plantilles";

export type Previsualitzacio = {
  assumpte: string;
  cos: string;
  to: string[];
  cc: string[];
  adjunts: string[];
  /** Mode de proves (CORREU_PROVES): tot va només a l'adreça de proves. */
  proves: boolean;
  empremta: string;
  /** Enviament programat: "S'enviarà el dd/mm" (el correu no surt ara). */
  programat?: string;
};

/** Hash FNV-1a de 32 bits (consistència, no seguretat). */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function previsualitza(
  config: Pick<ConfigCorreu, "proves">,
  correu: Correu,
  dest: Destinataris,
  adjunts: string[] = [],
  programat?: string,
): Previsualitzacio {
  const base = { assumpte: correu.assumpte, cos: correu.cos, to: dest.to, cc: dest.cc, adjunts };
  // La nota de programació entra a l'empremta: si el dia canvia entre la vista i la confirmació, es torna a mostrar.
  const empremta = fnv1a(JSON.stringify(programat ? { ...base, programat } : base));
  return { ...base, proves: !!config.proves, empremta, ...(programat ? { programat } : {}) };
}

/** Cert si l'usuari encara no ha vist i confirmat aquest correu exacte. */
export function calConfirmar(formData: FormData, p: Previsualitzacio): boolean {
  return formData.get("empremta") !== p.empremta;
}
