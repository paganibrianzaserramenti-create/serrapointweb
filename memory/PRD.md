# Brianza Serramenti — App di Fidelizzazione Clienti

## Contesto
App mobile per **Brianza Serramenti** (Lombardia, Italia), azienda che vende finestre, portefinestre, pergole e vetrate. Serve i clienti che pagano il servizio di manutenzione esteso: richiesta assistenza, referenze con ricompense, promozioni, catalogo prodotti con guide di manutenzione, FAQ.

## Stack
- **Frontend**: Expo (React Native), Expo Router, TanStack Query, expo-image-picker, expo-image
- **Backend**: FastAPI + Motor (async MongoDB), JWT auth (PyJWT + bcrypt/passlib)
- **AI**: Claude Sonnet 4.6 via `emergentintegrations` + `EMERGENT_LLM_KEY`
- **Design**: Editorial italiano — Cormorant Garamond (display), Inter (body), terracotta su travertino

## Features (MVP)
### Client
- Registrazione/Login email+password con codice referenza opzionale
- Home con hero, stato contratto, azioni rapide, punti fedeltà, alert richieste aperte
- Richiesta assistenza con tipo prodotto, descrizione, urgenza, foto (camera/galleria)
- Diagnosi AI foto (Claude Sonnet 4.6) — risposta strutturata in italiano
- Referenze: codice condivisibile, form segnalazione, storico
- Offerte magazine full-bleed con gradient scrim
- Profilo con contratto, scadenza, punti, logout
- I Miei Prodotti (catalogo installato)
- Guide d'uso e manutenzione per tipo di prodotto
- FAQ per categoria

### Admin
- Statistiche, gestione stato richieste, approvazione referenze con punti
- **Ordini**: crea ordine per cliente (data acquisto, durata, nota interna privata), +7/−7 gg, Installato, Annulla
- **Prodotti**: elenco prodotti di tutti i clienti (anche da fattura) con eliminazione
- **Personalizza l'app (white-label)** `/admin-brand`: nome, slogan, benvenuto, logo e hero (upload su Emergent Object Storage), colore principale/scuro (preset + hex, anteprima), contatti, firma notifiche, tipi prodotto + guide uso/manutenzione, social (handle IG/FB, collegamento con token Meta → auto-rilevamento Pagina/IG Business, verifica, toggle)

## Tracciamento ordine 90 giorni (fasi "di cortesia")
- 9 fasi simulate (giorno 0→90, scalate su `duration_days`): confermato, progettazione, materiali, produzione, assemblaggio, qualità, logistica, programmazione, consegna
- Il cliente vede solo la fase simulata, MAI lo stato reale (nota interna solo admin)
- Messaggi automatici in-app per ogni fase raggiunta (`order_messages`), generati lazy alle GET + loop background ogni 6h; firma brand in coda
- Schermate: Home card "Il tuo ordine" + campanella badge, `/orders`, `/order/[id]` (timeline), `/notifications`

## Fattura → prodotti + ordine
- `/invoice-upload`: foto/galleria/PDF → `POST /api/invoices/analyze` (Claude Sonnet 4.6, PDF→PNG via PyMuPDF) → JSON prodotti → revisione/correzione → `POST /api/invoices/confirm` crea prodotti (source=fattura) e ordine 90gg

## Offerte + social
- Promo manuali + ultimi 10 post Instagram/Facebook (Meta Graph API, cache 30 min). Senza token: 5 post di esempio (`is_sample`) + banner admin per collegare
- Config admin: `GET/PUT /api/social/config`, `POST /api/social/connect {user_token}`, `POST /api/social/test`. Token mai esposti a `GET /api/brand`

## Brand (white-label)
- `GET /api/brand` pubblico; `PUT /api/brand` admin; `POST /api/brand/upload`; `GET /api/brand/files/{f}`
- Frontend: `src/brand.tsx` (BrandProvider, `useBrand`, `assetUrl`), `applyBrandColors` in `theme.ts` muta i colori prima del primo render (cambio colori → reload web / riavvio app)

## Push notifications (Emergent managed relay)
- Backend: `POST /api/register-push` (auth), `send_push()` non bloccante su: fase ordine raggiunta "fresca" (<24h), ordine completato, promemoria manutenzione. `EMERGENT_PUSH_KEY=placeholder` (sostituita in deploy)
- Frontend: `app/_layout.tsx` handler/canale a module scope, tap handler warm/cold, nudge settimanale se negate; `src/push.ts` registra token nativo a ogni apertura con utente loggato
- `app.json`: plugin `expo-notifications`. `android.googleServicesFile` NON impostato: aggiungere `"googleServicesFile": "./google-services.json"` in `expo.android` quando l'utente fornisce il file Firebase (un riferimento a file inesistente causava 'Could not parse Expo config'). Funziona SOLO su build native
- expo-notifications è isolato in `src/push.ts` (require lazy, no-op su web ed Expo Go Android) per evitare crash in Expo Go

