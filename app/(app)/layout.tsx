import Link from "next/link";
import { t } from "@/lib/textos";
import { esValidadorDeQualsevol } from "@/lib/altes/regles";
import { compta } from "@/lib/incidencies/llista";
import { createClient } from "@/lib/supabase/server";
import { esAdmin, exigeixUsuariActiu } from "@/lib/usuari-actual";

const enllac = "inline-flex min-h-11 items-center px-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-black";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Cada pàgina també ho comprova: el layout no es torna a executar en navegar entre pàgines.
  const usuari = await exigeixUsuariActiu();
  // Comptador del menú: si falla, el menú es mostra igualment sense el número.
  const incidencies = esAdmin(usuari) ? await compta(await createClient()).catch(() => null) : null;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-gray-200 bg-white">
        <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-2 px-2 py-1">
          <Link href="/" className="mr-2 inline-flex min-h-11 items-center gap-2 px-2 font-medium tracking-tight text-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-grupnordest.png" alt="Grup Nordest" width={90} height={24} className="h-6 w-[90px] object-cover" />
            {t.app.titol}
          </Link>
          <Link href="/" className={enllac}>
            {t.menu.inici}
          </Link>
          <Link href="/altes" className={enllac}>
            {t.menu.altes}
          </Link>
          {esValidadorDeQualsevol(usuari.rols) && (
            <Link href="/validar" className={enllac}>
              {t.menu.validar}
            </Link>
          )}
          <Link href="/comptabilitat" className={enllac}>
            {esAdmin(usuari) ? t.menu.comptabilitat : t.menu.mevaDespesa}
          </Link>
          {esAdmin(usuari) && (
            <>
              <Link href="/admin/incidencies" className={enllac}>
                {t.menu.incidencies}
                {incidencies ? ` (${incidencies})` : ""}
              </Link>
              <Link href="/admin/vehicles" className={enllac}>
                {t.menu.vehicles}
              </Link>
              <Link href="/admin/rebuts" className={enllac}>
                {t.menu.rebuts}
              </Link>
              <Link href="/admin/flota" className={enllac}>
                {t.menu.flota}
              </Link>
              <Link href="/admin/estoc" className={enllac}>
                {t.menu.estoc}
              </Link>
              <Link href="/admin/usuaris" className={enllac}>
                {t.menu.usuaris}
              </Link>
            </>
          )}
          <form action="/auth/sortir" method="post" className="ml-auto">
            <button type="submit" className={enllac}>
              {t.menu.sortir}
            </button>
          </form>
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">{children}</main>
    </div>
  );
}
