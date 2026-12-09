/** Despesa d'assegurances: prima anual prorratejada pels dies assegurats. Funcions pures; dates "YYYY-MM-DD". */
import { DEPARTAMENTS, type Departament } from "../carrecs";

export type VehicleDespesa = {
  id: string;
  matricula: string;
  marca_model: string | null;
  departament: Departament | null;
  responsable_nom: string | null;
  data_alta: string | null;
  /** Data de baixa (el dia de baixa ja no compta); null si continua assegurat. */
  data_fi: string | null;
  prima_total: number | string | null;
  centre_id?: number | null;
  centre_nom?: string | null;
  motiu?: "vs" | "prova" | "client" | "demo" | "familia" | "personal" | null;
};

export type Periode = { tipus: "mes" | "any"; valor: string; inici: string; fi: string };

export type Fila = "sense" | Departament;
export const FILES: Fila[] = [...DEPARTAMENTS, "sense"];

const DIA = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const cent = (n: number) => Math.round(n * 100) / 100;

function finalDeMes(any: number, mes: number): string {
  return iso(Date.UTC(any, mes, 0));
}

/** Període de la URL (`mes=YYYY-MM` o `any=YYYY`); si no és vàlid, el mes d'avui. */
export function periode(params: { mes?: string; any?: string }, avui: string): Periode {
  const any = params.any?.match(/^(\d{4})$/);
  if (any && !params.mes) {
    const a = Number(any[1]);
    if (a >= 2000 && a <= 2100) return { tipus: "any", valor: any[1], inici: `${a}-01-01`, fi: `${a}-12-31` };
  }
  const mes = params.mes?.match(/^(\d{4})-(\d{2})$/);
  let a = Number(avui.slice(0, 4));
  let m = Number(avui.slice(5, 7));
  if (mes && Number(mes[2]) >= 1 && Number(mes[2]) <= 12 && Number(mes[1]) >= 2000 && Number(mes[1]) <= 2100) {
    a = Number(mes[1]);
    m = Number(mes[2]);
  }
  const mm = String(m).padStart(2, "0");
  return { tipus: "mes", valor: `${a}-${mm}`, inici: `${a}-${mm}-01`, fi: finalDeMes(a, m) };
}

/** Mesos (inici, fi) d'un període. */
export function mesos(p: Periode): { clau: string; inici: string; fi: string }[] {
  if (p.tipus === "mes") return [{ clau: p.valor, inici: p.inici, fi: p.fi }];
  const a = Number(p.valor);
  return Array.from({ length: 12 }, (_, i) => {
    const mm = String(i + 1).padStart(2, "0");
    return { clau: `${a}-${mm}`, inici: `${a}-${mm}-01`, fi: finalDeMes(a, i + 1) };
  });
}

/** Dies assegurats dins de [inici, fi] (inclosos): interval [alta, data_fi). */
export function diesAssegurat(v: Pick<VehicleDespesa, "data_alta" | "data_fi">, inici: string, fi: string): number {
  if (!v.data_alta) return 0;
  const des = Math.max(ms(v.data_alta), ms(inici));
  const fins = Math.min(v.data_fi ? ms(v.data_fi) : Infinity, ms(fi) + DIA);
  return fins > des ? Math.round((fins - des) / DIA) : 0;
}

/** Despesa d'un vehicle en un interval; null si no té prima o data d'alta. */
export function despesaVehicle(v: VehicleDespesa, inici: string, fi: string): number | null {
  const prima = v.prima_total == null ? NaN : Number(v.prima_total);
  if (!v.data_alta || !Number.isFinite(prima)) return null;
  return cent((prima * diesAssegurat(v, inici, fi)) / 365);
}

export type LiniaDetall = { vehicle: VehicleDespesa; import: number | null; dies: number };
export type Resum = {
  mesos: string[];
  /** Import per fila i mes (mateix ordre que `mesos`), i total de la fila. */
  files: Record<Fila, { perMes: number[]; total: number }>;
  totalPerMes: number[];
  total: number;
  detall: LiniaDetall[];
};

/** Agrupa per departament (nuls a "sense") i per mes. El total de cada vehicle és la suma dels mesos. */
export function resum(vehicles: VehicleDespesa[], p: Periode): Resum {
  const ms_ = mesos(p);
  const buit = () => ({ perMes: ms_.map(() => 0), total: 0 });
  const files = Object.fromEntries(FILES.map((f) => [f, buit()])) as Resum["files"];
  const totalPerMes = ms_.map(() => 0);
  const detall: LiniaDetall[] = [];

  for (const v of vehicles) {
    const dies = ms_.reduce((s, m) => s + diesAssegurat(v, m.inici, m.fi), 0);
    if (v.data_alta && dies === 0) continue;
    const perMes = ms_.map((m) => despesaVehicle(v, m.inici, m.fi));
    const sumable = perMes.every((x) => x !== null);
    const imp = sumable ? cent(perMes.reduce<number>((s, x) => s + (x ?? 0), 0)) : null;
    detall.push({ vehicle: v, import: imp, dies });
    if (!sumable) continue;
    const fila = files[v.departament ?? "sense"];
    perMes.forEach((x, i) => {
      fila.perMes[i] = cent(fila.perMes[i] + (x ?? 0));
      totalPerMes[i] = cent(totalPerMes[i] + (x ?? 0));
    });
    fila.total = cent(fila.total + (imp ?? 0));
  }
  const total = cent(totalPerMes.reduce((s, x) => s + x, 0));
  return { mesos: ms_.map((m) => m.clau), files, totalPerMes, total, detall };
}
