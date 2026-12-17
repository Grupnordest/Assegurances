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
    vehicles_assegurats: { matricula: string; marca_model: string | null; data_alta: string | null; data_prevista_baixa: string | null };
  };
};

const PREGUNTA: Record<TipusAvis, string> = {
  set_dies: "Fa 7 dies que està assegurat i no té data prevista de baixa.",
  data_prevista: "Ha arribat la data prevista de baixa.",
  vs_12m: "VS assegurat des de fa més de 12 mesos.",
  demo_4m: "Fa 4 mesos que està assegurat i no té data prevista de baixa.",
};

export default async function IniciPage() {
  const usuari = await exigeixUsuariActiu();
  const supabase = await createClient();

  // Safata: Avisos pendents (o en excepció, sense resposta a temps) dels quals l'usuari és destinatari (RLS).
  const { data: enllacos, error } = await supabase
    .from("avis_enllacos")
    .select("avisos!inner(id, tipus, estat, vehicles_assegurats!inner(matricula, marca_model, data_alta, data_prevista_baixa))")
    .eq("usuari_id", usuari.id)
    .in("avisos.estat", ["pendent", "excepcio"])
    .returns<AvisMeu[]>();
  if (error) throw error;
  const avisos = [...new Map(enllacos.map((e) => [e.avisos.id, e.avisos])).values()];
  const avui = avuiMadrid();
  const limitAssessor = teLimitAssessor(usuari.carrec, usuari.rols);

  return (
    <section className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t.inici.hola(usuari.nom)}</h1>
        {usuari.centre && <p className="text-sm text-gray-600">{usuari.centre.nom}</p>}
      </header>

      <Consulta />

      <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="flex items-center gap-2 text-lg">
          Els meus avisos
          {avisos.length > 0 && (
            <span className="rounded-full bg-cn-vermell-foc px-2 py-0.5 text-xs font-medium text-white">{avisos.length}</span>
          )}
        </h2>
        {avisos.length === 0 ? (
          <p className="rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-600">No tens cap avís pendent. Tot al dia.</p>
        ) : (
          <ul className="space-y-4">
            {avisos.map((a) => (
              <li key={a.id} className="space-y-2 border-t border-gray-200 pt-4">
                <p>
                  <span className="font-semibold">{a.vehicles_assegurats.matricula}</span>{" "}
                  <span className="text-gray-700">{a.vehicles_assegurats.marca_model}</span>
                  {a.estat === "excepcio" && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Fora de termini</span>
                  )}
                </p>
                <p className="text-sm text-gray-700">
                  {PREGUNTA[a.tipus]}
                  {a.vehicles_assegurats.data_alta && ` Alta: ${dataCurta(a.vehicles_assegurats.data_alta)}.`}
                </p>
                <FormulariResposta
                  tipus={a.tipus}
                  avisId={a.id}
                  inicial={null}
                  avui={avui}
                  dema={sumaDies(avui, 1)}
                  maxim={limitAssessor && a.vehicles_assegurats.data_alta ? dataMaximaAssessor(a.vehicles_assegurats.data_alta) : null}
                />
              </li>
            ))}
          </ul>
        )}
        {esAdmin(usuari) && <BotoRevisa />}
      </div>
    </section>
  );
}
