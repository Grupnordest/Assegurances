import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const enviats: { assumpte: string; adjunts: string[]; to?: string[] }[] = [];
let falla: "cap" | "segur" | "incert" = "cap";
let confirmaFalla = false;
vi.mock("../correu/graph", () => {
  class ErrorCorreu extends Error {
    constructor(m: string, public incert: boolean) {
      super(m);
    }
  }
  return {
    ErrorCorreu,
    configCorreu: () => ({ signatura: "Nuri", proassa: ["proassa@example.com"] }),
    enviaCorreu: vi.fn(async (c: { assumpte: string }, adjunts: { nom: string }[] = [], dest?: { to: string[] }) => {
      if (falla === "segur") throw new ErrorCorreu("no", false);
      if (falla === "incert") throw new ErrorCorreu("?", true);
      enviats.push({ assumpte: c.assumpte, adjunts: adjunts.map((a) => a.nom), to: dest?.to });
    }),
  };
});
vi.mock("../correu/config", () => ({ destinatarisProassa: () => ({ to: ["proassa@example.com"], cc: [] }) }));
vi.mock("../documents", () => ({ descarregaPdf: async () => new Uint8Array([1, 2, 3]) }));

import { enviaProgramats } from "./servidor";

/** Client Supabase fals: retorna les files donades i registra les RPC. */
function clientFals(altes: object[], baixes: object[], base: object | null = BASE) {
  const rpcs: string[] = [];
  const args: Record<string, Record<string, unknown>> = {};
  /** Filtres aplicats a cada taula ("eq:estat=enviat", "order:created_at"…). */
  const filtres: Record<string, string[]> = {};
  const consulta = (taula: string, files: object[]) => {
    const q: Record<string, unknown> = {};
    const f = (filtres[taula] ??= []);
    for (const m of ["select", "lte", "is", "in", "update"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => (f.push(`eq:${c}=${v}`), q);
    q.order = (c: string) => (f.push(`order:${c}`), q);
    q.limit = (n: number) => (f.push(`limit:${n}`), q);
    q.returns = async () => ({ data: files, error: null });
    q.maybeSingle = async () => ({ data: base, error: null });
    q.then = (r: (x: unknown) => unknown) => r({ data: null, error: null });
    return q;
  };
  return {
    rpcs,
    args,
    filtres,
    from: (t: string) => consulta(t, t === "vehicles_assegurats" ? altes : t === "baixes" ? baixes : []),
    rpc: async (fn: string, a: Record<string, unknown>) => {
      rpcs.push(fn);
      args[fn] = a;
      if (fn === "confirma_enviament_flota" && confirmaFalla) return { data: null, error: { message: "bd" } };
      return { data: fn.startsWith("reserva_") ? true : fn === "prepara_alta_flota_registre" ? "reg1" : null, error: null };
    },
  };
}

/** Última llista enviada a Proassa (flota_enviaments). */
const BASE = { id: "env0", vehicles: [{ matricula: "S6445BCM", marca: "VARIOS MULTIMARCA", tipo: "PLACAS" }, { matricula: "2222BBB", marca: "SEAT", tipo: "TURISMO" }] };

const alta = {
  id: "a1",
  matricula: "1111AAA",
  marca_model: "Seat Ibiza",
  color: null,
  vin: null,
  cobertura: "tot_risc",
  data_alta: "2026-12-18",
  fotos: ["altes/x/davant.jpg"],
  pc_path: "altes/x/pc.pdf",
  ft_path: "altes/x/ft.pdf",
};
const baixa = { id: "b1", data_baixa: "2026-12-18", vehicles_assegurats: { matricula: "8269NSX", marca_model: "Citroen C4" } };

describe("enviaProgramats (cron)", () => {
  beforeEach(() => {
    enviats.length = 0;
    falla = "cap";
    confirmaFalla = false;
  });

  it("envia l'alta a Masnou i l'alta Flota a Proassa amb l'Excel, confirma i avisa Administració", async () => {
    const c = clientFals([alta], [baixa]);
    const avisa = vi.fn(async () => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", avisa, "https://x");
    expect(r.altes).toEqual([{ matricula: "1111AAA", resultat: "enviada" }]);
    expect(r.baixes).toEqual([{ matricula: "8269NSX", resultat: "enviada" }]);
    expect(c.rpcs).toEqual([
      "reserva_alta_programada",
      "confirma_alta_programada",
      "reserva_baixa_programada",
      "prepara_alta_flota_registre",
      "confirma_enviament_flota",
      "marca_alta_flota",
    ]);
    const proassa = enviats.find((e) => e.assumpte.includes("Alta flota VO"))!;
    expect(proassa.to).toEqual(["proassa@example.com"]);
    expect(proassa.adjunts).toEqual(["ALTA FLOTA VO 8269NSX.xlsx"]);
    expect(avisa).toHaveBeenCalledOnce();
    // Base: l'últim enviament vàlid (enviat, no de proves); Excel = base + vehicle nou + fila fixa, ordenat.
    expect(c.filtres.flota_enviaments).toEqual(
      expect.arrayContaining(["eq:estat=enviat", "eq:proves=false", "order:created_at", "limit:1"]),
    );
    const reg = c.args.prepara_alta_flota_registre;
    expect(reg.p_base).toBe("env0");
    expect(reg.p_baixa).toBe("b1");
    expect(reg.p_matricula).toBe("8269NSX");
    expect(reg.p_vehicles).toEqual([
      { matricula: "2222BBB", marca: "SEAT", tipo: "TURISMO" },
      { matricula: "8269NSX", marca: "CITROËN", tipo: "TURISMO" },
      { matricula: "S6445BCM", marca: "VARIOS MULTIMARCA", tipo: "PLACAS" },
    ]);
  });

  it("si el correu segur que no surt, torna a programar", async () => {
    falla = "segur";
    const c = clientFals([alta], [baixa]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", async () => {}, "https://x");
    expect(r.altes[0].resultat).toBe("fallida");
    expect(r.baixes[0].resultat).toBe("fallida");
    expect(c.rpcs).toContain("torna_programar_alta");
    expect(c.rpcs).toContain("torna_programar_baixa");
    expect(c.rpcs).toContain("descarta_enviament_flota");
  });

  it("sense cap llista de Flota enviada, l'alta a Proassa no surt i torna a quedar programada", async () => {
    const c = clientFals([], [baixa], null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", async () => {}, "https://x");
    expect(r.baixes[0].resultat).toBe("fallida");
    expect(enviats).toHaveLength(0);
    expect(c.rpcs).toEqual(["reserva_baixa_programada", "torna_programar_baixa"]);
  });

  it("si no se sap, no es torna a programar ni es confirma", async () => {
    falla = "incert";
    const c = clientFals([], [baixa]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", async () => {}, "https://x");
    expect(r.baixes[0].resultat).toBe("incerta");
    // L'enviament de flota queda 'enviant' (es resol a mà): no es descarta ni es confirma.
    expect(c.rpcs).toEqual(["reserva_baixa_programada", "prepara_alta_flota_registre"]);
  });

  it("enviat però sense registre a flota_enviaments: incerta i no es marca la baixa", async () => {
    confirmaFalla = true;
    const c = clientFals([], [baixa]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", async () => {}, "https://x");
    expect(r.baixes[0].resultat).toBe("incerta");
    expect(c.rpcs).not.toContain("marca_alta_flota");
    expect(c.rpcs).not.toContain("torna_programar_baixa");
  });

  it("sense res programat per avui no envia res ni avisa", async () => {
    const avisa = vi.fn(async () => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await enviaProgramats(clientFals([], []) as any, "2026-12-18", avisa, "https://x");
    expect(avisa).not.toHaveBeenCalled();
  });
});
