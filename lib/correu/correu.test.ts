import { describe, expect, it } from "vitest";
import { destinataris, destinatarisAvis, destinatarisProassa, esRemitentProassa, llegeixConfigCorreu } from "./config";
import {
  avisResolucioAlta,
  correuAlta,
  correuAltaFlotaAvis,
  correuAltaFlotaAxa,
  correuAnullacio,
  correuBaixa,
  correuBaixesRelacio,
  correuEstocProassa, correuReclamacioExtorns, correuResumIncidencies } from "./plantilles";

const ENTORN = {
  AZURE_TENANT_ID: "tenant",
  MS_GRAPH_CLIENT_ID: "client",
  MS_GRAPH_CLIENT_SECRET: "secret",
  CORREU_REMITENT: "assegurances@example.com",
  CORREU_GESTOR_PRINCIPAL: "principal@example.com",
  CORREU_GESTOR_SUPLENT: "suplent@example.com",
  CORREU_COPIA_ADMIN: "assegurances@example.com",
  CORREU_SIGNATURA: "Nuri",
};

describe("correuBaixa", () => {
  it("segueix el format d'Administració i adjunta la relació de Flota AXA", () => {
    const c = correuBaixa({ matricula: "0246NSZ", dataBaixa: "2026-11-25", signatura: "Nuri" });
    expect(c.assumpte).toBe("Baixa flota tot risc – 0246NSZ");
    expect(c.cos).toBe(
      "Bones,\n\nSol·licitem la baixa de la matrícula 0246NSZ amb data 25/11/2026.\nAdjunto relació de Flota AXA on consta assegurat.\n\nSalutacions\nNuri",
    );
  });
});

describe("correuAltaFlotaAxa", () => {
  it("demana l'alta a la Flota VO amb marca, matrícula i data", () => {
    const c = correuAltaFlotaAxa({ matricula: "4169GJP", marcaModel: "Seat Ibiza", data: "2026-12-15", signatura: "Nuri" });
    expect(c.assumpte).toBe("Alta flota VO – 4169GJP");
    expect(c.cos).toContain("SEAT IBIZA\nMatrícula: 4169GJP · Fecha de alta: 15/12/2026");
    expect(c.cos.endsWith("Nuri")).toBe(true);
  });

  it("sense marca no deixa cap línia buida", () => {
    const c = correuAltaFlotaAxa({ matricula: "4169GJP", marcaModel: null, data: "2026-12-15", signatura: "Nuri" });
    expect(c.cos).toContain("del vehículo:\nMatrícula: 4169GJP");
  });
});

describe("correuAltaFlotaAvis", () => {
  it("diu si l'alta ha sortit o s'ha d'enviar des de la fila", () => {
    const p = { matricula: "4169GJP", dataBaixa: "2026-12-15", qui: "Anna", enllac: "https://x/admin/vehicles" };
    expect(correuAltaFlotaAvis({ ...p, resultat: "enviada" }).assumpte).toBe("Alta a Flota AXA enviada – 4169GJP");
    const f = correuAltaFlotaAvis({ ...p, resultat: "fallida" });
    expect(f.assumpte).toBe("Alta a Flota AXA no enviada – 4169GJP");
    expect(f.cos).toContain("Envia-la des de la fila del vehicle.");
    expect(correuAltaFlotaAvis({ ...p, resultat: "incerta" }).cos).toContain("Elements enviats");
  });
});

describe("correuBaixesRelacio", () => {
  it("resumeix les enviades i les que cal revisar", () => {
    const c = correuBaixesRelacio({
      dataRelacio: "2026-12-11",
      enviades: [{ matricula: "4169GJP", dataBaixa: "2026-12-11" }],
      fallides: ["1111AAA"],
      incertes: [],
      enllac: "https://x",
    });
    expect(c.assumpte).toBe("Baixes enviades a la corredoria: 1 · 1 per revisar");
    expect(c.cos).toContain("- 4169GJP · baixa 11/12/2026");
    expect(c.cos).toContain("- 1111AAA");
    expect(c.cos).not.toContain("No sabem si han sortit");
  });
});

describe("correuAnullacio", () => {
  it("diu matrícula, data i que el vehicle continua assegurat", () => {
    const c = correuAnullacio({ matricula: "0246NSZ", dataBaixa: "2026-11-25", signatura: "Nuri" });
    expect(c.assumpte).toBe("Anul·lació baixa flota tot risc – 0246NSZ");
    expect(c.cos).toContain("anul·leu la baixa de la matrícula 0246NSZ amb data 25/11/2026");
    expect(c.cos).toContain("El vehicle continua assegurat.");
  });
});

