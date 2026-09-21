"""Brianza Serramenti backend regression tests."""
import io
import os
import uuid
import base64
import pytest
import requests
from PIL import Image, ImageDraw

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") if os.environ.get("EXPO_PUBLIC_BACKEND_URL") else "https://window-care-app.preview.emergentagent.com"
API = f"{BASE_URL}/api"

CLIENT_EMAIL = "cliente@brianzaserramenti.it"
CLIENT_PW = "Cliente2026!"
ADMIN_EMAIL = "admin@brianzaserramenti.it"
ADMIN_PW = "BrianzaAdmin2026!"


def _login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, f"login failed {r.status_code} {r.text}"
    return r.json()


@pytest.fixture(scope="session")
def client_tok():
    return _login(CLIENT_EMAIL, CLIENT_PW)["access_token"]


@pytest.fixture(scope="session")
def admin_tok():
    return _login(ADMIN_EMAIL, ADMIN_PW)["access_token"]


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


# ---------- Health ----------
def test_root():
    r = requests.get(f"{API}/", timeout=15)
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


# ---------- Auth ----------
def test_login_client_ok():
    d = _login(CLIENT_EMAIL, CLIENT_PW)
    assert "access_token" in d and d["user"]["role"] == "client"


def test_login_admin_ok():
    d = _login(ADMIN_EMAIL, ADMIN_PW)
    assert d["user"]["role"] == "admin"


def test_login_wrong_password():
    r = requests.post(f"{API}/auth/login", json={"email": CLIENT_EMAIL, "password": "WrongPass1"}, timeout=15)
    assert r.status_code == 401


def test_register_and_duplicate():
    email = f"test_{uuid.uuid4().hex[:8]}@example.com"
    payload = {"email": email, "password": "Password1!", "name": "TEST User", "phone": "+391234567"}
    r = requests.post(f"{API}/auth/register", json=payload, timeout=20)
    assert r.status_code == 200, r.text
    assert "access_token" in r.json()
    # duplicate
    r2 = requests.post(f"{API}/auth/register", json=payload, timeout=20)
    assert r2.status_code == 409


def test_me_with_token(client_tok):
    r = requests.get(f"{API}/auth/me", headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["email"] == CLIENT_EMAIL


def test_me_without_token():
    r = requests.get(f"{API}/auth/me", timeout=15)
    assert r.status_code == 401


# ---------- Service Requests ----------
def test_service_request_create_and_list(client_tok):
    payload = {"product_type": "finestra", "description": "TEST richiesta", "urgency": "media"}
    r = requests.post(f"{API}/services/requests", json=payload, headers=h(client_tok), timeout=20)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "nuova"
    r2 = requests.get(f"{API}/services/requests", headers=h(client_tok), timeout=15)
    assert r2.status_code == 200
    assert any(x["description"] == "TEST richiesta" for x in r2.json())


def test_service_list_admin_sees_all(admin_tok, client_tok):
    r = requests.get(f"{API}/services/requests", headers=h(admin_tok), timeout=15)
    assert r.status_code == 200


# ---------- Referrals ----------
def test_referral_create_list_update(client_tok, admin_tok):
    r = requests.post(f"{API}/referrals",
                      json={"friend_name": "TEST Amico", "friend_phone": "+391112223333"},
                      headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    ref_id = r.json()["id"]
    r2 = requests.get(f"{API}/referrals", headers=h(client_tok), timeout=15)
    assert r2.status_code == 200 and any(x["id"] == ref_id for x in r2.json())
    r3 = requests.put(f"{API}/referrals/{ref_id}/status",
                     json={"status": "convertito", "reward_points": 50},
                     headers=h(admin_tok), timeout=15)
    assert r3.status_code == 200


def test_referral_status_forbidden_for_client(client_tok):
    r = requests.put(f"{API}/referrals/xxx/status",
                     json={"status": "convertito"}, headers=h(client_tok), timeout=15)
    assert r.status_code == 403


# ---------- Promotions / Products / Care / FAQ ----------
def test_promotions_client(client_tok):
    r = requests.get(f"{API}/promotions", headers=h(client_tok), timeout=15)
    assert r.status_code == 200 and len(r.json()) >= 1


def test_products_client(client_tok):
    r = requests.get(f"{API}/products", headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    assert len(r.json()) == 3


def test_care_guides(client_tok):
    r = requests.get(f"{API}/care-guides", headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    assert "finestra" in r.json()


def test_faqs_public():
    r = requests.get(f"{API}/faqs", timeout=15)
    assert r.status_code == 200 and len(r.json()) >= 5


# ---------- Admin gating ----------
def test_admin_stats_admin(admin_tok):
    r = requests.get(f"{API}/admin/stats", headers=h(admin_tok), timeout=15)
    assert r.status_code == 200
    assert "total_users" in r.json()


def test_admin_stats_forbidden(client_tok):
    r = requests.get(f"{API}/admin/stats", headers=h(client_tok), timeout=15)
    assert r.status_code == 403


# ---------- AI Diagnose ----------
def _make_real_jpeg_b64():
    img = Image.new("RGB", (400, 300), (220, 220, 220))
    d = ImageDraw.Draw(img)
    # simulated broken window frame
    d.rectangle([40, 40, 360, 260], outline=(50, 50, 50), width=6)
    d.rectangle([50, 50, 200, 250], outline=(80, 80, 80), width=3)
    d.rectangle([200, 50, 350, 250], outline=(80, 80, 80), width=3)
    d.line([50, 150, 350, 150], fill=(80, 80, 80), width=3)
    # crack
    d.line([100, 60, 180, 240], fill=(0, 0, 0), width=2)
    d.line([180, 240, 220, 100], fill=(0, 0, 0), width=2)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode()


def test_ai_diagnose(client_tok):
    b64 = _make_real_jpeg_b64()
    r = requests.post(f"{API}/ai/diagnose",
                      json={"photo_base64": b64, "product_type": "finestra"},
                      headers=h(client_tok), timeout=90)
    assert r.status_code == 200, f"AI diagnose failed: {r.status_code} {r.text}"
    text = r.json().get("diagnosis", "")
    assert "PROBLEMA" in text.upper() or "URGENZA" in text.upper(), f"unexpected: {text}"
