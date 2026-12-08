/** Càrrecs dels usuaris i Departament que en surt (llista fixa). Funcions pures; dates "YYYY-MM-DD". */
import type { Rol } from "./acces";

export const CARRECS = [
  "assessor_venda_vn",
  "assessor_venda_vo",
  "assessor_taller",
  "cap_taller",
  "cap_vendes_vn",
  "cap_vendes_vo",
  "administracio",
  "direccio",
  "altres",
] as const;
export type Carrec = (typeof CARRECS)[number];

export const DEPARTAMENTS = ["vn", "vo", "postvenda", "backoffice", "comuns"] as const;
export type Departament = (typeof DEPARTAMENTS)[number];

const DEPARTAMENT: Record<Carrec, Departament> = {
  assessor_venda_vn: "vn",
  assessor_venda_vo: "vo",
  assessor_taller: "postvenda",
  cap_taller: "postvenda",
  cap_vendes_vn: "vn",
  cap_vendes_vo: "vo",
  administracio: "backoffice",
  direccio: "backoffice",
  altres: "backoffice",
};

/** Dies naturals màxims entre l'alta i la data prevista de baixa per als Assessors de venda. */
export const DIES_MAX_ASSESSOR = 7;

export function esCarrec(v: unknown): v is Carrec {
  return typeof v === "string" && (CARRECS as readonly string[]).includes(v);
}

/** Departament del càrrec; null si l'usuari no en té. */
export function departamentDe(carrec: Carrec | null | undefined): Departament | null {
  return carrec ? DEPARTAMENT[carrec] : null;
}

export function esAssessorVenda(carrec: Carrec | null | undefined): boolean {
  return carrec === "assessor_venda_vn" || carrec === "assessor_venda_vo";
}

/** Data prevista de baixa màxima d'un Assessor de venda: data d'alta + 7 dies naturals. */
export function dataMaximaAssessor(dataAlta: string): string {
  const d = new Date(`${dataAlta}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + DIES_MAX_ASSESSOR);
  return d.toISOString().slice(0, 10);
}

/** El límit de 7 dies s'aplica a qui respon un Avís: Assessor de venda sense rol de validació ni Administració. */
export function teLimitAssessor(carrec: Carrec | null | undefined, rols: Rol[]): boolean {
  return esAssessorVenda(carrec) && !rols.some((r) => r === "validador" || r === "cap_postvenda" || r === "administracio");
}

/** Comprova la data prevista d'una sol·licitud d'un Assessor: "falta", "massa" o null si és correcta. */
export function errorLimitAssessor(dataAlta: string, dataPrevista: string | null): "falta" | "massa" | null {
  if (!dataPrevista) return "falta";
  return dataPrevista > dataMaximaAssessor(dataAlta) ? "massa" : null;
}
