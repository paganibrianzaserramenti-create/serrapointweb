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
