import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { altaFlotaAxa, faltaExcelAltaFlota, filaFlota, nomExcelAltaFlota } from "./alta-flota-axa";
import { POLISSA_FLOTA_VO } from "./comunicacio";

/** Última llista enviada a Proassa (ja corregida, amb la fila fixa). */
const flota = [
  { matricula: "S6445BCM", marca: "VARIOS MULTIMARCA", tipo: "PLACAS" },
  { matricula: "1234ABC", marca: "AUTOCARAVANA", tipo: "TURISMO" },
  { matricula: "9999ZZZ", marca: "RENAULT", tipo: "FURGONETA" },
];
const p = { matricula: "8269NSX", marcaModel: "Citroen C4", data: "2027-02-28", signatura: "Nuri", flota };

describe("altaFlotaAxa", () => {
  it("sempre porta l'Excel amb la flota enviada més el vehicle nou", () => {
    const { adjunts } = altaFlotaAxa(p);
    expect(adjunts).toHaveLength(1);
    expect(adjunts[0].nom).toBe(nomExcelAltaFlota("8269NSX"));
    expect(adjunts[0].tipus).toContain("spreadsheetml");
    expect(faltaExcelAltaFlota("8269NSX", adjunts)).toBe(false);
    const wb = XLSX.read(adjunts[0].contingut, { type: "array" });
    const files = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    expect(files[1]).toEqual(["Nº Poliza", "Marca", "Tipo", "Matricula Vehiculo"]);
    expect(files.slice(2)).toEqual([
      [POLISSA_FLOTA_VO, "AUTOCARAVANA", "TURISMO", "1234ABC"],
      [POLISSA_FLOTA_VO, "CITROËN", "TURISMO", "8269NSX"],
      [POLISSA_FLOTA_VO, "RENAULT", "FURGONETA", "9999ZZZ"],
      [POLISSA_FLOTA_VO, "VARIOS MULTIMARCA", "PLACAS", "S6445BCM"],
    ]);
  });

  it("si el vehicle ja era a la llista no es repeteix, i la fila fixa hi és sempre", () => {
    const { vehicles } = altaFlotaAxa({ ...p, matricula: "1234ABC", flota: flota.slice(1) });
    expect(vehicles.map((v) => v.matricula)).toEqual(["1234ABC", "9999ZZZ", "S6445BCM"]);
  });

  it("falla si l'adjunt hi falta o és buit", () => {
    expect(faltaExcelAltaFlota("8269NSX", [])).toBe(true);
    expect(faltaExcelAltaFlota("8269NSX", [{ nom: "altre.xlsx" }])).toBe(true);
    expect(faltaExcelAltaFlota("8269NSX", [{ nom: nomExcelAltaFlota("8269NSX"), contingut: new Uint8Array() }])).toBe(true);
  });
});

describe("filaFlota", () => {
  it("campers amb AUTOCARAVANA, California amb VOLKSWAGEN, furgonetes FURGONETA", () => {
    expect(filaFlota("1", "Fiat Ducato Benimar Tessoro").marca).toBe("AUTOCARAVANA");
    expect(filaFlota("1", "Volkswagen California Ocean").marca).toBe("VOLKSWAGEN");
    expect(filaFlota("1", "Renault Kangoo")).toEqual({ matricula: "1", marca: "RENAULT", tipo: "FURGONETA" });
    expect(filaFlota("1", "Mercedes Vito").marca).toBe("MERCEDES-BENZ");
  });
});
