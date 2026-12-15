import { t } from "@/lib/textos";
import { esValidadorDeQualsevol } from "@/lib/altes/regles";
import { compta } from "@/lib/incidencies/llista";
import { createClient } from "@/lib/supabase/server";
import { esAdmin, exigeixUsuariActiu, potConsultarVehicles } from "@/lib/usuari-actual";
import Navegacio, { type GrupMenu } from "./navegacio";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Cada pàgina també ho comprova: el layout no es torna a executar en navegar entre pàgines.
  const usuari = await exigeixUsuariActiu();
  const admin = esAdmin(usuari);
  // Comptador del menú: si falla, el menú es mostra igualment sense el número.
  const incidencies = admin ? await compta(await createClient()).catch(() => null) : null;

  const grups: GrupMenu[] = [
    {
      titol: t.menu.grups.feina,
      items: [
        { href: "/", text: t.menu.inici, icona: "inici" },
        { href: "/altes", text: t.menu.altes, icona: "altes" },
        ...(esValidadorDeQualsevol(usuari.rols) ? [{ href: "/validar", text: t.menu.validar, icona: "validar" as const }] : []),
        ...(usuari.rols.includes("validador") ? [{ href: "/els-meus-vehicles", text: t.menu.elsMeusVehicles, icona: "vehicles" as const }] : []),
      ],
    },
    {
      titol: t.menu.grups.seguiment,
      items: [
        ...(admin ? [{ href: "/admin/incidencies", text: t.menu.incidencies, icona: "incidencies" as const, insignia: incidencies }] : []),
        { href: "/comptabilitat", text: admin ? t.menu.comptabilitat : t.menu.mevaDespesa, icona: "comptabilitat" },
      ],
    },
    {
      titol: t.menu.grups.administracio,
      items: admin
        ? [
            { href: "/admin/vehicles", text: t.menu.vehicles, icona: "vehicles" },
            { href: "/admin/flota", text: t.menu.flota, icona: "flota" },
            { href: "/admin/rebuts", text: t.menu.rebuts, icona: "rebuts" },
            { href: "/admin/estoc", text: t.menu.estoc, icona: "estoc" },
            { href: "/admin/usuaris", text: t.menu.usuaris, icona: "usuaris" },
          ]
        : potConsultarVehicles(usuari)
          ? [{ href: "/admin/vehicles", text: t.menu.vehicles, icona: "vehicles" as const }]
          : [],
    },
  ].filter((g) => g.items.length > 0) as GrupMenu[];

  const peu = {
    nom: usuari.nom,
    centre: usuari.centre?.nom ?? t.inici.senseCentre,
    rols: usuari.rols.length ? usuari.rols.map((r) => t.rols[r]).join(", ") : t.inici.senseRols,
  };

  return (
    <div className="min-h-dvh">
      <Navegacio grups={grups} peu={peu} />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
