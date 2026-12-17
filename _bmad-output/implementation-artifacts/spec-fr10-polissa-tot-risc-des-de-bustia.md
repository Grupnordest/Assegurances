---
title: 'FR-10: confirmació d''alta tot risc de Masnou llegida des de la bústia'
type: 'feature'
created: '2026-12-17'
status: 'done'
baseline_commit: '47c282a'
context: ['{project-root}/_bmad-output/implementation-artifacts/spec-relacio-flota-des-de-bustia.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Masnou (avui en Yago) confirma cada alta de tot risc responent "RE: Alta flota tot risc – <MATRÍCULA>" a assegurances@ amb el PDF de la pòlissa (p. ex. "5877 KBD.pdf"). Administració ha de marcar el vehicle com `assegurat` a mà (`marcaAssegurat`). Si ningú ho fa, el vehicle es queda en `enviat`.

**Approach:** el mateix cron horari de la bústia (`/api/relacio-flota`) també recull els correus de Masnou amb PDF, identifica la matrícula, passa el vehicle `enviat` a `assegurat` amb el PDF desat, avisa el Sol·licitant i mou el correu a una carpeta de processats.

## Product Decisions

- **Remitent:** s'accepten els mateixos correus de Masnou que ja tenim com a destinataris (`gestorPrincipal` + `gestorSuplent` de `ConfigCorreu`). No es crea cap variable nova.
- **Matrícula:** es treu del nom del PDF amb `matriculaDelNom`. Si el nom no en té, es fa servir l'assumpte (`matriculaDelNom` o `matriculesConegudesA` sobre l'assumpte, i només si n'hi ha exactament una). Si les dues fonts donen matrícules diferents, el correu no es toca.
- **Casos que no encaixen** (no hi ha cap vehicle `enviat` amb aquella matrícula, la matrícula no es reconeix o el PDF és invàlid): el correu no es toca, es queda sense llegir a la safata perquè el revisi Administració, i no es crea cap incidència nova.
- **Ja assegurat sense pòlissa** (`assegurat` amb `polissa_path` null): s'hi desa el PDF i el correu es mou. No s'envia cap avís.
- **Avís al Sol·licitant** quan el vehicle passa a `assegurat`, amb `enviaAvis` (respecta `CORREU_PROVES`).
- **Fora d'abast** (a `deferred-work.md`): extreure el número de pòlissa i les dates del PDF, l'excepció per data d'inici diferent i l'excepció per més de 3 dies laborables en `enviat`.

## Boundaries & Constraints

**Always:** reutilitzar la classe `Bustia` i la configuració existents, amb una sola obertura de bústia per execució. Ha de ser idempotent: si el moviment falla, el correu es reprocessa sense trepitjar res, perquè l'RPC només actua sobre `enviat`, o sobre `assegurat` sense pòlissa. Un correu que falla no atura els altres. La recollida de la relació i la de pòlisses es fan per separat: si una falla, l'altra continua i el resum JSON informa de totes dues. Si la BD falla després de pujar el PDF, s'esborra el PDF (com fa `marcaAssegurat`).

**Ask First:** processar correus d'altres remitents; crear incidències; llegir el contingut del PDF.

**Never:** respondre ni enviar correus a Masnou; esborrar correus; canviar `marcaAssegurat` manual ni l'RPC `marca_assegurat`, que exigeix un admin; obrir RPCs noves a `authenticated`.

## I/O & Edge-Case Matrix

| Cas | Entrada | Resultat |
|---|---|---|
| Feliç | Correu del gestor, "5877 KBD.pdf", vehicle 5877KBD `enviat` | Passa a `assegurat` amb el PDF (`polisses/{id}-{uuid}.pdf`), a l'historial "Pòlissa rebuda (bústia)", avís al Sol·licitant, correu llegit i mogut |
| Matrícula només a l'assumpte | PDF "poliza.pdf", assumpte "RE: Alta flota tot risc – 5877KBD" | Igual que el cas feliç |
| Nom i assumpte no coincideixen | "1234ABC.pdf", assumpte amb 5877KBD | No es toca; compta a `ignorats` |
| Sense vehicle `enviat` | La matrícula no existeix, o el vehicle és `sollicitat`, `baixa`… | No es toca; compta a `ignorats` |
| Ja assegurat sense pòlissa | `assegurat`, `polissa_path` null | Es desa el PDF, sense avís; correu mogut |
| Ja assegurat amb pòlissa | — | No es toca; compta a `ignorats` |
| Remitent aliè | Qualsevol altra adreça | No es mira |
| Error de BD o de l'emmagatzematge | — | El PDF pujat s'esborra; el correu es queda a la safata; compta a `errors` |

</frozen-after-approval>

## Code Map

- `lib/correu/bustia.ts` -- `Bustia`. Avui `carpetaProcessats()` té el nom fix `CARPETA_PROCESSATS`.
- `lib/flota/recull-bustia.ts` -- patró de recollida que s'ha de seguir (finestra de 7 dies, `MIDA_MAX`, `esPdf`, comptadors, moure només si s'ha desat).
- `app/api/relacio-flota/route.ts` -- cron de les feiners 7–20 h; avui només crida `recullRelacionsDeBustia`. Ja és a `RUTES_PUBLIQUES` (`middleware.ts`) i a `vercel.json`.
- `lib/correu/config.ts` -- `ConfigCorreu`, `esRemitentProassa` (fa la comparació per adreça o per domini; reutilitzable).
- `lib/polisses/matricula.ts` -- `matriculaDelNom`, `matriculesConegudesA`.
- `lib/documents.ts` -- `pujaPdf`, `esborraPdf`.
- `lib/altes/avisos.ts` -- `enviaAvis`. `lib/correu/plantilles.ts` -- plantilles `Correu` (p. ex. `avisResolucioAlta`).
- `supabase/migrations/0026_assegurat_sense_polissa.sql` -- `marca_assegurat` vigent (és el model per a la nova RPC).
- `app/(app)/admin/vehicles/baixa-actions.ts` (~364) -- `marcaAssegurat` manual, només de referència.

