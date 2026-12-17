import { normalitzaMatricula } from "../estoc/matricula";

/**
 * Matrícules de la llista que apareixen dins un text (nom de fitxer o text d'un PDF).
 * Es compara amb el text normalitzat (sense espais ni guions), així "POL. 1234 ABC.pdf"
 * troba 1234ABC. Retorna les diferents trobades, ordenades.
 */
export function matriculesConegudesA(text: string, conegudes: Iterable<string>): string[] {
  const net = normalitzaMatricula(text);
  const trobades = new Set<string>();
  for (const m of conegudes) {
    if (m.length >= 5 && net.includes(m)) trobades.add(m);
  }
  return [...trobades].sort();
}

/** Matrícula del nom d'un fitxer (sense extensió); null si no n'hi ha exactament una. */
export function matriculaDelNom(nom: string, conegudes: Iterable<string>): string | null {
  const senseExt = nom.replace(/\.pdf$/i, "");
  const t = matriculesConegudesA(senseExt, conegudes);
  return t.length === 1 ? t[0] : null;
}

// Al text del PDF, la matrícula ha d'anar separada de la resta (pot portar un espai o guió a dins):
// no es busca dins del text enganxat perquè un número de pòlissa o un CIF no doni un fals positiu.
const MATRICULA_TEXT = /(?<![A-Z0-9])(\d{4}[ -]?[A-Z]{3}|[A-Z]{1,2}[ -]?\d{4}[ -]?[A-Z]{1,2})(?![A-Z0-9])/g;

function ambFormaDeMatricula(text: string): string[] {
  const net = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  return [...net.matchAll(MATRICULA_TEXT)].map((m) => m[1].replace(/[ -]/g, ""));
}

/** Matrícules de la llista que surten com a paraula pròpia al text d'un PDF. */
export function matriculesDelText(text: string, conegudes: Iterable<string>): string[] {
  const llista = new Set(conegudes);
  const net = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const trobades = new Set<string>();
  for (const m of net.matchAll(MATRICULA_TEXT)) {
    const c = m[1].replace(/[ -]/g, "");
    if (llista.has(c)) trobades.add(c);
  }
  return [...trobades].sort();
}

/**
 * Matrícula d'un correu de pòlissa (FR-10): primer el nom del PDF; si no en té, l'assumpte (només si n'hi ha
 * exactament una). Si el nom i l'assumpte donen matrícules diferents, null (el correu no es toca).
 */
export function matriculaDelCorreu(nomPdf: string, assumpte: string, conegudes: Iterable<string>): string | null {
  const llista = [...conegudes];
  const delNom = matriculaDelNom(nomPdf, llista);
  const alAssumpte = matriculesConegudesA(assumpte, llista);
  const delAssumpte = alAssumpte.length === 1 ? alAssumpte[0] : null;
  if (delNom) return !delAssumpte || delAssumpte === delNom ? delNom : null;
  // El nom pot portar una matrícula que no és a la llista (p. ex. un vehicle que no està 'enviat'): llavors no
  // es pren la de l'assumpte, perquè no coincideixen.
  if (delAssumpte && ambFormaDeMatricula(nomPdf.replace(/\.pdf$/i, "")).some((x) => x !== delAssumpte)) return null;
  return delAssumpte;
}
