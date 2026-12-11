---
title: 'Recollida automàtica de la Relació de Flota VO des de la bústia'
type: 'feature'
created: '2026-12-11'
status: 'done'
baseline_commit: '9ba88cc'
depends_on: ['{project-root}/_bmad-output/implementation-artifacts/spec-baixa-via-flota-axa.md']
context: ['{project-root}/_bmad-output/implementation-artifacts/spec-baixa-via-flota-axa.md', '{project-root}/_bmad-output/implementation-artifacts/spec-baixa-real.md']
---

> **No implementar fins que `spec-baixa-via-flota-axa.md` estigui feta** (cal `enviaBaixesDeRelacio(relacioId)` a `lib/` i la migració `0032`). Prerequisit extern: permís de Microsoft aprovat (vegeu "Configuració M365").

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Proassa envia la Relació de Flota VO (PDF) a assegurances@grupnordest.com i Administració l'ha de pujar a mà perquè l'eina enviï les baixes `esperant_flota` a Masnou. Si ningú la puja, les baixes s'encallen.

**Approach:** Una tasca programada de Vercel (cada hora, feiners 7–20 h Madrid) llegeix la bústia per Microsoft Graph, troba els correus de Proassa amb un PDF que es llegeix com a relació, el registra igual que `carregaRelacio` (sense duplicar), crida `enviaBaixesDeRelacio` i mou el correu a una carpeta de processats.

## Decisions (confirmades amb en Roger, 2026-12-11)

- **Permís:** `Mail.ReadWrite` (Application) a l'app de Graph existent (`MS_GRAPH_CLIENT_ID`), limitat amb **Application Access Policy** d'Exchange només a la bústia `CORREU_REMITENT` (assegurances@). L'aprova l'administrador de M365. ReadWrite (no Read) perquè cal marcar llegit i moure.
- **Identificació:** remitent d'un domini/adreça de Proassa configurable + adjunt PDF que `llegeixRelacioPdf` llegeix bé. Sense filtre d'assumpte. Si el PDF no es llegeix com a relació, el correu s'ignora (no es toca).
- **Després de processar:** marcar llegit i moure a la carpeta `Relacions Flota processades` (es crea si no existeix). Si falla el registre, el correu es queda a la safata i es reintenta a la propera execució.
- **Freqüència:** cada hora en feiners, de 7 a 20 h hora de Madrid.

## Boundaries & Constraints

**Always:** reutilitzar la lectura (`llegeixRelacioPdf`), la pujada (`pujaPdf`) i `enviaBaixesDeRelacio` sense duplicar lògica; idempotent (mateix correu o mateix PDF dues vegades = una sola relació); una relació que falla no atura les altres; respectar `CORREU_PROVES` (els correus que surtin van només a en Roger); autenticació del cron amb `CRON_SECRET` com `/api/avisos`.

**Ask First:** llegir altres bústies; esborrar correus; processar Excel (de moment només PDF).

**Never:** enviar correus a Proassa des d'aquesta tasca; reenviar una relació ja carregada; guardar el contingut dels correus a la BD (només id del missatge, remitent, assumpte i hash).

## I/O & Edge-Case Matrix