describe("configuració i destinataris", () => {
  it("principal, amb el suplent i Administració en còpia", () => {
    const r = llegeixConfigCorreu(ENTORN);
    expect(r.ok && destinataris(r.config)).toEqual({
      to: ["principal@example.com"],
      cc: ["suplent@example.com", "assegurances@example.com"],
    });
  });

  it("mode de proves: només l'adreça de proves, sense còpies", () => {
    const r = llegeixConfigCorreu({ ...ENTORN, CORREU_PROVES: "proves@example.com" });
    expect(r.ok && destinataris(r.config)).toEqual({ to: ["proves@example.com"], cc: [] });
  });

  it("diu quines variables obligatòries falten", () => {
    expect(llegeixConfigCorreu({ ...ENTORN, MS_GRAPH_CLIENT_SECRET: " ", CORREU_REMITENT: undefined })).toEqual({
      ok: false,
      falten: ["MS_GRAPH_CLIENT_SECRET", "CORREU_REMITENT"],
    });
  });

  it("accepta diverses adreces separades per comes i treu repetides", () => {
    const r = llegeixConfigCorreu({
      ...ENTORN,
      CORREU_GESTOR_SUPLENT: "a@example.com, b@example.com;Assegurances@example.com",
    });
    expect(r.ok && destinataris(r.config).cc).toEqual(["a@example.com", "b@example.com", "assegurances@example.com"]);
  });

  it("signatura per defecte i còpies opcionals", () => {
    const r = llegeixConfigCorreu({ ...ENTORN, CORREU_SIGNATURA: "", CORREU_GESTOR_SUPLENT: "", CORREU_COPIA_ADMIN: "" });
    expect(r.ok && r.config.signatura).toBe("Administració");
    expect(r.ok && destinataris(r.config).cc).toEqual([]);
  });
});

describe("enviament d'estoc a Proassa", () => {
  it("destinataris: Proassa amb còpia a Administració; en proves només proves; sense adreça → null", () => {
    const amb = llegeixConfigCorreu({ ...ENTORN, CORREU_PROASSA: "flota@example.com" });
    expect(amb.ok && destinatarisProassa(amb.config)).toEqual({ to: ["flota@example.com"], cc: ["assegurances@example.com"] });
    const proves = llegeixConfigCorreu({ ...ENTORN, CORREU_PROASSA: "flota@example.com", CORREU_PROVES: "jo@example.com" });
    expect(proves.ok && destinatarisProassa(proves.config)).toEqual({ to: ["jo@example.com"], cc: [] });
    const dues = llegeixConfigCorreu({ ...ENTORN, CORREU_PROASSA: "Flota@example.com; altra@example.com" });
    expect(dues.ok && destinatarisProassa(dues.config)?.to).toEqual(["flota@example.com", "altra@example.com"]);
    const sense = llegeixConfigCorreu(ENTORN);
    expect(sense.ok && destinatarisProassa(sense.config)).toBeNull();
  });

  it("correu en castellà amb data i total, sense altes ni baixes", () => {
    const c = correuEstocProassa({ data: "2026-11-18", total: 270, signatura: "Nuri" });
    expect(c.assumpte).toContain("18/11/2026");
    expect(c.cos).toContain("a fecha 18/11/2026 (270 vehículos)");
    expect(c.cos).not.toMatch(/Altes|Baixes/);
  });
});

describe("circuit d'altes", () => {
  it("correu d'alta en el format d'Administració", () => {
    const c = correuAlta({
      matricula: "1105NPT",
      marcaModel: "Renault Clio Techno E-Tech",
      color: "Rojo absoluto",
      vin: "VF1RJA00012345678",
      cobertura: "tot_risc",
      dataAlta: "2026-11-22",
    });
    expect(c.assumpte).toBe("Alta flota tot risc – 1105NPT");
    expect(c.cos).toContain("Sol·licitem una alta a la flota tot risc + fq 300 €");
    expect(c.cos).toContain("RENAULT CLIO TECHNO E-TECH\nROJO ABSOLUTO");
    expect(c.cos).toContain("Matrícula: 1105NPT · Data d'alta: 22/11/2026");
    expect(c.cos).toContain("Adjunto documentació.");
  });

  it("a tercers canvia la línia de la cobertura", () => {
    const c = correuAlta({ matricula: "X", marcaModel: null, color: null, vin: null, cobertura: "tercers", dataAlta: "2026-11-22" });
    expect(c.cos).toContain("Sol·licitem una alta a la flota a tercers");
  });

  it("avís de rebuig amb el motiu", () => {
    const c = avisResolucioAlta({ matricula: "X", validada: false, qui: "Jordi", motiuRebuig: "Ja en tenim prou", enllac: "u" });
    expect(c.assumpte).toBe("Alta rebutjada – X");
    expect(c.cos).toContain("Motiu: Ja en tenim prou.");
  });

  it("destinataris dels avisos: en proves només proves; sense adreces → null", () => {
    const proves = llegeixConfigCorreu({ ...ENTORN, CORREU_PROVES: "jo@example.com" });
    expect(proves.ok && destinatarisAvis(proves.config, ["a@x.com"])).toEqual({ to: ["jo@example.com"], cc: [] });
    const real = llegeixConfigCorreu(ENTORN);
    expect(real.ok && destinatarisAvis(real.config, ["A@x.com", "a@x.com"])).toEqual({ to: ["a@x.com"], cc: [] });
    expect(real.ok && destinatarisAvis(real.config, [])).toBeNull();
  });
});

