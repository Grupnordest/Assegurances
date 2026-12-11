import { describe, expect, it } from "vitest";
import { baixesALaRelacio, dataEnviament, mimeRelacio, relacioValidaPerBaixa } from "./regles";

describe("baixesALaRelacio", () => {
  it("només les matrícules que surten a la relació, sense importar espais ni majúscules", () => {
    const baixes = [{ matricula: "4169GJP" }, { matricula: "1234ABC" }];
    expect(baixesALaRelacio(baixes, ["4169 gjp", "9999ZZZ"])).toEqual([{ matricula: "4169GJP" }]);
  });
});

describe("relacioValidaPerBaixa", () => {
  it("cal l'alta enviada i una relació del mateix dia o posterior", () => {
    expect(relacioValidaPerBaixa(null, "2026-12-11")).toBe(false);
    expect(relacioValidaPerBaixa("2026-12-11", "2026-12-10")).toBe(false);
    expect(relacioValidaPerBaixa("2026-12-11", "2026-12-11")).toBe(true);
  });
});

describe("dataEnviament", () => {
  it("una data passada es porta a avui", () => {
    expect(dataEnviament("2026-12-01", "2026-12-11")).toBe("2026-12-11");
    expect(dataEnviament("2026-12-20", "2026-12-11")).toBe("2026-12-20");
  });
});

describe("mimeRelacio", () => {
  it("per l'extensió", () => {
    expect(mimeRelacio("relacions/x.pdf")).toBe("application/pdf");
    expect(mimeRelacio("relacions/x.xlsx")).toContain("spreadsheetml");
    expect(mimeRelacio("relacions/x.xls")).toBe("application/vnd.ms-excel");
  });
});