## Tasks & Acceptance

**Execution:**
- [x] `supabase/migrations/0039_assegurat_des_de_bustia.sql` -- RPC `marca_assegurat_bustia(p_matricula text, p_polissa text) returns jsonb`, security definer, amb execute **només per a `service_role`**. Fa un lock sobre la fila amb aquella matrícula, i després: si és `enviat` i `enviament_alta is null`, la passa a `assegurat` amb la pòlissa i retorna `{resultat:'assegurat', id, sollicitant_id}`; si és `assegurat` amb `polissa_path` null, hi desa la pòlissa i retorna `'polissa_afegida'`; en qualsevol altre cas, retorna `'sense_vehicle'`. Insereix l'historial amb `usuari_id` null. -- El cron no té un usuari admin.
- [x] `lib/correu/bustia.ts` -- `carpetaProcessats(nom = CARPETA_PROCESSATS)` i una constant nova `CARPETA_POLISSES = "Pòlisses tot risc processades"`.
- [x] `lib/polisses/matricula.ts` (+ test) -- funció pura `matriculaDelCorreu(nomPdf, assumpte, conegudes): string | null` que aplica la regla nom → assumpte → conflicte.
- [x] `lib/correu/plantilles.ts` -- `avisAssegurat({ matricula, sollicitant, enllac })`.
- [x] `lib/polisses/recull-bustia.ts` -- `recullPolissesDeBustia(bustia, ara)`: filtra pels remitents gestors i per `esPdf`; agafa com a matrícules conegudes les dels vehicles `enviat` i dels `assegurat` sense pòlissa; per a cada PDF fa pujar → RPC → avís o `esborraPdf`; mou el correu si s'ha desat algun PDF. Retorna un resum amb `revisats/assegurats/polissesAfegides/ignorats/errors`.
- [x] `app/api/relacio-flota/route.ts` + `lib/flota/recull-bustia.ts` -- obrir la bústia un sol cop i passar-la a totes dues recollides (canvi de signatura mínim). Respondre `{ relacio, polisses }`, cadascuna dins un try/catch propi.

**Acceptance Criteria:**
- Donat 5877KBD `enviat`, quan arriba el correu d'en Yago amb "5877 KBD.pdf" i s'executa el cron, llavors el vehicle queda `assegurat` amb el PDF descarregable a la fitxa, el Sol·licitant rep l'avís (en proves, en Roger) i el correu és a "Pòlisses tot risc processades".
- Donat el mateix correu reprocessat, quan torna a passar el cron, llavors no es crea cap historial ni s'envia cap avís duplicat.
- Donat que la recollida de pòlisses llança un error, quan s'executa el cron, llavors la relació de flota es recull igualment.

## Verification

**Commands:**
- `npx vitest run lib/polisses` -- en verd.
- `npx tsc --noEmit` i `npm run lint` -- sense errors.

**Manual checks:**
- Amb `?forca=1` i `CORREU_PROVES`: el cas de 5877KBD (si encara és `enviat`) o un vehicle de prova.
