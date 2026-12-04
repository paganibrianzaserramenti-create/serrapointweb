import os
import re
import jwt
import json
import uuid
import base64
import logging
import hashlib
import secrets
import asyncio
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional, Literal

from fastapi import FastAPI, APIRouter, Depends, HTTPException, status, Header, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr, Field
from passlib.context import CryptContext

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("brianza")

# ------------------- Config -------------------
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALG = "HS256"
ACCESS_MIN = 60 * 24  # 24h for smoother mobile UX
REFRESH_DAYS = 30
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "admin@brianzaserramenti.it").lower()
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "BrianzaAdmin2026!")

client = AsyncIOMotorClient(MONGO_URL)
raw_db = client[DB_NAME]

# ------------------- Multi-tenant scoping -------------------
# Ogni documento porta `tenant_id`; il tenant corrente è in un ContextVar impostato
# dall'autenticazione (o dall'header X-Tenant per gli endpoint pubblici). Il wrapper
# aggiunge automaticamente il filtro/campo tenant_id a tutte le query.
import contextvars

current_tenant: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("current_tenant", default=None)
UNSCOPED_COLLECTIONS = {"tenants", "stripe_events", "platform_settings", "brand_assets"}


class ScopedCollection:
    def __init__(self, col, name: str):
        self._col = col
        self._name = name

    def _flt(self, flt):
        tid = current_tenant.get()
        if tid is None or self._name in UNSCOPED_COLLECTIONS:
            return flt if flt is not None else {}
        flt = dict(flt or {})
        flt.setdefault("tenant_id", tid)
        return flt

    def _doc(self, d: dict) -> dict:
        tid = current_tenant.get()
        if tid is not None and self._name not in UNSCOPED_COLLECTIONS:
            d.setdefault("tenant_id", tid)
        return d

    def find(self, flt=None, *a, **k):
        return self._col.find(self._flt(flt), *a, **k)

    def find_one(self, flt=None, *a, **k):
        return self._col.find_one(self._flt(flt), *a, **k)

    def count_documents(self, flt=None, *a, **k):
        return self._col.count_documents(self._flt(flt), *a, **k)

    def update_one(self, flt, upd, *a, **k):
        return self._col.update_one(self._flt(flt), upd, *a, **k)

    def update_many(self, flt, upd, *a, **k):
        return self._col.update_many(self._flt(flt), upd, *a, **k)

    def delete_one(self, flt, *a, **k):
        return self._col.delete_one(self._flt(flt), *a, **k)

    def delete_many(self, flt, *a, **k):
        return self._col.delete_many(self._flt(flt), *a, **k)

    def insert_one(self, d, *a, **k):
        return self._col.insert_one(self._doc(d), *a, **k)

    def insert_many(self, docs, *a, **k):
        return self._col.insert_many([self._doc(d) for d in docs], *a, **k)

    def __getattr__(self, n):
        return getattr(self._col, n)


class ScopedDB:
    def __init__(self, raw):
        self._raw = raw

    def __getattr__(self, name):
        return ScopedCollection(getattr(self._raw, name), name)

    def __getitem__(self, name):
        return ScopedCollection(self._raw[name], name)


db = ScopedDB(raw_db)

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer(auto_error=False)

app = FastAPI(title="Brianza Serramenti API")
api = APIRouter(prefix="/api")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


# ------------------- Push notifications (Emergent managed relay) -------------------
import httpx as _httpx

PUSH_BASE_URL = "https://integrations.emergentagent.com"
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
_push_client = _httpx.AsyncClient(base_url=PUSH_BASE_URL, headers={"X-Push-Key": PUSH_KEY}, timeout=10.0)


async def send_push(recipients: List[str], data: dict, idempotency_key: Optional[str] = None) -> None:
    """Invia una push ai user_id indicati. Non solleva mai: il fallimento non blocca l'operazione principale."""
    if not recipients or "title" not in data or "message" not in data:
        return
    payload: dict = {"recipients": recipients[:100], "data": data}
    if idempotency_key:
        payload["$idempotency_key"] = idempotency_key
    try:
        resp = await _push_client.post("/api/v1/push/trigger", json=payload)
        if resp.status_code == 401:
            logger.warning("Push: EMERGENT_PUSH_KEY mancante o non valida")
        elif resp.status_code >= 400:
            logger.warning(f"Push: errore provider {resp.status_code}")
    except Exception as e:
        logger.warning(f"Push failed (non-blocking): {e}")


def make_id() -> str:
    return str(uuid.uuid4())


def make_token(user: dict, kind: str, lifetime: timedelta) -> str:
    payload = {
        "sub": user["id"],
        "role": user["role"],
        "type": kind,
        "jti": secrets.token_urlsafe(12),
        "iat": now_utc(),
        "exp": now_utc() + lifetime,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def token_pair(user: dict) -> dict:
    return {
        "access_token": make_token(user, "access", timedelta(minutes=ACCESS_MIN)),
        "refresh_token": make_token(user, "refresh", timedelta(days=REFRESH_DAYS)),
        "token_type": "bearer",
        "user": public_user(user),
    }


def public_user(u: dict) -> dict:
    return {
        "id": u["id"],
        "email": u["email"],
        "name": u.get("name", ""),
        "phone": u.get("phone", ""),
        "role": u["role"],
        "tenant_id": u.get("tenant_id"),
        "referral_code": u.get("referral_code", ""),
        "reward_points": u.get("reward_points", 0),
        "contract_status": u.get("contract_status", "active"),
        "contract_expires": u.get("contract_expires"),
    }


# ------------------- Tenants (talleri / aziende clienti) -------------------
DEFAULT_TENANT_SLUG = "brianza"
TRIAL_DAYS = 14
BILLING_ALLOWED_PREFIXES = ("/api/auth/me", "/api/auth/refresh", "/api/billing", "/api/tenants/me", "/api/register-push")


def slugify(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = "".join(ch if ch.isalnum() else "-" for ch in s.lower()).strip("-")
    while "--" in s:
        s = s.replace("--", "-")
    return s[:40] or "azienda"


def tenant_effective_status(t: dict) -> str:
    """active | blocked | pending. Il blocco manuale del super admin prevale su tutto."""
    if t.get("manual_block"):
        return "blocked"
    if t.get("billing_exempt"):
        return "active"
    bs = t.get("billing_status")
    if bs in ("active", "trialing"):
        return "active"
    if bs is None:
        return "pending"
    return "blocked"


# Tariffa iniziale della piattaforma: 187 € ogni 15 giorni (modificabile dal Super Admin)
DEFAULT_AMOUNT_CENTS = 18700
DEFAULT_PERIOD_DAYS = 15


def period_label(days: int) -> str:
    return "ogni giorno" if days == 1 else f"ogni {days} giorni"


async def get_settings() -> dict:
    s = await db.platform_settings.find_one({"id": "settings"}, {"_id": 0})
    if not s:
        s = {"id": "settings", "default_amount_cents": DEFAULT_AMOUNT_CENTS, "default_period_days": DEFAULT_PERIOD_DAYS}
        await db.platform_settings.insert_one(dict(s))
    _app_url_cache["value"] = _clean_url(s.get("public_app_url") or "")
    if "default_amount_cents" not in s:  # migrazione dal vecchio modello mensile/annuale
        s.update({"default_amount_cents": DEFAULT_AMOUNT_CENTS, "default_period_days": DEFAULT_PERIOD_DAYS})
        await db.platform_settings.update_one({"id": "settings"}, {"$set": {"default_amount_cents": DEFAULT_AMOUNT_CENTS, "default_period_days": DEFAULT_PERIOD_DAYS}})
    return s


def tenant_admin_status(t: dict) -> str:
    """Stato impostato dal super admin: paused | active (esente) | trial | auto (segue Stripe)."""
    if t.get("manual_block"):
        return "paused"
    if t.get("billing_exempt"):
        return "active"
    if t.get("billing_status") == "trialing" and (t.get("stripe_subscription_id") or "").startswith("admin_trial"):
        return "trial"
    return "auto"


async def tenant_public(t: dict) -> dict:
    s = await get_settings()
    amount = int(t.get("amount_cents") or s["default_amount_cents"])
    period = int(t.get("period_days") or s["default_period_days"])
    return {
        "id": t["id"],
        "slug": t["slug"],
        "name": t["name"],
        "status": tenant_effective_status(t),
        "admin_status": tenant_admin_status(t),
        "manual_block": bool(t.get("manual_block")),
        "billing_status": t.get("billing_status"),
        "billing_exempt": bool(t.get("billing_exempt")),
        "amount_cents": amount,
        "period_days": period,
        "price_label": f"{amount / 100:g} € {period_label(period)}",
        "custom_amount_fee": amount / 100,
        "custom_price": bool(t.get("amount_cents") or t.get("period_days")),
        "trial_end": t.get("trial_end"),
        "current_period_end": t.get("current_period_end"),
        "has_subscription": bool(t.get("stripe_subscription_id")),
        "created_at": t.get("created_at"),
        "stripe_mode": STRIPE_MODE,
    }


async def resolve_tenant_slug(x_tenant: Optional[str] = Header(default=None), tenant: Optional[str] = None) -> Optional[dict]:
    """Per gli endpoint pubblici: tenant da header X-Tenant o query ?tenant=. Imposta il ContextVar."""
    slug = (x_tenant or tenant or "").strip().lower()
    if not slug:
        return None
    t = await db.tenants.find_one({"slug": slug}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    current_tenant.set(t["id"])
    return t


async def get_current_user(request: Request, creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)) -> dict:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
        if payload.get("type") != "access":
            raise ValueError("wrong type")
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    u = await raw_db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not u:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
    current_tenant.set(u.get("tenant_id"))
    # Telemetria: ultimo accesso (aggiornato al massimo una volta l'ora)
    last = u.get("last_seen_at") or ""
    if last < (now_utc() - timedelta(hours=1)).isoformat():
        await raw_db.users.update_one({"id": u["id"]}, {"$set": {"last_seen_at": now_utc().isoformat()}})
    if u["role"] != "superadmin":
        t = await db.tenants.find_one({"id": u.get("tenant_id")}, {"_id": 0})
        if not t:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Azienda non trovata")
        u["_tenant"] = t
        if tenant_effective_status(t) != "active" and not request.url.path.startswith(BILLING_ALLOWED_PREFIXES):
            raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, "tenant_blocked")
    return u


async def require_superadmin(u: dict = Depends(get_current_user)) -> dict:
    if u.get("role") != "superadmin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Super admin only")
    return u


async def require_admin(u: dict = Depends(get_current_user)) -> dict:
    if u.get("role") != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin only")
    return u


# ------------------- Models -------------------
class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class RegisterIn(Credentials):
    name: str
    phone: Optional[str] = ""
    referral_code: Optional[str] = None  # code of the referrer


class RefreshIn(BaseModel):
    refresh_token: str


class ServiceRequestIn(BaseModel):
    product_type: str  # finestra, portafinestra, pergola, vetrata
    description: str
    photo_base64: Optional[str] = None
    ai_diagnosis: Optional[str] = None
    urgency: Literal["bassa", "media", "alta"] = "media"


class ServiceStatusUpdate(BaseModel):
    status: Literal["nuova", "in_lavorazione", "programmata", "completata", "annullata"]
    admin_note: Optional[str] = ""


class DiagnoseIn(BaseModel):
    photo_base64: str
    product_type: Optional[str] = "serramento"


class ReferralIn(BaseModel):
    friend_name: str
    friend_phone: str
    friend_email: Optional[str] = ""
    note: Optional[str] = ""


class ReferralStatusUpdate(BaseModel):
    status: Literal["in_attesa", "contattato", "convertito", "rifiutato"]
    reward_points: Optional[int] = 0


class PromotionIn(BaseModel):
    title: str
    subtitle: str
    body: str
    image_url: Optional[str] = ""
    discount_label: Optional[str] = ""
    active: bool = True


class ProductIn(BaseModel):
    user_id: str
    product_type: str
    name: str
    model: Optional[str] = ""
    installed_at: Optional[str] = ""
    location: Optional[str] = ""  # es. "Salotto", "Camera"
    warranty_expires: Optional[str] = ""


class OrderIn(BaseModel):
    user_id: str
    title: str  # es. "6 finestre PVC + 1 portafinestra"
    purchase_date: Optional[str] = None  # YYYY-MM-DD, default oggi
    duration_days: int = Field(default=90, ge=1)
    internal_note: Optional[str] = ""  # visibile solo all'admin


class OrderUpdate(BaseModel):
    status: Optional[Literal["in_corso", "completato", "annullato"]] = None
    duration_days: Optional[int] = Field(default=None, ge=1)
    purchase_date: Optional[str] = None
    title: Optional[str] = None
    internal_note: Optional[str] = None


class InvoiceAnalyzeIn(BaseModel):
    file_base64: str
    mime_type: str = "image/jpeg"  # image/* oppure application/pdf


class InvoiceItem(BaseModel):
    product_type: str = "finestra"
    name: str
    model: Optional[str] = ""
    quantity: int = 1
    location: Optional[str] = ""


class InvoiceConfirmIn(BaseModel):
    invoice_number: Optional[str] = ""
    purchase_date: Optional[str] = None  # YYYY-MM-DD
    items: List[InvoiceItem]
    create_order: bool = True


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    model: Optional[str] = None
    location: Optional[str] = None
    product_type: Optional[str] = None


class ProductTypeIn(BaseModel):
    key: str
    label: str
    icon: Optional[str] = "layout"
    title: Optional[str] = ""
    usage: List[str] = []
    maintenance: List[str] = []
    maintenance_interval_months: int = Field(default=6, ge=0, le=60)  # 0 = nessun promemoria


class OrderPhaseIn(BaseModel):
    key: str
    day: int = Field(ge=0)  # nessun tetto massimo
    title: str = Field(min_length=1, max_length=80)
    body: str = Field(min_length=1, max_length=600)
    icon: Optional[str] = None
    repeat_every_days: int = Field(default=0, ge=0)  # 0 = una sola volta; N = si ripete ogni N giorni finché l'ordine è in corso


class RegisterPushIn(BaseModel):
    platform: str
    device_token: str


class BrandIn(BaseModel):
    company_name: Optional[str] = None
    tagline: Optional[str] = None
    welcome_message: Optional[str] = None
    logo_url: Optional[str] = None
    hero_image_url: Optional[str] = None
    primary_color: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    dark_color: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    website: Optional[str] = None
    hours: Optional[str] = None
    notification_signature: Optional[str] = None
    whatsapp: Optional[str] = None
    gallery: Optional[List[str]] = None
    product_types: Optional[List[ProductTypeIn]] = None
    order_phases: Optional[List[OrderPhaseIn]] = None
    recurring_message: Optional["RecurringMessageIn"] = None


