import { describe, expect, it } from "vitest";
import { missatgeErrorSollicitud, situacioVehicle, sollicitudSchema, type Sollicitud } from "./regles";
import { t } from "@/lib/textos";

const s = (estat: Sollicitud["estat"], id = estat): Sollicitud => ({
  id,
  vehicle_id: "v",
  data_baixa: "2026-12-20",
  motiu: null,
  estat,
  comentari: null,
  created_at: "2026-12-15T10:00:00Z",
  resolt_at: null,
});

describe("situacioVehicle", () => {
  it("una baixa en curs mana", () => {
    expect(situacioVehicle("assegurat", { data_baixa: "2026-12-31" }, [s("pendent")])).toEqual({
      tipus: "baixa_en_curs",
      data: "2026-12-31",
    });
  });
  it("mostra la pendent", () => {
    expect(situacioVehicle("assegurat", null, [s("pendent")]).tipus).toBe("pendent");
  });
  it("pot demanar i mostra l'última rebutjada", () => {
    expect(situacioVehicle("assegurat", null, [s("rebutjada")])).toEqual({ tipus: "pot_demanar", rebutjada: s("rebutjada") });
    expect(situacioVehicle("assegurat", null, [s("cancelada"), s("rebutjada")])).toEqual({ tipus: "pot_demanar", rebutjada: null });
    expect(situacioVehicle("assegurat", null, [])).toEqual({ tipus: "pot_demanar", rebutjada: null });
  });
  it("no pot si el vehicle no és assegurat", () => {
    expect(situacioVehicle("enviat", null, []).tipus).toBe("no_pot");
  });
});

describe("sollicitudSchema", () => {
  it("valida data i motiu", () => {
    const id = "6f1c1d3e-2b8a-4c1e-9a7d-1f2e3d4c5b6a";
    expect(sollicitudSchema.safeParse({ id, dataBaixa: "2026-12-20", motiu: "venut" }).success).toBe(true);
    expect(sollicitudSchema.safeParse({ id, dataBaixa: "2026-02-30" }).success).toBe(false);
    expect(sollicitudSchema.safeParse({ id, dataBaixa: "2026-12-20", motiu: "x".repeat(501) }).success).toBe(false);
  });
});

describe("missatgeErrorSollicitud", () => {
  const e = t.elsMeusVehicles.errors;
  it("tradueix els errors de la base de dades", () => {
    expect(missatgeErrorSollicitud({ code: "42501" })).toBe(e.permis);
    expect(missatgeErrorSollicitud({ message: "ja_sollicitada" })).toBe(e.jaSollicitada);
    expect(missatgeErrorSollicitud({ message: "ja_baixa" })).toBe(e.jaBaixa);
    expect(missatgeErrorSollicitud({ message: "sollicitud_resolta" })).toBe(e.resolta);
    expect(missatgeErrorSollicitud({ message: "altre" })).toBe(e.generic);
  });
});
