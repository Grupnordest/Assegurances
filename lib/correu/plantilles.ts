/** Correus a la Corredoria (PRD FR-9 i anul·lació de FR-11). Format del que envia avui Administració. */

import { marcaModelPerCorredoria } from "@/lib/flota/autocaravana";

export type Correu = { assumpte: string; cos: string };

/** "YYYY-MM-DD" → "dd/mm/aaaa" */
export function dataCurta(data: string): string {
  return data.split("-").reverse().join("/");
}

/** Baixa a la corredoria: s'adjunta la Relació de Flota AXA on consta que el vehicle ja és a la Flota VO. */
export function correuBaixa(p: { matricula: string; dataBaixa: string; signatura: string }): Correu {
  return {
    assumpte: `Baixa flota tot risc – ${p.matricula}`,
    cos: [
      "Bones,",
      "",
      `Sol·licitem la baixa de la matrícula ${p.matricula} amb data ${dataCurta(p.dataBaixa)}.`,
      "Adjunto relació de Flota AXA on consta assegurat.",
      "",
      "Salutacions",
      p.signatura,
    ].join("\n"),
  };
}

/** Alta a la Flota AXA VO (Proassa) d'un vehicle que es dona de baixa de tot risc. Mateix idioma que l'enviament d'estoc. */
export function correuAltaFlotaAxa(p: { matricula: string; marcaModel: string | null; data: string; signatura: string }): Correu {
  return {
    assumpte: `Alta flota VO – ${p.matricula}`,
    cos: [
      "Buenos días,",
      "",
      "Os pedimos el alta en la póliza Flota VO del vehículo:",
      ...(p.marcaModel ? [marcaModelPerCorredoria(p.marcaModel)!.toUpperCase()] : []),
      `Matrícula: ${p.matricula} · Fecha de alta: ${dataCurta(p.data)}`,
      "",
      "Saludos,",
      p.signatura,
    ].join("\n"),
  };
}

export function correuAnullacio(p: { matricula: string; dataBaixa: string; signatura: string }): Correu {
  return {
    assumpte: `Anul·lació baixa flota tot risc – ${p.matricula}`,
    cos: [
      "Bones,",
      "",
      `Us demanem que anul·leu la baixa de la matrícula ${p.matricula} amb data ${dataCurta(p.dataBaixa)}.`,
      "El vehicle continua assegurat.",
      "",
      "Salutacions",
      p.signatura,
    ].join("\n"),
  };
}

/** Enviament de l'estoc a Proassa (Pòlissa Flota VO): data, total i matrícules que entren i surten. */
export function correuEstocProassa(p: { data: string; total: number; signatura: string }): Correu {
  return {
    assumpte: `Stock VO Grup Nordest ${dataCurta(p.data)} – póliza flota VO`,
    cos: [
      "Buenos días,",
      "",
      `Os adjuntamos el stock de vehículos de ocasión a fecha ${dataCurta(p.data)} (${p.total} vehículos).`,
      "",
      "Saludos,",
      p.signatura,
    ].join("\n"),
  };
}

/** Correu d'alta a la Corredoria (FR-8), en el format que envia avui Administració. */
export function correuAlta(p: {
  matricula: string;
  marcaModel: string | null;
  color: string | null;
  vin: string | null;
  cobertura: "tot_risc" | "tercers";
  dataAlta: string;
}): Correu {
  return {
    assumpte: `Alta flota tot risc – ${p.matricula}`,
    cos: [
      "Bon dia,",
      "",
      `Sol·licitem una alta a la flota ${p.cobertura === "tot_risc" ? "tot risc + fq 300 €" : "a tercers"}`,
      (marcaModelPerCorredoria(p.marcaModel) ?? "").toUpperCase(),
      (p.color ?? "").toUpperCase(),
      `Matrícula: ${p.matricula} · Data d'alta: ${dataCurta(p.dataAlta)}`,
      ...(p.vin ? [`Bastidor: ${p.vin}`] : []),
      "Adjunto documentació.",
      "",
      "Gràcies",
    ]
      .filter((l, i, a) => l !== "" || a[i - 1] !== "")
      .join("\n"),
  };
}

