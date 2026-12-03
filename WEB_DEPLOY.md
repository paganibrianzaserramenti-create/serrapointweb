# SerraPoint — Pubblicare la versione web (PWA) su https://serrapoint.it

La versione web di SerraPoint è una **PWA**: si apre in Chrome/Safari da un normale link HTTPS
e si può aggiungere alla schermata Home di iPhone e Android (a schermo intero, senza Expo Go).

- **Frontend web**: cartella `frontend/`, costruita con `yarn build:web` → output in `frontend/dist/`
- **Backend (API, database, Stripe, email)**: resta su Emergent → `https://window-care-app.emergent.host`
  (il backend accetta già richieste da qualsiasi dominio: CORS `*`).

---

## 1. Salva il codice su GitHub
In Emergent: **Save to GitHub** (in alto a destra) → repository `paganibrianzaserramenti-create/Serramenti` → Push.

## 2. Pubblica su Vercel (consigliato, gratuito)
1. Vai su https://vercel.com → **Add New… → Project** → importa il repository GitHub `Serramenti`.
2. **Root Directory**: `frontend` (clicca *Edit* e scegli la cartella `frontend`).
3. Vercel legge automaticamente `frontend/vercel.json`:
   - Install: `yarn install --frozen-lockfile`
   - Build: `yarn build:web`
   - Output: `dist`
4. (Opzionale) **Environment Variables** → `EXPO_PUBLIC_BACKEND_URL` = `https://window-care-app.emergent.host`
   (già impostata come valore predefinito nello script di build; serve solo se il backend cambia indirizzo).
5. **Deploy**. Al termine ottieni un URL tipo `https://serramenti-xxxx.vercel.app`.
6. **Dominio personalizzato**: Project → *Settings → Domains* → aggiungi `serrapoint.it` (e `www.serrapoint.it`).
   Vercel ti mostra i record DNS da inserire presso il tuo registrar (di solito un record **A** `76.76.21.21`
   per `serrapoint.it` e un **CNAME** `cname.vercel-dns.com` per `www`). Il certificato HTTPS è automatico.

### In alternativa: Netlify
Importa il repository su https://app.netlify.com → il file `frontend/netlify.toml` configura tutto
(base `frontend`, build `yarn build:web`, publish `dist`). Dominio: *Domain management → Add custom domain*.

## 3. Collega i QR e i link dell'app al nuovo dominio (Emergent)
Nel pannello di deploy di Emergent → **Secrets** del backend imposta:

```
PUBLIC_APP_URL=https://serrapoint.it
```

poi **Redeploy**. Da quel momento:
- i QR delle aziende e i link "Apri app" puntano a `https://serrapoint.it/?tenant=<codice-azienda>`
- il ritorno da Stripe (`/billing-return`) e la pagina di pagamento demo usano il dominio web
- l'URL del webhook Stripe (quando collegherai il tuo account) resta sul backend:
  `https://window-care-app.emergent.host/api/stripe/webhook`

## 4. Verifica finale
- Apri `https://serrapoint.it` su iPhone (Safari) → **Condividi → Aggiungi alla schermata Home** → si apre a schermo intero.
- Apri su Android (Chrome) → **Menu ⋮ → Installa app**.
- Scansiona il QR di un'azienda dal pannello Admin → l'app si apre già collegata a quel marchio.

## Aggiornamenti
Ogni volta che il codice cambia: **Save to GitHub** → Vercel/Netlify ricostruiscono il sito da soli (1–3 minuti).
Il backend si aggiorna invece con **Publish/Redeploy** su Emergent.
