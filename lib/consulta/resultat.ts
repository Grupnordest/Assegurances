/** Resultat de la consulta "Està assegurat?" (RPC consulta_assegurat). Funcions pures. */
import { dataCurta } from "../correu/plantilles";
import { t } from "../textos";

export type RespostaRpc = {
  tipus: "masnou" | "flota" | "cap";
  cobertura?: "tot_risc" | "tercers" | null;
  estat?: string | null;
  data_alta?: string | null;
  data_prevista_baixa?: string | null;
  responsable?: string | null;
  data_enviament?: string | null;
  a_estoc?: boolean;
};

export type Resultat = { assegurat: boolean; titol: string; linies: string[]; enllacAlta: boolean };

const c = t.consulta;

export function interpretaConsulta(r: RespostaRpc): Resultat {
  if (r.tipus === "masnou") {
    const estat = r.estat ?? "";
    const linies = [c.estat(c.estats[estat] ?? estat)];
    if (r.data_alta) linies.push(c.alta(dataCurta(r.data_alta)));
    if (r.data_prevista_baixa) linies.push(c.previstaBaixa(dataCurta(r.data_prevista_baixa)));
    if (r.responsable) linies.push(c.responsable(r.responsable));
    return { assegurat: true, titol: r.cobertura === "tercers" ? c.tercers : c.totRisc, linies, enllacAlta: false };
  }
  if (r.tipus === "flota") {
    return {
      assegurat: true,
      titol: c.flota,
      linies: r.data_enviament ? [c.enviament(dataCurta(r.data_enviament.slice(0, 10)))] : [],
      enllacAlta: false,
    };
  }
  return { assegurat: false, titol: c.noAssegurat, linies: [], enllacAlta: !!r.a_estoc };
}
