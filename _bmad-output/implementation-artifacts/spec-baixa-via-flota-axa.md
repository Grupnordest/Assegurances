---
title: 'Baixa de tot risc via alta a Flota AXA VO'
type: 'feature'
created: '2026-12-10'
status: 'done'
baseline_commit: '193d974e1b50a23b66310d100f6ad2fb0a972c5f'
context: ['{project-root}/_bmad-output/implementation-artifacts/spec-baixa-real.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Masnou no tramita cap baixa de tot risc sense una Relació de Flota AXA on consti que el vehicle ja està assegurat a AXA. Avui l'eina envia la baixa a Masnou directament amb la pòlissa i no demana mai l'alta a AXA.

**Approach:** Demanar una baixa = enviar un correu d'alta a Flota AXA VO (Proassa) i deixar la baixa en estat `esperant_flota`. Quan entra una Relació de Flota VO (de moment pujada a mà; la lectura de la bústia assegurances@grupnordest.com és una spec a part), l'eina envia sola la baixa a Masnou de cada vehicle en espera que hi surti, amb la relació adjunta, i avisa Administració.

## Product Decisions

- Flota AXA VO = Proassa: l'alta va a `destinatarisProassa`. -- És el mateix canal que l'estoc.
- Sempre es demana l'alta, sigui quin sigui el motiu de la baixa (venut o no). No es pregunta el motiu.
- El correu de baixa a Masnou només s'escriu quan hi ha una relació amb la matrícula i adjunta NOMÉS la relació (no la pòlissa). `justificant_tipus = 'relacio'`.
- Procés automàtic (decisió d'en Roger, 11/12): l'alta a Proassa es previsualitza només quan la demana Administració; des d'un avís surt directa. La baixa a Masnou surt sola en entrar la relació, sense previsualització. Tots dos casos avisen Administració per correu.
- Si la data de baixa ja ha passat quan s'envia a Masnou, es porta a avui.
- Baixes `enviada` existents: ja tramitades a mà, no es toquen. L'única `pendent_polissa` (4169GJP) passa al flux nou.

## Boundaries & Constraints

**Always:** Els correus que Administració envia a mà (alta des d'Administració, reenviament d'alta) es previsualitzen (`previsualitza`/`calConfirmar`); la baixa automàtica a Masnou és l'excepció acordada. Patró de dues fases (reserva → correu → confirma; incert → queda per resoldre). `CORREU_PROVES` respectat via `destinataris*`. Textos a `lib/textos`.

**Ask First:** Aplicar la migració a Supabase, fer push.

**Never:** Implementar la lectura de bústia aquí (spec a part). Tocar baixes `enviada`. Canviar el càlcul d'extorns.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Baixa des d'Administració | vehicle `assegurat`, data ≥ avui | Previsualitza alta a Proassa → confirma → baixa `esperant_flota` amb `alta_flota_at` | Correu falla segur: es descarta la baixa. Incert: baixa queda amb `alta_flota_at` null |
| Baixa des d'un avís | responsable respon "baixa" | `respon_baixa_avis` crea `esperant_flota`; s'envia l'alta a Proassa directament (com avui la baixa) i es marca `alta_flota_at` | Si falla: queda `alta_flota_at` null i s'avisa Administració |
| Alta no enviada | `esperant_flota`, `alta_flota_at` null | Fila mostra "Envia l'alta a Flota AXA" (amb previsualització) i "Anul·la" | — |
| Relació amb la matrícula | entra una relació que conté la matrícula d'una baixa `esperant_flota` | Dins `carregaRelacio` (funció reutilitzable per la futura bústia): per cada baixa, activa → correu a Masnou amb la relació adjunta → confirma; justificant = fitxer de la relació. Correu resum a Administració | Una baixa que falla no atura les altres; falla segura → torna a `esperant_flota`; incert → per resoldre a la fila |
| Relació sense la matrícula | `esperant_flota` | Fila mostra "Esperant Flota AXA (alta enviada dd/mm)" | — |
| Pujada de relació | `carregaRelacio` | Missatge ok diu quantes baixes s'han enviat a Masnou i quantes han fallat | — |
| Relació ja pujada abans | `esperant_flota`, la relació vigent ja conté la matrícula | Botó "Envia la baixa a Masnou" a la fila (amb previsualització) | — |

</frozen-after-approval>

## Code Map

- `supabase/migrations/0005_baixes.sql` -- `baixes`, `relacions_flota_vo`, `registra_relacio`, `confirma_baixa`
- `supabase/migrations/0016_avisos.sql` -- check d'estat i índex `baixes_una_en_curs` (inclou `pendent_polissa`)
- `supabase/migrations/0019_avisos_revisio.sql` -- `activa_baixa_pendent`, `cancela_baixa_pendent`
- `supabase/migrations/0020_incidencies.sql` -- `respon_baixa_avis` (crea `pendent_polissa`/`enviant`)
- `app/(app)/admin/vehicles/baixa-actions.ts` -- `donaDeBaixa`, `enviaBaixaPendent`, `enviaBaixaAmbPolissa`, `desaPolissaLot`, `carregaRelacio`
- `lib/avisos/servidor.ts` -- baixa des d'un avís (~l.370) i llista d'estats (l.123)
- `lib/correu/plantilles.ts` -- `correuBaixa`, `correuBaixaPendentPolissa`
- `lib/correu/config.ts` -- `destinatarisProassa`
- `app/(app)/admin/vehicles/page.tsx`, `fila-vehicle.tsx` -- carrega baixa en curs i formularis
- `lib/incidencies/llista.ts` -- incidència `baixa_pendent_polissa`

## Tasks & Acceptance

**Execution:**
- [x] `supabase/migrations/0032_baixa_flota_axa.sql` -- Estat `esperant_flota` substitueix `pendent_polissa` (check, índex únic, migra files existents); columna `baixes.alta_flota_at timestamptz`; RPCs: `prepara_baixa_flota(p_vehicle, p_data, p_extorn)` (admin), `marca_alta_flota(p_baixa)`, `respon_baixa_avis` crea sempre `esperant_flota` amb `justificant_tipus='relacio'`; `activa_baixa_pendent`/`cancela_baixa_pendent` passen a `esperant_flota` (activa desa justificant = fitxer de la relació i `justificant_tipus='relacio'`). Revoke/grant com les anteriors.
- [x] `lib/correu/plantilles.ts` -- `correuAltaFlotaAxa({matricula, marcaModel, data, signatura})`; `correuBaixa` diu "Adjunto relació de Flota AXA on consta assegurat." i deixa la pòlissa. Substituir `correuBaixaPendentPolissa` per avís a Administració de "alta no enviada".
- [x] `app/(app)/admin/vehicles/baixa-actions.ts` -- `donaDeBaixa` envia l'alta (previsualització amb `destinatarisProassa`, sense adjunt de pòlissa); nova `enviaAltaFlota` (reenviar); nova funció de servidor `enviaBaixesDeRelacio(relacioId)` (sense previsualització, a `lib/`, reutilitzable per la bústia) cridada per `carregaRelacio`; `enviaBaixaPendent` → botó manual adjuntant la relació vigent; treure l'enviament de baixa de `desaPolissaLot`.
- [x] `lib/avisos/servidor.ts` -- camí de baixa: envia alta a Proassa, `marca_alta_flota`; estats `esperant_flota`.
- [x] `fila-vehicle.tsx`, `page.tsx` -- estat `esperant_flota`, botons segons `alta_flota_at` i si la relació vigent conté la matrícula; formulari de baixa sense pòlissa.
- [x] `lib/incidencies/llista.ts` + tests -- incidència "Baixa esperant Flota AXA" (alta no enviada o >15 dies esperant).
- [x] `lib/textos` -- textos nous. Tests de plantilles a `lib/correu/correu.test.ts`.

**Acceptance Criteria:**
- Given 4169GJP `pendent_polissa`, when s'aplica la migració, then queda `esperant_flota` sense alta enviada i Administració pot enviar-la.
- Given `CORREU_PROVES`, when s'envia l'alta o la baixa, then només va a l'adreça de proves.

## Verification

**Commands:**
- `npm run lint && npx tsc --noEmit && npm test` -- expected: tot verd

## Spec Change Log

- 2026-12-11 revisió: 8 patches (rebuts/cartera amb esperant_flota, relació ≥ data alta, alta fallida → anullada, concurrència en_curs, avisos protegits, "no ha sortit" segons justificant, text incidència).