## Fasi ordine personalizzabili
- `brand.order_phases` (9 fasi: title, body, day, icon) editabili in `/admin-brand`; validazione: tutte le chiavi, prima fase giorno 0

## Promemoria manutenzione
- `product_types[].maintenance_interval_months` (default 6, 0=mai) da admin; `GET /api/products` → `next_maintenance`, `maintenance_due`
- Ordine "completato" → `installed_at` = oggi sui prodotti della fattura; promemoria (kind=maintenance, +push) creato 7gg prima della scadenza, lazy su GET /notifications + loop 6h

## Backlog
- Token Meta reale da collegare dal pannello admin → Social (l'utente lo fornirà)

## Credenziali seed
- Admin: `admin@brianzaserramenti.it` / `BrianzaAdmin2026!`
- Client: `cliente@brianzaserramenti.it` / `Cliente2026!`

## Test
Backend: 18/18 pytest pass. Frontend: login/home/service creation verificati.

## Multi-tenant white-label (SaaS) — iterazione 6
- `tenants` collection; `tenant_id` su tutti i documenti (ScopedDB + ContextVar `current_tenant`); header `X-Tenant: <slug>` per endpoint pubblici; email univoca per tenant
- Ruoli: `superadmin` (senza tenant, `/superadmin`), `admin` (taller), `client`
- Stato tenant: `pending` (registrato, non ha attivato) / `active` / `blocked` (pagamento fallito/annullato o `manual_block` del super admin). Tenant non attivo → 402 `tenant_blocked` → app mostra `/blocked` (admin: pulsante paga → `/billing`)
- Registrazione azienda: `POST /api/auth/register-business` → tenant + admin + brand default → `/billing` (14 giorni gratis)
- Stripe: `POST /billing/checkout {interval: month|year}` (price_data inline, trial 14gg), `GET /billing/confirm?session_id`, `POST /billing/portal`, `GET /billing/status`, webhook `POST /api/stripe/webhook` (invoice.paid → active, payment_failed → past_due/blocked, subscription.deleted → blocked). Chiave test Emergent (proxy) supporta SOLO Checkout create → conferma della sola ultima sessione; con chiave live: verifica server-side, webhook (impostare STRIPE_WEBHOOK_SECRET), portale, aggiornamento prezzo abbonamento
- Tariffe: `platform_settings` default (500 €/mese, 5000 €/anno) + per tenant `monthly_cents/yearly_cents`; PATCH aggiorna il prezzo Stripe dal prossimo rinnovo (chiave live)
- QR: `GET /api/t/{slug}/qr.png` → link `PUBLIC_APP_URL/?tenant=slug`; app legge `?tenant=` (web) / deep link (native) e salva lo slug; `/my-qr` per il taller, modal QR nel super admin
- Profilo taller: brand + `whatsapp`, `gallery` (upload kind gallery), offerte da tab "Offerte" in /admin (upload kind promo)
- Credenziali: vedi /app/memory/test_credentials.md (superadmin@serramenti.app / SuperAdmin2026!)

## Iterazione 7 — SerraPoint (rinomina) + Superadmin + Billing toggle
- App rinominata **SerraPoint** (app.json name/scheme `serrapoint`, welcome/register-business/superadmin, brand default). I singoli tenant restano a marchio proprio (es. Brianza Serramenti).
- Superadmin: 4 statistiche (aziende/attive/in attesa/clienti finali), ricerca (nome/codice/email), filtri per stato, card con logo e colore del brand, WhatsApp/social, piano scelto, rinnovo/prova, azione "Apri app", switch "Esente da pagamento" nel foglio tariffa.
- Backend `GET /api/platform/tenants` restituisce anche logo_url, primary_color, whatsapp, instagram_handle, facebook_handle.
- Billing: toggle Mensile/Annuale + card piano (500 €/mese · 5.000 €/anno, "Risparmi 1.000 €") prima del checkout Stripe. Formattazione euro in `src/utils/money.ts` (indipendente da ICU).
- Test: iteration_7 → backend 7/7 nuovi + 30/30 regressione iter6; frontend OK. Stripe limitato al checkout create (proxy test), push placeholder, Meta non collegata (attesi).

## Iterazione 8-9 — Stripe MOCK, Report, Prezzi dinamici, Stato azienda, Telemetria, Keyboard UX
- **Stripe in modalità demo** (`backend/.env` → `STRIPE_API_KEY=mock`): pagina di pagamento simulata in-app (`/mock-checkout`, carta 4242, esito successo/rifiutata/annulla), eventi simulati (rinnovo pagato / pagamento fallito / disdetta) da Billing del taller e dal Superadmin. Per passare a Stripe reale: incollare `sk_live_…`/`sk_test_…` + `whsec_…` e riavviare (nessuna modifica al codice). Modalità: mock | emergent-test | live.
- **Report Superadmin**: MRR/ARR, potenziale in prova, piani mensili/annuali, esenti/bloccate, iscrizioni aziende + clienti finali per mese (12 mesi), telemetria globale.
- **Prezzi dinamici**: `custom_monthly_fee`/`custom_yearly_fee` (EUR) per azienda con preset 100/200/500/1000 €/mese; usati nel checkout.
- **Stato azienda** (segmented): Auto (Stripe) | Attivo (esente) | Prova (14 gg concessi) | In pausa (blocco).
- **Telemetria**: `POST /api/t/{slug}/hit` (qr_open / install per dispositivo / open), `users.last_seen_at`; per azienda: installazioni, scansioni QR, clienti attivi 30 gg, interazioni.
- **Keyboard UX**: form Registra azienda con KeyboardAvoidingView + TouchableWithoutFeedback + ScrollView flexGrow, campi inline (niente perdita focus).
- Test: iteration_9 → backend 16/16 nuovi, iter6 37/37 (aggiornati a mock), iter7 7/7; frontend OK.
- GitHub: commit locale eseguito; push tramite pulsante Emergent "Save to GitHub" (nessuna credenziale GitHub nell'ambiente).

## Iterazione 10 — Fase 2 finale: White-label + Doppio sistema email
- Admin "Personalizza l'app": logo/hero/galleria, colore principale + secondario, contatti (WhatsApp), social Instagram/Facebook — verificati.
- **Email per azienda** (`GET/PUT /api/brand/email`, `POST /api/brand/email/test`, `GET /api/brand/email/log`): (A) email di ricezione avvisi (referral, garanzie, ticket) → `notify_workshop`; (B) email mittente + SMTP (host/porta/utente/password/TLS) per aggiornamenti post-vendita ai clienti → `notify_customer` (fasi ordine). Password mai esposta (GET pubblico /brand la rimuove); invii best-effort registrati in `email_log` (sent / failed / queued_no_smtp).
- Lint: regola `react/no-unescaped-entities` disattivata (testi italiani); import inutilizzati rimossi; `tsc --noEmit` pulito; bundle web 200.
- Nessun test E2E visivo eseguito su richiesta dell'utente (solo compilazione + verifiche API curl).

## Iterazione 11 — Upgrade Expo SDK 57 → 58
- `expo@^58.0.0`, React Native 0.88.1, React 19.3, expo-router ~58.0.29, reanimated 4.7.1; `expo install --fix`; `expo-doctor` 20/20 OK.
- Adattamenti Strict TypeScript API (RN 0.88): `StyleSheet.NamedStyles` sostituito da tipo locale in `src/theme.ts`; `RefreshControl onRefresh` wrappato; `ListHeaderComponent` null→undefined. `tsc --noEmit` pulito, bundle web 200, welcome renderizzata.
- Nota: Expo Go sul telefono deve essere aggiornato alla versione che supporta SDK 58.

## Iterazione 12 — Fix messaggi automatici + PWA
- Fasi tracciamento (messaggi automatici): aggiornamenti di stato funzionali (niente caratteri persi), campo "giorno" editabile liberamente (svuota/riscrivi, selezione al focus), contatore 0/600 sul messaggio, toast "Impostazioni salvate ✓" al salvataggio (al posto dell'alert). Persistenza backend verificata via API (PUT → GET dopo reload).
- PWA: `public/index.html` (template web con manifest, theme-color, meta Apple `apple-mobile-web-app-capable/status-bar-style/title`, apple-touch-icon, registrazione `sw.js`), `public/manifest.webmanifest` (name SerraPoint, display standalone, colori, icone 192/512 + maskable), icone generate in `public/icons/`, `app.json → web` con name/display/themeColor. `expo export --platform web` OK (dist verificato). Banner "Installa SerraPoint sul tuo telefono" (solo web, non in standalone, chiudibile con memoria) nella schermata login.
- URL web: https://window-care-app.preview.emergentagent.com (anteprima); in produzione l'URL di Publish.

## Iterazione 13 — Pacchetto web PWA per hosting esterno (serrapoint.it)
- `yarn build:web` (frontend) → `dist/` con backend di produzione `https://window-care-app.emergent.host` (override con `EXPO_PUBLIC_BACKEND_URL`). Verificato: nessun riferimento all'URL di anteprima nel bundle.
- `frontend/vercel.json` e `frontend/netlify.toml` (SPA rewrite, header sw/manifest/cache). Guida passo-passo in `/app/WEB_DEPLOY.md` (GitHub → Vercel → dominio serrapoint.it → `PUBLIC_APP_URL=https://serrapoint.it` nei Secrets Emergent + redeploy).
- CORS backend già `*`: nessuna modifica. Emergent non ospita la web build per app Expo (conferma supporto).

## Iterazione 14 — Fix focus input su web (register-business)
- Bug utente: su web (app.serrapoint.it/register-business) i campi non prendevano il focus. Causa: `TouchableWithoutFeedback onPress={Keyboard.dismiss}` — su react-native-web `Keyboard.dismiss()` fa blur dell'elemento attivo a ogni tap. Fix: wrapper solo su iOS/Android, `View` su web. Verificato dal test agent (iteration_10): focus/digitazione OK su mobile, desktop e touch iPhone simulato; registrazione, login, welcome e flusso /blocked invariati.
- GitHub: push eseguito su https://github.com/paganibrianzaserramenti-create/serrapointweb (main) con token utente (consigliato eliminarlo).

## Iterazione 15 — Tariffa 187 € ogni 15 giorni, /super-admin, messaggi automatici senza limiti
- Modello prezzi: `default_amount_cents` (18700) + `default_period_days` (15) in platform_settings (migrazione automatica), override per azienda `amount_cents`/`period_days`; Stripe `recurring {interval: day, interval_count: N}`; MRR = importo×30/periodo. Rimossi mensile/annuale ovunque (billing, mock-checkout, super admin, stats).
- Pannello Super Admin su **/super-admin** (solo ruolo superadmin; /superadmin reindirizza). Campi Importo (€) e Frequenza (giorni) con preset 100/187/250/500.
- Messaggi automatici: nessun tetto su giorno fase / durata ordine; `repeat_every_days` per fase (ripete finché l'ordine è in corso); `recurring_message` per azienda (ogni N giorni dopo la consegna, indefinito). Giorni fase ≤90 scalano con la durata, >90 assoluti.
- Fix post-test: errori 422 leggibili in api.ts; `showAlert` (web usa window.alert/confirm) in super-admin e admin-brand.
- Test: iteration_11 backend 12/12 nuovi (+64 pass, 11 skip obsoleti), frontend 7/7 flussi.

## Iterazione 16 — Sequenza anti-ansia dal Giorno 0 + Accesso gratuito per azienda
- **Giorno 0 = attivazione app del cliente**: `POST /auth/register` crea automaticamente un "percorso" (`orders` con `journey: true`, titolo "Il tuo percorso con {azienda}") e invia subito il messaggio di benvenuto (push + email). Da lì il calendario dei messaggi programmati (giorni assoluti, nessun tetto) e poi il ricorrente post-consegna (`recurring_message`). Idempotente per utente.
- **Messaggi liberi**: `order_phases` non è più vincolato alle 9 fasi di default: il serramentista può aggiungere (`brand-phase-add`), modificare ed eliminare (`brand-phase-remove-<key>`) qualunque messaggio; vincoli: ≥1 messaggio, chiavi univoche, il primo al giorno 0.
- **Accesso gratuito**: switch `tenant-free-switch-<slug>` in /super-admin → `PATCH /platform/tenants/{id}` `{billing_exempt: true, manual_block: false}`; l'azienda è `active` senza addebito e non viene mai mandata a /blocked. OFF → torna a dipendere dall'abbonamento.
- Test: `backend/tests/test_journey_free_access.py` (3/3, eseguire con `-n 0`).
- Fix accesso Super Admin: il login risolve sempre prima l'account piattaforma (anche con azienda selezionata); link "Amministratore piattaforma? Accedi" nella schermata iniziale; `register-business` rifiuta l'email del super admin. NOTA: NaN/500 € visti su app.serrapoint.it dipendono dal backend di produzione non ancora ripubblicato (API vecchia con monthly/yearly).
- Fix QR web: l'immagine QR è servita dal backend (`qr_path` + `backendUrl()` nel frontend) perché il sito Vercel riscrive /api/* su index.html; `PUBLIC_APP_URL` viene ripulito da eventuale markdown incollato. In produzione PUBLIC_APP_URL deve puntare al web app (https://app.serrapoint.it) perché `?tenant=` funzioni.
- `public_app_url` in platform_settings (card "Indirizzo web app" in /super-admin, `PUT /platform/settings`): prevale su env PUBLIC_APP_URL per QR, link `?tenant=` e URL di ritorno pagamenti. Risposta settings include `app_url` effettivo.
