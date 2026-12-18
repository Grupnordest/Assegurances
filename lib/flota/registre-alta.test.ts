import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let falla: "cap" | "segur" | "incert" = "cap";
const enviats: string[] = [];
vi.mock("../correu/graph", () => {
  class ErrorCorreu extends Error {
    constructor(m: string, public incert: boolean) {
      super(m);
    }
  }
  return {
    ErrorCorreu,
    configCorreu: () => ({ signatura: "Nuri", proves: null }),
    enviaCorreu: vi.fn(async (c: { assumpte: string }) => {
      if (falla === "segur") throw new ErrorCorreu("no", false);
      if (falla === "incert") throw new ErrorCorreu("?", true);
      enviats.push(c.assumpte);
    }),
  };
});
vi.mock("../correu/config", () => ({ destinatarisProassa: () => ({ to: ["proassa@example.com"], cc: [] }) }));

import { enviaAltaFlotaAmbRegistre, SenseBaseFlota } from "./registre-alta";

const BASE = { id: "env0", vehicles: [{ matricula: "S6445BCM", marca: "VARIOS MULTIMARCA", tipo: "PLACAS" }] };

/** Client fals: registres previs de la baixa, base i resultat de la confirmació. */
function client(o: { previs?: { estat: string }[]; base?: object | null; confirmaFalla?: boolean } = {}) {
  const rpcs: string[] = [];
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  q.returns = async () => ({ data: o.previs ?? [], error: null });
  q.maybeSingle = async () => ({ data: o.base === undefined ? BASE : o.base, error: null });
  return {
    rpcs,
    from: () => q,
    rpc: async (fn: string) => {
      rpcs.push(fn);
      if (fn === "confirma_enviament_flota" && o.confirmaFalla) return { data: null, error: { message: "bd" } };
      return { data: fn === "prepara_alta_flota_registre" ? "reg1" : null, error: null };
    },
  };
}
const p = { baixaId: "b1", matricula: "8269NSX", marcaModel: "Citroen C4", data: "2026-12-18" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crida = (c: ReturnType<typeof client>) => enviaAltaFlotaAmbRegistre(c as any, p);

describe("enviaAltaFlotaAmbRegistre", () => {
  beforeEach(() => {
    falla = "cap";
    enviats.length = 0;
  });

  it("reserva, envia i confirma el registre", async () => {
    const c = client();
    expect(await crida(c)).toEqual({ registrat: true });
    expect(c.rpcs).toEqual(["prepara_alta_flota_registre", "confirma_enviament_flota"]);
    expect(enviats).toHaveLength(1);
  });
  it("si ja hi ha un registre 'enviat' de la baixa, no torna a enviar", async () => {
    const c = client({ previs: [{ estat: "enviat" }] });
    expect(await crida(c)).toEqual({ registrat: true });
    expect(c.rpcs).toEqual([]);
    expect(enviats).toHaveLength(0);
  });
  it("si n'hi ha un 'enviant' (incert), no envia i llança", async () => {
    await expect(crida(client({ previs: [{ estat: "enviant" }] }))).rejects.toThrow();
    expect(enviats).toHaveLength(0);
  });
  it("sense cap llista enviada a Proassa, no envia", async () => {
    await expect(crida(client({ base: null }))).rejects.toBeInstanceOf(SenseBaseFlota);
    expect(enviats).toHaveLength(0);
  });
  it("error segur: descarta el registre", async () => {
    falla = "segur";
    const c = client();
    await expect(crida(c)).rejects.toThrow();
    expect(c.rpcs).toEqual(["prepara_alta_flota_registre", "descarta_enviament_flota"]);
  });
  it("error incert: el registre queda 'enviant'", async () => {
    falla = "incert";
    const c = client();
    await expect(crida(c)).rejects.toThrow();
    expect(c.rpcs).toEqual(["prepara_alta_flota_registre"]);
  });
  it("si no es pot confirmar el registre, ho diu (registrat: false)", async () => {
    expect(await crida(client({ confirmaFalla: true }))).toEqual({ registrat: false });
  });
});
