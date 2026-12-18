"use client";

import { useActionState, useState } from "react";
import { t } from "@/lib/textos";
import { classificaVehicle, type EstatClassificacio } from "./actions";
import { BotoAnula, FormulariAssegurat, FormulariBaixa, FormulariEsperantFlota, PendentConfirmar } from "./formulari-baixa";
import { MOTIUS } from "./regles";
import { BotoRebutja } from "./sollicitud-baixa";

export type VehicleFila = {
  id: string;
  matricula: string;
  marca_model: string | null;
  estat: keyof typeof t.vehicles.estats;
  cobertura: "tot_risc" | "tercers";
  franquicia: number | null;
  data_alta: string | null;
  prima_total: number | null;
  nota: string | null;
  motiu: (typeof MOTIUS)[number] | null;
  responsable_id: string | null;
  centre_id: number | null;
  data_prevista_baixa: string | null;
  pendent: boolean;
  updated_at: string;
};

type Props = {
  vehicle: VehicleFila;
  usuaris: { id: string; nom: string }[];
  centres: { id: number; nom: string }[];
  capPostvenda: string | null;
  /** Responsable efectiu de les Demo. */
  capVendesVn: string | null;
  avui: string;
  /** Baixa en curs del vehicle, si n'hi ha. `recent` = canvi de fa menys de 2 minuts. */
  baixa: {
    id: string;
    estat: "esperant_flota" | "enviant" | "enviada" | "anullant";
    data_baixa: string;
    /** Quan es va enviar l'alta a Flota AXA (ISO), o null si no consta. */
    alta_flota_at: string | null;
    /** Programada: l'alta a Flota AXA (i després la baixa) sortirà el dia de la baixa. */
    programada?: boolean;
    /** La relació vigent ja conté la matrícula. */
    relacio_hi_es: boolean;
    extorn_esperat: number | null;
    /** Extorn liquidat per la Corredoria (FR-24); `liquidada_at` nul si encara no quadra. */
    extorn_liquidat: number | null;
    liquidada_at: string | null;
    recent: boolean;
  } | null;
  /** Sol·licitud de baixa pendent del responsable (spec Els meus vehicles). */
  sollicitud?: { id: string; data_baixa: string; motiu: string | null; qui: string } | null;
  /** El vehicle ja té la pòlissa AXA (PDF) desada. */
  tePolissa: boolean;
  /** Alta validada amb data futura: el correu a la corredoria surt el dia de la data d'alta. */
  altaProgramada?: boolean;
  /** Validadors: es veu la fitxa però cap formulari ni acció. */
  nomesLectura?: boolean;
};

const camp = "w-full rounded-md border px-3 py-2";
const eur = new Intl.NumberFormat("ca-ES", { style: "currency", currency: "EUR" });
const dataHoraCurta = new Intl.DateTimeFormat("ca-ES", { dateStyle: "short", timeZone: "Europe/Madrid" });
const data = (s: string | null) => (s ? s.split("-").reverse().join("/") : "—");