/** Avís als Validadors: hi ha una Sol·licitud d'alta per validar. */
export function avisSollicitudAlta(p: {
  matricula: string;
  marcaModel: string | null;
  motiu: string;
  sollicitant: string;
  dataAlta: string;
  enllac: string;
}): Correu {
  return {
    assumpte: `Alta per validar – ${p.matricula}`,
    cos: [
      "Hola,",
      "",
      `${p.sollicitant} demana assegurar el ${p.matricula}${p.marcaModel ? ` (${p.marcaModel})` : ""} a partir del ${dataCurta(p.dataAlta)}.`,
      `Motiu: ${p.motiu}.`,
      "",
      `Valida-la o rebutja-la aquí: ${p.enllac}`,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Avís al Sol·licitant: la seva Sol·licitud d'alta s'ha validat o rebutjat. */
export function avisResolucioAlta(p: {
  matricula: string;
  validada: boolean;
  qui: string;
  motiuRebuig?: string | null;
  enllac: string;
}): Correu {
  return {
    assumpte: `${p.validada ? "Alta validada" : "Alta rebutjada"} – ${p.matricula}`,
    cos: [
      "Hola,",
      "",
      p.validada
        ? `${p.qui} ha validat l'alta del ${p.matricula}. S'ha enviat a la corredoria; quan arribi la pòlissa, el vehicle quedarà assegurat.`
        : `${p.qui} ha rebutjat l'alta del ${p.matricula}. Motiu: ${p.motiuRebuig ?? "—"}.`,
      "",
      `Les teves sol·licituds: ${p.enllac}`,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Avís al Sol·licitant: ha arribat la pòlissa de Masnou i el vehicle ja està assegurat (FR-10). */
export function avisAssegurat(p: { matricula: string; sollicitant?: string | null; enllac: string }): Correu {
  return {
    assumpte: `Vehicle assegurat – ${p.matricula}`,
    cos: [
      p.sollicitant ? `Hola ${p.sollicitant},` : "Hola,",
      "",
      `Ha arribat la pòlissa del ${p.matricula}: el vehicle ja està assegurat a tot risc.`,
      "",
      `Les teves sol·licituds: ${p.enllac}`,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Avís a Administració: a una Sol·licitud d'alta li falten el PC i/o la FT. */
export function avisFaltenDocuments(p: { matricula: string; falten: string[]; sollicitant: string; enllac: string }): Correu {
  return {
    assumpte: `Falta documentació – alta ${p.matricula}`,
    cos: [
      "Hola,",
      "",
      `${p.sollicitant} ha demanat l'alta del ${p.matricula}, però falta: ${p.falten.join(" i ")}.`,
      "Sense aquests documents no es pot enviar a la corredoria.",
      "",
      `Afegeix-los aquí: ${p.enllac}`,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

export type TipusAvisCorreu = "set_dies" | "data_prevista" | "vs_12m" | "demo_4m" | "confirma_baixa";

/** Avís al Responsable (o escalat) amb els dos enllaços de resposta (FR-13, FR-14, FR-15, FR-16, FR-32). */
export function correuAvis(p: {
  tipus: TipusAvisCorreu;
  matricula: string;
  marcaModel: string | null;
  dataAlta: string | null;
  dataPrevista: string | null;
  /** confirma_baixa: data de la baixa programada. */
  dataBaixa?: string | null;
  /** Escalat: nom de qui no ha respost. */
  senseResposta?: string | null;
  enllac: string;
}): Correu {
  const vehicle = `${p.matricula}${p.marcaModel ? ` (${p.marcaModel})` : ""}`;
  const desDe = p.dataAlta ? ` des del ${dataCurta(p.dataAlta)}` : "";
  const pregunta = {
    set_dies: `El ${vehicle} està assegurat${desDe} i no té data prevista de baixa. Encara el necessiteu?`,
    data_prevista: `Ha arribat la data prevista de baixa del ${vehicle}${p.dataPrevista ? ` (${dataCurta(p.dataPrevista)})` : ""}. Es pot donar de baixa?`,
    vs_12m: `El VS ${vehicle} està assegurat${desDe}. El donem de baixa o es manté?`,
    demo_4m: `El ${vehicle} està assegurat${desDe} i no té data prevista de baixa. El donem de baixa o es manté?`,
    confirma_baixa: `La baixa del ${vehicle} està programada per al ${p.dataBaixa ? dataCurta(p.dataBaixa) : "—"}. Ho confirmes? Si no respons, la baixa s'enviarà aquell dia.`,
  }[p.tipus];
  const opcions =
    p.tipus === "confirma_baixa"
      ? [`- Sí, es dona de baixa aquell dia: ${p.enllac}?r=baixa`, `- No, canvia la data de baixa: ${p.enllac}?r=reprograma`]
      : p.tipus === "vs_12m"
      ? [`- Donar-lo de baixa: ${p.enllac}?r=baixa`, `- Es manté fins a una data: ${p.enllac}?r=mante_fins`]
      : p.tipus === "demo_4m"
        ? [`- Donar-lo de baixa: ${p.enllac}?r=baixa`, `- Es manté fins a una data: ${p.enllac}?r=mante_fins`]
        : [`- Ja es pot donar de baixa: ${p.enllac}?r=baixa`, `- Encara el necessito fins a una data: ${p.enllac}?r=mante_fins`];
  return {
    assumpte: `${p.senseResposta ? "Sense resposta: " : ""}Assegurança del ${p.matricula} – cal una resposta`,
    cos: [
      "Hola,",
      "",
      ...(p.senseResposta ? [`${p.senseResposta} no ha respost aquest avís; te'l fem arribar a tu.`, ""] : []),
      pregunta,
      "",
      ...opcions,
      "",
      "Cada enllaç obre una pàgina on pots triar la data abans de confirmar. Caduca d'aquí a 7 dies.",
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Import en euros amb coma decimal ("130,25 €"). */
const euros = (x: number) => `${x.toFixed(2).replace(".", ",")} €`;

/** Reclamació a la Corredoria dels extorns pendents (FR-25): una línia per baixa. */
export function correuReclamacioExtorns(p: {
  files: { matricula: string; polissa: string | null; dataBaixa: string; esperat: number | null }[];
  signatura: string;
}): Correu {
  return {
    assumpte: `Extorns pendents flota tot risc (${p.files.length})`,
    cos: [
      "Bones,",
      "",
      p.files.length === 1
        ? "No ens consta liquidat l'extorn d'aquesta baixa:"
        : `No ens consten liquidats els extorns d'aquestes ${p.files.length} baixes:`,
      "",
      ...p.files.map(
        (f) =>
          `- ${f.matricula} · Pòlissa ${f.polissa ?? "—"} · Baixa ${dataCurta(f.dataBaixa)} · Extorn esperat ${
            f.esperat === null ? "pendent de prima" : euros(f.esperat)
          }`,
      ),
      "",
      "Us agrairíem que ens digueu quan es liquidaran.",
      "",
      "Salutacions",
      p.signatura,
    ].join("\n"),
  };
}

/** Resum diari a Administració de les Incidències obertes (FR-17). `data` en ISO; `tipus` és el nom visible. */
export function correuResumIncidencies(p: {
  incidencies: { tipus: string; matricula?: string; data: string }[];
  enllac: string;
}): Correu {
  const n = p.incidencies.length;
  const perTipus = new Map<string, number>();
  for (const i of p.incidencies) perTipus.set(i.tipus, (perTipus.get(i.tipus) ?? 0) + 1);
  return {
    assumpte: `Incidències obertes: ${n}`,
    cos: [
      "Hola,",
      "",
      n === 1 ? "Hi ha 1 incidència oberta:" : `Hi ha ${n} incidències obertes:`,
      ...[...perTipus].map(([t, c]) => `- ${t}: ${c}`),
      "",
      ...p.incidencies.map((i) => `${dataCurta(i.data.slice(0, 10))}  ${i.matricula ?? "—"}  ${i.tipus}`),
      "",
      p.enllac,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Avís a Administració: baixa demanada des d'un Avís; l'alta a Flota AXA ha sortit (o no) cap a Proassa. */
export function correuAltaFlotaAvis(p: {
  matricula: string;
  dataBaixa: string;
  qui: string;
  /** enviada: ha sortit; fallida: no ha sortit; incerta: no se sap. */
  resultat: "enviada" | "fallida" | "incerta";
  enllac: string;
}): Correu {
  const enviada = p.resultat === "enviada";
  return {
    assumpte: `${enviada ? "Alta a Flota AXA enviada" : "Alta a Flota AXA no enviada"} – ${p.matricula}`,
    cos: [
      "Hola,",
      "",
      `${p.qui} ha demanat la baixa del ${p.matricula} amb data ${dataCurta(p.dataBaixa)} des d'un avís.`,
      enviada
        ? "S'ha enviat l'alta a Flota AXA (Proassa). La baixa s'enviarà sola a la corredoria quan arribi una relació amb la matrícula."
        : p.resultat === "incerta"
          ? "No sabem si l'alta a Flota AXA (Proassa) ha sortit. Mira a Elements enviats d'assegurances@ i, si no hi és, envia-la des de la fila del vehicle."
          : "L'alta a Flota AXA (Proassa) no s'ha pogut enviar. Envia-la des de la fila del vehicle.",
      "",
      p.enllac,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Resum a Administració de les baixes enviades soles a la corredoria en entrar una Relació de Flota VO. */
export function correuBaixesRelacio(p: {
  dataRelacio: string;
  enviades: { matricula: string; dataBaixa: string }[];
  fallides: string[];
  incertes: string[];
  enllac: string;
}): Correu {
  const n = p.enviades.length;
  const problemes = p.fallides.length + p.incertes.length;
  return {
    assumpte: `Baixes enviades a la corredoria: ${n}${problemes ? ` · ${problemes} per revisar` : ""}`,
    cos: [
      "Hola,",
      "",
      `Ha entrat la Relació de Flota VO del ${dataCurta(p.dataRelacio)}. Baixes que esperaven Flota AXA:`,
      ...(n ? ["", "Enviades a la corredoria amb la relació adjunta:", ...p.enviades.map((b) => `- ${b.matricula} · baixa ${dataCurta(b.dataBaixa)}`)] : []),
      ...(p.fallides.length
        ? ["", "No s'han pogut enviar (continuen esperant; torna-ho a provar des de la fila):", ...p.fallides.map((m) => `- ${m}`)]
        : []),
      ...(p.incertes.length
        ? ["", "No sabem si han sortit (mira a Elements enviats d'assegurances@ i indica-ho a la fila):", ...p.incertes.map((m) => `- ${m}`)]
        : []),
      "",
      p.enllac,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}

/** Resum a Administració dels enviaments programats que ha fet la revisió diària (altes i baixes amb data d'avui). */
export function correuEnviamentsProgramats(p: {
  altes: { matricula: string; resultat: "enviada" | "fallida" | "incerta" }[];
  baixes: { matricula: string; resultat: "enviada" | "fallida" | "incerta" }[];
  enllac: string;
}): Correu {
  const linia = (x: { matricula: string; resultat: string }) =>
    `- ${x.matricula}: ${x.resultat === "enviada" ? "enviat" : x.resultat === "incerta" ? "no se sap si ha sortit (mira Elements enviats)" : "no ha sortit; es tornarà a provar demà"}`;
  return {
    assumpte: "Enviaments programats d'avui",
    cos: [
      "Hola,",
      "",
      "La revisió diària ha enviat els correus programats per a avui (data d'efecte d'avui):",
      ...(p.altes.length ? ["", "Altes a la corredoria (Masnou):", ...p.altes.map(linia)] : []),
      ...(p.baixes.length ? ["", "Altes a Flota AXA per baixa de tot risc (Proassa):", ...p.baixes.map(linia)] : []),
      "",
      `Detall: ${p.enllac}`,
      "",
      "Control d'assegurances",
    ].join("\n"),
  };
}
