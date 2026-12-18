import { describe, expect, it, vi } from "vitest";
import { decideixEnviament, enviaEnDuesFases, programatsQueToquen } from "./programats";

describe("decideixEnviament", () => {
  it("data futura → es programa", () => {
    expect(decideixEnviament("2027-02-28", "2026-12-18")).toBe("programa");
  });
  it("avui o passada → s'envia ara", () => {
    expect(decideixEnviament("2026-12-18", "2026-12-18")).toBe("ara");
    expect(decideixEnviament("2026-12-01", "2026-12-18")).toBe("ara");
  });
});

describe("programatsQueToquen", () => {
  it("només els de data <= avui, ordenats per data", () => {
    const l = [{ d: "2026-12-19" }, { d: "2026-12-18" }, { d: "2026-12-10" }];
    expect(programatsQueToquen(l, (x) => x.d, "2026-12-18").map((x) => x.d)).toEqual(["2026-12-10", "2026-12-18"]);
  });
});

const fases = (over: Partial<Parameters<typeof enviaEnDuesFases>[0]> = {}) => {
  const f = {
    reserva: vi.fn(async () => true),
    envia: vi.fn(async () => {}),
    confirma: vi.fn(async () => {}),
    descarta: vi.fn(async () => {}),
    esIncert: (e: unknown) => e === "incert",
    registra: () => {},
    ...over,
  };
  return f;
};

describe("enviaEnDuesFases", () => {
  it("reserva → envia → confirma", async () => {
    const f = fases();
    expect(await enviaEnDuesFases(f)).toBe("enviada");
    expect(f.confirma).toHaveBeenCalled();
    expect(f.descarta).not.toHaveBeenCalled();
  });
  it("sense reserva (ja no toca o una altra crida) no envia res", async () => {
    const f = fases({ reserva: vi.fn(async () => false) });
    expect(await enviaEnDuesFases(f)).toBe("en_curs");
    expect(f.envia).not.toHaveBeenCalled();
  });
  it("error segur: descarta la reserva (torna a quedar programat)", async () => {
    const f = fases({ envia: vi.fn(async () => Promise.reject(new Error("no"))) });
    expect(await enviaEnDuesFases(f)).toBe("fallida");
    expect(f.descarta).toHaveBeenCalled();
    expect(f.confirma).not.toHaveBeenCalled();
  });
  it("error incert: no es descarta ni es confirma", async () => {
    const f = fases({ envia: vi.fn(async () => Promise.reject("incert")) });
    expect(await enviaEnDuesFases(f)).toBe("incerta");
    expect(f.descarta).not.toHaveBeenCalled();
    expect(f.confirma).not.toHaveBeenCalled();
  });
  it("enviat però no desat: incerta i mai es descarta", async () => {
    const f = fases({ confirma: vi.fn(async () => Promise.reject(new Error("bd"))) });
    expect(await enviaEnDuesFases(f)).toBe("incerta");
    expect(f.descarta).not.toHaveBeenCalled();
  });
});
