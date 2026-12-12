---
title: 'Navegació en barra lateral i millora visual de la portada'
type: 'feature'
created: '2026-12-12'
status: 'done'
baseline_commit: '2979539'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** El menú són dues files horitzontals d'enllaços (fins a 11 per a Administració) que s'embolcallen sense ordre; costa trobar les opcions i en mòbil ocupen mitja pantalla. La portada té quatre targetes iguals sense jerarquia.

**Approach:** Substituir la capçalera per una barra lateral esquerra agrupada, amb icones, que en mòbil es converteix en un calaix obert amb ☰; moure Centre/Rols al peu de la barra i polir la portada amb el design system existent. Només disseny i navegació.

## Product Decisions

- Opcions per grups: **Feina diària** (Inici, Demanar alta, Pendents de validar) · **Seguiment** (Incidències amb número, Comptabilitat / La meva despesa) · **Administració** (Vehicles tot risc, Vehicles flota, Rebuts, Estoc, Usuaris). Un grup sense opcions visibles no es mostra.
- Mòbil: barra superior estreta (logo + títol + botó ☰); el calaix surt des de l'esquerra i es tanca en triar opció, amb Esc o tocant fora.
- Icones de `lucide-react` (dependència nova aprovada).
- Nom, centre i rols passen al peu de la barra, amb "Surt"; la targeta Centre/Rols desapareix de la portada.

## Boundaries & Constraints

**Always:** Mateixes condicions de visibilitat que ara (`esValidadorDeQualsevol`, `esAdmin`); textos des de `lib/textos.ts`; objectius tàctils ≥44px (`min-h-11`); enllaç actiu marcat (`aria-current="page"`); colors i tipografia de `app/globals.css`; comptador d'incidències opcional si falla.

**Ask First:** Canviar rutes, textos de negoci o afegir cap altra dependència.

**Never:** Tocar server actions, consultes, RLS, permisos ni lògica de `lib/`; redissenyar les pàgines interiors (només hereten el nou marc); fer push.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Administració, escriptori | rol administracio, ≥1024px | Barra fixa a l'esquerra amb els 3 grups i "Incidències 11" com a insígnia | N/A |
| Sol·licitant | només sollicitant | Inici, Demanar alta, La meva despesa; cap grup Administració | N/A |
| Mòbil | <1024px | Contingut a tota amplada; ☰ obre el calaix | N/A |
| Comptador falla | `compta` rebutja | Incidències sense insígnia | `.catch(() => null)` es manté |

</frozen-after-approval>

## Code Map

- `app/(app)/layout.tsx` -- server component: capçalera actual, càlcul de visibilitat per rol i comptador d'incidències.
- `app/(app)/page.tsx` -- portada: salutació, `<Consulta/>`, avisos, targeta Centre/Rols.
- `app/(app)/consulta.tsx` -- targeta "Està assegurat?" (client).
- `app/globals.css` -- design system Camper Nordest (paleta remapejada, DM Sans, focus violeta).
- `lib/textos.ts` -- `t.menu`, `t.inici`, `t.rols`.
- `lib/altes/regles.ts`, `lib/usuari-actual.ts` -- `esValidadorDeQualsevol`, `esAdmin`, `UsuariActual` (nom, centre, rols).

## Tasks & Acceptance

**Execution:**
- [x] `package.json` -- afegir `lucide-react` -- icones.
- [x] `lib/textos.ts` -- afegir `t.menu.grups` (feina, seguiment, administracio), `obrirMenu`, `tancarMenu` -- textos nous centralitzats.
- [x] `app/(app)/navegacio.tsx` (nou, client) -- rep del layout la llista d'ítems ja filtrada per rol (href, text, icona-clau, insígnia) i les dades del peu; pinta barra lateral (lg+) i calaix mòbil; marca l'actiu amb `usePathname`; tanca el calaix en navegar/Esc/clic fora i bloqueja l'scroll mentre és obert -- la lògica de rols es queda al servidor.
- [x] `app/(app)/layout.tsx` -- construir els grups segons rol i renderitzar `<Navegacio>` + `<main>` desplaçat (`lg:pl-64`), contingut amb `max-w-5xl` -- nou marc.
- [x] `app/(app)/page.tsx` -- treure la targeta Centre/Rols; capçalera "Hola, …" amb subtítol; "Els meus avisos" com a títol amb comptador de pendents; targetes amb vora suau (`border-gray-200`), `rounded-lg`, més padding i ombra lleu; estat buit més amable -- jerarquia visual.
- [x] `app/(app)/consulta.tsx` -- mateix estil de targeta i títol que la resta -- coherència.

**Acceptance Criteria:**
- Given qualsevol usuari a escriptori, when obre qualsevol pàgina, then veu la barra lateral amb només les opcions que avui veu, i l'opció de la pàgina actual destacada.
- Given un mòbil de 375px, when toca ☰ i després una opció, then el calaix s'obre, navega i es tanca; la pàgina no fa scroll horitzontal.
- Given la portada, when es carrega, then no hi ha targeta Centre/Rols i aquestes dades surten al peu de la barra.
- Given teclat, when es navega amb Tab, then tots els enllaços i "Surt" són accessibles i amb focus visible.

## Design Notes

Barra: fons blanc, vora dreta `gray-200`, amplada 16rem, logo+títol a dalt, títols de grup en `text-xs uppercase text-gray-500`, ítem actiu `bg-gray-100 font-medium` amb barra esquerra violeta. "Surt" continua sent `<form action="/auth/sortir" method="post">`.

## Verification

**Commands:**
- `npm run lint` -- sense errors
- `npm run build` -- compila
- `npm test` -- passen els tests existents

**Manual checks (if no CLI):**
- Revisar a 1280px i 375px amb rol Administració i amb un usuari sol·licitant.

- 2026-12-12: revisió (1 revisor). Aplicat: focus torna al botó ☰ en tancar, etiqueta del diàleg 'Menú', el calaix es tanca també en clicar la pàgina actual, z-30 a la barra, min-h-0 al nav. Acceptat sense canvis: bloqueig d'scroll a iOS i trampa de focus completa.
