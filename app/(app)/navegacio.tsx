"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Car,
  CheckSquare,
  FilePlus,
  Home,
  LogOut,
  Menu,
  Package,
  Receipt,
  Truck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { t } from "@/lib/textos";

const ICONES = {
  inici: Home,
  altes: FilePlus,
  validar: CheckSquare,
  incidencies: AlertTriangle,
  comptabilitat: Wallet,
  vehicles: Car,
  flota: Truck,
  rebuts: Receipt,
  estoc: Package,
  usuaris: Users,
} satisfies Record<string, LucideIcon>;

export type ItemMenu = { href: string; text: string; icona: keyof typeof ICONES; insignia?: number | null };
export type GrupMenu = { titol: string; items: ItemMenu[] };
export type PeuMenu = { nom: string; centre: string; rols: string };

function esActiu(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Marca({ onNavega }: { onNavega?: () => void }) {
  return (
    <Link href="/" onClick={onNavega} className="flex min-h-11 items-center gap-2 font-medium tracking-tight text-black">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-grupnordest.png" alt="Grup Nordest" width={90} height={24} className="h-6 w-[90px] object-cover" />
      <span className="text-sm leading-tight">{t.app.titol}</span>
    </Link>
  );
}

function Contingut({ grups, peu, pathname, onNavega }: { grups: GrupMenu[]; peu: PeuMenu; pathname: string; onNavega?: () => void }) {
  return (
    <>
      <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {grups.map((g) => (
          <div key={g.titol}>
            <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-gray-500">{g.titol}</p>
            <ul className="space-y-0.5">
              {g.items.map((it) => {
                const actiu = esActiu(pathname, it.href);
                const Icona = ICONES[it.icona];
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      onClick={onNavega}
                      aria-current={actiu ? "page" : undefined}
                      className={`flex min-h-11 items-center gap-3 rounded-md border-l-2 px-3 text-sm ${
                        actiu
                          ? "border-cn-violeta bg-gray-100 font-medium text-black"
                          : "border-transparent text-gray-700 hover:bg-gray-50 hover:text-black"
                      }`}
                    >
                      <Icona aria-hidden className="size-4 shrink-0" />
                      <span className="flex-1">{it.text}</span>
                      {it.insignia ? (
                        <span className="rounded-full bg-cn-vermell-foc px-2 py-0.5 text-xs font-medium text-white">{it.insignia}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="space-y-1 border-t border-gray-200 px-6 py-4">
        <p className="text-sm font-medium text-black">{peu.nom}</p>
        <p className="text-xs text-gray-600">{peu.centre}</p>
        <p className="text-xs text-gray-600">{peu.rols}</p>
        <form action="/auth/sortir" method="post" className="pt-2">
          <button
            type="submit"
            className="-mx-3 flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-gray-700 hover:bg-gray-50 hover:text-black"
          >
            <LogOut aria-hidden className="size-4" />
            {t.menu.sortir}
          </button>
        </form>
      </div>
    </>
  );
}

export default function Navegacio({ grups, peu }: { grups: GrupMenu[]; peu: PeuMenu }) {
  const pathname = usePathname();
  const [obert, setObert] = useState(false);
  const botoObrir = useRef<HTMLButtonElement>(null);

  // Tanca el calaix en navegar.
  useEffect(() => setObert(false), [pathname]);

  // Esc tanca i bloqueja l'scroll del fons mentre és obert.
  useEffect(() => {
    if (!obert) return;
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setObert(false);
    document.addEventListener("keydown", tecla);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const boto = botoObrir.current;
    return () => {
      boto?.focus();
      document.removeEventListener("keydown", tecla);
      document.body.style.overflow = overflow;
    };
  }, [obert]);

  return (
    <>
      {/* Escriptori */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-gray-200 bg-white lg:flex">
        <div className="px-6 pt-5">
          <Marca />
        </div>
        <Contingut grups={grups} peu={peu} pathname={pathname} />
      </aside>

      {/* Mòbil */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-gray-200 bg-white px-3 lg:hidden">
        <Marca />
        <button
          type="button"
          ref={botoObrir}
          onClick={() => setObert(true)}
          aria-label={t.menu.obrirMenu}
          aria-expanded={obert}
          aria-controls="menu-mobil"
          className="flex size-11 items-center justify-center rounded-md text-gray-800 hover:bg-gray-100"
        >
          <Menu aria-hidden className="size-5" />
        </button>
      </header>
      {obert && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setObert(false)} aria-hidden />
          <div id="menu-mobil" role="dialog" aria-modal="true" aria-label={t.menu.titol} className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between px-3 pt-2">
              <Marca onNavega={() => setObert(false)} />
              <button
                type="button"
                onClick={() => setObert(false)}
                aria-label={t.menu.tancarMenu}
                autoFocus
                className="flex size-11 items-center justify-center rounded-md text-gray-800 hover:bg-gray-100"
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
            <Contingut grups={grups} peu={peu} pathname={pathname} onNavega={() => setObert(false)} />
          </div>
        </div>
      )}
    </>
  );
}
