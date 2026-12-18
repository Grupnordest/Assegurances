/** Correu d'alta a la Corredoria i els seus adjunts (validació al moment i enviament programat). Funcions pures. */
import { correuAlta, type Correu } from "../correu/plantilles";
import { extensio } from "./fitxers";
import { FOTOS } from "./regles";

export type DadesAlta = {
  matricula: string;
  marca_model: string | null;
  color: string | null;
  vin: string | null;
  cobertura: "tot_risc" | "tercers";
  data_alta: string;
  fotos: string[];
  pc_path: string;
  ft_path: string;
};

/** Fitxers que s'adjunten al correu d'alta: fotos, PC i FT, amb el nom que veu la Corredoria. */
export function fitxersAlta(alta: DadesAlta): { p: string; nom: string }[] {
  return [
    ...alta.fotos.map((p, i) => ({ p, nom: `${alta.matricula} ${FOTOS[i] ?? i + 1}` })),
    { p: alta.pc_path, nom: `${alta.matricula} PC` },
    { p: alta.ft_path, nom: `${alta.matricula} FT` },
  ].map((f) => ({ p: f.p, nom: `${f.nom}.${extensio(f.p)}` }));
}

/** El correu d'alta tal com sortirà. */
export function correuDeAlta(alta: DadesAlta, cobertura: DadesAlta["cobertura"] = alta.cobertura): Correu {
  return correuAlta({
    matricula: alta.matricula,
    marcaModel: alta.marca_model,
    color: alta.color,
    vin: alta.vin,
    cobertura,
    dataAlta: alta.data_alta,
  });
}
