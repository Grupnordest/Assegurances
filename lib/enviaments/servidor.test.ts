import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const enviats: { assumpte: string; adjunts: string[]; to?: string[] }[] = [];
let falla: "cap" | "segur" | "incert" = "cap";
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
function clientFals(altes: object[], baixes: object[]) {
  const rpcs: string[] = [];
  const consulta = (files: object[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "lte", "is", "in", "update"]) q[m] = () => q;
    q.returns = async () => ({ data: files, error: null });
    q.then = (r: (x: unknown) => unknown) => r({ data: null, error: null });
    return q;
  };
  return {
    rpcs,
    from: (t: string) => consulta(t === "vehicles_assegurats" ? altes : t === "baixes" ? baixes : []),
    rpc: async (fn: string) => {
      rpcs.push(fn);
      return { data: fn.startsWith("reserva_") ? true : null, error: null };
    },
  };
}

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
  });

  it("envia l'alta a Masnou i l'alta Flota a Proassa amb l'Excel, confirma i avisa Administració", async () => {
    const c = clientFals([alta], [baixa]);
    const avisa = vi.fn(async () => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", avisa, "https://x");
    expect(r.altes).toEqual([{ matricula: "1111AAA", resultat: "enviada" }]);
    expect(r.baixes).toEqual([{ matricula: "8269NSX", resultat: "enviada" }]);
    expect(c.rpcs).toEqual(["reserva_alta_programada", "confirma_alta_programada", "reserva_baixa_programada", "marca_alta_flota"]);
    const proassa = enviats.find((e) => e.assumpte.includes("Alta flota VO"))!;
    expect(proassa.to).toEqual(["proassa@example.com"]);
    expect(proassa.adjunts).toEqual(["ALTA FLOTA VO 8269NSX.xlsx"]);
    expect(avisa).toHaveBeenCalledOnce();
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
  });

  it("si no se sap, no es torna a programar ni es confirma", async () => {
    falla = "incert";
    const c = clientFals([], [baixa]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await enviaProgramats(c as any, "2026-12-18", async () => {}, "https://x");
    expect(r.baixes[0].resultat).toBe("incerta");
    expect(c.rpcs).toEqual(["reserva_baixa_programada"]);
  });

  it("sense res programat per avui no envia res ni avisa", async () => {
    const avisa = vi.fn(async () => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await enviaProgramats(clientFals([], []) as any, "2026-12-18", avisa, "https://x");
    expect(avisa).not.toHaveBeenCalled();
  });
});
