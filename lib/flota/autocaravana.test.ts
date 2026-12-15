import { describe, expect, it } from "vitest";
import { esAutocaravana, marcaModelPerCorredoria, marcaPropia } from "./autocaravana";
import { ambMarcaCamper } from "./comunicacio";

describe("autocaravana", () => {
  it("la California manté la marca", () => {
    expect(marcaPropia("CALIFORNIA DSG 4MOTION")).toBe("VOLKSWAGEN");
    expect(esAutocaravana("Volkswagen California Ocean")).toBe(false);
    expect(marcaModelPerCorredoria("Volkswagen California Ocean")).toBe("Volkswagen California Ocean");
  });
  it("una autocaravana va amb marca AUTOCARAVANA", () => {
    expect(marcaModelPerCorredoria("Fiat Ducato Benimar Tessoro")).toBe("AUTOCARAVANA Ducato Benimar Tessoro");
    expect(marcaModelPerCorredoria("Renault Clio TCe")).toBe("Renault Clio TCe");
    expect(marcaModelPerCorredoria(null)).toBe(null);
  });
  it("llista de campers a Proassa", () => {
    expect(ambMarcaCamper({ matricula: "1", marca: "LYSEO", tipo: "OCASIÓ" }).marca).toBe("AUTOCARAVANA");
    expect(ambMarcaCamper({ matricula: "2", marca: "CALIFORNIA DSG 4MOTION", tipo: "OCASIÓ" }).marca).toBe("VOLKSWAGEN");
  });
});

import { corregeixMarca, senseMarca } from "./comunicacio";

describe("marques a Proassa", () => {
  const v = (marca: string | null) => ({ matricula: "1234ABC", marca, tipo: "TURISMO" });
  it("campers amb Tipo TURISMO", () => {
    expect(ambMarcaCamper({ matricula: "1", marca: "LYSEO", tipo: "OCASIÓ" }).tipo).toBe("TURISMO");
  });
  it("Citroën amb dièresi i comercials només amb la marca", () => {
    expect(corregeixMarca(v("CITROEN")).marca).toBe("CITROËN");
    expect(corregeixMarca(v("VW COMERCIALES")).marca).toBe("VOLKSWAGEN");
    expect(corregeixMarca(v("VW Comercial")).marca).toBe("VOLKSWAGEN");
    expect(corregeixMarca(v("RENAULT V.I.")).marca).toBe("RENAULT");
    expect(corregeixMarca(v("DACIA")).marca).toBe("DACIA");
  });
  it("detecta files sense marca", () => {
    expect(senseMarca([v(null), v(" "), { ...v("FIAT"), matricula: "X" }])).toEqual(["1234ABC", "1234ABC"]);
  });
});

import * as XLSX from "xlsx";
import { llegeixLlistaFlota } from "./comunicacio";

describe("Excel de no facturats", () => {
  it("agafa la matrícula de 'Expedient FcVO Matricula' i salta les buides", () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ["Matricula", "Marca", "Expedient FcVO Matricula", "Expedient FcVO Marca"],
      ["1111AAA", "Citroen", "2222BBB", "Seat"],
      ["3333CCC", "Dacia", "", "Ford"],
      ["4444DDD", "VW Comerciales", "5555EEE", "Volkswagen"],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "F");
    const r = llegeixLlistaFlota(new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })));
    expect(r).toEqual({
      ok: true,
      vehicles: [
        { matricula: "2222BBB", marca: "SEAT", tipo: "TURISMO" },
        { matricula: "5555EEE", marca: "VOLKSWAGEN", tipo: "TURISMO" },
      ],
    });
  });
});
