"use client";

import { useRouter } from "next/navigation";
import { t } from "@/lib/textos";
import type { FiltreVehicles } from "./regles";

type Props = { actiu: FiltreVehicles; comptes: Record<FiltreVehicles, number> };

export default function FiltreVehiclesSelect({ actiu, comptes }: Props) {
  const router = useRouter();
  const tf = t.vehicles.filtre;
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-gray-700">{tf.etiqueta}</span>
      <select
        value={actiu}
        onChange={(e) =>
          router.push(e.target.value === "actius" ? "/admin/vehicles" : `/admin/vehicles?veure=${e.target.value}`)
        }
        className="min-h-11 rounded-md border bg-white px-3"
      >
        {(["actius", "pendents", "polisses", "tots"] as const).map((f) => (
          <option key={f} value={f}>
            {tf.opcions[f]} ({comptes[f]})
          </option>
        ))}
      </select>
    </label>
  );
}
