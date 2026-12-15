---
title: 'Els meus vehicles: el validador demana la baixa anticipada'
type: 'feature'
created: '2026-12-15'
status: 'in-review'
context: ['{project-root}/_bmad-output/implementation-artifacts/spec-baixa-via-flota-axa.md']
---

## Intent

**Problem:** Un validador no té cap lloc on veure els vehicles tot risc dels quals és responsable (`vehicles_assegurats.responsable_id`) ni pot demanar-ne la baixa abans de la data prevista; avui només ho pot fer responent un Avís.

**Approach:** Pantalla nova **Els meus vehicles** (`/els-meus-vehicles`, al menú per al rol `validador`) amb els seus vehicles. Per a un vehicle `assegurat` sense baixa en curs, el validador hi **sol·licita la baixa** (data ≥ avui i motiu opcional). La sol·licitud queda pendent; **Administració té l'última paraula** a `/admin/vehicles`: la tramita amb la via de sempre (`donaDeBaixa`, alta a Flota AXA amb previsualització, amb la data demanada preomplerta) o la rebutja amb un comentari.

## Product Decisions (en Roger, 15/12)

- Ubicació: pantalla nova "Els meus vehicles" (no a l'Inici ni dins /admin/vehicles).
- Flux: sol·licitud que valida Administració; el validador mai envia correus ni crea baixes.

## Boundaries & Constraints

**Always:** Escriptures només per funcions `security definer` que comproven qui crida. Textos a `lib/textos`. La baixa real segueix passant per `donaDeBaixa` (sense canvis de flux).

**Ask First:** Aplicar la migració 0038, fer push.

**Never:** Que el validador creï `baixes` o enviï correus. Tocar el flux d'Avisos.

## Disseny

- Migració `0038_sollicituds_baixa.sql`: taula `sollicituds_baixa` (vehicle, data_baixa, motiu ≤ 500, sollicitant, estat `pendent|aprovada|rebutjada|cancelada`, resolt_per/at, comentari, baixa_id). Una sola `pendent` per vehicle. RLS de lectura: admin o el sol·licitant. Funcions:
  - `sollicita_baixa(vehicle, data, motiu)`: rol validador, responsable del vehicle, vehicle `assegurat`, data ≥ avui, cap baixa en curs ni sol·licitud pendent.
  - `cancela_sollicitud_baixa(id)`: el sol·licitant, només si pendent.
  - `rebutja_sollicitud_baixa(id, comentari)`: admin, només si pendent.
  - `aprova_sollicituds_baixa(vehicle, baixa)`: admin; marca aprovada la pendent del vehicle. `donaDeBaixa` la crida quan l'alta a Flota AXA ja ha sortit (no falla l'acció si no hi ha sol·licitud).
- Pantalla del validador: llista amb matrícula, model, data prevista i estat: baixa en tràmit (si hi ha `baixes` en curs) › sol·licitud pendent (amb botó cancel·lar) › rebutjada recent (amb comentari) › botó "Demana la baixa".
- `/admin/vehicles`: a la fila d'un vehicle amb sol·licitud pendent, un requadre amb qui, data i motiu; el formulari de baixa arrenca amb la data demanada; botó "Rebutja" amb comentari. Comptador de sol·licituds pendents a l'entrada de menú Vehicles per a Administració.

## I/O & Edge-Case Matrix

| Escenari | Resultat |
|---|---|
| Validador demana baixa d'un vehicle seu `assegurat` | Sol·licitud `pendent`; Administració la veu a la fila |
| Vehicle d'un altre / no `assegurat` / baixa en curs / ja pendent / data passada | Error clar, res no es desa |
| Administració tramita | Via actual; en sortir l'alta, sol·licitud `aprovada` amb `baixa_id` |
| Administració rebutja | `rebutjada` amb comentari; el validador ho veu i pot tornar a demanar |
| Validador cancel·la | `cancelada` |

## Verificació

`npm test`, `npm run build`, un revisor. La migració no s'aplica sense permís.
