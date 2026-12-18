"use client";

import { useRef, useState, type ReactNode } from "react";
import type { Previsualitzacio } from "@/lib/correu/previsualitzacio";
import { t } from "@/lib/textos";

const tc = t.correu;

/** Diàleg amb el correu tal com sortirà: assumpte, destinataris, adjunts i cos. */
export function DialegCorreu({
  p,
  onEnvia,
  onCancela,
}: {
  p: Previsualitzacio;
  onEnvia: () => void;
  onCancela: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialeg-correu-titol"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
        <h2 id="dialeg-correu-titol" className="mb-3 text-lg font-semibold">
          {tc.titol}
        </h2>
        {p.programat && <p className="mb-3 rounded-md bg-blue-50 p-2 text-sm text-blue-900">{p.programat}</p>}
        {p.proves && (
          <p className="mb-3 rounded-md bg-amber-50 p-2 text-sm text-amber-900">{tc.proves}</p>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-gray-600">{tc.per}</dt>
          <dd className="break-all">{p.to.join(", ")}</dd>
          <dt className="text-gray-600">{tc.cc}</dt>
          <dd className="break-all">{p.cc.length ? p.cc.join(", ") : "—"}</dd>
          <dt className="text-gray-600">{tc.assumpte}</dt>
          <dd className="font-medium">{p.assumpte}</dd>
          {p.adjunts.length > 0 && (
            <>
              <dt className="text-gray-600">{tc.adjunts}</dt>
              <dd>{p.adjunts.join(", ")}</dd>
            </>
          )}
        </dl>
        <pre className="mt-3 whitespace-pre-wrap rounded-md border bg-gray-50 p-3 font-sans text-sm">{p.cos}</pre>
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onCancela} className="min-h-11 rounded-md border bg-white px-4 font-medium">
            {tc.cancela}
          </button>
          <button
            type="button"
            onClick={onEnvia}
            autoFocus
            className="min-h-11 rounded-md bg-blue-700 px-4 font-medium text-white"
          >
            {tc.envia}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Per a formularis amb `useActionState`: l'acció retorna `previsualitzacio` si cal confirmar.
 * Posa `camp` dins el form i `formRef` al form; `dialeg` es pinta on sigui.
 */
export function useConfirmaCorreu(previsualitzacio: Previsualitzacio | undefined): {
  formRef: React.RefObject<HTMLFormElement | null>;
  camp: ReactNode;
  dialeg: ReactNode;
} {
  const formRef = useRef<HTMLFormElement>(null);
  const empremtaRef = useRef<HTMLInputElement>(null);
  const [tancada, setTancada] = useState<Previsualitzacio | null>(null);
  const p = previsualitzacio && previsualitzacio !== tancada ? previsualitzacio : null;

  const camp = <input ref={empremtaRef} type="hidden" name="empremta" defaultValue="" />;
  const dialeg = p ? (
    <DialegCorreu
      p={p}
      onCancela={() => setTancada(p)}
      onEnvia={() => {
        setTancada(p);
        // L'empremta només viatja en aquest enviament: un altre clic tornarà a previsualitzar.
        if (empremtaRef.current) empremtaRef.current.value = p.empremta;
        formRef.current?.requestSubmit();
        if (empremtaRef.current) empremtaRef.current.value = "";
      }}
    />
  ) : null;
  return { formRef, camp, dialeg };
}