| Cas | Entrada | Resultat |
|---|---|---|
| Correu nou de Proassa amb PDF de relació | no llegit, a la safata | relació registrada (`origen='bustia'`), `enviaBaixesDeRelacio`, correu llegit i mogut |
| Mateix PDF ja pujat a mà | sha256 igual a una relació existent | no es registra de nou; correu llegit i mogut; log "duplicat" |
| Mateix correu (ja processat i no s'ha pogut moure) | `missatge_id` existent | no es registra; es torna a intentar moure |
| Correu de Proassa sense PDF o PDF que no és relació | — | no es toca (es queda no llegit per a una persona) |
| Diversos PDF de relació al mateix correu | — | es registren per ordre de `data_relacio` ascendent; la vigent queda la més recent |
| Remitent que no és Proassa | — | ignorat |
| Falla Graph (token, permís 403) | — | resposta 500, `console.error`; cap canvi. Amb 403 el missatge del log diu "falta permís Mail.ReadWrite / Access Policy" |
| Falla el registre o la pujada | — | correu no es toca; s'esborra el PDF pujat; reintent a la propera hora |
| Falla `enviaBaixesDeRelacio` | relació ja registrada | correu es mou igualment (la relació ja hi és); les baixes queden com defineix l'altra spec (fila / botó manual) |
| Relació amb data anterior a la vigent | — | es registra (històric) però **no** crida `enviaBaixesDeRelacio` si ja n'hi ha una de més nova que contingui les mateixes matrícules — simplificació: es crida sempre; la funció ja ignora baixes que no estan `esperant_flota` |

</frozen-after-approval>

## Code Map

- `lib/correu/graph.ts` -- avui només `token()` + `enviaCorreu`. Exportar `token` (o un `fetchGraph`) per reutilitzar-lo.
- `lib/correu/config.ts` -- `llegeixConfigCorreu`; s'hi afegeix `proassaEntrada`.
- `app/(app)/admin/vehicles/baixa-actions.ts` -- `carregaRelacio` (validació, pujada, `registra_relacio`).
- `lib/flota/llegeix-relacio.ts` -- `llegeixRelacioPdf(bytes)`.
- `lib/documents.ts` -- `pujaPdf`, `esborraPdf`, `tipusDocument`.
- `lib/supabase/admin.ts` -- `createAdminClient` (clau de servei; el cron no té usuari).
- `supabase/migrations/0005_baixes.sql` -- `relacions_flota_vo` (`carregat_per not null`) i `registra_relacio` (exigeix admin).
- `app/api/avisos/route.ts`, `vercel.json` -- patró de cron amb `CRON_SECRET` i doble horari UTC.

## Tasks & Acceptance

**Execution:**
- [x] `supabase/migrations/0033_relacio_des_de_bustia.sql` (número següent lliure) -- a `relacions_flota_vo`: `carregat_per` passa a nullable; columnes `origen text not null default 'manual' check (origen in ('manual','bustia'))`, `sha256 text`, `missatge_id text`, `remitent text`; check `(origen='manual') = (carregat_per is not null)`; índexs únics parcials a `sha256` i `missatge_id` (where not null). `registra_relacio` accepta `p_sha256 text default null` i retorna l'id existent si el hash ja hi és (sense inserir). Nova `registra_relacio_bustia(p_data, p_fitxer, p_nom_fitxer, p_matricules, p_sha256, p_missatge_id, p_remitent)` → `(id uuid, nova boolean)`; idempotent per hash i per missatge; `revoke` de public/anon/authenticated (només service_role).
- [x] `lib/flota/registra-relacio.ts` -- extreure de `carregaRelacio` el nucli comú `registraRelacioDesDeBytes({bytes, nom, origen, ...})`: llegeix, calcula sha256, puja, crida l'RPC que toqui, esborra el fitxer si falla o si era duplicat. `carregaRelacio` el fa servir (comportament a mà igual; si és duplicat, missatge "Aquesta relació ja estava carregada").
- [x] `lib/correu/config.ts` -- `CORREU_PROASSA_ENTRADA`: llista d'adreces o dominis (`@proassa.es`) acceptats com a remitent; opcional. Si és buida, la tasca no fa res i ho diu al JSON de resposta. Tests a `config.test.ts`.
- [x] `lib/correu/bustia.ts` (`server-only`) -- sobre el token de `graph.ts`: `llistaCorreusAmbAdjunts(desde)` (`GET /users/{remitent}/mailFolders/inbox/messages?$filter=hasAttachments eq true and receivedDateTime ge …&$select=id,from,subject,receivedDateTime,isRead&$top=50`), `adjuntsPdf(id)` (`/attachments`, només `fileAttachment` amb `contentType` pdf o nom `.pdf`, ≤ `MIDA_PDF`), `marcaLlegitIMou(id, carpeta)` (`PATCH isRead` + `POST /move`), `carpetaProcessats()` (busca per `displayName` o la crea). Timeouts com `enviaCorreu`. Errors → `ErrorCorreu`.
- [x] `lib/flota/recull-bustia.ts` -- `recullRelacionsDeBustia()`: filtra remitent amb `esRemitentProassa(adreça, llista)` (funció pura, testejada), finestra dels últims 7 dies, per cada correu/PDF crida `registraRelacioDesDeBytes` origen `bustia`; si `nova`, `enviaBaixesDeRelacio(id)`; mou el correu si almenys un PDF s'ha registrat o era duplicat. Retorna resum `{revisats, relacions, duplicats, ignorats, errors}`.
- [x] `app/api/relacio-flota/route.ts` -- GET amb la mateixa comprovació de `CRON_SECRET` (extreure-la a `lib/cron.ts` i fer-la servir també a `/api/avisos`); només actua si l'hora de Madrid és 7–20 i feiner (o `?forca=1`); `maxDuration = 300`; crida `recullRelacionsDeBustia`.
- [x] `vercel.json` -- `{ "path": "/api/relacio-flota", "schedule": "0 5-19 * * 1-5" }` (UTC; el filtre d'hora de Madrid cobreix l'horari d'estiu/hivern).
- [x] `app/(app)/admin/vehicles/page.tsx` (o on es mostra la relació vigent) -- indicar "Carregada automàticament des de la bústia dd/mm hh:mm" quan `origen='bustia'`.
- [x] `.env.example` / docs -- `CORREU_PROASSA_ENTRADA`; nota del permís.

**Acceptance Criteria:**
- Given un correu no processat d'una adreça de `CORREU_PROASSA_ENTRADA` amb un PDF de relació que conté una matrícula `esperant_flota`, when s'executa `/api/relacio-flota?forca=1`, then hi ha una relació nova `origen='bustia'`, s'envia la baixa a Masnou (en proves, a `CORREU_PROVES`) i el correu és a `Relacions Flota processades`, llegit.
- Given el mateix PDF ja pujat a mà, when la tasca el troba, then no es crea cap relació nova ni s'envia cap baixa, i el correu es mou.
- Given dues execucions seguides, then la segona no crea res (idempotència per `missatge_id`).
- Given un correu d'un altre remitent o amb un PDF que no és relació, then no es toca.
- Given falta el permís (403), then la ruta respon 500 amb log clar i no canvia res a la BD.
- Given `carregaRelacio` a mà, then funciona igual que abans (tests existents verds) i rebutja duplicats per hash.
- Sense `CRON_SECRET` correcte → 401.

## Configuració M365 (la fa l'administrador; fora del codi)

1. Entra ID → App registrations → app de l'eina → API permissions → Microsoft Graph → **Application** → `Mail.ReadWrite` → *Grant admin consent*.
2. Exchange Online PowerShell: crear un grup de seguretat amb correu que contingui només assegurances@ i `New-ApplicationAccessPolicy -AppId <client id> -PolicyScopeGroupId <grup> -AccessRight RestrictAccess -Description "Eina assegurances: només bústia assegurances@"`. Comprovar amb `Test-ApplicationAccessPolicy` contra assegurances@ (Granted) i una altra bústia (Denied). (Alternativa moderna: RBAC for Applications d'Exchange amb un management scope.)
3. La policy també limitarà `sendMail` a aquesta bústia: és coherent, l'eina només envia des d'assegurances@.
4. A Vercel: `CORREU_PROASSA_ENTRADA` amb l'adreça o domini real de Proassa (confirmar-lo amb un correu de relació rebut).

## Spec Change Log

- 2026-12-11: creada. Decisions de permís, remitent, post-processat i freqüència confirmades amb en Roger.

## Verification

- `npm test` (config, `esRemitentProassa`, idempotència de `registraRelacioDesDeBytes` amb mocks).
- `npm run build`, `npx tsc --noEmit`.
- Manual (amb `CORREU_PROVES`): enviar-se un correu des d'una adreça de la llista amb una relació real adjunta i cridar la ruta amb `?forca=1`.
- Migració: provar en una branca de Supabase; no aplicar a producció sense en Roger.

## Implementation Notes (2026-12-11)

- Revisió (1 revisor) aplicada: llista de la bústia en ordre descendent + avís si se superen 250 correus; `move` abans de marcar llegit (amb l'id nou); índex per `missatge_id` no únic (la unicitat la dona el hash).
- Conegut: l'adreça `from` es pot falsificar; la protecció és DMARC/SPF de M365 + que el PDF s'ha de llegir com a relació.
- **Ordre de desplegament:** aplicar la migració 0033 abans (o alhora) del deploy: `page.tsx` llegeix `origen` i `created_at` de `relacio_flota_vigent` i `carregaRelacio` crida `registra_relacio` amb `p_sha256`.
- Configurar `CORREU_PROASSA_ENTRADA` a Vercel (p. ex. `@iagproassa.com`).
