/**
 * Correu d'alta a la Flota AXA VO (Proassa) quan es dona de baixa un vehicle de tot risc.
 * Sempre porta adjunt l'Excel de comunicació de matrícules (mateix format, columnes i marca que
 * l'Excel de Flota per a Proassa): l'última llista enviada a Proassa més el vehicle. Funcions pures.
 */
import { correuAltaFlotaAxa, type Correu } from "../correu/plantilles";
import { MIME } from "../pdf";
import { esAutocaravana, MARCA_AUTOCARAVANA, marcaPropia } from "./autocaravana";
import { corregeixMarca, generaExcel, MATRICULA_FIXA, tipusDeModel, uneixLlistes, type VehicleFlota } from "./comunicacio";

export type AdjuntExcel = { nom: string; contingut: Uint8Array; tipus: string };

/** Fila Flota VO d'un vehicle a partir de "Marca Model": AUTOCARAVANA per a les campers, marca normalitzada per a la resta. */
export function filaFlota(matricula: string, marcaModel: string | null): VehicleFlota {
  const propia = marcaPropia(marcaModel);
  if (propia) return { matricula, marca: propia, tipo: "TURISMO" };
  if (esAutocaravana(marcaModel)) return { matricula, marca: MARCA_AUTOCARAVANA, tipo: "TURISMO" };
  const primera = marcaModel?.trim().split(/\s+/)[0]?.toUpperCase() || null;
  return corregeixMarca({ matricula, marca: primera, tipo: tipusDeModel(marcaModel) });
}

/** Nom de l'Excel adjunt: el que identifica la matrícula a la safata de Proassa. */
export const nomExcelAltaFlota = (matricula: string) => `ALTA FLOTA VO ${matricula}.xlsx`;

/**
 * Llista de l'Excel: l'última llista enviada a Proassa (`flota`, ja corregida i amb la fila fixa VARIOS MULTIMARCA)
 * més el vehicle. Si ja hi era, es manté la fila enviada. Ordenada per matrícula.
 */
export function llistaAltaFlota(flota: VehicleFlota[], matricula: string, marcaModel: string | null): VehicleFlota[] {
  return uneixLlistes([MATRICULA_FIXA], flota, [filaFlota(matricula, marcaModel)]);
}

/** Correu + Excel adjunt de l'alta a Flota AXA. Tots els camins que l'envien (manual, avís, cron) passen per aquí. */
export function altaFlotaAxa(p: {
  matricula: string;
  marcaModel: string | null;
  data: string;
  signatura: string;
  /** Última llista enviada a Proassa (flota_enviaments). */
  flota: VehicleFlota[];
}): { correu: Correu; adjunts: AdjuntExcel[]; vehicles: VehicleFlota[] } {
  const vehicles = llistaAltaFlota(p.flota, p.matricula, p.marcaModel);
  return {
    correu: correuAltaFlotaAxa(p),
    adjunts: [{ nom: nomExcelAltaFlota(p.matricula), contingut: generaExcel(vehicles), tipus: MIME.xlsx }],
    vehicles,
  };
}

/** Cert si hi falta l'Excel amb la matrícula: aleshores el correu no pot sortir. */
export function faltaExcelAltaFlota(matricula: string, adjunts: { nom: string; contingut?: Uint8Array }[]): boolean {
  return !adjunts.some((a) => a.nom === nomExcelAltaFlota(matricula) && (a.contingut === undefined || a.contingut.length > 0));
}
