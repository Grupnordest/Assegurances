import { redirect } from "next/navigation";
import { avuiMadrid } from "@/lib/dies-laborables";
import { sumaDies } from "@/lib/avisos/regles";
import { situacioVehicle, type Sollicitud } from "@/lib/sollicituds-baixa/regles";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { exigeixUsuariActiu } from "@/lib/usuari-actual";
import { BotoRetira, FormulariDataPrevista, FormulariSollicitud } from "./formularis";

type Vehicle = {
  id: string;
  matricula: string;
  marca_model: string | null;
  estat: keyof typeof t.vehicles.estats;
  data_prevista_baixa: string | null;
};

const dataCurta = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

export default async function ElsMeusVehiclesPage() {
  const usuari = await exigeixUsuariActiu();
  if (!usuari.rols.includes("validador")) redirect("/");
  const supabase = await createClient();
  const tm = t.elsMeusVehicles;

  const { data: vehicles, error } = await supabase
    .from("vehicles_assegurats")
    .select("id, matricula, marca_model, estat, data_prevista_baixa")
    // Responsable efectiu (com a la fitxa): VS → cap de postvenda, DEMO → cap de vendes VN, la resta → responsable_id.
    .or(
      [
        `and(responsable_id.eq.${usuari.id},or(motiu.is.null,motiu.not.in.(vs,demo)))`,
        ...(usuari.rols.includes("cap_postvenda") ? ["motiu.eq.vs"] : []),
        ...(usuari.carrec === "cap_vendes_vn" ? ["motiu.eq.demo"] : []),
      ].join(","),
    )
    .not("estat", "in", "(rebutjat,tancat,donat_de_baixa)")
    .order("matricula")
    .returns<Vehicle[]>();
  if (error) throw error;

  const ids = (vehicles ?? []).map((v) => v.id);
  const [{ data: baixes, error: errB }, { data: sollicituds, error: errS }] = ids.length
    ? await Promise.all([
        supabase
          .from("baixes")
          .select("vehicle_id, data_baixa, programada, alta_flota_at")
          .in("vehicle_id", ids)
          .in("estat", ["esperant_flota", "enviant", "enviada", "anullant"])
          .returns<{ vehicle_id: string; data_baixa: string; programada: boolean; alta_flota_at: string | null }[]>(),
        supabase
          .from("sollicituds_baixa")
          .select("id, vehicle_id, data_baixa, motiu, estat, comentari, created_at, resolt_at")
          .in("vehicle_id", ids)
          .eq("sollicitant_id", usuari.id)
          .order("created_at", { ascending: false })
          .returns<Sollicitud[]>(),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
  if (errB) throw errB;
  if (errS) throw errS;

  const avui = avuiMadrid();

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{tm.titol}</h1>
      <p className="text-gray-600">{tm.intro}</p>
      {!vehicles?.length ? (
        <p className="text-gray-600">{tm.cap}</p>
      ) : (
        <ul className="space-y-3">
          {vehicles.map((v) => {
            const baixa = baixes?.find((b) => b.vehicle_id === v.id) ?? null;
            const s = situacioVehicle(
              v.estat,
              baixa,
              (sollicituds ?? []).filter((x) => x.vehicle_id === v.id),
            );
            return (
              <li key={v.id} className="space-y-2 rounded-lg border bg-white p-4">
                <p>
                  <span className="font-semibold">{v.matricula}</span>
                  {v.marca_model && <span className="text-gray-700"> · {v.marca_model}</span>}
                  <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{t.vehicles.estats[v.estat]}</span>
                </p>
                <p className="text-sm text-gray-600">
                  {tm.dataPrevista}: {dataCurta(v.data_prevista_baixa)}
                </p>
                {v.estat === "assegurat" && s.tipus !== "baixa_en_curs" && (
                  <FormulariDataPrevista vehicleId={v.id} dema={sumaDies(avui, 1)} actual={v.data_prevista_baixa} />
                )}
                {s.tipus === "baixa_en_curs" && (
                  <p className="text-sm text-amber-900">
                    {baixa?.programada && !baixa.alta_flota_at ? tm.baixaProgramada(s.data) : tm.baixaEnCurs(dataCurta(s.data))}
                  </p>
                )}
                {s.tipus === "pendent" && (
                  <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
                    <p className="text-amber-900">{tm.pendent(dataCurta(s.sollicitud.data_baixa))}</p>
                    <BotoRetira sollicitudId={s.sollicitud.id} />
                  </div>
                )}
                {s.tipus === "no_pot" && <p className="text-sm text-gray-600">{tm.noPot}</p>}
                {s.tipus === "pot_demanar" && (
                  <>
                    {s.rebutjada && <p className="text-sm text-gray-700">{tm.rebutjada(s.rebutjada.comentari)}</p>}
                    <FormulariSollicitud vehicleId={v.id} avui={avui} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
