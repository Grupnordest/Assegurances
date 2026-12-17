import Link from "next/link";
import { redirect } from "next/navigation";
import FormulariResposta from "@/app/avis/[testimoni]/formulari-resposta";
import { sumaDies, type TipusAvis } from "@/lib/avisos/regles";
import { avuiMadrid } from "@/lib/dies-laborables";
import { llistaIncidencies, NOM_TIPUS, type Incidencia } from "@/lib/incidencies/llista";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, exigeixUsuariActiu } from "@/lib/usuari-actual";
import FormulariTanca from "./formulari-tanca";
import {
  BotoCreaDeCartera,
  BotoReclama,
  FormulariAcceptaExtorn,
  FormulariDescartaCartera,
  FormulariDescartaRebut,
} from "./formularis-extorns";

// Respondre "baixa" envia el correu a la corredoria.
export const maxDuration = 60;

const dataHora = new Intl.DateTimeFormat("ca-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

const llista = "divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm";

export default async function IncidenciesPage() {
  if (!esAdmin(await exigeixUsuariActiu())) redirect("/");
  const supabase = await createClient();
  const incidencies = await llistaIncidencies(supabase);

  // Dades del vehicle per saber de qui és cada incidència (centre, departament, responsable).
  const ids = [...new Set(incidencies.map((i) => i.vehicle).filter((v): v is string => !!v))];
  const { data: vehicles, error } = ids.length
    ? await supabase
        .from("vehicles_llista")
        .select("id, marca_model, centre_nom, departament_efectiu, responsable_nom")
        .in("id", ids)
        .returns<{ id: string; marca_model: string | null; centre_nom: string | null; departament_efectiu: string | null; responsable_nom: string | null }[]>()
    : { data: [], error: null };
  if (error) throw error;
  const perVehicle = new Map(vehicles.map((v) => [v.id, v]));
  const departament = (d: string | null) => (d ? (t.departaments as Record<string, string>)[d] ?? d : null);
  const avui = avuiMadrid();

  const pendents = incidencies.filter((i) => i.tipus === "extorn_pendent");
  const altres = incidencies.filter((i) => i.tipus !== "extorn_pendent");
  // Mateix criteri i mateix rellotge que la llista (esPerReclamar).
  const perReclamar = pendents.filter((i) => i.perReclamar).length;

  const fitxa = (i: Incidencia, n: number) => {
    const v = i.vehicle ? perVehicle.get(i.vehicle) : undefined;
    const dades = v ? [v.centre_nom, departament(v.departament_efectiu), v.responsable_nom].filter(Boolean) : [];
    return (
    <li key={`${i.tipus}-${i.avisId ?? i.baixaId ?? i.carteraLiniaId ?? i.rebutId ?? i.vehicle ?? n}`} className="space-y-1.5 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        {i.matricula && <span className="font-semibold">{i.matricula}</span>}
        {v?.marca_model && <span className="text-sm text-gray-600">{v.marca_model}</span>}
        <span className="ml-auto text-xs text-gray-500">
          {NOM_TIPUS[i.tipus]} · {dataHora.format(new Date(i.data))}
        </span>
      </div>
      {dades.length > 0 && <p className="text-xs text-gray-600">{dades.join(" · ")}</p>}
      <p className="text-sm text-gray-700">{i.descripcio}</p>
      {i.avisId && i.tipusAvis ? (
        <details className="group">
          <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm font-medium text-blue-600 hover:underline">
            Respondre o tancar
          </summary>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <FormulariResposta
            tipus={i.tipusAvis as TipusAvis}
            avisId={i.avisId}
            inicial={null}
            avui={avui}
            dema={sumaDies(avui, 1)}
          />
          <FormulariTanca avisId={i.avisId} />
          </div>
        </details>
      ) : i.tipus === "extorn_incorrecte" && i.baixaId ? (
        <FormulariAcceptaExtorn baixaId={i.baixaId} />
      ) : i.carteraLiniaId ? (
        <div className="space-y-3">
          {i.tipus === "cartera_sense_control" && i.matricula && (
            <BotoCreaDeCartera liniaId={i.carteraLiniaId} matricula={i.matricula} />
          )}
          {i.enllac && (
            <Link href={i.enllac} className="inline-flex min-h-11 items-center text-blue-600 hover:underline">
              Resoldre →
            </Link>
          )}
          <FormulariDescartaCartera liniaId={i.carteraLiniaId} />
        </div>
      ) : i.rebutId ? (
        <div className="space-y-2">
          {i.enllac && (
            <Link href={i.enllac} className="inline-flex min-h-11 items-center text-blue-600 hover:underline">
              Resoldre →
            </Link>
          )}
          <FormulariDescartaRebut rebutId={i.rebutId} />
        </div>
      ) : (
        i.enllac && (
          <Link href={i.enllac} className="inline-flex min-h-11 items-center text-blue-600 hover:underline">
            Resoldre →
          </Link>
        )
      )}
    </li>
    );
  };

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">
        Incidències {incidencies.length > 0 && <span className="text-base font-normal text-gray-500">({incidencies.length})</span>}
      </h1>
      {incidencies.length === 0 ? (
        <p className="rounded-md border bg-white p-4 text-gray-700">No hi ha incidències.</p>
      ) : (
        <>
          {pendents.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-lg font-semibold">
                {NOM_TIPUS.extorn_pendent} ({pendents.length})
              </h2>
              <BotoReclama perReclamar={perReclamar} />
              <ul className={llista}>{pendents.map(fitxa)}</ul>
            </div>
          )}
          {altres.length > 0 && <ul className={llista}>{altres.map(fitxa)}</ul>}
        </>
      )}
    </section>
  );
}
