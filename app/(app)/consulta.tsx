"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { t } from "@/lib/textos";
import { consultaAssegurat, type ResultatConsulta } from "./consulta-actions";

const c = t.consulta;

export default function Consulta() {
  const [valor, setValor] = useState("");
  const [resultat, setResultat] = useState<ResultatConsulta | null>(null);
  const [pendent, startTransition] = useTransition();

  function cerca(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => setResultat(await consultaAssegurat(valor)));
  }

  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
      <form onSubmit={cerca} className="space-y-2">
        <label htmlFor="consulta-matricula" className="block text-lg font-medium">
          {c.titol}
        </label>
        <div className="flex gap-2">
          <input
            id="consulta-matricula"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder={c.placeholder}
            autoCapitalize="characters"
            autoComplete="off"
            className="min-h-11 w-full rounded-md border px-3 uppercase"
          />
          <button type="submit" disabled={pendent} className="min-h-11 rounded-md bg-black px-4 text-white disabled:opacity-50">
            {pendent ? c.cercant : c.cerca}
          </button>
        </div>
      </form>
      {resultat &&
        ("error" in resultat ? (
          <p role="alert" className="text-sm text-red-700">
            {resultat.error}
          </p>
        ) : (
          <div aria-live="polite" className="space-y-1 border-t border-gray-200 pt-3">
            <p className={resultat.assegurat ? "font-semibold text-green-800" : "font-semibold text-red-700"}>
              {resultat.matricula}: {resultat.titol}
            </p>
            {resultat.linies.map((l) => (
              <p key={l} className="text-sm text-gray-700">
                {l}
              </p>
            ))}
            {resultat.enllacAlta && (
              <Link href="/altes" className="inline-flex min-h-11 items-center text-sm underline">
                {c.demanarAlta}
              </Link>
            )}
          </div>
        ))}
    </div>
  );
}
