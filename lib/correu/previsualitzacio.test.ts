import { describe, expect, it } from "vitest";
import { correuBaixa } from "./plantilles";
import { calConfirmar, previsualitza } from "./previsualitzacio";

const correu = correuBaixa({ matricula: "0246NSZ", dataBaixa: "2026-11-25", signatura: "Nuri" });
const dest = { to: ["principal@example.com"], cc: ["nuri@example.com"] };

const fd = (empremta?: string) => {
  const f = new FormData();
  if (empremta) f.set("empremta", empremta);
  return f;
};

describe("previsualitza", () => {
  it("mostra assumpte, destinataris, adjunts i cos tal com sortiran", () => {
    const p = previsualitza({ proves: null }, correu, dest, ["POL. 0246NSZ.pdf"]);
    expect(p).toMatchObject({
      assumpte: correu.assumpte,
      cos: correu.cos,
      to: dest.to,
      cc: dest.cc,
      adjunts: ["POL. 0246NSZ.pdf"],
      proves: false,
    });
  });

  it("marca el mode de proves", () => {
    expect(previsualitza({ proves: "roger@example.com" }, correu, { to: ["roger@example.com"], cc: [] }).proves).toBe(true);
  });

  it("l'empremta canvia si canvia el cos, l'assumpte, els destinataris o els adjunts", () => {
    const base = previsualitza({ proves: null }, correu, dest).empremta;
    const altres = [
      previsualitza({ proves: null }, { ...correu, cos: correu.cos + "." }, dest),
      previsualitza({ proves: null }, { ...correu, assumpte: "x" }, dest),
      previsualitza({ proves: null }, correu, { to: dest.to, cc: [] }),
      previsualitza({ proves: null }, correu, dest, ["a.pdf"]),
    ].map((p) => p.empremta);
    for (const e of altres) expect(e).not.toBe(base);
    expect(previsualitza({ proves: null }, correu, dest).empremta).toBe(base);
  });
});

describe("calConfirmar", () => {
  const p = previsualitza({ proves: null }, correu, dest);
  it("cal confirmar si el formulari no porta empremta o en porta una altra", () => {
    expect(calConfirmar(fd(), p)).toBe(true);
    expect(calConfirmar(fd("00000000"), p)).toBe(true);
  });
  it("no cal si l'usuari ha confirmat aquest correu exacte", () => {
    expect(calConfirmar(fd(p.empremta), p)).toBe(false);
  });
});

describe("previsualitza amb enviament programat", () => {
  it("mostra «S'enviarà el dd/mm» i canvia l'empremta", () => {
    const c = { assumpte: "A", cos: "B" };
    const d = { to: ["x@example.com"], cc: [] };
    const ara = previsualitza({ proves: null }, c, d);
    const prog = previsualitza({ proves: null }, c, d, [], "S'enviarà el 28/02");
    expect(prog.programat).toBe("S'enviarà el 28/02");
    expect(ara.programat).toBeUndefined();
    expect(prog.empremta).not.toBe(ara.empremta);
  });
});
