/** Regles pures de la baixa via Flota AXA (es poden provar sense base de dades). */
import { MIME } from "../pdf";

/** Matrícula comparable: majúscules, sense espais ni guions. */
export const normalitzaMatricula = (m: string) => m.toUpperCase().replace(/[\s-]/g, "");

/**
 * Una relació només serveix per a una baixa si l'alta a Flota AXA ja s'havia enviat i la relació és
 * del mateix dia o posterior (`altaDia` = dia de l'alta a Madrid). Així una relació antiga no dispara cap baixa.
 */
export const relacioValidaPerBaixa = (altaDia: string | null, dataRelacio: string) => altaDia !== null && dataRelacio >= altaDia;

/** Les baixes la matrícula de les quals surt a la relació. */
export function baixesALaRelacio<T extends { matricula: string }>(baixes: T[], matricules: string[]): T[] {
  const ala = new Set(matricules.map(normalitzaMatricula));
  return baixes.filter((b) => ala.has(normalitzaMatricula(b.matricula)));
}

/** Si la data de baixa ja ha passat, s'envia amb data d'avui (com `activa_baixa_pendent`). */
export const dataEnviament = (dataBaixa: string, avui: string) => (dataBaixa < avui ? avui : dataBaixa);

/** Tipus MIME de la relació desada, per l'extensió del camí (PDF d'AXA o Excel de Proassa). */
export function mimeRelacio(path: string): string {
  if (/\.xlsx$/i.test(path)) return MIME.xlsx;
  if (/\.xls$/i.test(path)) return MIME.xls;
  return MIME.pdf;
}
