"use client";

import { useActionState, useState } from "react";
import { t } from "@/lib/textos";
import { rebutjaSollicitud, type EstatSollicitudAccio } from "./sollicitud-actions";

const boto = "min-h-11 rounded-md px-4 font-medium disabled:opacity-60";
const ta = t.elsMeusVehicles.admin;

/** Administració rebutja la sol·licitud de baixa del responsable, amb un comentari opcional. */
export function BotoRebutja({ sollicitudId }: { sollicitudId: string }) {
  const [obert, setObert] = useState(false);
  const [estat, accio, pendent] = useActionState<EstatSollicitudAccio, FormData>(rebutjaSollicitud, {});

  if (!obert) {
    return (
      <button type="button" onClick={() => setObert(true)} className={`${boto} border bg-white`}>
        {ta.rebutja}
      </button>
    );
  }
  return (
    <form action={accio} className="space-y-2">
      <input type="hidden" name="id" value={sollicitudId} />
      <label className="block space-y-1">
        <span className="block text-gray-600">{ta.comentari}</span>
        <textarea name="comentari" maxLength={500} rows={2} className="w-full rounded-md border bg-white px-3 py-2" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pendent} className={`${boto} bg-gray-900 text-white`}>
          {ta.confirmaRebuig}
        </button>
        <button type="button" disabled={pendent} onClick={() => setObert(false)} className={`${boto} border bg-white`}>
          {t.elsMeusVehicles.cancel}
        </button>
        {!pendent && estat.error && <span className="text-red-700">{estat.error}</span>}
      </div>
    </form>
  );
}
