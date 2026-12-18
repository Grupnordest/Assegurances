/**
 * Correu d'alta a la Flota AXA VO (Proassa) quan es dona de baixa un vehicle de tot risc.
 * Sempre porta adjunt l'Excel de comunicació de matrícules (mateix format, columnes i marca que
 * l'Excel de Flota per a Proassa) amb la fila del vehicle. Funcions pures.
 */
import { correuAltaFlotaAxa, type Correu } from "../correu/plantilles";
import { MIME } from "../pdf";
import { esAutocaravana, MARCA_AUTOCARAVANA, marcaPropia } from "./autocaravana";
import { corregeixMarca, generaExcel, tipusDeModel, type VehicleFlota } from "./comunicacio";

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

/** Correu + Excel adjunt de l'alta a Flota AXA. Tots els camins que l'envien (manual, avís, cron) passen per aquí. */
export function altaFlotaAxa(p: { matricula: string; marcaModel: string | null; data: string; signatura: string }): {
  correu: Correu;
  adjunts: AdjuntExcel[];
} {
  return {
    correu: correuAltaFlotaAxa(p),
    adjunts: [{ nom: nomExcelAltaFlota(p.matricula), contingut: generaExcel([filaFlota(p.matricula, p.marcaModel)]), tipus: MIME.xlsx }],
  };
}

/** Cert si hi falta l'Excel amb la matrícula: aleshores el correu no pot sortir. */
export function faltaExcelAltaFlota(matricula: string, adjunts: { nom: string; contingut?: Uint8Array }[]): boolean {
  return !adjunts.some((a) => a.nom === nomExcelAltaFlota(matricula) && (a.contingut === undefined || a.contingut.length > 0));
}
