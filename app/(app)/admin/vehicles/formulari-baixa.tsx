"use client";

import { useActionState, useState } from "react";
import { t } from "@/lib/textos";
import { useConfirmaCorreu } from "../../dialeg-correu";
import {
  anulaBaixa,
  cancelaBaixaPendent,
  donaDeBaixa,
  enviaAltaFlota,
  enviaBaixaPendent,
  marcaAssegurat,
  resolEnviament,
  type EstatAccio,
} from "./baixa-actions";
import { MIDA_PDF } from "./regles";

const boto = "min-h-11 rounded-md px-4 font-medium disabled:opacity-60";
const tb = t.vehicles.baixa;

/** Botó "Donar de baixa" que obre el formulari (data). Primer s'envia l'alta a Flota AXA (amb previsualització). */
export function FormulariBaixa({ vehicleId, avui, dataInicial }: { vehicleId: string; avui: string; dataInicial?: string }) {
  const [obert, setObert] = useState(false);
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(
    donaDeBaixa,
    {},
  );
  const [data, setData] = useState(dataInicial ?? avui);
  const { formRef, camp, dialeg } = useConfirmaCorreu(estat.previsualitzacio);

  if (!obert) {
    return (
      <button
        type="button"
        onClick={() => setObert(true)}
        className={`${boto} border border-red-300 bg-white text-red-800`}
      >
        {tb.boto}
      </button>
    );
  }

  return (
    <form
      ref={formRef}
      action={accio}
      className="space-y-3 rounded-md border border-red-200 bg-red-50/40 p-3"
    >
      {camp}
      {dialeg}
      <p className="font-medium">{tb.titol}</p>
      <input type="hidden" name="id" value={vehicleId} />
      <label className="block space-y-1">
        <span className="block text-sm text-gray-600">{tb.data}</span>
        <input
          type="date"
          name="dataBaixa"
          required
          min={avui}
          value={data}
          onChange={(ev) => setData(ev.target.value)}
          className="w-full rounded-md border bg-white px-3 py-2 sm:w-auto"
        />
      </label>
      <p className="text-sm text-gray-700">{tb.ajudaFlota}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pendent}
          className={`${boto} bg-red-700 text-white`}
        >
          {pendent ? tb.enviant : tb.enviaAlta}
        </button>
        <button
          type="button"
          disabled={pendent}
          onClick={() => setObert(false)}
          className={`${boto} border bg-white`}
        >
          {tb.cancel}
        </button>
        {!pendent && estat.error && (
          <span className="text-sm text-red-700">{estat.error}</span>
        )}
      </div>
    </form>
  );
}

/** Anul·lació d'una baixa enviada: abans d'enviar, es mostra el correu per confirmar-lo. */
export function BotoAnula({
  vehicleId,
}: {
  vehicleId: string;
  matricula: string;
}) {
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(
    anulaBaixa,
    {},
  );
  // La confirmació és la previsualització del correu d'anul·lació.
  const { formRef, camp, dialeg } = useConfirmaCorreu(estat.previsualitzacio);

  return (
    <form
      ref={formRef}
      action={accio}
      className="flex flex-wrap items-center gap-3"
    >
      {camp}
      {dialeg}
      <input type="hidden" name="id" value={vehicleId} />
      <button
        type="submit"
        disabled={pendent}
        className={`${boto} border bg-white`}
      >
        {pendent ? tb.anulant : tb.anula}
      </button>
      {!pendent && estat.error && (
        <span className="text-sm text-red-700">{estat.error}</span>
      )}
      {!pendent && estat.ok && (
        <span className="text-sm text-green-800">{estat.ok}</span>
      )}
    </form>
  );
}

/** Enviament incert: Administració mira a Elements enviats i diu si el correu ha sortit. */
export function PendentConfirmar({
  baixaId,
  tipus,
}: {
  baixaId: string;
  tipus: "baixa" | "anullacio";
}) {
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(
    resolEnviament,
    {},
  );

  return (
    <form
      action={accio}
      className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm"
    >
      <p className="text-amber-900">{tb.pendent(tipus)}</p>
      <input type="hidden" name="id" value={baixaId} />
      <input type="hidden" name="tipus" value={tipus} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          name="resultat"
          value="enviat"
          disabled={pendent}
          className={`${boto} bg-gray-900 text-white`}
        >
          {tb.haSortit}
        </button>
        <button
          type="submit"
          name="resultat"
          value="no_enviat"
          disabled={pendent}
          className={`${boto} border bg-white`}
        >
          {tb.noHaSortit}
        </button>
        {!pendent && estat.error && (
          <span className="text-red-700">{estat.error}</span>
        )}
      </div>
    </form>
  );
}

