import { describe, expect, it } from "vitest";
import { interpretaConsulta } from "./resultat";

describe("interpretaConsulta", () => {
  it("tot risc amb estat, dates i responsable", () => {
    const r = interpretaConsulta({
      tipus: "masnou",
      cobertura: "tot_risc",
      estat: "assegurat",
      data_alta: "2026-11-20",
      data_prevista_baixa: "2026-12-10",
      responsable: "Marta",
    });
    expect(r.assegurat).toBe(true);
    expect(r.titol).toContain("Tot risc");
    expect(r.linies.join("\n")).toMatch(/Assegurat[\s\S]*20\/11\/2026[\s\S]*10\/12\/2026[\s\S]*Marta/);
  });

  it("tercers", () => {
    expect(interpretaConsulta({ tipus: "masnou", cobertura: "tercers", estat: "enviat" }).titol).toContain("Tercers");
  });

  it("flota VO amb la data de l'enviament", () => {
    const r = interpretaConsulta({ tipus: "flota", data_enviament: "2026-11-18T09:00:00+00:00" });
    expect(r.titol).toContain("Flota VO");
    expect(r.linies[0]).toContain("18/11/2026");
  });

  it("no assegurat: enllaç a demanar alta només si és a l'estoc", () => {
    expect(interpretaConsulta({ tipus: "cap", a_estoc: true })).toMatchObject({ assegurat: false, enllacAlta: true });
    expect(interpretaConsulta({ tipus: "cap", a_estoc: false }).enllacAlta).toBe(false);
  });
});
