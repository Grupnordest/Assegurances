/**
 * "Comunicación de stock de matrículas" de la Pòlissa Flota VO (AXA, gestionada per Proassa).
 * Format de l'Excel que Proassa ja rep: Nº Póliza, Marca, Tipo, Matrícula. Funcions pures.
 */
import * as XLSX from "xlsx";
import { esMatriculaValida, normalitzaMatricula } from "../estoc/matricula";

export const POLISSA_FLOTA_VO = 6897837;

export type VehicleFlota = { matricula: string; marca: string | null; tipo: string };

export type ResultatLlista =
  | { ok: true; vehicles: VehicleFlota[] }
  | { ok: false; error: "illegible" | "sense-matricules" };
import { MARCA_AUTOCARAVANA, marcaPropia } from "./autocaravana";

const MATRICULA = /^(\d{4}[A-Z]{3}|[A-Z]{1,2}\d{4}[A-Z]{1,2})$/;
const FURGONETES = /\b(kangoo|trafic|master|express|dokker|jumpy|partner|berlingo|vivaro|transit|expert|doblo|caddy|transporter|citan|vito|combo|rifter|nv200|nv300|primastar|townstar)\b/i;

const text = (v: unknown) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
};

/** FURGONETA si el model és una furgoneta coneguda; si no, TURISMO. */
export function tipusDeModel(model: string | null): string {
  return model && FURGONETES.test(model) ? "FURGONETA" : "TURISMO";
}

/** Posició de la matrícula a la fila: 3 cel·les després del número de pòlissa; si no n'hi ha, la primera cel·la amb forma de matrícula. */
function posicioMatricula(fila: unknown[]): number {
  const p = fila.findIndex((c) => normalitzaMatricula(c) === String(POLISSA_FLOTA_VO));
  if (p >= 0 && esMatriculaValida(normalitzaMatricula(fila[p + 3]))) return p + 3;
  return fila.findIndex((c) => MATRICULA.test(normalitzaMatricula(c)));
}

/**
 * Llegeix un Excel en format Proassa (amb títol i capçalera o sense), només els fulls visibles.
 * Matrícula: la cel·la 3 posicions després de la pòlissa (accepta qualsevol format: plaques, ciclomotors…)
 * o, sense pòlissa, la primera cel·la amb forma de matrícula. Marca i Tipo: les dues cel·les d'abans.
 */
export function llegeixLlistaFlota(bytes: Uint8Array): ResultatLlista {
  let files: unknown[][];
  try {
    const wb = XLSX.read(bytes, { type: "array" });
    const amagat = (i: number) => !!wb.Workbook?.Sheets?.[i]?.Hidden;
    files = wb.SheetNames.filter((_, i) => !amagat(i)).flatMap((n) =>
      XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: false, defval: null }),
    );
  } catch {
    return { ok: false, error: "illegible" };
  }
  const perColumna = llegeixPerColumnaExpedient(files);
  if (perColumna) return perColumna.length ? { ok: true, vehicles: perColumna } : { ok: false, error: "sense-matricules" };
  const vistes = new Map<string, VehicleFlota>();
  for (const fila of files) {
    const i = posicioMatricula(fila);
    if (i < 0) continue;
    const matricula = normalitzaMatricula(fila[i]);
    if (vistes.has(matricula)) continue;
    const tipo = i >= 1 ? text(fila[i - 1]) : null;
    const marca = i >= 2 ? text(fila[i - 2]) : null;
    vistes.set(matricula, {
      matricula,
      marca: marca && !/^\d+$/.test(marca) ? marca.toUpperCase() : null,
      tipo: tipo && !/^\d+$/.test(tipo) ? tipo.toUpperCase() : "TURISMO",
    });
  }
  if (vistes.size === 0) return { ok: false, error: "sense-matricules" };
  return { ok: true, vehicles: [...vistes.values()] };
}

const COLUMNA_EXPEDIENT = /expedient\s*fc\s*vo\s*matr[ií]cula/i;

/**
 * Excel de vehicles no facturats: si hi ha la columna "Expedient FcVO Matrícula", la matrícula surt d'aquí
 * i les files amb aquesta cel·la buida no hi van. Marca: només la columna "Expedient FcVO Marca". Null si no és aquest format.
 */
function llegeixPerColumnaExpedient(files: unknown[][]): VehicleFlota[] | null {
  const iCap = files.findIndex((f) => f.some((c) => COLUMNA_EXPEDIENT.test(String(c ?? ""))));
  if (iCap < 0) return null;
  const cap = files[iCap].map((c) => String(c ?? "").trim());
  const iMat = cap.findIndex((c) => COLUMNA_EXPEDIENT.test(c));
  const iMarca = cap.findIndex((c) => /expedient\s*fc\s*vo\s*marca/i.test(c));
  const vistes = new Map<string, VehicleFlota>();
  for (const fila of files.slice(iCap + 1)) {
    const cru = text(fila[iMat]);
    if (!cru) continue;
    const matricula = normalitzaMatricula(cru);
    if (!matricula || vistes.has(matricula)) continue;
    const marca = iMarca >= 0 ? text(fila[iMarca]) : null;
    vistes.set(matricula, { matricula, marca: marca ? marca.toUpperCase() : null, tipo: "TURISMO" });
  }
  return [...vistes.values()];
}