/** Enviat a la corredoria → Assegurat amb el PDF de la pòlissa. */
export function FormulariAssegurat({ vehicleId }: { vehicleId: string }) {
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(
    marcaAssegurat,
    {},
  );
  const [massaGran, setMassaGran] = useState(false);
  const ta = t.vehicles.assegurat;
  return (
    <form
      action={accio}
      className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-3"
    >
      <input type="hidden" name="id" value={vehicleId} />
      <p className="text-sm text-gray-700">{ta.ajuda}</p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          name="polissa"
          accept="application/pdf,.pdf"
          onChange={(ev) =>
            setMassaGran((ev.target.files?.[0]?.size ?? 0) > MIDA_PDF)
          }
          className="min-w-0 max-w-full text-sm"
        />
        <button
          type="submit"
          disabled={pendent || massaGran}
          className={`${boto} bg-blue-700 text-white`}
        >
          {ta.boto}
        </button>
      </div>
      {massaGran && (
        <p className="text-sm text-red-700">{t.vehicles.errors.pdfMida}</p>
      )}
      {!pendent && estat.error && (
        <p className="text-sm text-red-700">{estat.error}</p>
      )}
      {!pendent && estat.ok && (
        <p className="text-sm text-green-800">{estat.ok}</p>
      )}
    </form>
  );
}

/** Botó amb previsualització del correu (alta a Flota AXA o baixa a la corredoria) d'una baixa que espera Flota AXA. */
function BotoCorreuBaixa({
  baixaId,
  accio: fn,
  text,
}: {
  baixaId: string;
  accio: (prev: EstatAccio, fd: FormData) => Promise<EstatAccio>;
  text: string;
}) {
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(fn, {});
  const { formRef, camp, dialeg } = useConfirmaCorreu(estat.previsualitzacio);
  return (
    <form ref={formRef} action={accio} className="flex flex-wrap items-center gap-3">
      {camp}
      {dialeg}
      <input type="hidden" name="baixa" value={baixaId} />
      {estat.base && <input type="hidden" name="base" value={estat.base} />}
      <button type="submit" disabled={pendent} className={`${boto} bg-red-700 text-white`}>
        {pendent ? tb.enviant : text}
      </button>
      {!pendent && estat.error && <span className="text-red-700">{estat.error}</span>}
      {!pendent && estat.ok && <span className="text-green-800">{estat.ok}</span>}
    </form>
  );
}

/**
 * Baixa 'esperant_flota': falta l'alta (botó per enviar-la), o espera la relació amb la matrícula;
 * si la relació vigent ja la conté, es pot enviar la baixa a la corredoria a mà. Sempre es pot anul·lar.
 */
export function FormulariEsperantFlota({
  baixaId,
  dataBaixa,
  altaFlota,
  relacioHiEs,
  programada = false,
}: {
  baixaId: string;
  /** dd/mm/aaaa */
  dataBaixa: string;
  /** Data (dd/mm/aaaa) en què es va enviar l'alta a Flota AXA, o null si no consta enviada. */
  altaFlota: string | null;
  /** La relació vigent ja conté la matrícula. */
  relacioHiEs: boolean;
  /** Data futura: l'alta a Flota AXA sortirà sola aquell dia (no es pot enviar abans). */
  programada?: boolean;
}) {
  const [estatC, accioC, pendentC] = useActionState<EstatAccio, FormData>(cancelaBaixaPendent, {});
  return (
    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
      <p className="text-amber-900">
        {altaFlota ? tb.esperantFlota(dataBaixa, altaFlota) : programada ? tb.programadaDetall(dataBaixa) : tb.esperantSenseAlta(dataBaixa)}
      </p>
      {!altaFlota && !programada && <BotoCorreuBaixa baixaId={baixaId} accio={enviaAltaFlota} text={tb.enviaAlta} />}
      {relacioHiEs && (
        <>
          <p className="text-gray-700">{tb.relacioJaHiEs}</p>
          <BotoCorreuBaixa baixaId={baixaId} accio={enviaBaixaPendent} text={tb.envia} />
        </>
      )}
      <form
        action={accioC}
        onSubmit={(ev) => {
          if (!window.confirm(tb.confirmaCancelaPendent)) ev.preventDefault();
        }}
      >
        <input type="hidden" name="baixa" value={baixaId} />
        <button type="submit" disabled={pendentC} className="text-red-800 underline disabled:opacity-60">
          {tb.cancelaPendent}
        </button>
        {!pendentC && estatC.error && <span className="ml-2 text-red-700">{estatC.error}</span>}
      </form>
    </div>
  );
}
