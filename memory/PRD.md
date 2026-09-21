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

## Credenziali seed
- Admin: `admin@brianzaserramenti.it` / `BrianzaAdmin2026!`
- Client: `cliente@brianzaserramenti.it` / `Cliente2026!`

## Test
Backend: 18/18 pytest pass. Frontend: login/home/service creation verificati.