class RecurringMessageIn(BaseModel):
    """Messaggio automatico ricorrente, senza limite di durata: parte dopo la consegna/completamento dell'ordine."""
    enabled: bool = False
    every_days: int = Field(default=30, ge=1)  # nessun tetto massimo
    title: str = Field(default="Come va con i tuoi serramenti?", max_length=80)
    body: str = Field(default="Siamo sempre a disposizione per consigli, manutenzione e assistenza: rispondi a questo messaggio o apri un ticket dall'app.", max_length=600)


BrandIn.model_rebuild()


class BrandUploadIn(BaseModel):
    image_base64: str
    kind: Literal["logo", "hero", "gallery", "promo"]
    mime_type: str = "image/jpeg"


class EmailSettingsIn(BaseModel):
    """Doppio sistema email per azienda: ricezione avvisi (inbound) e invio automatico ai clienti (outbound/SMTP)."""
    inbound_email: Optional[EmailStr] = None          # dove il serramentista riceve referral, garanzie, ticket
    inbound_enabled: Optional[bool] = None
    outbound_email: Optional[EmailStr] = None         # mittente degli aggiornamenti automatici post-vendita
    outbound_from_name: Optional[str] = Field(default=None, max_length=80)
    outbound_enabled: Optional[bool] = None
    smtp_host: Optional[str] = Field(default=None, max_length=120)
    smtp_port: Optional[int] = Field(default=None, ge=1, le=65535)
    smtp_user: Optional[str] = Field(default=None, max_length=120)
    smtp_password: Optional[str] = Field(default=None, max_length=200)  # "" = rimuovi
    smtp_tls: Optional[bool] = None


class EmailTestIn(BaseModel):
    to: Optional[EmailStr] = None


class SocialConfigIn(BaseModel):
    instagram_handle: Optional[str] = None
    facebook_handle: Optional[str] = None
    meta_user_token: Optional[str] = None   # token utente (Instagram)
    meta_page_token: Optional[str] = None   # token pagina (Facebook)
    meta_page_id: Optional[str] = None
    meta_ig_user_id: Optional[str] = None
    enabled: Optional[bool] = None


class SocialConnectIn(BaseModel):
    user_token: str


# ------------------- Auth Routes -------------------
@api.post("/auth/register")
async def register(payload: RegisterIn, t: Optional[dict] = Depends(resolve_tenant_slug)):
    if not t:
        raise HTTPException(400, "Seleziona prima l'azienda (codice o QR)")
    if tenant_effective_status(t) != "active":
        raise HTTPException(402, "tenant_blocked")
    email = payload.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "Email già registrata")
    user_id = make_id()
    ref_code = f"{t['slug'][:3].upper()}{user_id[:6].upper()}"
    user = {
        "id": user_id,
        "tenant_id": t["id"],
        "email": email,
        "password_hash": pwd.hash(payload.password),
        "name": payload.name,
        "phone": payload.phone or "",
        "role": "client",
        "referral_code": ref_code,
        "referred_by": None,
        "reward_points": 0,
        "contract_status": "active",
        "contract_expires": (now_utc() + timedelta(days=365)).isoformat(),
        "created_at": now_utc().isoformat(),
    }
    if payload.referral_code:
        referrer = await db.users.find_one({"referral_code": payload.referral_code.upper()})
        if referrer:
            user["referred_by"] = referrer["id"]
            await db.referrals.insert_one({
                "id": make_id(),
                "referrer_id": referrer["id"],
                "friend_name": payload.name,
                "friend_phone": payload.phone or "",
                "friend_email": email,
                "status": "convertito",
                "reward_points": 50,
                "note": "Registrazione tramite codice",
                "created_at": now_utc().isoformat(),
            })
            await db.users.update_one({"id": referrer["id"]}, {"$inc": {"reward_points": 50}})
    await db.users.insert_one(user)
    await start_client_journey(user)
    return token_pair(user)


@api.post("/auth/login")
async def login(payload: Credentials, t: Optional[dict] = Depends(resolve_tenant_slug)):
    email = payload.email.lower().strip()
    # L'account piattaforma (super admin, senza tenant) ha sempre la precedenza, qualunque azienda sia selezionata
    u = await raw_db.users.find_one({"email": email, "role": "superadmin"}, {"_id": 0})
    if not u and t:
        u = await db.users.find_one({"email": email})
    if not u and not t:
        u = await raw_db.users.find_one({"email": email}, {"_id": 0})
    if not u or not pwd.verify(payload.password, u["password_hash"]):
        raise HTTPException(401, "Credenziali non valide")
    return token_pair(u)


@api.post("/auth/refresh")
async def refresh(payload: RefreshIn):
    try:
        p = jwt.decode(payload.refresh_token, JWT_SECRET, algorithms=[JWT_ALG])
        if p.get("type") != "refresh":
            raise ValueError()
    except Exception:
        raise HTTPException(401, "Token non valido")
    u = await raw_db.users.find_one({"id": p["sub"]}, {"_id": 0})
    if not u:
        raise HTTPException(401, "Utente non trovato")
    return token_pair(u)


@api.get("/auth/me")
async def me(u=Depends(get_current_user)):
    out = public_user(u)
    if u.get("_tenant"):
        out["tenant"] = await tenant_public(u["_tenant"])
    return out


# ------------------- Registrazione azienda, Billing Stripe, QR, Pannello generale -------------------
import stripe
import qrcode
from io import BytesIO

_stripe_key = os.environ.get("STRIPE_API_KEY", "").strip()
# Modalità Stripe:
#  - "mock":          STRIPE_API_KEY vuota o "mock" → pagamento simulato in-app (nessun account Stripe necessario)
#  - "emergent-test": chiave di test Emergent → pagina Checkout Stripe sandbox via proxy (solo creazione sessione)
#  - "live":          chiave del proprio account Stripe (sk_live_… o sk_test_…) → verifica server-side, webhook, portale
if _stripe_key.lower() in ("", "mock", "demo"):
    STRIPE_MODE = "mock"
    stripe.api_key = ""
elif "sk_test_emergent" in _stripe_key:
    STRIPE_MODE = "emergent-test"
    stripe.api_key = _stripe_key
    stripe.api_base = "https://integrations.emergentagent.com/stripe"
else:
    STRIPE_MODE = "live"
    stripe.api_key = _stripe_key
STRIPE_TEST_PROXY = STRIPE_MODE == "emergent-test"
STRIPE_MOCK = STRIPE_MODE == "mock"
STRIPE_LIVE = STRIPE_MODE == "live"
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
def _clean_url(raw: str) -> str:
    """Accetta anche valori incollati con markdown tipo "[https://x.it](https://x.it)" e restituisce solo l'URL."""
    m = re.search(r"https?://[^\s\]\)\"']+", raw or "")
    return (m.group(0) if m else (raw or "")).rstrip("/")


ENV_APP_URL = _clean_url(os.environ.get("PUBLIC_APP_URL") or "")
_app_url_cache = {"value": ""}  # impostabile dal Super Admin (platform_settings.public_app_url), prevale sull'env


def app_url() -> str:
    """Indirizzo pubblico della web app (QR, link, ritorno pagamenti)."""
    return _app_url_cache["value"] or ENV_APP_URL
logger.info(f"Stripe mode: {STRIPE_MODE}")


class RegisterBusinessIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=80)
    name: str
    email: EmailStr
    password: str = Field(min_length=8)
    phone: Optional[str] = ""


class CheckoutIn(BaseModel):
    interval: Optional[str] = None  # legacy, ignorato: la tariffa è "importo ogni N giorni"


class MockCompleteIn(BaseModel):
    session_id: str
    outcome: Literal["success", "declined"] = "success"


class SimulateIn(BaseModel):
    event: Literal["paid", "payment_failed", "canceled"]


class TenantPatchIn(BaseModel):
    manual_block: Optional[bool] = None
    name: Optional[str] = None
    amount_cents: Optional[int] = Field(default=None, ge=0, le=10_000_000)   # 0 = usa tariffa generale
    period_days: Optional[int] = Field(default=None, ge=0, le=365)           # 0 = usa frequenza generale
    custom_amount_fee: Optional[float] = Field(default=None, ge=0, le=100_000, description="EUR (alias di amount_cents)")
    billing_exempt: Optional[bool] = None
    admin_status: Optional[Literal["auto", "active", "trial", "paused"]] = None


class TenantHitIn(BaseModel):
    kind: Literal["qr_open", "install", "open"] = "open"
    device_id: Optional[str] = Field(default=None, max_length=80)


class SettingsIn(BaseModel):
    default_amount_cents: Optional[int] = Field(default=None, ge=50, le=10_000_000)  # Importo
    default_period_days: Optional[int] = Field(default=None, ge=1, le=365)          # Frequenza di addebito in giorni
    public_app_url: Optional[str] = Field(default=None, max_length=300)              # Indirizzo web app (QR e link)


def tenant_link(slug: str) -> str:
    return f"{app_url()}/?tenant={slug}"


async def tenant_price(t: dict) -> tuple[int, int]:
    """(importo in centesimi, frequenza in giorni) effettivi: personalizzati oppure tariffa generale."""
    s = await get_settings()
    return int(t.get("amount_cents") or s["default_amount_cents"]), int(t.get("period_days") or s["default_period_days"])


@api.post("/auth/register-business")
async def register_business(payload: RegisterBusinessIn):
    """Un nuovo serramentista registra la propria azienda: crea tenant + admin + brand di default."""
    email = payload.email.lower().strip()
    if await raw_db.users.find_one({"email": email, "role": "superadmin"}, {"_id": 0, "id": 1}):
        raise HTTPException(409, "Questa email è riservata all'amministratore della piattaforma: accedi dal link 'Amministratore piattaforma'")
    base = slugify(payload.company_name)
    slug = base
    n = 1
    while await db.tenants.find_one({"slug": slug}):
        n += 1
        slug = f"{base}-{n}"
    tenant = {
        "id": make_id(), "slug": slug, "name": payload.company_name.strip(),
        "manual_block": False, "billing_exempt": False, "billing_status": None,
        "stripe_customer_id": None, "stripe_subscription_id": None,
        "amount_cents": None, "period_days": None,
        "trial_end": None, "current_period_end": None,
        "owner_email": email, "created_at": now_utc().isoformat(),
    }
    await db.tenants.insert_one(dict(tenant))
    current_tenant.set(tenant["id"])
    user_id = make_id()
    user = {
        "id": user_id, "tenant_id": tenant["id"], "email": email, "password_hash": pwd.hash(payload.password),
        "name": payload.name, "phone": payload.phone or "", "role": "admin",
        "referral_code": f"{slug[:3].upper()}{user_id[:6].upper()}", "referred_by": None, "reward_points": 0,
        "contract_status": "active", "contract_expires": None, "created_at": now_utc().isoformat(),
    }
    await db.users.insert_one(user)
    b = dict(DEFAULT_BRAND)
    b.update({"company_name": tenant["name"], "tagline": "", "logo_url": "", "phone": payload.phone or "", "email": email,
              "address": "", "website": "", "hours": "", "notification_signature": f"Il team di {tenant['name']}",
              "updated_at": now_utc().isoformat()})
    await db.brand.insert_one(b)
    out = token_pair(user)
    out["user"]["tenant"] = await tenant_public(tenant)
    return out


