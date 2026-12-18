import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, exigeixUsuariActiu, potConsultarVehicles } from "@/lib/usuari-actual";
import FilaVehicle, { type VehicleFila } from "./fila-vehicle";
import FormulariLlistat from "./formulari-llistat";
import FormulariRelacio from "./formulari-relacio";
import { baixesALaRelacio, relacioValidaPerBaixa } from "@/lib/baixes/regles";
import PujadaPolisses from "./pujada-polisses";
import type { FilaDescartada } from "@/lib/flota/llegeix-llistat";
import { filtraVehicles, llegeixFiltre, senseLaPolissa, textDescartades } from "./regles";
import FiltreVehiclesSelect from "./filtre-vehicles";
import { avuiMadrid } from "@/lib/dies-laborables";

/** "dd/mm hh:mm" a Madrid. */
const quanMadrid = (iso: string) =>
  new Intl.DateTimeFormat("ca-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }).format(new Date(iso));

type Fila = VehicleFila & { responsable_nom: string | null };
type Carrega = {
  num_vehicles: number;
  descartades: FilaDescartada[];
  created_at: string;
  usuaris: { nom: string } | null;
};

const dataHora = new Intl.DateTimeFormat("ca-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

// L'enviament del correu (Graph) pot trigar: les Server Actions d'aquesta pàgina tenen fins a 60 s.
export const maxDuration = 60;

const eurTancat = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR" });
const dataCurtaMadrid = new Intl.DateTimeFormat("ca-ES", { dateStyle: "short", timeZone: "Europe/Madrid" });

type BaixaEnCurs = {
  id: string;
  vehicle_id: string;
  estat: "esperant_flota" | "enviant" | "enviada" | "anullant";
  data_baixa: string;
  alta_flota_at: string | null;
  /** Data futura: l'alta a Flota AXA sortirà el dia de la baixa (migració 0042). */
  programada: boolean;
  extorn_esperat: number | null;
  extorn_liquidat: number | null;
  liquidada_at: string | null;
  updated_at: string;
};

export default async function VehiclesPage({ searchParams }: { searchParams: Promise<{ veure?: string }> }) {
  const usuari = await exigeixUsuariActiu();
  if (!potConsultarVehicles(usuari)) redirect("/");
  // Els validadors només consulten: cap formulari ni acció.
  const admin = esAdmin(usuari);

  const filtre = llegeixFiltre((await searchParams).veure);
  const supabase = await createClient();

  const [{ data: vehicles, error }, { data: carrega, error: errCarrega }] = await Promise.all([
    supabase
      .from("vehicles_llista")
      .select(
        "id, matricula, marca_model, estat, cobertura, franquicia, data_alta, prima_total, nota, motiu, responsable_id, centre_id, data_prevista_baixa, pendent, responsable_nom, updated_at",
      )
      .not("estat", "in", "(rebutjat,tancat)")
      .order("matricula")
      .returns<Fila[]>(),
    supabase
      .from("carregues_flota")
      .select("num_vehicles, descartades, created_at, usuaris(nom)")
      .limit(1)
      .maybeSingle<Carrega>(),
  ]);
  if (error) throw error;
  if (errCarrega) throw errCarrega;

  const tv = t.vehicles;
  // La càrrega inicial només es pot fer una vegada (encara que després els vehicles es tanquin).
  if (!carrega) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{tv.titol}</h1>
        {admin ? <FormulariLlistat /> : <p className="text-gray-600">{tv.capVehicle}</p>}
      </section>
    );
  }

  const [
    { data: usuaris, error: errU },
    { data: centres, error: errC },
    { data: cap, error: errCap },
    { data: ambPolissa, error: errPol },
    { data: baixes, error: errB },
    { data: tancats, error: errT },
    { data: capVendesVn, error: errCvn },
    { data: relacio, error: errR },
  ] = await Promise.all([
      supabase.from("usuaris").select("id, nom").eq("actiu", true).order("nom").returns<{ id: string; nom: string }[]>(),
      supabase.from("centres").select("id, nom").order("id").returns<{ id: number; nom: string }[]>(),
      supabase
        .from("usuaris")
        .select("nom, usuari_rols!inner(rol)")
        .eq("actiu", true)
        .eq("usuari_rols.rol", "cap_postvenda")
        .order("nom")
        .limit(1)
        .maybeSingle<{ nom: string }>(),
      supabase
        .from("vehicles_assegurats")
        .select("id")
        .not("polissa_path", "is", null)
        .returns<{ id: string }[]>(),
      supabase
        .from("baixes")
        .select("id, vehicle_id, estat, data_baixa, alta_flota_at, programada, extorn_esperat, extorn_liquidat, liquidada_at, updated_at")
        .in("estat", ["esperant_flota", "enviant", "enviada", "anullant"])
        .returns<BaixaEnCurs[]>(),
      // Vehicles Tancats amb l'extorn liquidat els últims 30 dies (per veure "Extorn liquidat X €").
      supabase
        .from("baixes")
        .select("id, data_baixa, extorn_liquidat, liquidada_at, vehicles_assegurats!inner(matricula, estat)")
        .eq("vehicles_assegurats.estat", "tancat")
        .gte("liquidada_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
        .order("liquidada_at", { ascending: false })
        .returns<
          {
            id: string;
            data_baixa: string;
            extorn_liquidat: number | string;
            liquidada_at: string;
            vehicles_assegurats: { matricula: string; estat: string };
          }[]
        >(),
      // Responsable efectiu de les Demo (vista vehicles_llista).
      supabase
        .from("usuaris")
        .select("nom")
        .eq("actiu", true)
        .eq("carrec", "cap_vendes_vn")
        .order("nom")
        .limit(1)
        .maybeSingle<{ nom: string }>(),
      // Relació de Flota VO vigent: si ja conté la matrícula d'una baixa que espera, es pot enviar a mà.
      supabase
        .from("relacio_flota_vigent")
        .select("data_relacio, matricules, origen, created_at")
        .maybeSingle<{ data_relacio: string; matricules: string[]; origen: "manual" | "bustia"; created_at: string }>(),
    ]);
  if (errU) throw errU;
  if (errCvn) throw errCvn;
  if (errC) throw errC;
  if (errCap) throw errCap;
  if (errPol) throw errPol;
  if (errB) throw errB;
  if (errT) throw errT;
  if (errR) throw errR;

  // Sol·licituds de baixa dels responsables (només Administració les resol).
  const { data: sollicituds, error: errSol } = admin
    ? await supabase
        .from("sollicituds_baixa")
        .select("id, vehicle_id, data_baixa, motiu, usuaris!sollicitant_id(nom)")
        .eq("estat", "pendent")
        .returns<{ id: string; vehicle_id: string; data_baixa: string; motiu: string | null; usuaris: { nom: string } | null }[]>()
    : { data: [], error: null };
  if (errSol) throw errSol;
  const sollicitudDe = new Map(
    (sollicituds ?? []).map((s) => [s.vehicle_id, { id: s.id, data_baixa: s.data_baixa, motiu: s.motiu, qui: s.usuaris?.nom ?? "—" }]),
  );

  const avui = avuiMadrid();
  const tePolissa = new Set(ambPolissa.map((p) => p.id));
  // Altes validades amb data futura: el correu a la corredoria sortirà el dia de la data d'alta (migració 0042).
  const { data: programades, error: errProg } = await supabase
    .from("vehicles_assegurats")
    .select("id")
    .eq("enviament_alta", "programat")
    .returns<{ id: string }[]>();
  if (errProg) throw errProg;
  const altaProgramada = new Set(programades.map((p) => p.id));
  const fa2min = Date.now() - 2 * 60_000;
  const matricula = new Map(vehicles.map((v) => [v.id, v.matricula]));
  const ambRelacio = (vehicleId: string) =>
    !!relacio && baixesALaRelacio([{ matricula: matricula.get(vehicleId) ?? "" }], relacio.matricules).length > 0;
  const baixaDe = new Map(
    baixes.map((b) => [
      b.vehicle_id,
      {
        id: b.id,
        estat: b.estat,
        data_baixa: b.data_baixa,
        alta_flota_at: b.alta_flota_at,
        programada: b.estat === "esperant_flota" && b.programada && b.alta_flota_at === null,
        // Mateixa regla que l'enviament: alta enviada i relació del dia de l'alta (Madrid) o posterior.
        relacio_hi_es:
          b.estat === "esperant_flota" &&
          ambRelacio(b.vehicle_id) &&
          relacioValidaPerBaixa(b.alta_flota_at ? avuiMadrid(new Date(b.alta_flota_at)) : null, relacio!.data_relacio),
        extorn_esperat: b.extorn_esperat === null ? null : Number(b.extorn_esperat),
        extorn_liquidat: b.extorn_liquidat === null ? null : Number(b.extorn_liquidat),
        liquidada_at: b.liquidada_at,
        recent: new Date(b.updated_at).getTime() > fa2min,
      },
    ]),
  );

  const pendents = vehicles.filter((v) => v.pendent).length;
  // Assegurats sense el PDF de la pòlissa (Masnou l'enviarà més tard).
  const mostrats = filtraVehicles(vehicles, filtre, tePolissa);
  const comptes = {
    actius: filtraVehicles(vehicles, "actius", tePolissa).length,
    pendents,
    polisses: senseLaPolissa(vehicles, tePolissa).length,
    tots: vehicles.length,
  };
  const textBuit = { actius: tv.capActiu, pendents: tv.capPendent, polisses: tv.capPolissaPendent, tots: tv.capVehicle }[filtre];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">{tv.titol}</h1>
        <p className="text-sm text-gray-700">{tv.comptador(vehicles.length - pendents, vehicles.length)}</p>
      </div>

      <div className="space-y-1 text-xs text-gray-600">
        <p>
          {tv.carrega.resum(carrega.num_vehicles, dataHora.format(new Date(carrega.created_at)), carrega.usuaris?.nom ?? "—")}
        </p>
        {carrega.descartades.length > 0 && <p className="text-amber-900">{textDescartades(carrega.descartades)}</p>}
      </div>

      {admin ? (
        <details className="rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-sm">
          <summary className="cursor-pointer text-sm font-medium text-blue-600">Pujar pòlisses o relació de Flota VO</summary>
          <div className="mt-3 space-y-4">
      <PujadaPolisses
        vehicles={vehicles.map((v) => ({
          id: v.id,
          matricula: v.matricula,
          tePolissa: tePolissa.has(v.id),
        }))}
      />

      <FormulariRelacio
        vigent={
          relacio
            ? [
                tv.relacio.vigent(relacio.data_relacio.split("-").reverse().join("/"), relacio.matricules.length),
                relacio.origen === "bustia" ? tv.relacio.bustia(quanMadrid(relacio.created_at)) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : null
        }
      />
          </div>
        </details>
      ) : (
        <p className="text-sm text-gray-600">{tv.nomesConsulta}</p>
      )}

      {sollicitudDe.size > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {t.elsMeusVehicles.admin.avisPendents(
            vehicles.filter((v) => sollicitudDe.has(v.id)).map((v) => v.matricula),
          )}
        </p>
      )}

      <FiltreVehiclesSelect actiu={filtre} comptes={comptes} />

      {mostrats.length === 0 ? (
        <p className="text-gray-600">{textBuit}</p>
      ) : (
        <ul className="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
          {mostrats.map((v) => (
            <FilaVehicle
              key={v.id}
              vehicle={v}
              usuaris={usuaris}
              centres={centres}
              capPostvenda={cap?.nom ?? null}
              capVendesVn={capVendesVn?.nom ?? null}
              avui={avui}
              baixa={baixaDe.get(v.id) ?? null}
              sollicitud={sollicitudDe.get(v.id) ?? null}
              tePolissa={tePolissa.has(v.id)}
              altaProgramada={altaProgramada.has(v.id)}
              nomesLectura={!admin}
            />
          ))}
        </ul>
      )}

      {tancats.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{tv.baixa.tancatsRecents}</h2>
          <ul className="divide-y rounded-md border bg-white">
            {tancats.map((b) => (
              <li key={b.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4 text-sm">
                <span className="font-semibold">{b.vehicles_assegurats.matricula}</span>
                <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{tv.estats.tancat}</span>
                <span className="text-gray-700">
                  {tv.baixa.donat(b.data_baixa.split("-").reverse().join("/"))} ·{" "}
                  {tv.baixa.liquidat(eurTancat.format(Number(b.extorn_liquidat)), dataCurtaMadrid.format(new Date(b.liquidada_at)))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