describe("avisos", () => {
  it("Avís dels 7 dies amb els dos enllaços de resposta", async () => {
    const { correuAvis } = await import("./plantilles");
    const c = correuAvis({ tipus: "set_dies", matricula: "1105NPT", marcaModel: "Renault Clio", dataAlta: "2026-11-10", dataPrevista: null, enllac: "https://x/avis/T" });
    expect(c.assumpte).toBe("Assegurança del 1105NPT – cal una resposta");
    expect(c.cos).toContain("assegurat des del 10/11/2026");
    expect(c.cos).toContain("Ja es pot donar de baixa: https://x/avis/T?r=baixa");
    expect(c.cos).toContain("Encara el necessito fins a una data: https://x/avis/T?r=mante_fins");
  });

  it("VS: baixa o es manté; escalat diu qui no ha respost", async () => {
    const { correuAvis } = await import("./plantilles");
    const c = correuAvis({ tipus: "vs_12m", matricula: "X", marcaModel: null, dataAlta: null, dataPrevista: null, senseResposta: "Germán", enllac: "u" });
    expect(c.assumpte).toBe("Sense resposta: Assegurança del X – cal una resposta");
    expect(c.cos).toContain("Germán no ha respost");
    expect(c.cos).toContain("Es manté fins a una data: u?r=mante_fins");
  });
});

describe("correuResumIncidencies", () => {
  it("diu el nombre per tipus, la llista i l'enllaç", () => {
    const c = correuResumIncidencies({
      incidencies: [
        { tipus: "Avís sense resposta", matricula: "1111AAA", data: "2026-11-20" },
        { tipus: "Avís sense resposta", matricula: "2222BBB", data: "2026-11-21" },
        { tipus: "Enviament a Proassa fallit", data: "2026-11-25" },
      ],
      enllac: "https://app/admin/incidencies",
    });
    expect(c.assumpte).toBe("Incidències obertes: 3");
    expect(c.cos).toContain("- Avís sense resposta: 2");
    expect(c.cos).toContain("- Enviament a Proassa fallit: 1");
    expect(c.cos).toContain("20/11/2026  1111AAA  Avís sense resposta");
    expect(c.cos).toContain("25/11/2026  —  Enviament a Proassa fallit");
    expect(c.cos).toContain("https://app/admin/incidencies");
  });

  it("una sola incidència en singular", () => {
    const c = correuResumIncidencies({ incidencies: [{ tipus: "Vehicle sense Motiu", matricula: "3", data: "2026-11-01" }], enllac: "x" });
    expect(c.cos).toContain("Hi ha 1 incidència oberta:");
  });
});

describe("correuReclamacioExtorns", () => {
  it("llista matrícula, pòlissa, data de baixa i import esperat", () => {
    const c = correuReclamacioExtorns({
      files: [
        { matricula: "1234ABC", polissa: "500000001", dataBaixa: "2026-04-13", esperat: 130.25 },
        { matricula: "5678XYZ", polissa: null, dataBaixa: "2026-05-02", esperat: null },
      ],
      signatura: "Nuri",
    });
    expect(c.assumpte).toBe("Extorns pendents flota tot risc (2)");
    expect(c.cos).toBe(
      [
        "Bones,",
        "",
        "No ens consten liquidats els extorns d'aquestes 2 baixes:",
        "",
        "- 1234ABC · Pòlissa 500000001 · Baixa 13/04/2026 · Extorn esperat 130,25 €",
        "- 5678XYZ · Pòlissa — · Baixa 02/05/2026 · Extorn esperat pendent de prima",
        "",
        "Us agrairíem que ens digueu quan es liquidaran.",
        "",
        "Salutacions",
        "Nuri",
      ].join("\n"),
    );
  });
});

describe("esRemitentProassa", () => {
  const llista = ["@proassa.es", "flota@altre.com"];
  it("accepta el domini i l'adreça exacta, sense distingir majúscules", () => {
    expect(esRemitentProassa("Maria@Proassa.es", llista)).toBe(true);
    expect(esRemitentProassa("flota@altre.com", llista)).toBe(true);
  });
  it("rebutja altres remitents i subdominis falsos", () => {
    expect(esRemitentProassa("x@noproassa.es.evil.com", llista)).toBe(false);
    expect(esRemitentProassa("altra@altre.com", llista)).toBe(false);
    expect(esRemitentProassa("", llista)).toBe(false);
    expect(esRemitentProassa("x@proassa.es", [])).toBe(false);
  });
  it("llegeix CORREU_PROASSA_ENTRADA en minúscules", () => {
    const r = llegeixConfigCorreu({
      AZURE_TENANT_ID: "t", MS_GRAPH_CLIENT_ID: "c", MS_GRAPH_CLIENT_SECRET: "s",
      CORREU_REMITENT: "r@x.com", CORREU_GESTOR_PRINCIPAL: "g@x.com",
      CORREU_PROASSA_ENTRADA: "@Proassa.es; a@B.com",
    });
    expect(r.ok && r.config.proassaEntrada).toEqual(["@proassa.es", "a@b.com"]);
  });
});
