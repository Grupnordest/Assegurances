import { describe, expect, it } from "vitest";
import { despesaVehicle, diesAssegurat, periode, resum, type VehicleDespesa } from "./despesa";

const v = (o: Partial<VehicleDespesa>): VehicleDespesa => ({
  id: "1",
  matricula: "1234ABC",
  marca_model: null,
  departament: "vn",
  responsable_nom: null,
  data_alta: "2026-01-01",
  data_fi: null,
  prima_total: 365,
  ...o,
});
const MARC = periode({ mes: "2026-03" }, "2026-12-07");

describe("periode", () => {
  it("mes vàlid", () => expect(MARC).toEqual({ tipus: "mes", valor: "2026-03", inici: "2026-03-01", fi: "2026-03-31" }));
  it("any", () => expect(periode({ any: "2026" }, "2026-12-07")).toMatchObject({ inici: "2026-01-01", fi: "2026-12-31" }));
  it("mes incorrecte → mes actual", () => expect(periode({ mes: "2026-13" }, "2026-12-07").valor).toBe("2026-12"));
  it("febrer de traspàs", () => expect(periode({ mes: "2028-02" }, "2026-12-07").fi).toBe("2028-02-29"));
});

describe("despesaVehicle", () => {
  it("tot el mes", () => expect(despesaVehicle(v({}), MARC.inici, MARC.fi)).toBe(31));
  it("alta a mig mes", () => expect(despesaVehicle(v({ data_alta: "2026-03-10" }), MARC.inici, MARC.fi)).toBe(22));
  it("baixa a mig mes: el dia de baixa no compta", () =>
    expect(despesaVehicle(v({ data_fi: "2026-03-11" }), MARC.inici, MARC.fi)).toBe(10));
  it("fora del període", () => {
    expect(despesaVehicle(v({ data_alta: "2026-04-01" }), MARC.inici, MARC.fi)).toBe(0);
    expect(despesaVehicle(v({ data_fi: "2026-02-20" }), MARC.inici, MARC.fi)).toBe(0);
  });
  it("baixa anterior o igual a l'alta → 0 dies", () =>
    expect(diesAssegurat(v({ data_alta: "2026-03-10", data_fi: "2026-03-10" }), MARC.inici, MARC.fi)).toBe(0));
  it("sense prima o sense alta → null", () => {
    expect(despesaVehicle(v({ prima_total: null }), MARC.inici, MARC.fi)).toBeNull();
    expect(despesaVehicle(v({ data_alta: null }), MARC.inici, MARC.fi)).toBeNull();
  });
  it("prima en text (numeric de Postgres)", () => expect(despesaVehicle(v({ prima_total: "365.00" }), MARC.inici, MARC.fi)).toBe(31));
});

describe("resum", () => {
  const vehicles = [
    v({ id: "a" }),
    v({ id: "b", departament: null, prima_total: 730 }),
    v({ id: "c", prima_total: null }),
    v({ id: "d", data_alta: "2027-01-01" }),
  ];

  it("agrupa per departament i posa els nuls a Sense assignar", () => {
    const r = resum(vehicles, MARC);
    expect(r.files.vn.total).toBe(31);
    expect(r.files.sense.total).toBe(62);
    expect(r.total).toBe(93);
    expect(r.detall.map((d) => d.vehicle.id)).toEqual(["a", "b", "c"]);
    expect(r.detall.find((d) => d.vehicle.id === "c")?.import).toBeNull();
  });

  it("any: els mesos sumen el total i es divideix per 365 als anys de traspàs", () => {
    const r = resum([v({ data_alta: "2028-01-01", prima_total: 100 })], periode({ any: "2028" }, "2026-12-07"));
    expect(r.mesos).toHaveLength(12);
    expect(r.total).toBe(Math.round(r.totalPerMes.reduce((s, x) => s + x, 0) * 100) / 100);
    expect(r.detall[0].dies).toBe(366);
    expect(r.files.vn.total).toBeCloseTo((100 * 366) / 365, 1);
  });
});