@api.get("/t/{slug}")
async def tenant_lookup(slug: str):
    t = await db.tenants.find_one({"slug": slug.lower().strip()}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    current_tenant.set(t["id"])
    b = await get_brand_doc()
    return {"slug": t["slug"], "name": t["name"], "status": tenant_effective_status(t), "logo_url": b.get("logo_url", ""), "primary_color": b.get("primary_color")}


@api.get("/t/{slug}/qr.png")
async def tenant_qr(slug: str):
    t = await db.tenants.find_one({"slug": slug.lower().strip()}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    img = qrcode.make(tenant_link(t["slug"]), box_size=12, border=2)
    buf = BytesIO()
    img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png",
                    headers={"Content-Disposition": f'inline; filename="qr-{t["slug"]}.png"', "Cache-Control": "public, max-age=3600"})


@api.get("/downloads/{filename}")
async def download_package(filename: str):
    """Pacchetti generati dall'agente (zip frontend/web) scaricabili dal browser. Nome file con token casuale."""
    from fastapi.responses import FileResponse
    safe = Path(filename).name
    if not safe.endswith(".zip") or safe != filename:
        raise HTTPException(404, "File non trovato")
    path = Path(__file__).resolve().parent.parent / "downloads" / safe
    if not path.is_file():
        raise HTTPException(404, "File non trovato")
    return FileResponse(str(path), media_type="application/zip", filename=safe)


@api.post("/t/{slug}/hit", status_code=201)
async def tenant_hit(slug: str, payload: TenantHitIn):
    """Telemetria anonima: apertura da QR/link, installazione (primo avvio per dispositivo), apertura app."""
    t = await db.tenants.find_one({"slug": slug.lower().strip()}, {"_id": 0, "id": 1})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    now = now_utc().isoformat()
    if payload.kind == "install":
        if not payload.device_id:
            raise HTTPException(400, "device_id richiesto")
        r = await raw_db.tenant_devices.update_one(
            {"tenant_id": t["id"], "device_id": payload.device_id},
            {"$setOnInsert": {"tenant_id": t["id"], "device_id": payload.device_id, "installed_at": now}, "$set": {"last_open_at": now}},
            upsert=True)
        if r.upserted_id is None:
            return {"ok": True, "new": False}
    await raw_db.tenant_events.insert_one({"tenant_id": t["id"], "kind": payload.kind, "device_id": payload.device_id, "at": now})
    return {"ok": True, "new": True}


async def tenant_telemetry(tid: str) -> dict:
    since30 = (now_utc() - timedelta(days=30)).isoformat()
    interactions = 0
    for coll in ("service_requests", "invoices", "referrals", "orders", "products"):
        interactions += await raw_db[coll].count_documents({"tenant_id": tid})
    return {
        "qr_opens": await raw_db.tenant_events.count_documents({"tenant_id": tid, "kind": "qr_open"}),
        "installs": await raw_db.tenant_devices.count_documents({"tenant_id": tid}),
        "opens_30d": await raw_db.tenant_events.count_documents({"tenant_id": tid, "kind": {"$in": ["open", "qr_open", "install"]}, "at": {"$gte": since30}}),
        "clients": await raw_db.users.count_documents({"tenant_id": tid, "role": "client"}),
        "active_clients_30d": await raw_db.users.count_documents({"tenant_id": tid, "role": "client", "last_seen_at": {"$gte": since30}}),
        "interactions": interactions,
    }


@api.get("/tenants/me")
async def my_tenant(u=Depends(require_admin)):
    t = u.get("_tenant")
    out = await tenant_public(t)
    out["link"] = tenant_link(t["slug"])
    out["qr_path"] = f"/api/t/{t['slug']}/qr.png"
    return out


def _stripe_price(t: dict, period_days: int, amount: int):
    return stripe.Price.create(
        currency="eur", unit_amount=amount, recurring={"interval": "day", "interval_count": period_days},
        product_data={"name": f"Abbonamento app {t['name']}"}, metadata={"tenant_id": t["id"]})


def _period_end(period_days: int) -> datetime:
    return now_utc() + timedelta(days=max(1, period_days))


async def simulate_billing_event(t: dict, event: str) -> dict:
    """Simula gli eventi Stripe (webhook) in modalità demo/test: stesso effetto sul tenant degli eventi reali."""
    _, period = await tenant_price(t)
    if event == "paid":
        upd = {"billing_status": "active", "current_period_end": _period_end(period).isoformat(), "trial_used": True,
               "stripe_subscription_id": t.get("stripe_subscription_id") or f"mock_sub_{make_id()[:10]}"}
    elif event == "payment_failed":
        upd = {"billing_status": "past_due"}
    else:  # canceled
        upd = {"billing_status": "canceled", "stripe_subscription_id": None}
    await db.tenants.update_one({"id": t["id"]}, {"$set": upd})
    await db.stripe_events.insert_one({"event_id": f"sim_{make_id()}", "type": f"simulated.{event}", "tenant_id": t["id"], "received_at": now_utc().isoformat()})
    t2 = await db.tenants.find_one({"id": t["id"]}, {"_id": 0})
    return await tenant_public(t2)


@api.post("/billing/checkout")
async def billing_checkout(payload: CheckoutIn, u=Depends(require_admin)):
    t = u["_tenant"]
    amount, period = await tenant_price(t)
    if amount < 50:
        raise HTTPException(400, "Tariffa non configurata")
    if STRIPE_MOCK:
        # Nessun account Stripe: pagina di pagamento simulata dentro l'app (stesso flusso, nessun addebito reale)
        session_id = f"mock_cs_{make_id()}"
        await db.tenants.update_one({"id": t["id"]}, {"$set": {"last_checkout_session": session_id,
                                                               "last_checkout_amount": amount, "last_checkout_status": "open"}})
        return {"url": f"{app_url()}/mock-checkout?session_id={session_id}&tenant={t['slug']}", "session_id": session_id,
                "test_mode": True, "mock": True, "amount_cents": amount, "period_days": period,
                "trial_days": TRIAL_DAYS if not t.get("trial_used") else 0}
    if not stripe.api_key:
        raise HTTPException(500, "Stripe non configurato")
    trial = TRIAL_DAYS if not t.get("trial_used") else None
    sub_data: dict = {"metadata": {"tenant_id": t["id"]}}
    if trial:
        sub_data["trial_period_days"] = trial
    params: dict = dict(
        mode="subscription",
        line_items=[{"price_data": {"currency": "eur", "unit_amount": amount, "recurring": {"interval": "day", "interval_count": period},
                                    "product_data": {"name": f"Abbonamento app {t['name']} ({period_label(period)})"}},
                     "quantity": 1}],
        subscription_data=sub_data, metadata={"tenant_id": t["id"]},
        success_url=f"{app_url()}/billing-return?session_id={{CHECKOUT_SESSION_ID}}&tenant={t['slug']}",
        cancel_url=f"{app_url()}/billing-return?cancelled=1&tenant={t['slug']}",
    )
    try:
        if not STRIPE_TEST_PROXY:
            customer_id = t.get("stripe_customer_id")
            if not customer_id:
                c = await run_in_threadpool(lambda: stripe.Customer.create(name=t["name"], email=t.get("owner_email") or u["email"], metadata={"tenant_id": t["id"]}))
                customer_id = c.id
                await db.tenants.update_one({"id": t["id"]}, {"$set": {"stripe_customer_id": customer_id}})
            params["customer"] = customer_id
        else:
            params["customer_email"] = t.get("owner_email") or u["email"]
        session = await run_in_threadpool(lambda: stripe.checkout.Session.create(**params))
    except stripe.error.StripeError as e:
        logger.exception("Stripe checkout failed")
        raise HTTPException(502, f"Stripe: {getattr(e, 'user_message', None) or str(e)}")
    await db.tenants.update_one({"id": t["id"]}, {"$set": {"last_checkout_session": session.id,
                                                           "last_checkout_amount": amount}})
    return {"url": session.url, "session_id": session.id, "test_mode": STRIPE_TEST_PROXY}


async def apply_subscription(tid: str, sub) -> None:
    status_ = sub["status"]
    upd = {
        "stripe_subscription_id": sub["id"], "billing_status": status_,
        "stripe_customer_id": sub["customer"],
        "trial_end": datetime.fromtimestamp(sub["trial_end"], tz=timezone.utc).isoformat() if sub.get("trial_end") else None,
        "current_period_end": datetime.fromtimestamp(sub["current_period_end"], tz=timezone.utc).isoformat() if sub.get("current_period_end") else None,
        "trial_used": True,
    }
    items = sub.get("items", {}).get("data", [])
    if items:
        upd["stripe_subscription_item_id"] = items[0]["id"]
    await db.tenants.update_one({"id": tid}, {"$set": upd})


@api.post("/billing/mock/complete")
async def billing_mock_complete(payload: MockCompleteIn, u=Depends(require_admin)):
    """Pagina di pagamento simulata: esito della 'carta'. Attiva (prova o abbonamento) oppure rifiuta."""
    if not STRIPE_MOCK:
        raise HTTPException(400, "Disponibile solo in modalità demo")
    t = u["_tenant"]
    if payload.session_id != t.get("last_checkout_session"):
        raise HTTPException(403, "Sessione non riconosciuta")
    if payload.outcome == "declined":
        await db.tenants.update_one({"id": t["id"]}, {"$set": {"last_checkout_status": "declined"}})
        return {"status": "declined", "message": "La carta è stata rifiutata. Nessun addebito effettuato."}
    _, period = await tenant_price(t)
    trial = not t.get("trial_used")
    end = now_utc() + timedelta(days=TRIAL_DAYS) if trial else _period_end(period)
    await db.tenants.update_one({"id": t["id"]}, {"$set": {
        "billing_status": "trialing" if trial else "active",
        "stripe_customer_id": t.get("stripe_customer_id") or f"mock_cus_{make_id()[:10]}",
        "stripe_subscription_id": f"mock_sub_{make_id()[:10]}",
        "trial_end": end.isoformat() if trial else t.get("trial_end"),
        "current_period_end": end.isoformat(), "trial_used": True, "last_checkout_status": "complete"}})
    await db.stripe_events.insert_one({"event_id": f"mock_{payload.session_id}", "type": "mock.checkout.session.completed", "tenant_id": t["id"], "received_at": now_utc().isoformat()})
    t2 = await db.tenants.find_one({"id": t["id"]}, {"_id": 0})
    return await tenant_public(t2)


@api.post("/billing/simulate")
async def billing_simulate(payload: SimulateIn, u=Depends(require_admin)):
    """Demo: simula rinnovo pagato / pagamento fallito / disdetta (solo senza chiave Stripe reale)."""
    if STRIPE_LIVE:
        raise HTTPException(400, "Con la chiave Stripe reale gli eventi arrivano dal webhook")
    return await simulate_billing_event(u["_tenant"], payload.event)


@api.get("/billing/confirm")
async def billing_confirm(session_id: str, u=Depends(require_admin)):
    """Verifica lato server la sessione Checkout (fallback se il webhook non è ancora arrivato)."""
    t = u["_tenant"]
    if STRIPE_MOCK:
        if session_id != t.get("last_checkout_session"):
            raise HTTPException(403, "Sessione non riconosciuta")
        if t.get("last_checkout_status") != "complete":
            return {"status": "pending"}
        return await tenant_public(t)
    if STRIPE_TEST_PROXY:
        # Il proxy di test non permette di rileggere la sessione: accettiamo solo la sessione creata da noi per questo tenant.
        if session_id != t.get("last_checkout_session"):
            raise HTTPException(403, "Sessione non riconosciuta")
        trial_end = now_utc() + timedelta(days=TRIAL_DAYS)
        await db.tenants.update_one({"id": t["id"]}, {"$set": {
            "billing_status": "trialing", "stripe_subscription_id": f"test_{session_id[-12:]}",
            "trial_end": trial_end.isoformat(), "current_period_end": trial_end.isoformat(), "trial_used": True}})
        t2 = await db.tenants.find_one({"id": t["id"]}, {"_id": 0})
        return await tenant_public(t2)
    try:
        session = await run_in_threadpool(lambda: stripe.checkout.Session.retrieve(session_id, expand=["subscription"]))
    except stripe.error.StripeError as e:
        raise HTTPException(400, f"Sessione non valida: {e}")
    if (session.get("metadata") or {}).get("tenant_id") != t["id"]:
        raise HTTPException(403, "Sessione non appartiene a questa azienda")
    sub = session.get("subscription")
    if not sub:
        return {"status": "pending"}
    await apply_subscription(t["id"], sub)
    t2 = await db.tenants.find_one({"id": t["id"]}, {"_id": 0})
    return await tenant_public(t2)


@api.post("/billing/portal")
async def billing_portal(u=Depends(require_admin)):
    t = u["_tenant"]
    if not STRIPE_LIVE:
        raise HTTPException(400, "Portale clienti disponibile con la chiave Stripe reale (ora in modalità demo)")
    if not t.get("stripe_customer_id"):
        raise HTTPException(400, "Nessun abbonamento attivo")
    try:
        p = await run_in_threadpool(lambda: stripe.billing_portal.Session.create(
            customer=t["stripe_customer_id"], return_url=f"{app_url()}/?tenant={t['slug']}"))
    except stripe.error.StripeError as e:
        raise HTTPException(502, f"Stripe: {e}")
    return {"url": p.url}


@api.get("/billing/status")
async def billing_status(u=Depends(require_admin)):
    t = await db.tenants.find_one({"id": u["_tenant"]["id"]}, {"_id": 0})
    if t.get("stripe_subscription_id") and stripe.api_key and not STRIPE_TEST_PROXY:
        try:
            sub = await run_in_threadpool(lambda: stripe.Subscription.retrieve(t["stripe_subscription_id"]))
            await apply_subscription(t["id"], sub)
            t = await db.tenants.find_one({"id": t["id"]}, {"_id": 0})
        except stripe.error.StripeError as e:
            logger.warning(f"Stripe status refresh failed: {e}")
    return await tenant_public(t)


@app.post("/api/stripe/webhook")
async def stripe_webhook(request: Request):
    raw = await request.body()
    sig = request.headers.get("stripe-signature", "")
    try:
        if STRIPE_WEBHOOK_SECRET:
            event = stripe.Webhook.construct_event(raw, sig, STRIPE_WEBHOOK_SECRET)
        else:
            # Senza secret configurato: accetta solo eventi verificabili rileggendoli da Stripe
            parsed = json.loads(raw)
            event = await run_in_threadpool(lambda: stripe.Event.retrieve(parsed["id"]))
    except Exception:
        raise HTTPException(400, "Webhook non valido")
    try:
        await db.stripe_events.insert_one({"event_id": event["id"], "type": event["type"], "received_at": now_utc().isoformat()})
    except Exception:
        return {"received": True, "duplicate": True}

    typ, obj = event["type"], event["data"]["object"]
    if typ == "checkout.session.completed":
        tid = (obj.get("metadata") or {}).get("tenant_id")
        if tid and obj.get("subscription"):
            sub = await run_in_threadpool(lambda: stripe.Subscription.retrieve(obj["subscription"]))
            await apply_subscription(tid, sub)
    elif typ in ("invoice.paid", "invoice.payment_failed"):
        sid = obj.get("subscription") or ((obj.get("parent") or {}).get("subscription_details") or {}).get("subscription")
        if sid:
            t = await db.tenants.find_one({"stripe_subscription_id": sid}, {"_id": 0})
            if t:
                if typ == "invoice.payment_failed":
                    await db.tenants.update_one({"id": t["id"]}, {"$set": {"billing_status": "past_due"}})
                else:
                    sub = await run_in_threadpool(lambda: stripe.Subscription.retrieve(sid))
                    await apply_subscription(t["id"], sub)
    elif typ in ("customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.created"):
        tid = (obj.get("metadata") or {}).get("tenant_id")
        t = await db.tenants.find_one({"id": tid} if tid else {"stripe_subscription_id": obj["id"]}, {"_id": 0})
        if t:
            if typ == "customer.subscription.deleted":
                await db.tenants.update_one({"id": t["id"]}, {"$set": {"billing_status": "canceled"}})
            else:
                await apply_subscription(t["id"], obj)
    return {"received": True}


# ---- Pannello Amministratore Generale (super admin) ----
def monthly_equivalent_cents(v: dict) -> int:
    """Ricavo mensile equivalente di un tenant in base al piano scelto (annuale / 12)."""
    return int(v["amount_cents"] * 30 / max(1, v["period_days"]))


@api.get("/platform/stats")
async def platform_stats(_=Depends(require_superadmin)):
    tenants = await db.tenants.find({}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    users = await raw_db.users.find({"role": "client"}, {"_id": 0, "created_at": 1}).to_list(100000)
    now = now_utc()
    months = []
    y, m = now.year, now.month
    for _ in range(12):
        months.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    months.reverse()
    signups = {k: 0 for k in months}
    clients = {k: 0 for k in months}
    for t in tenants:
        k = (t.get("created_at") or "")[:7]
        if k in signups:
            signups[k] += 1
    for u in users:
        k = (u.get("created_at") or "")[:7]
        if k in clients:
            clients[k] += 1
    mrr = trial_mrr = 0
    paying = trialing = exempt = blocked = pending = 0
    plans = {"default": 0, "custom": 0}
    for t in tenants:
        v = await tenant_public(t)
        if v["billing_exempt"]:
            exempt += 1
        elif v["billing_status"] == "active" and not v["manual_block"]:
            paying += 1
            mrr += monthly_equivalent_cents(v)
            plans["custom" if v["custom_price"] else "default"] = plans.get("custom" if v["custom_price"] else "default", 0) + 1
        elif v["billing_status"] == "trialing" and not v["manual_block"]:
            trialing += 1
            trial_mrr += monthly_equivalent_cents(v)
        if v["status"] == "blocked":
            blocked += 1
        elif v["status"] == "pending":
            pending += 1
    this_month = months[-1]
    since30 = (now - timedelta(days=30)).isoformat()
    telemetry = {
        "qr_opens": await raw_db.tenant_events.count_documents({"kind": "qr_open"}),
        "installs": await raw_db.tenant_devices.count_documents({}),
        "active_clients_30d": await raw_db.users.count_documents({"role": "client", "last_seen_at": {"$gte": since30}}),
        "interactions": sum([await raw_db[c].count_documents({}) for c in ("service_requests", "invoices", "referrals", "orders", "products")]),
    }
    return {
        "mrr_cents": mrr, "arr_cents": mrr * 12, "trial_mrr_cents": trial_mrr,
        "paying": paying, "trialing": trialing, "exempt": exempt, "blocked": blocked, "pending": pending,
        "plans": plans, "total_tenants": len(tenants), "total_clients": len(users),
        "signups_this_month": signups[this_month], "clients_this_month": clients[this_month],
        "telemetry": telemetry,
        "months": [{"month": k, "label": MONTH_LABELS[int(k[5:]) - 1], "tenants": signups[k], "clients": clients[k]} for k in months],
    }


MONTH_LABELS = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"]


@api.get("/platform/tenants")
async def platform_tenants(_=Depends(require_superadmin)):
    tenants = await db.tenants.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    out = []
    for t in tenants:
        v = await tenant_public(t)
        v["clients"] = await raw_db.users.count_documents({"tenant_id": t["id"], "role": "client"})
        v["owner_email"] = t.get("owner_email", "")
        v["link"] = tenant_link(t["slug"])
        v["qr_path"] = f"/api/t/{t['slug']}/qr.png"
        b = await raw_db.brand.find_one({"tenant_id": t["id"], "id": "brand"}, {"_id": 0, "logo_url": 1, "primary_color": 1, "whatsapp": 1, "social": 1}) or {}
        v["logo_url"] = b.get("logo_url", "")
        v["primary_color"] = b.get("primary_color", "")
        v["whatsapp"] = b.get("whatsapp", "")
        soc = b.get("social") or {}
        v["instagram_handle"] = soc.get("instagram_handle", "")
        v["facebook_handle"] = soc.get("facebook_handle", "")
        v["telemetry"] = await tenant_telemetry(t["id"])
        out.append(v)
    return out


@api.patch("/platform/tenants/{tenant_id}")
async def platform_patch_tenant(tenant_id: str, payload: TenantPatchIn, _=Depends(require_superadmin)):
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    upd = {k: v for k, v in payload.dict().items() if v is not None and k not in ("custom_amount_fee", "admin_status")}
    if payload.custom_amount_fee is not None:
        upd["amount_cents"] = int(round(payload.custom_amount_fee * 100))
    if "amount_cents" in upd and upd["amount_cents"] == 0:
        upd["amount_cents"] = None
    if "period_days" in upd and upd["period_days"] == 0:
        upd["period_days"] = None
    if payload.admin_status:
        # Stato impostato dal proprietario della piattaforma: prevale/integra lo stato Stripe
        if payload.admin_status == "paused":
            upd.update({"manual_block": True})
        elif payload.admin_status == "active":
            upd.update({"manual_block": False, "billing_exempt": True})
        elif payload.admin_status == "trial":
            end = now_utc() + timedelta(days=TRIAL_DAYS)
            upd.update({"manual_block": False, "billing_exempt": False, "billing_status": "trialing",
                        "stripe_subscription_id": f"admin_trial_{make_id()[:8]}", "trial_end": end.isoformat(),
                        "current_period_end": end.isoformat()})
        else:  # auto → segue Stripe
            upd.update({"manual_block": False, "billing_exempt": False})
            if (t.get("stripe_subscription_id") or "").startswith("admin_trial"):
                upd.update({"billing_status": None, "stripe_subscription_id": None, "trial_end": None, "current_period_end": None})
    if upd:
        await db.tenants.update_one({"id": tenant_id}, {"$set": upd})
        t.update(upd)
    # Se cambia la tariffa e c'è un abbonamento Stripe attivo, aggiorna il prezzo dal prossimo rinnovo
    if ("amount_cents" in upd or "period_days" in upd) and t.get("stripe_subscription_id") and STRIPE_LIVE:
        amount, period = await tenant_price(t)
        try:
            price = await run_in_threadpool(_stripe_price, t, period, amount)
            sub = await run_in_threadpool(lambda: stripe.Subscription.retrieve(t["stripe_subscription_id"]))
            item = sub["items"]["data"][0]
            await run_in_threadpool(lambda: stripe.Subscription.modify(sub.id, items=[{"id": item.id, "price": price.id}], proration_behavior="none"))
        except stripe.error.StripeError as e:
            logger.warning(f"Stripe price update failed: {e}")
    v = await tenant_public(t)
    v["clients"] = await raw_db.users.count_documents({"tenant_id": t["id"], "role": "client"})
    v["telemetry"] = await tenant_telemetry(t["id"])
    return v


@api.get("/platform/settings")
async def platform_settings(_=Depends(require_superadmin)):
    return {**(await get_settings()), "stripe_mode": STRIPE_MODE, "app_url": app_url()}


@api.post("/platform/tenants/{tenant_id}/simulate")
async def platform_simulate(tenant_id: str, payload: SimulateIn, _=Depends(require_superadmin)):
    """Demo: il super admin simula un evento Stripe su un'azienda (solo senza chiave Stripe reale)."""
    if STRIPE_LIVE:
        raise HTTPException(400, "Con la chiave Stripe reale gli eventi arrivano dal webhook")
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not t:
        raise HTTPException(404, "Azienda non trovata")
    return await simulate_billing_event(t, payload.event)


@api.put("/platform/settings")
async def platform_settings_update(payload: SettingsIn, _=Depends(require_superadmin)):
    await get_settings()
    upd = {k: v for k, v in payload.dict().items() if v is not None}
    if "public_app_url" in upd:
        url = _clean_url(upd["public_app_url"])
        if url and not url.startswith("http"):
            raise HTTPException(400, "L'indirizzo della web app deve iniziare con https://")
        upd["public_app_url"] = url
    if upd:
        await db.platform_settings.update_one({"id": "settings"}, {"$set": upd})
    return {**(await get_settings()), "stripe_mode": STRIPE_MODE, "app_url": app_url()}


@api.post("/register-push", status_code=201)
async def register_push(payload: RegisterPushIn, u=Depends(get_current_user)):
    body = {"user_id": u["id"], "platform": payload.platform, "device_token": payload.device_token}
    try:
        resp = await _push_client.post("/api/v1/push/users/register", json=body)
    except Exception:
        raise HTTPException(502, "Push provider non raggiungibile")
    if resp.status_code == 401:
        raise HTTPException(500, "EMERGENT_PUSH_KEY mancante o non valida")
    if resp.status_code >= 500:
        raise HTTPException(502, "Push provider non disponibile")
    if resp.status_code >= 400:
        raise HTTPException(400, "Registrazione push rifiutata")
    return {"status": "registered"}


# ------------------- Service Requests -------------------
@api.post("/services/requests")
async def create_service_request(payload: ServiceRequestIn, u=Depends(get_current_user)):
    doc = {
        "id": make_id(),
        "user_id": u["id"],
        "user_name": u.get("name", ""),
        "user_phone": u.get("phone", ""),
        "product_type": payload.product_type,
        "description": payload.description,
        "photo_base64": payload.photo_base64 or "",
        "ai_diagnosis": payload.ai_diagnosis or "",
        "urgency": payload.urgency,
        "status": "nuova",
        "admin_note": "",
        "created_at": now_utc().isoformat(),
    }
    await db.service_requests.insert_one(doc)
    brand = await get_brand_doc()
    await notify_workshop(
        brand, f"[{brand['company_name']}] Nuova richiesta di assistenza — {u.get('name', '')}",
        f"Cliente: {u.get('name', '')} ({u.get('email', '')}, {u.get('phone', '')})\nProdotto: {payload.product_type}\nUrgenza: {payload.urgency}\n\n{payload.description}"
        + (f"\n\nDiagnosi AI: {payload.ai_diagnosis}" if payload.ai_diagnosis else ""),
        "service_request")
    resp = {k: v for k, v in doc.items() if k not in ("photo_base64", "_id")}
    resp["has_photo"] = bool(doc["photo_base64"])
    return resp


@api.get("/services/requests")
async def list_service_requests(u=Depends(get_current_user)):
    q = {} if u["role"] == "admin" else {"user_id": u["id"]}
    cur = db.service_requests.find(q, {"_id": 0, "photo_base64": 0}).sort("created_at", -1)
    return await cur.to_list(500)


@api.get("/services/requests/{req_id}")
async def get_service_request(req_id: str, u=Depends(get_current_user)):
    doc = await db.service_requests.find_one({"id": req_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Non trovata")
    if u["role"] != "admin" and doc["user_id"] != u["id"]:
        raise HTTPException(403, "Non autorizzato")
    return doc


@api.put("/services/requests/{req_id}/status")
async def update_service_status(req_id: str, payload: ServiceStatusUpdate, _=Depends(require_admin)):
    r = await db.service_requests.update_one(
        {"id": req_id},
        {"$set": {"status": payload.status, "admin_note": payload.admin_note or ""}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "Non trovata")
    return {"ok": True}


# ------------------- AI Diagnostic -------------------
@api.post("/ai/diagnose")
async def ai_diagnose(payload: DiagnoseIn, u=Depends(get_current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(500, "AI non configurata")
    try:
        from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
    except Exception as e:
        logger.error(f"emergentintegrations import failed: {e}")
        raise HTTPException(500, "AI non disponibile")

    b64 = payload.photo_base64
    if b64.startswith("data:"):
        b64 = b64.split(",", 1)[1]

    brand = await get_brand_doc()
    system = (
        "Sei un tecnico esperto di serramenti (finestre, portefinestre, pergole, vetrate) "
        f"di {brand['company_name']}. Analizza la foto del cliente e fornisci una "
        "diagnosi PRELIMINARE breve e chiara IN ITALIANO. "
        "Rispondi SEMPRE con questo formato esatto:\n\n"
        "PROBLEMA: <descrizione breve del problema visibile, max 2 righe>\n"
        "URGENZA: <bassa|media|alta>\n"
        "AZIONE CONSIGLIATA: <cosa fare, max 2 righe>\n"
        "NOTA: Diagnosi preliminare. Un tecnico confermerà in loco."
    )

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"diag-{u['id']}-{uuid.uuid4().hex[:8]}",
        system_message=system,
    ).with_model("anthropic", "claude-sonnet-4-6")

    msg = UserMessage(
        text=f"Tipo di prodotto: {payload.product_type}. Analizza la foto e diagnostica il problema.",
        file_contents=[ImageContent(image_base64=b64)],
    )

    try:
        result = await chat.send_message(msg)
        text = result if isinstance(result, str) else str(result)
    except Exception as e:
        logger.exception("AI diagnose failed")
        raise HTTPException(502, f"Errore analisi AI: {e}")

    return {"diagnosis": text.strip()}


# ------------------- Referrals -------------------
@api.post("/referrals")
async def create_referral(payload: ReferralIn, u=Depends(get_current_user)):
    doc = {
        "id": make_id(),
        "referrer_id": u["id"],
        "friend_name": payload.friend_name,
        "friend_phone": payload.friend_phone,
        "friend_email": payload.friend_email or "",
        "note": payload.note or "",
        "status": "in_attesa",
        "reward_points": 0,
        "created_at": now_utc().isoformat(),
    }
    await db.referrals.insert_one(doc)
    brand = await get_brand_doc()
    await notify_workshop(
        brand, f"[{brand['company_name']}] Nuovo referral da {u.get('name', '')}",
        f"{u.get('name', '')} ({u.get('email', '')}) ha segnalato un amico:\nNome: {payload.friend_name}\nTelefono: {payload.friend_phone}\nEmail: {payload.friend_email or '-'}\nNota: {payload.note or '-'}",
        "referral")
    return {k: v for k, v in doc.items() if k != "_id"}


@api.get("/referrals")
async def list_referrals(u=Depends(get_current_user)):
    q = {} if u["role"] == "admin" else {"referrer_id": u["id"]}
    cur = db.referrals.find(q, {"_id": 0}).sort("created_at", -1)
    items = await cur.to_list(500)
    # Attach referrer name for admin view
    if u["role"] == "admin":
        for r in items:
            ru = await db.users.find_one({"id": r["referrer_id"]}, {"_id": 0, "name": 1, "email": 1})
            r["referrer_name"] = ru.get("name", "") if ru else ""
            r["referrer_email"] = ru.get("email", "") if ru else ""
    return items


@api.put("/referrals/{ref_id}/status")
async def update_referral_status(ref_id: str, payload: ReferralStatusUpdate, _=Depends(require_admin)):
    r = await db.referrals.find_one({"id": ref_id}, {"_id": 0})
    if not r:
        raise HTTPException(404, "Non trovata")
    update = {"status": payload.status, "reward_points": payload.reward_points or 0}
    await db.referrals.update_one({"id": ref_id}, {"$set": update})
    if payload.status == "convertito" and payload.reward_points:
        await db.users.update_one(
            {"id": r["referrer_id"]}, {"$inc": {"reward_points": payload.reward_points}}
        )
    return {"ok": True}


# ------------------- Promotions -------------------
@api.get("/promotions")
async def list_promotions(u=Depends(get_current_user)):
    q = {} if u["role"] == "admin" else {"active": True}
    cur = db.promotions.find(q, {"_id": 0}).sort("created_at", -1)
    return await cur.to_list(200)


@api.post("/promotions")
async def create_promotion(payload: PromotionIn, _=Depends(require_admin)):
    doc = payload.dict()
    doc["id"] = make_id()
    doc["created_at"] = now_utc().isoformat()
    await db.promotions.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}


@api.delete("/promotions/{promo_id}")
async def delete_promotion(promo_id: str, _=Depends(require_admin)):
    await db.promotions.delete_one({"id": promo_id})
    return {"ok": True}


# ------------------- Products -------------------
@api.get("/products")
async def list_products(u=Depends(get_current_user)):
    q = {} if u["role"] == "admin" else {"user_id": u["id"]}
    cur = db.products.find(q, {"_id": 0}).sort("created_at", -1)
    items = await cur.to_list(500)
    brand = await get_brand_doc()
    intervals = {t["key"]: int(t.get("maintenance_interval_months", 6) or 0) for t in brand["product_types"]}
    today = now_utc().date()
    for p in items:
        due = next_maintenance(p.get("installed_at", ""), intervals.get(p["product_type"], 0))
        p["next_maintenance"] = due.isoformat() if due else None
        p["maintenance_due"] = bool(due and due - timedelta(days=MAINT_ADVANCE_DAYS) <= today)
    if u["role"] == "admin":
        names: dict = {}
        for p in items:
            if not p.get("user_name"):
                if p["user_id"] not in names:
                    owner = await db.users.find_one({"id": p["user_id"]}, {"_id": 0, "name": 1})
                    names[p["user_id"]] = owner.get("name", "") if owner else ""
                p["user_name"] = names[p["user_id"]]
    return items


@api.post("/products")
async def create_product(payload: ProductIn, _=Depends(require_admin)):
    doc = payload.dict()
    doc["id"] = make_id()
    doc["created_at"] = now_utc().isoformat()
    await db.products.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}


async def _owned_product(product_id: str, u: dict) -> dict:
    p = await db.products.find_one({"id": product_id}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Prodotto non trovato")
    if u["role"] != "admin" and p["user_id"] != u["id"]:
        raise HTTPException(403, "Non autorizzato")
    return p


@api.put("/products/{product_id}")
async def update_product(product_id: str, payload: ProductUpdate, u=Depends(get_current_user)):
    await _owned_product(product_id, u)
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if update:
        await db.products.update_one({"id": product_id}, {"$set": update})
    return await db.products.find_one({"id": product_id}, {"_id": 0})


@api.delete("/products/{product_id}")
async def delete_product(product_id: str, u=Depends(get_current_user)):
    await _owned_product(product_id, u)
    await db.products.delete_one({"id": product_id})
    return {"ok": True}


# ------------------- Invoices (fattura -> prodotti + ordine) -------------------
PRODUCT_TYPES = ("finestra", "portafinestra", "pergola", "vetrata")


def _pdf_to_images(pdf_bytes: bytes, max_pages: int = 2) -> List[str]:
    import pymupdf as fitz
    out = []
    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        for page in list(doc)[:max_pages]:
            pix = page.get_pixmap(dpi=110)
            out.append(base64.b64encode(pix.tobytes("png")).decode())
    return out


@api.post("/invoices/analyze")
async def analyze_invoice(payload: InvoiceAnalyzeIn, u=Depends(get_current_user)):
    if not EMERGENT_LLM_KEY:
        raise HTTPException(500, "AI non configurata")
    from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

    b64 = payload.file_base64
    if b64.startswith("data:"):
        b64 = b64.split(",", 1)[1]

    if payload.mime_type == "application/pdf":
        try:
            images = _pdf_to_images(base64.b64decode(b64))
        except Exception as e:
            logger.exception("PDF conversion failed")
            raise HTTPException(400, f"PDF non leggibile: {e}")
        if not images:
            raise HTTPException(400, "PDF vuoto")
    else:
        images = [b64]

    brand = await get_brand_doc()
    type_keys = [t["key"] for t in brand["product_types"]]
    type_desc = ", ".join(f"{t['key']} ({t['label']})" for t in brand["product_types"])
    system = (
        f"Sei l'assistente amministrativo di {brand['company_name']} (azienda di serramenti). "
        "Leggi la fattura o il contratto d'acquisto del cliente ed estrai i prodotti acquistati. "
        "Rispondi SOLO con JSON valido, senza testo aggiuntivo né markdown, con questo schema:\n"
        '{"invoice_number": "string|null", "purchase_date": "YYYY-MM-DD|null", "supplier": "string|null", '
        '"items": [{"product_type": "' + "|".join(type_keys) + '", "name": "descrizione breve", '
        '"model": "modello/serie o stringa vuota", "quantity": 1, "location": "stanza se indicata o stringa vuota"}]}\n'
        f"Tipi di prodotto ammessi: {type_desc}. "
        "Regole: raggruppa le righe identiche sommando le quantità; ignora posa, trasporto, IVA, acconti, accessori minori; "
        f"se il tipo non è chiaro usa '{type_keys[0]}'; le date in formato ISO. Se non è una fattura di serramenti restituisci items vuoto."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"inv-{u['id']}-{uuid.uuid4().hex[:8]}",
        system_message=system,
    ).with_model("anthropic", "claude-sonnet-4-6")
    msg = UserMessage(
        text="Estrai i prodotti da questa fattura.",
        file_contents=[ImageContent(image_base64=img) for img in images],
    )
    try:
        raw = await chat.send_message(msg)
        text = (raw if isinstance(raw, str) else str(raw)).strip()
        if text.startswith("```"):
            text = text.strip("`")
            text = text[text.find("{"):]
        data = json.loads(text[text.find("{"): text.rfind("}") + 1])
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Invoice analysis failed")
        raise HTTPException(502, f"Errore lettura fattura: {e}")

    items = []
    for it in data.get("items", []) or []:
        pt = str(it.get("product_type", "")).lower()
        items.append({
            "product_type": pt if pt in type_keys else type_keys[0],
            "name": str(it.get("name", "")).strip() or "Serramento",
            "model": str(it.get("model") or "").strip(),
            "quantity": max(1, int(it.get("quantity") or 1)),
            "location": str(it.get("location") or "").strip(),
        })
    pd = data.get("purchase_date")
    try:
        pd = date.fromisoformat(pd).isoformat() if pd else None
    except ValueError:
        pd = None
    return {
        "invoice_number": data.get("invoice_number") or "",
        "purchase_date": pd,
        "supplier": data.get("supplier") or "",
        "items": items,
    }


@api.post("/invoices/confirm")
async def confirm_invoice(payload: InvoiceConfirmIn, u=Depends(get_current_user)):
    if not payload.items:
        raise HTTPException(400, "Nessun prodotto da salvare")
    pd = payload.purchase_date or now_utc().date().isoformat()
    try:
        date.fromisoformat(pd)
    except ValueError:
        raise HTTPException(400, "Data acquisto non valida (formato AAAA-MM-GG)")

    invoice_id = make_id()
    ts = now_utc().isoformat()
    brand = await get_brand_doc()
    type_keys = [t["key"] for t in brand["product_types"]]
    products = []
    for it in payload.items:
        for _ in range(it.quantity):
            products.append({
                "id": make_id(),
                "user_id": u["id"],
                "user_name": u.get("name", ""),
                "product_type": it.product_type if it.product_type in type_keys else type_keys[0],
                "name": it.name,
                "model": it.model or "",
                "location": it.location or "",
                "installed_at": "",
                "warranty_expires": "",
                "invoice_id": invoice_id,
                "invoice_number": payload.invoice_number or "",
                "source": "fattura",
                "created_at": ts,
            })
    await db.products.insert_many(products)

    order_view_out = None
    if payload.create_order:
        summary = " + ".join(f"{it.quantity} {it.name}" for it in payload.items)
        order = {
            "id": make_id(),
            "user_id": u["id"],
            "user_name": u.get("name", ""),
            "user_email": u["email"],
            "title": summary[:120],
            "purchase_date": pd,
            "duration_days": 90,
            "status": "in_corso",
            "internal_note": f"Creato automaticamente da fattura {payload.invoice_number or 'caricata dal cliente'}",
            "invoice_id": invoice_id,
            "created_at": ts,
        }
        await db.orders.insert_one(order)
        await sync_order_messages(order)
        order_view_out = await order_view(order)

    await db.invoices.insert_one({
        "id": invoice_id,
        "user_id": u["id"],
        "invoice_number": payload.invoice_number or "",
        "purchase_date": pd,
        "items": [it.dict() for it in payload.items],
        "order_id": order_view_out["id"] if order_view_out else None,
        "created_at": ts,
    })
    return {
        "invoice_id": invoice_id,
        "products_created": len(products),
        "order": order_view_out,
    }


# ------------------- Product Care Guides (static content) -------------------
CARE_GUIDES = {
    "finestra": {
        "title": "Finestre in PVC / Alluminio",
        "usage": [
            "Apri e chiudi la finestra con movimenti morbidi, evita di forzare la maniglia.",
            "Non appendere oggetti pesanti all'anta aperta.",
            "In caso di vento forte, chiudi completamente e blocca la maniglia in posizione verticale.",
        ],
        "maintenance": [
            "Pulisci il telaio ogni 2-3 mesi con acqua tiepida e sapone neutro.",
            "Ogni 6 mesi lubrifica cerniere e meccanismi con olio siliconico specifico.",
            "Controlla annualmente le guarnizioni: se rigide o rotte, contatta il servizio.",
            "Evita detergenti abrasivi, alcool o solventi sui profili.",
        ],
    },
    "portafinestra": {
        "title": "Porte Finestra",
        "usage": [
            "Solleva sempre leggermente la maniglia prima di chiudere per attivare i punti di chiusura.",
            "Non lasciare aperta con corrente d'aria forte per evitare colpi.",
            "Verifica che la soglia sia sempre libera da sassi o detriti.",
        ],
        "maintenance": [
            "Pulisci la guida inferiore da polvere e sabbia con un aspirapolvere ogni mese.",
            "Lubrifica il carrello scorrevole ogni 6 mesi (se anta scorrevole).",
            "Regola le cerniere solo se autorizzato dal servizio tecnico.",
        ],
    },
    "pergola": {
        "title": "Pergole Bioclimatiche",
        "usage": [
            "Non forzare mai le lame se il motore è bloccato: contatta il servizio.",
            "In caso di neve abbondante, apri le lame per evitare accumulo.",
            "Ritira sempre i teli laterali con vento oltre 60 km/h.",
        ],
        "maintenance": [
            "Pulisci le lame due volte l'anno con acqua e sapone neutro.",
            "Controlla annualmente le canaline di scolo dell'acqua.",
            "Ingrassa i perni motorizzati ogni 12 mesi (servizio tecnico consigliato).",
        ],
    },
    "vetrata": {
        "title": "Vetrate Panoramiche",
        "usage": [
            "Muovi le ante lentamente lungo la guida, senza sbatterle.",
            "Non appoggiare oggetti pesanti sulla guida inferiore.",
            "Blocca sempre le ante quando raggiungi la posizione desiderata.",
        ],
        "maintenance": [
            "Pulisci la guida ogni 15 giorni: polvere e sporco compromettono lo scorrimento.",
            "Vetro: usa detergenti per vetri non ammoniacali.",
            "Controlla le spazzole a labbro annualmente; se consumate contatta il servizio.",
        ],
    },
}


@api.get("/care-guides")
async def care_guides(_=Depends(get_current_user)):
    b = await get_brand_doc()
    return {
        t["key"]: {"title": t.get("title") or t["label"], "usage": t.get("usage", []), "maintenance": t.get("maintenance", [])}
        for t in b["product_types"]
    }


# ------------------- Brand (white-label) -------------------
import requests as _requests
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
STORAGE_APP = "serramenti-app"
_storage_key: Optional[str] = None

PRODUCT_ICONS = {"finestra": "layout", "portafinestra": "columns", "pergola": "sun", "vetrata": "square"}
DEFAULT_BRAND = {
    "id": "brand",
    "company_name": "Brianza Serramenti",
    "tagline": "Serramenti · Lombardia",
    "welcome_message": "Accedi al tuo servizio di manutenzione premium.",
    "logo_url": "",
    "hero_image_url": "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg",
    "primary_color": "#C25946",
    "dark_color": "#2A2624",
    "phone": "+39 039 000 0000",
    "email": "info@brianzaserramenti.it",
    "address": "Via Roma 1, Monza (MB)",
    "website": "https://www.brianzaserramenti.it",
    "hours": "Lun–Ven 8:30–12:30 / 14:00–18:00",
    "notification_signature": "Il team di Brianza Serramenti",
    "recurring_message": {"enabled": False, "every_days": 30, "title": "Come va con i tuoi serramenti?",
                          "body": "Siamo sempre a disposizione per consigli, manutenzione e assistenza: rispondi a questo messaggio o apri un ticket dall'app."},
    "whatsapp": "",
    "gallery": [],
    "product_types": [
        {"key": k, "label": v["title"].split(" in ")[0].split(" ")[0] if k != "portafinestra" else "Portafinestra",
         "icon": PRODUCT_ICONS[k], "title": v["title"], "usage": v["usage"], "maintenance": v["maintenance"]}
        for k, v in CARE_GUIDES.items()
    ],
}
# Etichette singolari pulite
for _t in DEFAULT_BRAND["product_types"]:
    _t["label"] = {"finestra": "Finestra", "portafinestra": "Portafinestra", "pergola": "Pergola", "vetrata": "Vetrata"}[_t["key"]]


async def get_brand_doc() -> dict:
    b = await db.brand.find_one({"id": "brand"}, {"_id": 0})
    if not b:
        b = dict(DEFAULT_BRAND)
        b["updated_at"] = now_utc().isoformat()
        await db.brand.insert_one(dict(b))
        b.pop("_id", None)
    if not b.get("order_phases"):
        b["order_phases"] = [dict(p) for p in ORDER_PHASES]
    b.setdefault("whatsapp", "")
    b.setdefault("gallery", [])
    b["recurring_message"] = {**DEFAULT_BRAND["recurring_message"], **(b.get("recurring_message") or {})}
    for t in b.get("product_types", []):
        t.setdefault("maintenance_interval_months", 6)
    b["email_settings"] = {**EMAIL_DEFAULT, **(b.get("email_settings") or {})}
    return b


# ------------------- Email (doppio sistema per azienda) -------------------
EMAIL_DEFAULT = {
    "inbound_email": "", "inbound_enabled": True,
    "outbound_email": "", "outbound_from_name": "", "outbound_enabled": True,
    "smtp_host": "", "smtp_port": 587, "smtp_user": "", "smtp_password": "", "smtp_tls": True,
}
EMAIL_SECRET_KEYS = ("smtp_password",)


def email_settings_public(cfg: dict) -> dict:
    out = {k: v for k, v in cfg.items() if k not in EMAIL_SECRET_KEYS}
    out["smtp_password_set"] = bool(cfg.get("smtp_password"))
    out["smtp_configured"] = bool(cfg.get("smtp_host") and cfg.get("outbound_email"))
    return out


def _smtp_send(cfg: dict, to: str, subject: str, body: str, from_name: str) -> None:
    import smtplib
    from email.message import EmailMessage
    from email.utils import formataddr
    msg = EmailMessage()
    msg["From"] = formataddr((from_name or cfg["outbound_email"], cfg["outbound_email"]))
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    port = int(cfg.get("smtp_port") or 587)
    if port == 465:
        server = smtplib.SMTP_SSL(cfg["smtp_host"], port, timeout=20)
    else:
        server = smtplib.SMTP(cfg["smtp_host"], port, timeout=20)
        if cfg.get("smtp_tls", True):
            server.starttls()
    with server:
        if cfg.get("smtp_user"):
            server.login(cfg["smtp_user"], cfg.get("smtp_password") or "")
        server.send_message(msg)


async def send_tenant_email(brand: dict, to: str, subject: str, body: str, kind: str) -> bool:
    """Invio best-effort con l'SMTP dell'azienda. Se non configurato, registra l'email in coda (email_log) e non blocca mai l'app."""
    cfg = {**EMAIL_DEFAULT, **(brand.get("email_settings") or {})}
    log = {"id": make_id(), "kind": kind, "to": to, "subject": subject, "body": body, "created_at": now_utc().isoformat(),
           "tenant_id": current_tenant.get()}
    if not to:
        return False
    if not (cfg.get("smtp_host") and cfg.get("outbound_email")):
        log["status"] = "queued_no_smtp"
        await raw_db.email_log.insert_one(log)
        return False
    try:
        await run_in_threadpool(_smtp_send, cfg, to, subject, body, cfg.get("outbound_from_name") or brand.get("company_name", ""))
        log["status"] = "sent"
        await raw_db.email_log.insert_one(log)
        return True
    except Exception as e:  # noqa: BLE001 — l'email non deve mai far fallire l'operazione principale
        logger.warning(f"Email {kind} → {to} non inviata: {e}")
        log.update({"status": "failed", "error": str(e)[:300]})
        await raw_db.email_log.insert_one(log)
        return False


async def notify_workshop(brand: dict, subject: str, body: str, kind: str) -> bool:
    """Avviso al serramentista (inbound): referral, garanzie/ticket assistenza."""
    cfg = {**EMAIL_DEFAULT, **(brand.get("email_settings") or {})}
    if not cfg.get("inbound_enabled", True):
        return False
    to = cfg.get("inbound_email") or brand.get("email") or ""
    return await send_tenant_email(brand, to, subject, body, kind)


async def notify_customer(brand: dict, to: str, subject: str, body: str, kind: str) -> bool:
    """Aggiornamento automatico post-vendita al cliente finale (outbound)."""
    cfg = {**EMAIL_DEFAULT, **(brand.get("email_settings") or {})}
    if not cfg.get("outbound_enabled", True):
        return False
    return await send_tenant_email(brand, to, subject, body, kind)


@api.get("/brand/email")
async def get_email_settings(_=Depends(require_admin)):
    b = await get_brand_doc()
    return email_settings_public(b["email_settings"])


@api.put("/brand/email")
async def update_email_settings(payload: EmailSettingsIn, _=Depends(require_admin)):
    b = await get_brand_doc()
    cfg = dict(b["email_settings"])
    for k, v in payload.dict().items():
        if v is not None:
            cfg[k] = v
    await db.brand.update_one({"id": "brand"}, {"$set": {"email_settings": cfg, "updated_at": now_utc().isoformat()}})
    return email_settings_public(cfg)


@api.post("/brand/email/test")
async def test_email_settings(payload: EmailTestIn, u=Depends(require_admin)):
    b = await get_brand_doc()
    cfg = b["email_settings"]
    to = payload.to or cfg.get("inbound_email") or u["email"]
    if not (cfg.get("smtp_host") and cfg.get("outbound_email")):
        raise HTTPException(400, "Configura prima server SMTP e email mittente")
    try:
        await run_in_threadpool(_smtp_send, cfg, to, f"[{b['company_name']}] Email di prova", "Configurazione email riuscita. Questo è un messaggio di prova inviato dall'app.",
                                cfg.get("outbound_from_name") or b["company_name"])
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Invio non riuscito: {str(e)[:200]}")
    return {"ok": True, "to": to}


@api.get("/brand/email/log")
async def email_log(_=Depends(require_admin)):
    cur = raw_db.email_log.find({"tenant_id": current_tenant.get()}, {"_id": 0, "body": 0}).sort("created_at", -1)
    return await cur.to_list(50)


def _init_storage() -> str:
    global _storage_key
    if _storage_key:
        return _storage_key
    r = _requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_LLM_KEY}, timeout=30)
    r.raise_for_status()
    _storage_key = r.json()["storage_key"]
    return _storage_key


def _put_object(path: str, data: bytes, content_type: str) -> dict:
    key = _init_storage()
    r = _requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key, "Content-Type": content_type}, data=data, timeout=120)
    r.raise_for_status()
    return r.json()


def _get_object(path: str) -> tuple:
    global _storage_key
    key = _init_storage()
    r = _requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    if r.status_code == 503:
        _storage_key = None
        key = _init_storage()
        r = _requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    r.raise_for_status()
    return r.content, r.headers.get("Content-Type", "application/octet-stream")


async def brand_response(t: Optional[dict] = None) -> dict:
    b = await get_brand_doc()
    social = {**SOCIAL_DEFAULT, **(b.get("social") or {})}
    b["social"] = {"enabled": social["enabled"], "instagram_handle": social["instagram_handle"], "facebook_handle": social["facebook_handle"]}
    b.pop("email_settings", None)  # credenziali SMTP: solo via /brand/email (admin)
    if t:
        b["tenant"] = {"slug": t["slug"], "name": t["name"], "status": tenant_effective_status(t)}
    return b


@api.get("/brand")
async def get_brand(t: Optional[dict] = Depends(resolve_tenant_slug)):
    if not t and current_tenant.get() is None:
        raise HTTPException(404, "Azienda non selezionata")
    return await brand_response(t)


@api.put("/brand")
async def update_brand(payload: BrandIn, _=Depends(require_admin)):
    await get_brand_doc()
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if "product_types" in update:
        seen = set()
        cleaned = []
        for t in update["product_types"]:
            key = "".join(ch for ch in t["key"].lower().strip().replace(" ", "_") if ch.isalnum() or ch == "_")
            if not key or key in seen or not t["label"].strip():
                continue
            seen.add(key)
            t["key"] = key
            t["title"] = t.get("title") or t["label"]
            cleaned.append(t)
        if not cleaned:
            raise HTTPException(400, "Serve almeno un tipo di prodotto")
        update["product_types"] = cleaned
    if "order_phases" in update:
        phases = update["order_phases"]
        if not phases:
            raise HTTPException(400, "Serve almeno un messaggio automatico")
        if len({p["key"] for p in phases}) != len(phases):
            raise HTTPException(400, "Ogni messaggio deve avere una chiave univoca")
        if min(p["day"] for p in phases) != 0:
            raise HTTPException(400, "Il primo messaggio (benvenuto) deve essere al giorno 0")
        update["order_phases"] = [{k: v for k, v in p.items() if v is not None} for p in sorted(phases, key=lambda p: p["day"])]
    update["updated_at"] = now_utc().isoformat()
    await db.brand.update_one({"id": "brand"}, {"$set": update})
    return await brand_response()


@api.post("/brand/upload")
async def upload_brand_image(payload: BrandUploadIn, _=Depends(require_admin)):
    b64 = payload.image_base64
    if b64.startswith("data:"):
        b64 = b64.split(",", 1)[1]
    data = base64.b64decode(b64)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Immagine troppo grande (max 5 MB)")
    ext = "png" if "png" in payload.mime_type else "jpg"
    fname = f"{uuid.uuid4().hex}.{ext}"
    path = f"{STORAGE_APP}/brand/{fname}"
    try:
        await run_in_threadpool(_put_object, path, data, payload.mime_type)
    except _requests.HTTPError as e:
        code = e.response.status_code if e.response is not None else 502
        if code == 402:
            raise HTTPException(402, "Credito storage esaurito: ricarica per caricare immagini")
        logger.exception("brand upload failed")
        raise HTTPException(502, "Caricamento immagine non riuscito")
    await db.brand_assets.insert_one({"id": fname, "path": path, "content_type": payload.mime_type, "kind": payload.kind, "created_at": now_utc().isoformat()})
    url = f"/api/brand/files/{fname}"
    await get_brand_doc()
    if payload.kind == "promo":
        return {"url": url}
    if payload.kind == "gallery":
        await db.brand.update_one({"id": "brand"}, {"$push": {"gallery": url}, "$set": {"updated_at": now_utc().isoformat()}})
    else:
        field = "logo_url" if payload.kind == "logo" else "hero_image_url"
        await db.brand.update_one({"id": "brand"}, {"$set": {field: url, "updated_at": now_utc().isoformat()}})
    return await brand_response()


@api.get("/brand/files/{fname}")
async def brand_file(fname: str):
    asset = await db.brand_assets.find_one({"id": fname}, {"_id": 0})
    if not asset:
        raise HTTPException(404, "File non trovato")
    try:
        content, ctype = await run_in_threadpool(_get_object, asset["path"])
    except Exception:
        logger.exception("brand file read failed")
        raise HTTPException(502, "Immagine non disponibile")
    return Response(content=content, media_type=asset.get("content_type") or ctype, headers={"Cache-Control": "public, max-age=86400"})


# ------------------- Social feed (Meta Graph API) -------------------
import httpx

META_API_VERSION = os.environ.get("META_API_VERSION", "v25.0")
GRAPH = f"https://graph.facebook.com/{META_API_VERSION}"
SOCIAL_SECRET_FIELDS = ("meta_user_token", "meta_page_token")
SOCIAL_CACHE_MIN = 30
SOCIAL_DEFAULT = {
    "enabled": False, "instagram_handle": "", "facebook_handle": "",
    "meta_user_token": "", "meta_page_token": "", "meta_page_id": "", "meta_ig_user_id": "",
    "last_sync": None, "last_error": "",
}
SAMPLE_POSTS = [
    {"id": "s1", "source": "instagram", "image": "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg",
     "caption": "☀️ Promo estate: -15% sulle pergole bioclimatiche installate entro settembre. Scrivici in DM per un preventivo gratuito!", "permalink": ""},
    {"id": "s2", "source": "facebook", "image": "https://images.pexels.com/photos/5691503/pexels-photo-5691503.jpeg",
     "caption": "Nuova installazione a Monza: vetrata panoramica scorrevole con vetro basso-emissivo. Luce, comfort e silenzio. 🏠", "permalink": ""},
    {"id": "s3", "source": "instagram", "image": "https://images.pexels.com/photos/38217526/pexels-photo-38217526.jpeg",
     "caption": "Porta un amico 🎁 Per ogni referenza convertita ricevi 50 punti da usare sul rinnovo della manutenzione.", "permalink": ""},
    {"id": "s4", "source": "facebook", "image": "https://images.pexels.com/photos/1571460/pexels-photo-1571460.jpeg",
     "caption": "Finestre in PVC Serie Premium 76: isolamento termico certificato e 10 anni di garanzia. Pagamento in 24 rate senza interessi.", "permalink": ""},
    {"id": "s5", "source": "instagram", "image": "https://images.pexels.com/photos/2724749/pexels-photo-2724749.jpeg",
     "caption": "Manutenzione autunnale ✅ Controllo guarnizioni e lubrificazione cerniere: prenota dall'app la tua visita.", "permalink": ""},
]


def social_public(cfg: dict) -> dict:
    out = {k: v for k, v in cfg.items() if k not in SOCIAL_SECRET_FIELDS}
    out["connected"] = bool(cfg.get("meta_user_token") or cfg.get("meta_page_token"))
    out["has_user_token"] = bool(cfg.get("meta_user_token"))
    out["has_page_token"] = bool(cfg.get("meta_page_token"))
    return out


async def get_social_cfg() -> dict:
    b = await get_brand_doc()
    return {**SOCIAL_DEFAULT, **(b.get("social") or {})}


async def meta_get(client: httpx.AsyncClient, path: str, token: str, params: dict) -> dict:
    r = await client.get(f"{GRAPH}/{path}", params={**params, "access_token": token})
    data = r.json()
    if r.is_error or "error" in data:
        raise RuntimeError(data.get("error", {}).get("message", f"Meta HTTP {r.status_code}"))
    return data


async def fetch_social_posts(cfg: dict) -> List[dict]:
    posts: List[dict] = []
    errors: List[str] = []
    ig_token = cfg.get("meta_user_token") or cfg.get("meta_page_token")
    fb_token = cfg.get("meta_page_token") or cfg.get("meta_user_token")
    async with httpx.AsyncClient(timeout=20) as client:
        if cfg.get("meta_ig_user_id") and ig_token:
            try:
                ig = await meta_get(client, f"{cfg['meta_ig_user_id']}/media", ig_token, {
                    "fields": "id,media_type,media_url,thumbnail_url,caption,permalink,timestamp", "limit": "15"})
                for x in ig.get("data", []):
                    img = x.get("media_url") if x.get("media_type") in ("IMAGE", "CAROUSEL_ALBUM") else x.get("thumbnail_url")
                    if img:
                        posts.append({"id": x["id"], "source": "instagram", "image": img, "caption": x.get("caption", ""),
                                      "permalink": x.get("permalink", ""), "timestamp": x.get("timestamp")})
            except Exception as e:
                errors.append(f"Instagram: {e}")
        if cfg.get("meta_page_id") and fb_token:
            try:
                fb = await meta_get(client, f"{cfg['meta_page_id']}/posts", fb_token, {
                    "fields": "id,full_picture,message,permalink_url,created_time", "limit": "15"})
                for x in fb.get("data", []):
                    if x.get("full_picture"):
                        posts.append({"id": x["id"], "source": "facebook", "image": x["full_picture"], "caption": x.get("message", ""),
                                      "permalink": x.get("permalink_url", ""), "timestamp": x.get("created_time")})
            except Exception as e:
                errors.append(f"Facebook: {e}")
    posts.sort(key=lambda p: p.get("timestamp") or "", reverse=True)
    if errors and not posts:
        raise RuntimeError(" | ".join(errors))
    return posts[:10]


@api.get("/social/posts")
async def social_posts(_=Depends(get_current_user)):
    cfg = await get_social_cfg()
    if not cfg.get("enabled") or not (cfg.get("meta_user_token") or cfg.get("meta_page_token")):
        return {"items": [{**p, "timestamp": (now_utc() - timedelta(days=i * 3)).isoformat(), "is_sample": True} for i, p in enumerate(SAMPLE_POSTS)],
                "is_sample": True, "instagram_handle": cfg.get("instagram_handle", ""), "facebook_handle": cfg.get("facebook_handle", "")}
    cache = await db.social_cache.find_one({"id": "feed"}, {"_id": 0})
    if cache and datetime.fromisoformat(cache["fetched_at"]) > now_utc() - timedelta(minutes=SOCIAL_CACHE_MIN):
        items = cache["items"]
    else:
        try:
            items = await fetch_social_posts(cfg)
            await db.social_cache.update_one({"id": "feed"}, {"$set": {"id": "feed", "items": items, "fetched_at": now_utc().isoformat()}}, upsert=True)
            await db.brand.update_one({"id": "brand"}, {"$set": {"social.last_sync": now_utc().isoformat(), "social.last_error": ""}})
        except Exception as e:
            logger.warning(f"Social fetch failed: {e}")
            await db.brand.update_one({"id": "brand"}, {"$set": {"social.last_error": str(e)}})
            items = cache["items"] if cache else []
    return {"items": items, "is_sample": False, "instagram_handle": cfg.get("instagram_handle", ""), "facebook_handle": cfg.get("facebook_handle", "")}


@api.get("/social/config")
async def social_config(_=Depends(require_admin)):
    return social_public(await get_social_cfg())


@api.put("/social/config")
async def update_social_config(payload: SocialConfigIn, _=Depends(require_admin)):
    cfg = await get_social_cfg()
    update = {k: (v.strip() if isinstance(v, str) else v) for k, v in payload.dict().items() if v is not None}
    cfg.update(update)
    for h in ("instagram_handle", "facebook_handle"):
        cfg[h] = (cfg.get(h) or "").lstrip("@")
    await db.brand.update_one({"id": "brand"}, {"$set": {"social": cfg}})
    await db.social_cache.delete_many({})
    return social_public(cfg)


@api.post("/social/connect")
async def social_connect(payload: SocialConnectIn, _=Depends(require_admin)):
    """Dato un token utente Meta, ricava automaticamente Pagina, token pagina e account Instagram Business."""
    token = payload.user_token.strip()
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            acc = await meta_get(client, "me/accounts", token, {"fields": "id,name,access_token,instagram_business_account,username"})
    except Exception as e:
        raise HTTPException(400, f"Token non valido o permessi insufficienti: {e}")
    pages = acc.get("data", [])
    if not pages:
        raise HTTPException(400, "Nessuna Pagina Facebook associata a questo token (servono i permessi pages_show_list e pages_read_engagement)")
    page = pages[0]
    cfg = await get_social_cfg()
    cfg.update({
        "enabled": True,
        "meta_user_token": token,
        "meta_page_token": page.get("access_token", "") or token,
        "meta_page_id": page["id"],
        "meta_ig_user_id": (page.get("instagram_business_account") or {}).get("id", "") or cfg.get("meta_ig_user_id", ""),
        "facebook_handle": cfg.get("facebook_handle") or page.get("username") or page.get("name", ""),
        "last_error": "",
    })
    await db.brand.update_one({"id": "brand"}, {"$set": {"social": cfg}})
    await db.social_cache.delete_many({})
    try:
        items = await fetch_social_posts(cfg)
        await db.social_cache.update_one({"id": "feed"}, {"$set": {"id": "feed", "items": items, "fetched_at": now_utc().isoformat()}}, upsert=True)
        cfg["last_sync"] = now_utc().isoformat()
        await db.brand.update_one({"id": "brand"}, {"$set": {"social.last_sync": cfg["last_sync"]}})
    except Exception as e:
        cfg["last_error"] = str(e)
        await db.brand.update_one({"id": "brand"}, {"$set": {"social.last_error": str(e)}})
    out = social_public(cfg)
    out["page_name"] = page.get("name", "")
    out["pages_found"] = len(pages)
    return out


@api.post("/social/test")
async def social_test(_=Depends(require_admin)):
    cfg = await get_social_cfg()
    try:
        items = await fetch_social_posts(cfg)
    except Exception as e:
        raise HTTPException(400, str(e))
    await db.social_cache.update_one({"id": "feed"}, {"$set": {"id": "feed", "items": items, "fetched_at": now_utc().isoformat()}}, upsert=True)
    await db.brand.update_one({"id": "brand"}, {"$set": {"social.last_sync": now_utc().isoformat(), "social.last_error": ""}})
    return {"ok": True, "count": len(items)}


# ------------------- FAQ -------------------
FAQS = [
    {
        "id": "faq1",
        "category": "Manutenzione",
        "question": "Ogni quanto devo lubrificare i meccanismi delle finestre?",
        "answer": "Consigliamo di lubrificare cerniere e meccanismi ogni 6 mesi con olio siliconico specifico per serramenti. Evita oli lubrificanti generici che attirano polvere.",
    },
    {
        "id": "faq2",
        "category": "Manutenzione",
        "question": "Come pulisco correttamente le guarnizioni?",
        "answer": "Usa un panno morbido inumidito con acqua tiepida e sapone neutro. Poi applica un prodotto specifico per guarnizioni in gomma una volta l'anno per mantenerle elastiche.",
    },
    {
        "id": "faq3",
        "category": "Problemi comuni",
        "question": "La finestra fischia con il vento, cosa devo fare?",
        "answer": "Di solito indica una guarnizione consumata o un'anta mal regolata. Prova a pulire la guarnizione. Se il problema persiste, richiedi un intervento tecnico dall'app.",
    },
    {
        "id": "faq4",
        "category": "Problemi comuni",
        "question": "La maniglia gira ma la finestra non si apre.",
        "answer": "È possibile che il meccanismo di chiusura sia bloccato. Non forzare la maniglia: rischi di romperla. Apri una richiesta di assistenza indicando il problema.",
    },
    {
        "id": "faq5",
        "category": "Problemi comuni",
        "question": "Ho condensa tra i vetri, è normale?",
        "answer": "No, indica che il gas isolante del vetrocamera è compromesso. Il vetro va sostituito. Contatta subito il servizio tecnico.",
    },
    {
        "id": "faq6",
        "category": "Pergole",
        "question": "Posso lasciare le lame aperte durante un temporale?",
        "answer": "No. Le pergole bioclimatiche vanno chiuse durante piogge intense per proteggere il motore. In caso di temporale forte e neve, apri le lame per far scorrere l'acqua ed evitare accumuli.",
    },
    {
        "id": "faq7",
        "category": "Garanzia",
        "question": "Cosa copre il contratto di manutenzione estesa?",
        "answer": "Copre 2 visite di controllo l'anno, lubrificazione, regolazione cerniere, controllo guarnizioni e assistenza prioritaria in caso di guasto. Non copre danni da uso improprio o eventi atmosferici estremi.",
    },
    {
        "id": "faq8",
        "category": "Referenze",
        "question": "Come funziona il programma referenze?",
        "answer": "Condividi il tuo codice personale con amici e parenti. Quando registrano un contratto, ricevi 50 punti che puoi convertire in sconti sul rinnovo o su nuovi prodotti.",
    },
]


@api.get("/faqs")
async def list_faqs():
    return FAQS


# ------------------- Orders (timeline simulata 90 giorni) -------------------
# Fasi "di cortesia": il cliente vede un avanzamento rassicurante e generico,
# indipendente dallo stato reale di produzione/logistica.
ORDER_PHASES = [
    {"key": "confermato", "day": 0, "title": "Ordine confermato", "icon": "check-circle",
     "body": "Grazie per la fiducia! Il tuo ordine è stato registrato e preso in carico dal nostro ufficio tecnico. Da qui ti terremo aggiornato passo dopo passo, direttamente in app."},
    {"key": "progettazione", "day": 5, "title": "Progettazione tecnica", "icon": "edit-3",
     "body": "I nostri tecnici stanno finalizzando i disegni esecutivi dei tuoi serramenti, verificando misure e dettagli di posa."},
    {"key": "materiali", "day": 14, "title": "Approvvigionamento materiali", "icon": "layers",
     "body": "Profili, vetri e ferramenta selezionati per il tuo progetto sono in arrivo nel nostro stabilimento."},
    {"key": "produzione", "day": 25, "title": "Produzione in corso", "icon": "settings",
     "body": "I tuoi serramenti sono entrati in produzione. Ogni elemento viene realizzato su misura secondo il progetto approvato."},
    {"key": "assemblaggio", "day": 45, "title": "Vetratura e assemblaggio", "icon": "grid",
     "body": "Stiamo montando i vetri e completando l'assemblaggio di telai e ante. Il tuo ordine prende forma!"},
    {"key": "qualita", "day": 60, "title": "Controllo qualità", "icon": "award",
     "body": "Ogni pezzo viene ispezionato dai nostri tecnici: tenuta, chiusure e finiture devono superare il nostro controllo qualità."},
    {"key": "logistica", "day": 72, "title": "Preparazione alla consegna", "icon": "truck",
     "body": "I tuoi serramenti sono imballati con cura e pronti per la spedizione. Stiamo organizzando la logistica verso casa tua."},
    {"key": "programmazione", "day": 82, "title": "Installazione in programma", "icon": "calendar",
     "body": "Siamo alla fase finale! Il nostro team ti contatterà a breve per concordare giorno e ora dell'installazione."},
    {"key": "consegna", "day": 90, "title": "Consegna e installazione", "icon": "home",
     "body": "È il momento di installare i tuoi nuovi serramenti. Il nostro team sarà da te come concordato."},
]
COMPLETED_MSG = {
    "key": "completato", "title": "Installazione completata", "icon": "smile",
    "body": "I tuoi nuovi serramenti sono installati. Grazie per aver scelto Brianza Serramenti! Trovi le guide d'uso e manutenzione nella sezione I Miei Prodotti.",
}


def brand_phases(brand: dict) -> List[dict]:
    """Fasi ordine personalizzate dal brand (fallback alle fasi di default)."""
    custom = brand.get("order_phases") or []
    if not custom:
        return sorted([dict(p) for p in ORDER_PHASES], key=lambda p: p["day"])
    defaults = {p["key"]: p for p in ORDER_PHASES}
    phases = [{**defaults.get(p["key"], {}), **{k: v for k, v in p.items() if v not in (None, "")}} for p in custom]
    for p in phases:
        p.setdefault("icon", "circle")
    return sorted(phases, key=lambda p: p["day"])


def journey_duration(brand: dict) -> int:
    """Durata della sequenza automatica = giorno dell'ultimo messaggio programmato (minimo 1)."""
    return max(1, max((int(p["day"]) for p in brand_phases(brand)), default=1))


async def order_view(o: dict) -> dict:
    brand = await get_brand_doc()
    start = date.fromisoformat(o["purchase_date"])
    journey = bool(o.get("journey"))  # sequenza automatica avviata al Giorno 0 (attivazione app del cliente)
    dur = journey_duration(brand) if journey else o.get("duration_days", 90)
    elapsed = (now_utc().date() - start).days
    completed = o["status"] == "completato"
    phases = []
    current_idx = 0
    for i, p in enumerate(brand_phases(brand)):
        # Giorni entro il percorso base (≤ 90) scalano in proporzione alla durata reale; giorni oltre 90 sono assoluti,
        # così una fase impostata a 400 giorni arriva davvero al giorno 400 (nessun tetto).
        d = p["day"] if (journey or p["day"] > 90) else round(p["day"] * dur / 90)
        reached = completed or elapsed >= d
        if reached:
            current_idx = i
        phases.append({
            "key": p["key"], "title": p["title"], "icon": p["icon"], "body": p["body"],
            "repeat_every_days": int(p.get("repeat_every_days") or 0),
            "day": d, "date": (start + timedelta(days=d)).isoformat(), "reached": reached,
        })
    view = {k: v for k, v in o.items() if k not in ("_id", "internal_note")}
    view.update({
        "elapsed_days": max(0, elapsed),
        "progress": 1.0 if completed else min(1.0, max(0.0, elapsed / dur)),
        "current_phase": phases[current_idx],
        "phases": phases,
        "estimated_date": (start + timedelta(days=dur)).isoformat(),
    })
    return view


async def start_client_journey(user: dict) -> None:
    """Giorno 0: nel momento in cui il cliente attiva l'app tramite il suo serramentista parte la sequenza
    automatica anti-ansia (benvenuto subito, poi ogni messaggio programmato dall'azienda, poi il ricorrente)."""
    if await db.orders.find_one({"user_id": user["id"], "journey": True}, {"_id": 0, "id": 1}):
        return
    brand = await get_brand_doc()
    o = {"id": make_id(), "user_id": user["id"], "user_name": user.get("name", ""),
         "title": f"Il tuo percorso con {brand['company_name']}", "purchase_date": now_utc().date().isoformat(),
         "duration_days": journey_duration(brand), "status": "in_corso", "journey": True,
         "internal_note": "Sequenza automatica avviata all'attivazione dell'app (Giorno 0)", "created_at": now_utc().isoformat()}
    await db.orders.insert_one(dict(o))
    try:
        await sync_order_messages(o)
    except Exception:
        logger.exception("journey day-0 message failed")


async def sync_order_messages(o: dict) -> None:
    """Crea i messaggi automatici per tutte le fasi raggiunte ma non ancora notificate."""
    if o["status"] == "annullato":
        return
    view = await order_view(o)
    existing = {m["phase_key"] async for m in db.order_messages.find({"order_id": o["id"]}, {"_id": 0, "phase_key": 1})}
    brand = await get_brand_doc()
    sig = (brand.get("notification_signature") or "").strip()
    suffix = f"\n\n— {sig}" if sig else ""
    new_msgs = []
    today = now_utc().date()

    def msg(key: str, title: str, body: str, icon: str, when: date) -> dict:
        sent_at = min(datetime.combine(when, datetime.min.time()).replace(hour=9, tzinfo=timezone.utc), now_utc())
        return {"id": make_id(), "order_id": o["id"], "user_id": o["user_id"], "order_title": o["title"],
                "phase_key": key, "title": title, "body": body + suffix, "icon": icon, "read": False, "created_at": sent_at.isoformat()}

    in_progress = o["status"] == "in_corso"
    for p in view["phases"]:
        if p["reached"] and p["key"] not in existing:
            new_msgs.append(msg(p["key"], p["title"], p["body"], p["icon"], date.fromisoformat(p["date"])))
        # Ripetizione libera della fase (ogni N giorni) finché l'ordine è in corso
        rep_days = int(p.get("repeat_every_days") or 0)
        if rep_days > 0 and in_progress and p["reached"]:
            first = date.fromisoformat(p["date"])
            k = 1
            while first + timedelta(days=rep_days * k) <= today:
                key = f"{p['key']}#{k}"
                if key not in existing:
                    new_msgs.append(msg(key, p["title"], p["body"], p["icon"], first + timedelta(days=rep_days * k)))
                k += 1
    # Messaggio ricorrente post-consegna (indefinito, ogni N giorni) configurato dall'azienda
    rm = brand.get("recurring_message") or {}
    if rm.get("enabled") and int(rm.get("every_days") or 0) > 0 and o["status"] != "annullato":
        every = int(rm["every_days"])
        anchor = date.fromisoformat(o["completed_at"][:10]) if o.get("completed_at") else date.fromisoformat(view["estimated_date"])
        k = 1
        while anchor + timedelta(days=every * k) <= today:
            key = f"followup#{k}"
            if key not in existing:
                new_msgs.append(msg(key, rm.get("title") or "Novità da noi", rm.get("body") or "", "message-circle", anchor + timedelta(days=every * k)))
            k += 1
    if o["status"] == "completato" and COMPLETED_MSG["key"] not in existing:
        new_msgs.append({
            "id": make_id(), "order_id": o["id"], "user_id": o["user_id"], "order_title": o["title"],
            "phase_key": COMPLETED_MSG["key"], "title": COMPLETED_MSG["title"],
            "body": COMPLETED_MSG["body"].replace("Brianza Serramenti", brand["company_name"]) + suffix,
            "icon": COMPLETED_MSG["icon"], "read": False, "created_at": now_utc().isoformat(),
        })
    if new_msgs:
        await db.order_messages.insert_many(new_msgs)
        # Push solo per i messaggi "freschi" (fase raggiunta oggi), non per il backfill storico
        fresh = [m for m in new_msgs if m["created_at"] >= (now_utc() - timedelta(hours=24)).isoformat()]
        if fresh:
            client = await raw_db.users.find_one({"id": o["user_id"]}, {"_id": 0, "email": 1, "name": 1})
        for m in fresh:
            await send_push([o["user_id"]], {"title": m["title"], "message": m["body"].split("\n\n—")[0], "action_url": f"/order/{o['id']}"},
                            idempotency_key=f"{o['id']}-{m['phase_key']}")
            if client and client.get("email"):
                await notify_customer(brand, client["email"], f"[{brand['company_name']}] {m['title']} — {o['title']}",
                                      f"Gentile {client.get('name', '')},\n\n{m['body']}", "order_update")


def add_months(d: date, months: int) -> date:
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    last = [31, 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date(y, m, min(d.day, last))


def next_maintenance(installed_at: str, interval_months: int) -> Optional[date]:
    """Prossima scadenza di manutenzione (>= oggi - 30gg) a partire dalla data di installazione."""
    if not installed_at or not interval_months:
        return None
    try:
        start = date.fromisoformat(installed_at[:10])
    except ValueError:
        return None
    today = now_utc().date()
    due = add_months(start, interval_months)
    while due < today - timedelta(days=30):
        due = add_months(due, interval_months)
    return due


MAINT_ADVANCE_DAYS = 7


async def sync_maintenance_reminders(user_id: Optional[str] = None) -> None:
    """Crea (e invia push) il promemoria manutenzione quando mancano <= 7 giorni alla scadenza."""
    brand = await get_brand_doc()
    intervals = {t["key"]: int(t.get("maintenance_interval_months", 6) or 0) for t in brand["product_types"]}
    labels = {t["key"]: t["label"] for t in brand["product_types"]}
    sig = (brand.get("notification_signature") or "").strip()
    suffix = f"\n\n— {sig}" if sig else ""
    q = {"installed_at": {"$nin": ["", None]}}
    if user_id:
        q["user_id"] = user_id
    today = now_utc().date()
    async for p in db.products.find(q, {"_id": 0}):
        due = next_maintenance(p.get("installed_at", ""), intervals.get(p["product_type"], 0))
        if not due or due - timedelta(days=MAINT_ADVANCE_DAYS) > today:
            continue
        key = f"maint-{p['id']}-{due.isoformat()}"
        if await db.order_messages.find_one({"phase_key": key}, {"_id": 0, "id": 1}):
            continue
        where = f" ({p['location']})" if p.get("location") else ""
        title = f"Manutenzione consigliata: {p['name']}"
        body = (f"È il momento della manutenzione periodica di {labels.get(p['product_type'], p['product_type'])} {p['name']}{where}, "
                f"prevista per il {due.strftime('%d/%m/%Y')}. Trovi i consigli nella guida d'uso e manutenzione oppure richiedi un intervento dall'app.")
        await db.order_messages.insert_one({
            "id": make_id(), "order_id": None, "kind": "maintenance", "product_id": p["id"], "product_type": p["product_type"],
            "user_id": p["user_id"], "order_title": p["name"], "phase_key": key, "title": title, "body": body + suffix,
            "icon": "tool", "read": False, "created_at": now_utc().isoformat(), "due_date": due.isoformat(),
        })
        await send_push([p["user_id"]], {"title": title, "message": body, "action_url": f"/care-guides?type={p['product_type']}"}, idempotency_key=key)


async def sync_all_orders() -> None:
    tenants = await db.tenants.find({}, {"_id": 0, "id": 1}).to_list(1000)
    for t in tenants:
        current_tenant.set(t["id"])
        async for o in db.orders.find({"status": {"$ne": "annullato"}}, {"_id": 0}):
            await sync_order_messages(o)
        await sync_maintenance_reminders()
    current_tenant.set(None)


async def order_message_loop() -> None:
    while True:
        try:
            await sync_all_orders()
        except Exception:
            logger.exception("order message loop failed")
        await asyncio.sleep(6 * 3600)


@api.get("/orders")
async def list_orders(u=Depends(get_current_user)):
    q = {} if u["role"] == "admin" else {"user_id": u["id"]}
    items = await db.orders.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    if u["role"] != "admin":
        for o in items:
            await sync_order_messages(o)
    views = [await order_view(o) for o in items]
    if u["role"] == "admin":
        for v, o in zip(views, items):
            v["internal_note"] = o.get("internal_note", "")
    return views


@api.get("/orders/{order_id}")
async def get_order(order_id: str, u=Depends(get_current_user)):
    o = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not o:
        raise HTTPException(404, "Ordine non trovato")
    if u["role"] != "admin" and o["user_id"] != u["id"]:
        raise HTTPException(403, "Non autorizzato")
    await sync_order_messages(o)
    view = await order_view(o)
    view["messages"] = await db.order_messages.find({"order_id": order_id}, {"_id": 0}).sort("created_at", -1).to_list(50)
    if u["role"] == "admin":
        view["internal_note"] = o.get("internal_note", "")
    return view


@api.post("/orders")
async def create_order(payload: OrderIn, _=Depends(require_admin)):
    cu = await db.users.find_one({"id": payload.user_id, "role": "client"}, {"_id": 0})
    if not cu:
        raise HTTPException(404, "Cliente non trovato")
    pd = payload.purchase_date or now_utc().date().isoformat()
    try:
        date.fromisoformat(pd)
    except ValueError:
        raise HTTPException(400, "Data acquisto non valida (formato AAAA-MM-GG)")
    doc = {
        "id": make_id(),
        "user_id": cu["id"],
        "user_name": cu.get("name", ""),
        "user_email": cu["email"],
        "title": payload.title,
        "purchase_date": pd,
        "duration_days": payload.duration_days,
        "status": "in_corso",
        "internal_note": payload.internal_note or "",
        "created_at": now_utc().isoformat(),
    }
    await db.orders.insert_one(doc)
    await sync_order_messages(doc)
    view = await order_view(doc)
    view["internal_note"] = doc["internal_note"]
    return view


@api.put("/orders/{order_id}")
async def update_order(order_id: str, payload: OrderUpdate, _=Depends(require_admin)):
    o = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not o:
        raise HTTPException(404, "Ordine non trovato")
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if "purchase_date" in update:
        try:
            date.fromisoformat(update["purchase_date"])
        except ValueError:
            raise HTTPException(400, "Data acquisto non valida (formato AAAA-MM-GG)")
    if update.get("status") == "completato" and o.get("status") != "completato":
        update["completed_at"] = now_utc().isoformat()  # ancora per i messaggi ricorrenti post-consegna
    if update:
        await db.orders.update_one({"id": order_id}, {"$set": update})
        o.update(update)
        await sync_order_messages(o)
        if update.get("status") == "completato" and o.get("invoice_id"):
            # I prodotti della fattura risultano installati oggi -> parte il calendario manutenzione
            await db.products.update_many(
                {"invoice_id": o["invoice_id"], "installed_at": {"$in": ["", None]}},
                {"$set": {"installed_at": now_utc().date().isoformat()}},
            )
    view = await order_view(o)
    view["internal_note"] = o.get("internal_note", "")
    return view


@api.get("/notifications")
async def list_notifications(u=Depends(get_current_user)):
    async for o in db.orders.find({"user_id": u["id"], "status": {"$ne": "annullato"}}, {"_id": 0}):
        await sync_order_messages(o)
    await sync_maintenance_reminders(u["id"])
    items = await db.order_messages.find({"user_id": u["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return {"items": items, "unread_count": sum(1 for m in items if not m.get("read"))}


@api.put("/notifications/read")
async def mark_notifications_read(u=Depends(get_current_user)):
    await db.order_messages.update_many({"user_id": u["id"], "read": False}, {"$set": {"read": True}})
    return {"ok": True}


# ------------------- Admin dashboard -------------------
@api.get("/admin/stats")
async def admin_stats(_=Depends(require_admin)):
    return {
        "total_users": await db.users.count_documents({"role": "client"}),
        "total_requests": await db.service_requests.count_documents({}),
        "open_requests": await db.service_requests.count_documents({"status": {"$in": ["nuova", "in_lavorazione", "programmata"]}}),
        "total_referrals": await db.referrals.count_documents({}),
        "pending_referrals": await db.referrals.count_documents({"status": "in_attesa"}),
        "active_promotions": await db.promotions.count_documents({"active": True}),
        "active_orders": await db.orders.count_documents({"status": "in_corso"}),
    }


@api.get("/admin/users")
async def admin_list_users(_=Depends(require_admin)):
    cur = db.users.find({"role": "client"}, {"_id": 0, "password_hash": 0}).sort("created_at", -1)
    return await cur.to_list(500)


# ------------------- Seed -------------------
async def seed_data():
    # Admin
    admin = await db.users.find_one({"email": ADMIN_EMAIL})
    if not admin:
        admin_id = make_id()
        await db.users.insert_one({
            "id": admin_id,
            "email": ADMIN_EMAIL,
            "password_hash": pwd.hash(ADMIN_PASSWORD),
            "name": "Amministratore Brianza",
            "phone": "+39 000 000 0000",
            "role": "admin",
            "referral_code": "ADMIN",
            "referred_by": None,
            "reward_points": 0,
            "contract_status": "active",
            "contract_expires": None,
            "created_at": now_utc().isoformat(),
        })
        logger.info("Admin seeded")

    # Demo client
    demo = await db.users.find_one({"email": "cliente@brianzaserramenti.it"})
    demo_id = demo["id"] if demo else make_id()
    if not demo:
        await db.users.insert_one({
            "id": demo_id,
            "email": "cliente@brianzaserramenti.it",
            "password_hash": pwd.hash("Cliente2026!"),
            "name": "Marco Rossi",
            "phone": "+39 333 123 4567",
            "role": "client",
            "referral_code": "BRZDEMO",
            "referred_by": None,
            "reward_points": 150,
            "contract_status": "active",
            "contract_expires": (now_utc() + timedelta(days=280)).isoformat(),
            "created_at": now_utc().isoformat(),
        })
        logger.info("Demo client seeded")

    # Demo products
    if await db.products.count_documents({"user_id": demo_id}) == 0:
        await db.products.insert_many([
            {
                "id": make_id(),
                "user_id": demo_id,
                "product_type": "finestra",
                "name": "Finestra PVC oscurante",
                "model": "Serie Premium 76",
                "location": "Salotto",
                "installed_at": "2024-04-12",
                "warranty_expires": "2034-04-12",
                "created_at": now_utc().isoformat(),
            },
            {
                "id": make_id(),
                "user_id": demo_id,
                "product_type": "portafinestra",
                "name": "Portafinestra scorrevole",
                "model": "Slide Alu 90",
                "location": "Cucina",
                "installed_at": "2024-04-12",
                "warranty_expires": "2034-04-12",
                "created_at": now_utc().isoformat(),
            },
            {
                "id": make_id(),
                "user_id": demo_id,
                "product_type": "pergola",
                "name": "Pergola bioclimatica",
                "model": "SkyView 4x3",
                "location": "Terrazzo",
                "installed_at": "2024-05-20",
                "warranty_expires": "2034-05-20",
                "created_at": now_utc().isoformat(),
            },
        ])

    # Demo order (acquisto 40 giorni fa -> fase "Produzione in corso")
    if await db.orders.count_documents({"user_id": demo_id}) == 0:
        demo_order = {
            "id": make_id(),
            "user_id": demo_id,
            "user_name": "Marco Rossi",
            "user_email": "cliente@brianzaserramenti.it",
            "title": "4 finestre PVC + 1 portafinestra scorrevole",
            "purchase_date": (now_utc().date() - timedelta(days=40)).isoformat(),
            "duration_days": 90,
            "status": "in_corso",
            "internal_note": "Vetri in ritardo dal fornitore — non comunicare al cliente.",
            "created_at": now_utc().isoformat(),
        }
        await db.orders.insert_one(demo_order)
        await sync_order_messages(demo_order)

    # Promotions
    if await db.promotions.count_documents({}) == 0:
        await db.promotions.insert_many([
            {
                "id": make_id(),
                "title": "Estate in Terrazzo",
                "subtitle": "Sconto esclusivo clienti manutenzione",
                "body": "Il 15% di sconto sulla nuova pergola bioclimatica installata entro settembre. Include prima manutenzione gratuita.",
                "image_url": "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg",
                "discount_label": "-15%",
                "active": True,
                "created_at": now_utc().isoformat(),
            },
            {
                "id": make_id(),
                "title": "Vetrate Panoramiche",
                "subtitle": "Progettazione su misura",
                "body": "Preventivo gratuito e sopralluogo a domicilio in tutta la Lombardia. Pagamento in 24 rate senza interessi per contratti attivi.",
                "image_url": "https://images.pexels.com/photos/5691503/pexels-photo-5691503.jpeg",
                "discount_label": "24 rate",
                "active": True,
                "created_at": now_utc().isoformat(),
            },
            {
                "id": make_id(),
                "title": "Porta un Amico",
                "subtitle": "50 punti per ogni referenza convertita",
                "body": "Ogni amico che sottoscrive un contratto ti fa guadagnare 50 punti convertibili in sconti sul rinnovo della manutenzione.",
                "image_url": "https://images.pexels.com/photos/38217526/pexels-photo-38217526.jpeg",
                "discount_label": "+50 pt",
                "active": True,
                "created_at": now_utc().isoformat(),
            },
        ])


SCOPED_MIGRATION = ("users", "brand", "service_requests", "referrals", "promotions", "products", "invoices",
                    "orders", "order_messages", "social_cache", "faqs")
SUPERADMIN_EMAIL = os.environ.get("SUPERADMIN_EMAIL", "superadmin@serramenti.app")
SUPERADMIN_PASSWORD = os.environ.get("SUPERADMIN_PASSWORD", "SuperAdmin2026!")


async def ensure_default_tenant() -> dict:
    """Tenant di default (Brianza) + migrazione dei dati storici + super admin."""
    t = await db.tenants.find_one({"slug": DEFAULT_TENANT_SLUG}, {"_id": 0})
    if not t:
        t = {
            "id": make_id(), "slug": DEFAULT_TENANT_SLUG, "name": "Brianza Serramenti",
            "manual_block": False, "billing_exempt": True, "billing_status": None,
            "stripe_customer_id": None, "stripe_subscription_id": None,
            "amount_cents": None, "period_days": None,
            "trial_end": None, "current_period_end": None, "owner_email": ADMIN_EMAIL,
            "created_at": now_utc().isoformat(),
        }
        await db.tenants.insert_one(dict(t))
    for name in SCOPED_MIGRATION:
        await raw_db[name].update_many({"tenant_id": {"$exists": False}, "role": {"$ne": "superadmin"}}, {"$set": {"tenant_id": t["id"]}})
    if not await raw_db.users.find_one({"role": "superadmin"}):
        await raw_db.users.insert_one({
            "id": make_id(), "email": SUPERADMIN_EMAIL, "password_hash": pwd.hash(SUPERADMIN_PASSWORD),
            "name": "Amministratore Generale", "phone": "", "role": "superadmin", "tenant_id": None,
            "referral_code": "SUPER", "reward_points": 0, "contract_status": "active", "contract_expires": None,
            "created_at": now_utc().isoformat(),
        })
    return t


@app.on_event("startup")
async def on_start():
    try:
        await raw_db.users.drop_index("email_1")  # email univoca per tenant, non globale
    except Exception:
        pass
    await db.users.create_index([("tenant_id", 1), ("email", 1)], unique=True)
    await db.users.create_index("referral_code")
    await db.orders.create_index("user_id")
    await db.order_messages.create_index([("user_id", 1), ("created_at", -1)])
    await db.order_messages.create_index([("order_id", 1), ("phase_key", 1)], unique=True)
    await db.tenants.create_index("slug", unique=True)
    await db.stripe_events.create_index("event_id", unique=True)
    default_tenant = await ensure_default_tenant()
    current_tenant.set(default_tenant["id"])
    await get_brand_doc()
    await seed_data()
    current_tenant.set(None)
    try:
        await run_in_threadpool(_init_storage)
    except Exception as e:
        logger.warning(f"Object storage init failed: {e}")
    asyncio.create_task(order_message_loop())
    logger.info("Brianza API ready")


@app.on_event("shutdown")
async def on_stop():
    client.close()


@api.get("/")
async def root():
    return {"app": "Brianza Serramenti API", "status": "ok"}


app.include_router(api)
