import os
import jwt
import uuid
import base64
import logging
import hashlib
import secrets
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional, Literal

from fastapi import FastAPI, APIRouter, Depends, HTTPException, status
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
db = client[DB_NAME]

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
        "referral_code": u.get("referral_code", ""),
        "reward_points": u.get("reward_points", 0),
        "contract_status": u.get("contract_status", "active"),
        "contract_expires": u.get("contract_expires"),
    }


async def get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)) -> dict:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
        if payload.get("type") != "access":
            raise ValueError("wrong type")
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    u = await db.users.find_one({"id": payload["sub"]}, {"_id": 0})
    if not u:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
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


# ------------------- Auth Routes -------------------
@api.post("/auth/register")
async def register(payload: RegisterIn):
    email = payload.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "Email già registrata")
    user_id = make_id()
    ref_code = f"BRZ{user_id[:6].upper()}"
    user = {
        "id": user_id,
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
    return token_pair(user)


@api.post("/auth/login")
async def login(payload: Credentials):
    email = payload.email.lower().strip()
    u = await db.users.find_one({"email": email})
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
    u = await db.users.find_one({"id": p["sub"]}, {"_id": 0})
    if not u:
        raise HTTPException(401, "Utente non trovato")
    return token_pair(u)


@api.get("/auth/me")
async def me(u=Depends(get_current_user)):
    return public_user(u)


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

    system = (
        "Sei un tecnico esperto di serramenti (finestre, portefinestre, pergole, vetrate) "
        "di Brianza Serramenti in Lombardia. Analizza la foto del cliente e fornisci una "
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
    return await cur.to_list(500)


@api.post("/products")
async def create_product(payload: ProductIn, _=Depends(require_admin)):
    doc = payload.dict()
    doc["id"] = make_id()
    doc["created_at"] = now_utc().isoformat()
    await db.products.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}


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
    return CARE_GUIDES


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


@app.on_event("startup")
async def on_start():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("referral_code")
    await seed_data()
    logger.info("Brianza API ready")


@app.on_event("shutdown")
async def on_stop():
    client.close()


@api.get("/")
async def root():
    return {"app": "Brianza Serramenti API", "status": "ok"}


app.include_router(api)