/** Vehicles de l'Estoc en format Flota VO. */
export function desDeEstoc(estoc: { matricula: string; marca: string | null; model: string | null }[]): VehicleFlota[] {
  return estoc.map((v) => ({
    matricula: v.matricula,
    marca: text(v.marca)?.toUpperCase() ?? null,
    tipo: tipusDeModel(v.model),
  }));
}

/** Uneix llistes sense repetir matrícules; mana la primera on surt (l'Estoc primer). Ordenat per matrícula. */
export function uneixLlistes(...llistes: VehicleFlota[][]): VehicleFlota[] {
  const m = new Map<string, VehicleFlota>();
  for (const l of llistes) for (const v of l) if (!m.has(v.matricula)) m.set(v.matricula, v);
  return [...m.values()].sort((a, b) => a.matricula.localeCompare(b.matricula));
}

/** Llista de campers: totes van amb marca AUTOCARAVANA, excepte les que mantenen la marca (California → VOLKSWAGEN). */
export function ambMarcaCamper(v: VehicleFlota): VehicleFlota {
  return { ...v, marca: marcaPropia(v.marca) ?? MARCA_AUTOCARAVANA, tipo: "TURISMO" };
}

/** Matrícula que s'envia sempre a Proassa encara que no surti a cap fitxer (decisió del client, 2026-12-03). */
export const MATRICULA_FIXA: VehicleFlota = { matricula: "S6445BCM", marca: "VARIOS MULTIMARCA", tipo: "TURISMO" };

/** Marques que Spiga escriu malament i sempre s'han de corregir. */
const MARCA_PER_MATRICULA: Record<string, string> = { NA9401BB: "ALPINE" };

/** Noms de marca com els vol Proassa. */
const MARCA_NORMALITZADA: Record<string, string> = { VW: "VOLKSWAGEN", CITROEN: "CITROËN", MERCEDES: "MERCEDES-BENZ" };

/** Files sense marca: no es pot enviar l'Excel així. */
export function senseMarca(vehicles: VehicleFlota[]): string[] {
  return vehicles.filter((v) => !v.marca?.trim()).map((v) => v.matricula);
}

/** Corregeix la marca: "RENAULT V.I" → "RENAULT"; les matrícules de MARCA_PER_MATRICULA porten la seva marca. */
export function corregeixMarca(v: VehicleFlota): VehicleFlota {
  const fixa = MARCA_PER_MATRICULA[v.matricula];
  if (fixa) return { ...v, marca: fixa };
  if (!v.marca) return v;
  // Sense sufixos de comercials: "RENAULT V.I." → "RENAULT", "VW COMERCIALES" → "VOLKSWAGEN".
  let marca = v.marca.trim().toUpperCase().replace(/\s+(V\.?\s*I\.?|VEH[IÍ]CULOS\s+COMERCIALES|COMERCIAL(ES)?|COMMERCIAL|UTILITAIRES)$/i, "");
  marca = MARCA_NORMALITZADA[marca] ?? marca;
  return marca === v.marca ? v : { ...v, marca };
}

/**
 * Llista final per a Proassa: treu els vehicles que ja són a la pòlissa Tot risc de Masnou,
 * corregeix marques i afegeix sempre la matrícula fixa. Ordenat per matrícula.
 */
export function llistaPerProassa(vehicles: VehicleFlota[], ambMasnou: Iterable<string>): VehicleFlota[] {
  const fora = new Set(ambMasnou);
  return uneixLlistes([MATRICULA_FIXA], vehicles.filter((v) => !fora.has(v.matricula)).map(corregeixMarca));
}

/** Matrícules que surten a més d'una font (Estoc, pendents de facturar, campers), amb els noms de les fonts. */
export function duplicats(fonts: { nom: string; vehicles: VehicleFlota[] }[]): { matricula: string; fonts: string[] }[] {
  const m = new Map<string, string[]>();
  for (const f of fonts) for (const v of new Set(f.vehicles.map((x) => x.matricula))) m.set(v, [...(m.get(v) ?? []), f.nom]);
  return [...m.entries()]
    .filter(([, n]) => n.length > 1)
    .map(([matricula, n]) => ({ matricula, fonts: n }))
    .sort((a, b) => a.matricula.localeCompare(b.matricula));
}

/** Altes = a l'actual i no a l'anterior; baixes = a l'anterior i no a l'actual. Ordenades. */
export function diferencies(anterior: string[], actual: string[]): { altes: string[]; baixes: string[] } {
  const a = new Set(anterior);
  const b = new Set(actual);
  return {
    altes: [...b].filter((m) => !a.has(m)).sort(),
    baixes: [...a].filter((m) => !b.has(m)).sort(),
  };
}

/** Excel per a Proassa, amb el mateix títol i capçalera que l'actual. */
export function generaExcel(vehicles: VehicleFlota[]): Uint8Array {
  const files = [
    ["COMUNICACION DE STOCK DE MATRICULAS PARA POLIZAS DE VEHICULOS DE OCASION"],
    ["Nº Poliza", "Marca", "Tipo", "Matricula Vehiculo"],
    ...vehicles.map((v) => [POLISSA_FLOTA_VO, v.marca ?? "", v.tipo, v.matricula]),
  ];
  const full = XLSX.utils.aoa_to_sheet(files);
  full["!cols"] = [{ wch: 13 }, { wch: 22 }, { wch: 12 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, full, "Hoja1");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}
