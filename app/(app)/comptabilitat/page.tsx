import Link from "next/link";
import { type Departament } from "@/lib/carrecs";
import { FILES, periode, resum, type Fila, type VehicleDespesa } from "@/lib/comptabilitat/despesa";
import { avuiMadrid } from "@/lib/dies-laborables";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, exigeixUsuariActiu } from "@/lib/usuari-actual";

type Params = { mes?: string; any?: string; dep?: string; centre?: string };

const eur = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR" });
const data = (s: string | null) => (s ? s.split("-").reverse().join("/") : "");
const nomFila = (f: Fila) => (f === "sense" ? t.comptabilitat.sense : t.departaments[f]);
const esFila = (v: string | undefined): v is Fila => v === "sense" || (FILES as string[]).includes(v ?? "");

export default async function ComptabilitatPage({ searchParams }: { searchParams: Promise<Params> }) {
  const usuari = await exigeixUsuariActiu();
  const admin = esAdmin(usuari);
  const params = await searchParams;
  const avui = avuiMadrid();
  const p = periode({ mes: params.mes, any: params.any }, avui);

  const { data: files, error } = await (await createClient())
    .rpc("despesa_vehicles", { p_inici: p.inici, p_fi: p.fi })
    .returns<VehicleDespesa[]>();
  if (error) throw error;
  // Centres amb vehicles en el període (no depèn de la RLS de centres).
  const centres = [...new Map((files ?? []).filter((f) => f.centre_id !== null).map((f) => [f.centre_id as number, f.centre_nom ?? String(f.centre_id)])).entries()].sort((a, b) => a[1].localeCompare(b[1], "ca"));
  const centre = centres.find(([id]) => String(id) === params.centre)?.[0] ?? null;
  const r = resum((files ?? []).filter((f) => centre === null || f.centre_id === centre), p);

  const tc = t.comptabilitat;
  const c = tc.columnes;
  const dep = admin && esFila(params.dep) ? params.dep : null;
  const detall = dep ? r.detall.filter((d) => (d.vehicle.departament ?? "sense") === dep) : r.detall;
  const qs = (extra: Record<string, string>) =>
    "?" + new URLSearchParams({ [p.tipus]: p.valor, ...(centre !== null ? { centre: String(centre) } : {}), ...extra }).toString();
  const etiquetaMes = (clau: string) => t.comptabilitat.mesos[Number(clau.slice(5, 7)) - 1];

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{admin ? tc.titol : tc.titolResponsable}</h1>
      <p className="text-sm text-gray-600">{tc.explicacio}</p>

      <div className="flex flex-wrap gap-4">
        <form method="get" className="flex items-end gap-2">
          <label className="text-sm">
            {tc.mes}
            {centre !== null && <input type="hidden" name="centre" value={centre} />}
            <input type="month" name="mes" defaultValue={p.tipus === "mes" ? p.valor : avui.slice(0, 7)} className="ml-2 rounded-md border px-2 py-1" />
          </label>
          <button type="submit" className="rounded-md border px-3 py-1 text-sm">{tc.veure}</button>
        </form>
        <form method="get" className="flex items-end gap-2">
          <label className="text-sm">
            {tc.any}
            {centre !== null && <input type="hidden" name="centre" value={centre} />}
            <input type="number" name="any" min={2000} max={2100} defaultValue={p.tipus === "any" ? p.valor : avui.slice(0, 4)} className="ml-2 w-24 rounded-md border px-2 py-1" />
          </label>
          <button type="submit" className="rounded-md border px-3 py-1 text-sm">{tc.veure}</button>
        </form>
        <form method="get" className="flex items-end gap-2">
          <input type="hidden" name={p.tipus} value={p.valor} />
          {dep && <input type="hidden" name="dep" value={dep} />}
          <label className="text-sm">
            {tc.centre}
            <select name="centre" defaultValue={centre ?? ""} className="ml-2 rounded-md border px-2 py-1">
              <option value="">{tc.totsCentres}</option>
              {centres.map(([id, nom]) => (
                <option key={id} value={id}>
                  {nom}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="rounded-md border px-3 py-1 text-sm">{tc.veure}</button>
        </form>
      </div>

      {admin && (
        <div className="overflow-x-auto rounded-md border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="px-2 py-1">{tc.departament}</th>
                {p.tipus === "any" && r.mesos.map((m) => <th key={m} className="px-2 py-1 text-right">{etiquetaMes(m)}</th>)}
                <th className="px-2 py-1 text-right">{tc.total}</th>
              </tr>
            </thead>
            <tbody>
              {FILES.map((f) => (
                <tr key={f} className="border-t">
                  <td className="px-2 py-1">
                    <Link href={qs({ dep: f })} className="underline">{nomFila(f)}</Link>
                  </td>
                  {p.tipus === "any" && r.files[f].perMes.map((x, i) => <td key={i} className="px-2 py-1 text-right">{eur.format(x)}</td>)}
                  <td className="px-2 py-1 text-right font-medium">{eur.format(r.files[f].total)}</td>
                </tr>
              ))}
              <tr className="border-t font-semibold">
                <td className="px-2 py-1">
                  <Link href={qs({})} className="underline">{tc.total}</Link>
                </td>
                {p.tipus === "any" && r.totalPerMes.map((x, i) => <td key={i} className="px-2 py-1 text-right">{eur.format(x)}</td>)}
                <td className="px-2 py-1 text-right">{eur.format(r.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <h2 className="text-lg font-semibold">
        {tc.detall}
        {dep && ` · ${nomFila(dep)}`}
        {centre !== null && ` · ${centres.find(([id]) => id === centre)?.[1]}`}
      </h2>
      {detall.length === 0 ? (
        <p className="text-sm text-gray-600">{admin ? tc.senseVehiclesAdmin : tc.senseVehicles}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="px-2 py-1">{c.centre}</th>
                <th className="px-2 py-1">{c.matricula}</th>
                <th className="px-2 py-1">{c.vehicle}</th>
                {admin && <th className="px-2 py-1">{c.departament}</th>}
                <th className="px-2 py-1">{c.us}</th>
                <th className="px-2 py-1">{c.responsable}</th>
                <th className="px-2 py-1">{c.alta}</th>
                <th className="px-2 py-1">{c.baixa}</th>
                <th className="px-2 py-1 text-right">{c.dies}</th>
                <th className="px-2 py-1 text-right">{c.import}</th>
              </tr>
            </thead>
            <tbody>
              {detall.map(({ vehicle: v, import: imp, dies }) => (
                <tr key={v.id} className="border-t">
                  <td className="px-2 py-1">{v.centre_nom ?? tc.senseCentre}</td>
                  <td className="px-2 py-1 font-medium">{v.matricula}</td>
                  <td className="px-2 py-1">{v.marca_model}</td>
                  {admin && <td className="px-2 py-1">{nomFila((v.departament as Departament | null) ?? "sense")}</td>}
                  <td className="px-2 py-1">{v.motiu ? t.vehicles.motius[v.motiu] : tc.senseImport}</td>
                  <td className="px-2 py-1">{v.responsable_nom}</td>
                  <td className="px-2 py-1">{data(v.data_alta)}</td>
                  <td className="px-2 py-1">{data(v.data_fi)}</td>
                  <td className="px-2 py-1 text-right">{dies}</td>
                  <td className="px-2 py-1 text-right">{imp === null ? tc.senseImport : eur.format(imp)}</td>
                </tr>
              ))}
            </tbody>
            {!admin && (
              <tfoot>
                <tr className="border-t font-semibold">
                  <td className="px-2 py-1" colSpan={8}>{tc.total}</td>
                  <td className="px-2 py-1 text-right">{eur.format(r.total)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}
