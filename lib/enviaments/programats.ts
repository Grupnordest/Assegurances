/**
 * Enviament programat d'altes i baixes (migració 0042). La corredoria no accepta altes amb data posterior
 * a la d'avui i una baixa no es pot demanar per avançat: si la data d'efecte és futura, el correu no surt
 * fins aquell dia (el fa la revisió diària). Funcions pures; dates "YYYY-MM-DD" a Madrid.
 */

export type Decisio = "ara" | "programa";

/** Data futura → es programa; avui o passada → s'envia al moment. */
export function decideixEnviament(dataEfecte: string, avui: string): Decisio {
  return dataEfecte > avui ? "programa" : "ara";
}

/** Programats que ja toca enviar avui (data <= avui), per data i després en l'ordre d'entrada. */
export function programatsQueToquen<T>(llista: T[], data: (x: T) => string, avui: string): T[] {
  return llista.filter((x) => data(x) <= avui).sort((a, b) => data(a).localeCompare(data(b)));
}

/**
 * enviada: ha sortit i s'ha desat; fallida: segur que no ha sortit (torna a quedar programat);
 * incerta: no se sap o no s'ha pogut desar (Administració ho resol a mà); en_curs: no toca o ja l'agafa una altra crida.
 */
export type ResultatEnviament = "enviada" | "fallida" | "incerta" | "en_curs";

/**
 * Patró de dues fases: reserva → correu → confirma. Si el correu segur que no ha sortit, es descarta la reserva;
 * si no se sap (`incert`), no es toca res. No llança.
 */
export async function enviaEnDuesFases(f: {
  reserva: () => Promise<boolean>;
  envia: () => Promise<void>;
  confirma: () => Promise<void>;
  descarta: () => Promise<void>;
  /** Cert si l'error d'enviament vol dir que no se sap si ha sortit (ErrorCorreu.incert). */
  esIncert: (err: unknown) => boolean;
  registra?: (missatge: string, err: unknown) => void;
}): Promise<ResultatEnviament> {
  const log = f.registra ?? ((m, e) => console.error(m, e));
  try {
    if (!(await f.reserva())) return "en_curs";
  } catch (err) {
    log("Error reservant l'enviament programat", err);
    return "fallida";
  }
  try {
    await f.envia();
  } catch (err) {
    log("Error enviant el correu programat", err);
    if (f.esIncert(err)) return "incerta";
    try {
      await f.descarta();
    } catch (e2) {
      log("Error descartant la reserva", e2);
    }
    return "fallida";
  }
  // A partir d'aquí el correu ha sortit: mai es descarta.
  try {
    await f.confirma();
  } catch (err) {
    log("Correu programat enviat però no desat", err);
    return "incerta";
  }
  return "enviada";
}