export default function FilaVehicle({ vehicle: v, usuaris, centres, capPostvenda, capVendesVn, avui, baixa, sollicitud = null, tePolissa, altaProgramada = false, nomesLectura = false }: Props) {
  const [estat, accio, pendent] = useActionState<EstatClassificacio, FormData>(classificaVehicle, {});
  const tv = t.vehicles;
  // Camps controlats: React 19 buida els formularis no controlats després de cada acció,
  // i en cas d'error es perdria el que s'havia escrit.
  const [motiu, setMotiu] = useState(v.motiu ?? "");
  // Si el responsable desat s'ha desactivat, no surt a la llista: el vehicle torna a estar pendent.
  const [responsable, setResponsable] = useState(
    usuaris.some((u) => u.id === v.responsable_id) ? (v.responsable_id ?? "") : "",
  );
  const [centre, setCentre] = useState(v.centre_id ? String(v.centre_id) : "");
  const [dataPrevista, setDataPrevista] = useState(v.data_prevista_baixa ?? "");
  // Una data ja passada que no es toca s'ha de poder tornar a enviar.
  const minData = v.data_prevista_baixa && v.data_prevista_baixa < avui ? v.data_prevista_baixa : avui;
  // Per què continua Pendent (segons el que hi ha desat), perquè "Desat" no sembli que no ha fet res.
  const perQue = !v.pendent
    ? null
    : !v.motiu
      ? tv.perQuePendent.motiu
      : v.motiu === "vs"
        ? tv.perQuePendent.cap
        : v.motiu === "demo"
          ? tv.perQuePendent.capVendesVn
          : tv.perQuePendent.responsable;

  const nomResponsable =
    v.motiu === "vs" ? tv.capPostvenda(capPostvenda) : v.motiu === "demo" ? tv.capVendesVn(capVendesVn) : (usuaris.find((u) => u.id === v.responsable_id)?.nom ?? null);
  const dades = [
    centres.find((c) => c.id === v.centre_id)?.nom,
    v.motiu ? tv.motius[v.motiu] : null,
    nomResponsable,
    v.data_prevista_baixa ? `${tv.camps.dataPrevista}: ${data(v.data_prevista_baixa)}` : null,
  ].filter(Boolean);

  return (
    <li className="space-y-1.5 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="font-semibold">{v.matricula}</span>
        <span className="text-sm text-gray-600">{v.marca_model ?? "—"}</span>
        <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
          {altaProgramada && v.data_alta ? tv.altaProgramada(v.data_alta) : tv.estats[v.estat]}
        </span>
        {baixa?.programada && (
          <span className="rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-900">{tv.baixa.programada(baixa.data_baixa)}</span>
        )}
        {v.pendent && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{tv.pendents}</span>}
        {!tePolissa && (v.estat === "assegurat" || v.estat === "baixa_enviada") && (
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{tv.polissaPendent}</span>
        )}
        {perQue && v.motiu && <span className="text-xs text-amber-900">{perQue}</span>}
        <span className="ml-auto text-xs text-gray-500">
          {tv.cobertura(v.cobertura, v.franquicia)} · {tv.camps.dataAlta} {data(v.data_alta)} ·{" "}
          {v.prima_total !== null ? eur.format(v.prima_total) : "—"}
        </span>
      </div>
      {dades.length > 0 && <p className="text-xs text-gray-600">{dades.join(" · ")}</p>}
      {v.nota && <p className="text-xs italic text-gray-600">{tv.camps.nota}: {v.nota}</p>}

      {nomesLectura ? (
        baixa && (
          <p className="text-xs text-gray-600">
            {baixa.estat === "enviada"
              ? tv.baixa.enviada(data(baixa.data_baixa))
              : baixa.programada
                ? tv.baixa.programada(baixa.data_baixa)
                : tv.baixaEnCurs(data(baixa.data_baixa))}
          </p>
        )
      ) : (
        <>
      {baixa?.estat === "esperant_flota" && (
        <FormulariEsperantFlota
          baixaId={baixa.id}
          dataBaixa={data(baixa.data_baixa)}
          altaFlota={baixa.alta_flota_at ? dataHoraCurta.format(new Date(baixa.alta_flota_at)) : null}
          relacioHiEs={baixa.relacio_hi_es}
          programada={baixa.programada}
        />
      )}
      {baixa && baixa.estat !== "enviada" && baixa.estat !== "esperant_flota" &&
        (baixa.recent ? (
          <p className="text-sm text-gray-600">{tv.baixa.enviantAra}</p>
        ) : (
          <PendentConfirmar baixaId={baixa.id} tipus={baixa.estat === "enviant" ? "baixa" : "anullacio"} />
        ))}
      {v.estat === "enviat" && <FormulariAssegurat vehicleId={v.id} />}
      {sollicitud && !baixa && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="text-amber-900">{t.elsMeusVehicles.admin.sollicitada(sollicitud.qui, data(sollicitud.data_baixa), sollicitud.motiu)}</p>
          <p className="text-gray-700">{t.elsMeusVehicles.admin.ajuda}</p>
          <BotoRebutja sollicitudId={sollicitud.id} />
        </div>
      )}
      {baixa && baixa.estat === "enviada" && (v.estat === "baixa_enviada" || v.estat === "donat_de_baixa") && (
        <div className="space-y-2 rounded-md bg-gray-50 p-3 text-sm text-gray-700">
          <p>
            {v.estat === "baixa_enviada" ? tv.baixa.enviada(data(baixa.data_baixa)) : tv.baixa.donat(data(baixa.data_baixa))}
            {" · "}
            {tv.baixa.extorn(baixa.extorn_esperat !== null ? eur.format(baixa.extorn_esperat) : null)}
            {baixa.extorn_liquidat !== null && (
              <>
                {" · "}
                {baixa.liquidada_at
                  ? tv.baixa.liquidat(eur.format(baixa.extorn_liquidat), dataHoraCurta.format(new Date(baixa.liquidada_at)))
                  : tv.baixa.noQuadra(eur.format(baixa.extorn_liquidat))}
              </>
            )}
          </p>
          {v.estat === "baixa_enviada" && baixa.data_baixa > avui && baixa.extorn_liquidat === null && <BotoAnula vehicleId={v.id} matricula={v.matricula} />}
        </div>
      )}

      <details className="group" open={v.pendent}>
        <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm font-medium text-blue-600 hover:underline">
          {v.estat === "assegurat" && !baixa ? "Editar o donar de baixa" : "Editar"}
        </summary>
        <div className="mt-2 space-y-3">
      {v.estat === "assegurat" && !baixa && (
        <FormulariBaixa
          vehicleId={v.id}
          avui={avui}
          dataInicial={sollicitud && sollicitud.data_baixa >= avui ? sollicitud.data_baixa : undefined}
        />
      )}
      <form action={accio} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input type="hidden" name="id" value={v.id} />
        <input type="hidden" name="versio" value={v.updated_at} />
        <label className="space-y-1">
          <span className="block text-sm text-gray-600">{tv.camps.motiu}</span>
          <select name="motiu" value={motiu} onChange={(e) => setMotiu(e.target.value)} className={camp}>
            <option value="">{tv.senseMotiu}</option>
            {MOTIUS.map((m) => (
              <option key={m} value={m}>
                {tv.motius[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-sm text-gray-600">{tv.camps.responsable}</span>
          {motiu === "vs" ? (
            <input disabled value={tv.capPostvenda(capPostvenda)} className={`${camp} bg-gray-100`} />
          ) : motiu === "demo" ? (
            <>
              <input disabled value={tv.capVendesVn(capVendesVn)} className={`${camp} bg-gray-100`} />
              {/* La vista no el fa servir per a les Demo; es conserva el desat. */}
              <input type="hidden" name="responsable" value={responsable} />
            </>
          ) : (
            <select
              name="responsable"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              className={camp}
            >
              <option value="">{tv.senseResponsable}</option>
              {usuaris.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nom}
                </option>
              ))}
            </select>
          )}
        </label>
        <label className="space-y-1">
          <span className="block text-sm text-gray-600">{tv.camps.centre}</span>
          <select name="centre" value={centre} onChange={(e) => setCentre(e.target.value)} className={camp}>
            <option value="">{tv.senseCentre}</option>
            {centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-sm text-gray-600">{tv.camps.dataPrevista}</span>
          <input
            type="date"
            name="dataPrevista"
            min={minData}
            value={dataPrevista}
            onChange={(e) => setDataPrevista(e.target.value)}
            className={camp}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={pendent}
            className="min-h-11 rounded-md bg-blue-700 px-4 font-medium text-white disabled:opacity-60"
          >
            {tv.desa}
          </button>
          {!pendent && estat.ok && <span className="text-sm text-green-800">{tv.desat}</span>}
          {!pendent && estat.error && <span className="text-sm text-red-700">{estat.error}</span>}
        </div>
      </form>
        </div>
      </details>
        </>
      )}
    </li>
  );
}
