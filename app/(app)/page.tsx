import FormulariResposta from "@/app/avis/[testimoni]/formulari-resposta";
import { sumaDies, type TipusAvis } from "@/lib/avisos/regles";
import { dataMaximaAssessor, teLimitAssessor } from "@/lib/carrecs";
import { dataCurta } from "@/lib/correu/plantilles";
import { avuiMadrid } from "@/lib/dies-laborables";
import { createClient } from "@/lib/supabase/server";
import { t } from "@/lib/textos";
import { esAdmin, exigeixUsuariActiu } from "@/lib/usuari-actual";
import BotoRevisa from "./boto-revisa";
import Consulta from "./consulta";

// Respondre "baixa" des de la safata envia el correu a la corredoria.
export const maxDuration = 60;

type AvisMeu = {
  avisos: {
    id: string;
    tipus: TipusAvis;
    estat: string;
    vehicles_assegurats: {
      matricula: string;
      marca_model: string | null;
      data_alta: string | null;
      data_prevista_baixa: string | null;
      centres: { nom: string } | null;
    };
  };
};

const PREGUNTA: Record<TipusAvis, string> = {
  set_dies: "Fa 7 dies que està assegurat i no té data prevista de baixa.",
  data_prevista: "Ha arribat la data prevista de baixa.",
  vs_12m: "VS assegurat des de fa més de 12 mesos.",
  demo_4m: "Fa 4 mesos que està assegurat i no té data prevista de baixa.",
  confirma_baixa: "Té una baixa programada: confirma la data o canvia-la.",
};

export default async function IniciPage() {
  const usuari = await exigeixUsuariActiu();
  const supabase = await createClient();

  // Safata: Avisos pendents (o en excepció, sense resposta a temps) dels quals l'usuari és destinatari (RLS).
  const { data: enllacos, error } = await supabase
    .from("avis_enllacos")
    .select("avisos!inner(id, tipus, estat, vehicles_assegurats!inner(matricula, marca_model, data_alta, data_prevista_baixa, centres(nom)))")
    .eq("usuari_id", usuari.id)
    .in("avisos.estat", ["pendent", "excepcio"])
    .returns<AvisMeu[]>();
  if (error) throw error;
  // Primer els que ja van tard (excepció), després per matrícula.
  const avisos = [...new Map(enllacos.map((e) => [e.avisos.id, e.avisos])).values()].sort(
    (a, b) =>
      Number(b.estat === "excepcio") - Number(a.estat === "excepcio") ||
      a.vehicles_assegurats.matricula.localeCompare(b.vehicles_assegurats.matricula),
  );
  const avui = avuiMadrid();
  const limitAssessor = teLimitAssessor(usuari.carrec, usuari.rols);

  return (
    <section className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t.inici.hola(usuari.nom)}</h1>
        {usuari.centre && <p className="text-sm text-gray-600">{usuari.centre.nom}</p>}
      </header>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            Els meus avisos
            {avisos.length > 0 && (
              <span className="rounded-full bg-cn-vermell-foc px-2 py-0.5 text-xs font-medium text-white">{avisos.length}</span>
            )}
          </h2>
          {esAdmin(usuari) && <BotoRevisa />}
        </div>
        {avisos.length === 0 ? (
          <p className="px-4 py-3 text-sm text-gray-600">No tens cap avís pendent. Tot al dia.</p>
        ) : (
          <ul className="divide-y divide-gray-200">
            {avisos.map((a) => {
              const v = a.vehicles_assegurats;
              const dades = [
                v.centres?.nom,
                v.data_alta && `Alta ${dataCurta(v.data_alta)}`,
                v.data_prevista_baixa && `Baixa prevista ${dataCurta(v.data_prevista_baixa)}`,
              ].filter(Boolean);
              return (
                <li key={a.id} className="space-y-1.5 px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="font-semibold">{v.matricula}</span>
                    {v.marca_model && <span className="text-sm text-gray-600">{v.marca_model}</span>}
                    {a.estat === "excepcio" && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Fora de termini</span>
                    )}
                    {dades.length > 0 && <span className="ml-auto text-xs text-gray-500">{dades.join(" · ")}</span>}
                  </div>
                  <p className="text-sm text-gray-700">{PREGUNTA[a.tipus]}</p>
                  <details className="group" open={avisos.length === 1}>
                    <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm font-medium text-blue-600 hover:underline">
                      Respondre
                    </summary>
                    <div className="mt-2">
                      <FormulariResposta
                        tipus={a.tipus}
                        avisId={a.id}
                        inicial={null}
                        avui={avui}
                        dema={sumaDies(avui, 1)}
                        maxim={limitAssessor && v.data_alta ? dataMaximaAssessor(v.data_alta) : null}
                      />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Consulta />
    </section>
  );
}
