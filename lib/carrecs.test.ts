import { describe, expect, it } from "vitest";
import {
  CARRECS,
  dataMaximaAssessor,
  departamentDe,
  errorLimitAssessor,
  esAssessorVenda,
  esCarrec,
  teLimitAssessor,
} from "./carrecs";

describe("càrrecs", () => {
  it("cada càrrec té el seu departament", () => {
    expect(departamentDe("assessor_venda_vn")).toBe("vn");
    expect(departamentDe("assessor_venda_vo")).toBe("vo");
    expect(departamentDe("assessor_taller")).toBe("postvenda");
    expect(departamentDe("cap_taller")).toBe("postvenda");
    expect(departamentDe("cap_vendes_vn")).toBe("vn");
    expect(departamentDe("cap_vendes_vo")).toBe("vo");
    expect(departamentDe("administracio")).toBe("backoffice");
    expect(departamentDe("direccio")).toBe("backoffice");
    expect(departamentDe("altres")).toBe("backoffice");
    expect(departamentDe(null)).toBeNull();
    expect(CARRECS).toHaveLength(9);
  });

  it("només VN i VO són Assessors de venda", () => {
    expect(esAssessorVenda("assessor_venda_vn")).toBe(true);
    expect(esAssessorVenda("assessor_venda_vo")).toBe(true);
    expect(esAssessorVenda("cap_vendes_vn")).toBe(false);
    expect(esAssessorVenda(null)).toBe(false);
    expect(esCarrec("altres")).toBe(true);
    expect(esCarrec("x")).toBe(false);
  });

  it("data màxima = alta + 7 dies naturals (canvi de mes i d'any)", () => {
    expect(dataMaximaAssessor("2026-12-03")).toBe("2026-12-10");
    expect(dataMaximaAssessor("2026-12-28")).toBe("2027-01-04");
  });

  it("límit a la sol·licitud", () => {
    expect(errorLimitAssessor("2026-12-03", null)).toBe("falta");
    expect(errorLimitAssessor("2026-12-03", "2026-12-08")).toBeNull();
    expect(errorLimitAssessor("2026-12-03", "2026-12-10")).toBeNull();
    expect(errorLimitAssessor("2026-12-03", "2026-12-15")).toBe("massa");
  });

  it("a l'Avís, un Validador, Cap de postvenda o Administració no té límit", () => {
    expect(teLimitAssessor("assessor_venda_vo", ["sollicitant"])).toBe(true);
    expect(teLimitAssessor("assessor_venda_vo", ["sollicitant", "validador"])).toBe(false);
    expect(teLimitAssessor("assessor_venda_vn", ["cap_postvenda"])).toBe(false);
    expect(teLimitAssessor("assessor_venda_vn", ["administracio"])).toBe(false);
    expect(teLimitAssessor("cap_taller", ["sollicitant"])).toBe(false);
    expect(teLimitAssessor(null, ["sollicitant"])).toBe(false);
  });
});
