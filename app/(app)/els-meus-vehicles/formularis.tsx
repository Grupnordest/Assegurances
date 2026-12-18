"use client";

import { useActionState, useState } from "react";
import { t } from "@/lib/textos";
import { canviaDataPrevista, retiraSollicitud, sollicitaBaixa, type EstatAccio } from "./actions";

const boto = "min-h-11 rounded-md px-4 font-medium disabled:opacity-60";
const tm = t.elsMeusVehicles;

/** Botó "Demana la baixa" que obre el formulari (data i motiu). */
export function FormulariSollicitud({ vehicleId, avui }: { vehicleId: string; avui: string }) {
  const [obert, setObert] = useState(false);
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(sollicitaBaixa, {});

  if (!obert) {
    return (
      <button type="button" onClick={() => setObert(true)} className={`${boto} border border-red-300 bg-white text-red-800`}>
        {tm.demana}
      </button>
    );
  }

  return (
    <form action={accio} className="space-y-3 rounded-md border border-red-200 bg-red-50/40 p-3">
      <p className="font-medium">{tm.titolFormulari}</p>
      <input type="hidden" name="id" value={vehicleId} />
      <label className="block space-y-1">
        <span className="block text-sm text-gray-600">{tm.data}</span>
        <input
          type="date"
          name="dataBaixa"
          required
          min={avui}
          defaultValue={avui}
          className="w-full rounded-md border bg-white px-3 py-2 sm:w-auto"
        />
      </label>
      <label className="block space-y-1">
        <span className="block text-sm text-gray-600">{tm.motiu}</span>
        <textarea name="motiu" maxLength={500} rows={2} className="w-full rounded-md border bg-white px-3 py-2" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pendent} className={`${boto} bg-red-700 text-white`}>
          {pendent ? tm.enviant : tm.envia}
        </button>
        <button type="button" disabled={pendent} onClick={() => setObert(false)} className={`${boto} border bg-white`}>
          {tm.cancel}
        </button>
        {!pendent && estat.error && <span className="text-sm text-red-700">{estat.error}</span>}
      </div>
    </form>
  );
}

/** Retira una sol·licitud pendent. */
export function BotoRetira({ sollicitudId }: { sollicitudId: string }) {
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(retiraSollicitud, {});
  return (
    <form
      action={accio}
      onSubmit={(ev) => {
        if (!window.confirm(tm.confirmaRetira)) ev.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={sollicitudId} />
      <button type="submit" disabled={pendent} className="text-sm text-red-800 underline disabled:opacity-60">
        {tm.retira}
      </button>
      {!pendent && estat.error && <span className="ml-2 text-sm text-red-700">{estat.error}</span>}
    </form>
  );
}

/** Canvia la data prevista de baixa directament (sense Administració). */
export function FormulariDataPrevista({ vehicleId, dema, actual }: { vehicleId: string; dema: string; actual: string | null }) {
  const [obert, setObert] = useState(false);
  const [estat, accio, pendent] = useActionState<EstatAccio, FormData>(canviaDataPrevista, {});

  if (!obert) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setObert(true)} className={`${boto} border bg-white`}>
          {tm.canviaData}
        </button>
        {estat.ok && <span className="text-sm text-green-800">{estat.ok}</span>}
      </div>
    );
  }

  return (
    <form
      action={accio}
      className="space-y-3 rounded-md border p-3"
    >
      <input type="hidden" name="id" value={vehicleId} />
      <label className="block space-y-1">
        <span className="block text-sm text-gray-600">{tm.novaData}</span>
        <input
          type="date"
          name="data"
          required
          min={dema}
          defaultValue={actual && actual >= dema ? actual : dema}
          className="w-full rounded-md border bg-white px-3 py-2 sm:w-auto"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pendent} className={`${boto} bg-blue-700 text-white`}>
          {pendent ? tm.enviant : tm.desaData}
        </button>
        <button type="button" disabled={pendent} onClick={() => setObert(false)} className={`${boto} border bg-white`}>
          {tm.cancel}
        </button>
        {!pendent && estat.error && <span className="text-sm text-red-700">{estat.error}</span>}
        {!pendent && estat.ok && <span className="text-sm text-green-800">{estat.ok}</span>}
      </div>
    </form>
  );
}
