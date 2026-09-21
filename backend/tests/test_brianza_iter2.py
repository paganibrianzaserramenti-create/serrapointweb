"""Brianza Serramenti iteration 2 tests: orders/notifications/invoices/brand/social."""
import io
import os
import uuid
import base64
import time
import pytest
import requests
from PIL import Image, ImageDraw
import pymupdf as fitz

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://window-care-app.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

CLIENT_EMAIL = "cliente@brianzaserramenti.it"
CLIENT_PW = "Cliente2026!"
ADMIN_EMAIL = "admin@brianzaserramenti.it"
ADMIN_PW = "BrianzaAdmin2026!"


def _login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, f"{r.status_code} {r.text}"
    return r.json()


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def client_data():
    return _login(CLIENT_EMAIL, CLIENT_PW)


@pytest.fixture(scope="module")
def admin_tok():
    return _login(ADMIN_EMAIL, ADMIN_PW)["access_token"]


@pytest.fixture(scope="module")
def client_tok(client_data):
    return client_data["access_token"]


@pytest.fixture(scope="module")
def client_id(client_data):
    return client_data["user"]["id"]


@pytest.fixture(scope="module")
def original_brand():
    """Snapshot the current brand so we can restore it after the run."""
    r = requests.get(f"{API}/brand", timeout=15)
    assert r.status_code == 200
    return r.json()


# ---------- Brand (public) ----------
def test_brand_public_no_secrets():
    r = requests.get(f"{API}/brand", timeout=15)
    assert r.status_code == 200
    b = r.json()
    assert b.get("company_name")
    assert len(b.get("product_types", [])) >= 4
    social = b.get("social", {})
    # Only enabled + handles allowed
    for k in ("meta_user_token", "meta_page_token", "meta_page_id", "meta_ig_user_id"):
        assert k not in social, f"secret {k} leaked in public /api/brand"
    assert set(social.keys()) <= {"enabled", "instagram_handle", "facebook_handle"}


# ---------- Orders ----------
def test_orders_list_client_and_admin(client_tok, admin_tok):
    rc = requests.get(f"{API}/orders", headers=h(client_tok), timeout=15)
    assert rc.status_code == 200
    items = rc.json()
    assert isinstance(items, list) and len(items) >= 1
    o = items[0]
    for k in ("elapsed_days", "progress", "current_phase", "phases", "estimated_date"):
        assert k in o, f"missing {k}"
    assert len(o["phases"]) == 9
    # client MUST NOT see internal_note
    for it in items:
        assert "internal_note" not in it, "client sees internal_note!"

    ra = requests.get(f"{API}/orders", headers=h(admin_tok), timeout=15)
    assert ra.status_code == 200
    # admin should see internal_note field at least on some order
    admin_items = ra.json()
    assert any("internal_note" in it for it in admin_items)


def test_order_detail_includes_messages(client_tok):
    r = requests.get(f"{API}/orders", headers=h(client_tok), timeout=15)
    oid = r.json()[0]["id"]
    d = requests.get(f"{API}/orders/{oid}", headers=h(client_tok), timeout=15)
    assert d.status_code == 200
    body = d.json()
    assert "messages" in body and isinstance(body["messages"], list)
    assert "internal_note" not in body


def test_create_order_admin_50_days_ago(admin_tok, client_id):
    from datetime import date, timedelta
    pdate = (date.today() - timedelta(days=50)).isoformat()
    payload = {
        "user_id": client_id,
        "title": "TEST 3 finestre PVC",
        "purchase_date": pdate,
        "duration_days": 90,
        "internal_note": "TEST nota admin",
    }
    r = requests.post(f"{API}/orders", json=payload, headers=h(admin_tok), timeout=15)
    assert r.status_code == 200, r.text
    o = r.json()
    # At day 50 of 90, current_phase should be 'assemblaggio' (day 45)
    assert o["current_phase"]["key"] == "assemblaggio", f"expected assemblaggio got {o['current_phase']}"
    assert o["elapsed_days"] == 50
    pytest.order_id = o["id"]


def test_create_order_bad_date(admin_tok, client_id):
    r = requests.post(f"{API}/orders",
                      json={"user_id": client_id, "title": "TEST bad", "purchase_date": "not-a-date", "duration_days": 90},
                      headers=h(admin_tok), timeout=15)
    assert r.status_code == 400


def test_create_order_bad_user(admin_tok):
    r = requests.post(f"{API}/orders",
                      json={"user_id": "nope-nope-nope", "title": "TEST", "purchase_date": None, "duration_days": 90},
                      headers=h(admin_tok), timeout=15)
    assert r.status_code == 404


def test_create_order_forbidden_client(client_tok, client_id):
    r = requests.post(f"{API}/orders",
                      json={"user_id": client_id, "title": "TEST", "duration_days": 90},
                      headers=h(client_tok), timeout=15)
    assert r.status_code == 403


def test_update_order_extend_and_complete(admin_tok, client_tok):
    oid = pytest.order_id
    # +7 days duration
    r1 = requests.put(f"{API}/orders/{oid}", json={"duration_days": 97}, headers=h(admin_tok), timeout=15)
    assert r1.status_code == 200
    assert r1.json()["duration_days"] == 97
    # completa
    r2 = requests.put(f"{API}/orders/{oid}", json={"status": "completato"}, headers=h(admin_tok), timeout=15)
    assert r2.status_code == 200
    assert r2.json()["status"] == "completato"
    # check client notifications include 'Installazione completata'
    n = requests.get(f"{API}/notifications", headers=h(client_tok), timeout=15).json()
    titles = [m["title"] for m in n["items"]]
    assert "Installazione completata" in titles


def test_notifications_signature_and_unique_phase(client_tok):
    n = requests.get(f"{API}/notifications", headers=h(client_tok), timeout=15).json()
    items = n["items"]
    assert n["unread_count"] >= 0
    # ordering desc
    ts = [m["created_at"] for m in items]
    assert ts == sorted(ts, reverse=True), "notifications not sorted desc"
    # signature suffix
    for m in items:
        assert m["body"].rstrip().endswith("— Il team di Brianza Serramenti"), f"missing signature in: {m['body'][-80:]}"
    # unique (order_id, phase_key)
    keys = [(m["order_id"], m["phase_key"]) for m in items]
    assert len(keys) == len(set(keys)), "duplicate phase message per order"


def test_notifications_mark_read(client_tok):
    r = requests.put(f"{API}/notifications/read", headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    n = requests.get(f"{API}/notifications", headers=h(client_tok), timeout=15).json()
    assert n["unread_count"] == 0


def test_update_order_cancel(admin_tok):
    oid = pytest.order_id
    r = requests.put(f"{API}/orders/{oid}", json={"status": "annullato"}, headers=h(admin_tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["status"] == "annullato"


# ---------- Invoice AI (PDF + PNG) ----------
def _build_invoice_pdf_bytes():
    doc = fitz.open()
    page = doc.new_page()
    text = (
        "BRIANZA SERRAMENTI SRL\n"
        "FATTURA N. 2026/0142\n"
        "Data: 15/05/2026\n\n"
        "Finestra PVC 2 ante Serie Premium 76 - Camera 2\n"
        "Portafinestra scorrevole Slide Alu 90 - Salotto 1\n"
        "Posa in opera\n"
    )
    page.insert_text((50, 80), text, fontsize=12)
    buf = doc.tobytes()
    doc.close()
    return buf


def _pdf_first_page_png_b64(pdf_bytes):
    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        pix = doc[0].get_pixmap(dpi=140)
        return base64.b64encode(pix.tobytes("png")).decode()


@pytest.fixture(scope="module")
def invoice_pdf_b64():
    return base64.b64encode(_build_invoice_pdf_bytes()).decode()


@pytest.fixture(scope="module")
def invoice_png_b64(invoice_pdf_b64):
    return _pdf_first_page_png_b64(base64.b64decode(invoice_pdf_b64))


def _validate_invoice_response(data):
    assert "items" in data and len(data["items"]) >= 1
    for it in data["items"]:
        assert it["product_type"] in ("finestra", "portafinestra", "pergola", "vetrata"), it
    assert data.get("purchase_date") == "2026-05-15", data.get("purchase_date")
    assert "2026/0142" in (data.get("invoice_number") or "")


def test_invoice_analyze_pdf(client_tok, invoice_pdf_b64):
    r = requests.post(f"{API}/invoices/analyze",
                      json={"file_base64": invoice_pdf_b64, "mime_type": "application/pdf"},
                      headers=h(client_tok), timeout=120)
    assert r.status_code == 200, r.text
    _validate_invoice_response(r.json())


def test_invoice_analyze_png(client_tok, invoice_png_b64):
    r = requests.post(f"{API}/invoices/analyze",
                      json={"file_base64": invoice_png_b64, "mime_type": "image/png"},
                      headers=h(client_tok), timeout=120)
    assert r.status_code == 200, r.text
    _validate_invoice_response(r.json())


def test_invoice_confirm_creates_products_and_order(client_tok):
    items = [
        {"product_type": "finestra", "name": "TEST Finestra PVC", "model": "Premium 76", "quantity": 2, "location": "Camera"},
        {"product_type": "portafinestra", "name": "TEST Porta scorrevole", "model": "Slide 90", "quantity": 1, "location": "Salotto"},
    ]
    payload = {"invoice_number": "TEST-2026-0142", "purchase_date": "2026-05-15", "items": items, "create_order": True}
    r = requests.post(f"{API}/invoices/confirm", json=payload, headers=h(client_tok), timeout=30)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["products_created"] == 3, body
    assert body["order"] is not None
    assert body["order"]["purchase_date"] == "2026-05-15"
    pytest.invoice_order_id = body["order"]["id"]
    # verify products persist with source=fattura
    prods = requests.get(f"{API}/products", headers=h(client_tok), timeout=15).json()
    test_prods = [p for p in prods if p.get("invoice_number") == "TEST-2026-0142"]
    assert len(test_prods) == 3
    assert all(p.get("source") == "fattura" for p in test_prods)
    pytest.test_product_ids = [p["id"] for p in test_prods]


def test_invoice_confirm_empty_items(client_tok):
    r = requests.post(f"{API}/invoices/confirm",
                      json={"items": [], "create_order": False},
                      headers=h(client_tok), timeout=15)
    assert r.status_code == 400


# ---------- Product CRUD ----------
def test_product_update_and_delete_forbidden_for_other_client(client_tok, admin_tok):
    pid = pytest.test_product_ids[0]
    # update by owner
    r = requests.put(f"{API}/products/{pid}",
                     json={"name": "TEST Updated Name", "location": "Ripostiglio"},
                     headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["name"] == "TEST Updated Name"
    assert r.json()["location"] == "Ripostiglio"

    # register a second client
    other_email = f"test_other_{uuid.uuid4().hex[:8]}@example.com"
    reg = requests.post(f"{API}/auth/register",
                        json={"email": other_email, "password": "Password1!", "name": "TEST Other"},
                        timeout=20)
    assert reg.status_code == 200
    other_tok = reg.json()["access_token"]
    # other client cannot delete
    rd = requests.delete(f"{API}/products/{pid}", headers=h(other_tok), timeout=15)
    assert rd.status_code == 403

    # owner can delete one
    rd2 = requests.delete(f"{API}/products/{pid}", headers=h(client_tok), timeout=15)
    assert rd2.status_code == 200

    # admin deletes another
    rd3 = requests.delete(f"{API}/products/{pytest.test_product_ids[1]}", headers=h(admin_tok), timeout=15)
    assert rd3.status_code == 200

    # cleanup third
    requests.delete(f"{API}/products/{pytest.test_product_ids[2]}", headers=h(client_tok), timeout=15)


# ---------- Brand PUT + upload ----------
def test_brand_put_and_care_guides_reflect(admin_tok, original_brand):
    # invalid color -> 422
    r_bad = requests.put(f"{API}/brand", json={"primary_color": "notacolor"}, headers=h(admin_tok), timeout=15)
    assert r_bad.status_code == 422

    # update company_name/primary_color and add product type Zanzariera
    new_types = list(original_brand["product_types"]) + [
        {"key": "Zanzariera", "label": "Zanzariera", "icon": "grid", "title": "Zanzariere",
         "usage": ["Pulisci la rete con panno morbido"], "maintenance": ["Controllo cassonetto annuale"]}
    ]
    r = requests.put(f"{API}/brand",
                     json={"company_name": "TEST Brianza", "primary_color": "#1F4E79", "product_types": new_types},
                     headers=h(admin_tok), timeout=15)
    assert r.status_code == 200, r.text
    updated = r.json()
    assert updated["company_name"] == "TEST Brianza"
    assert updated["primary_color"].lower() == "#1f4e79"
    # check key auto-lower
    keys = [t["key"] for t in updated["product_types"]]
    assert "zanzariera" in keys

    # care-guides now reflects new type
    c_tok = _login(CLIENT_EMAIL, CLIENT_PW)["access_token"]
    cg = requests.get(f"{API}/care-guides", headers=h(c_tok), timeout=15).json()
    assert "zanzariera" in cg


def test_brand_upload_logo_and_public_fetch(admin_tok):
    # tiny PNG (1x1)
    img = Image.new("RGB", (1, 1), (200, 100, 50))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    r = requests.post(f"{API}/brand/upload",
                     json={"image_base64": b64, "kind": "logo", "mime_type": "image/png"},
                     headers=h(admin_tok), timeout=60)
    if r.status_code == 402:
        pytest.skip("Storage credito esaurito")
    assert r.status_code == 200, r.text
    logo_url = r.json().get("logo_url", "")
    assert logo_url.startswith("/api/brand/files/"), logo_url
    # public fetch
    f = requests.get(f"{BASE_URL}{logo_url}", timeout=30)
    assert f.status_code == 200
    assert "image" in f.headers.get("Content-Type", "")
    # reset logo
    requests.put(f"{API}/brand", json={"logo_url": ""}, headers=h(admin_tok), timeout=15)


def test_restore_brand(admin_tok, original_brand):
    # restore original
    payload = {
        "company_name": original_brand["company_name"],
        "primary_color": original_brand["primary_color"],
        "dark_color": original_brand["dark_color"],
        "tagline": original_brand.get("tagline"),
        "product_types": [{k: v for k, v in t.items() if k != "_id"} for t in original_brand["product_types"]],
    }
    r = requests.put(f"{API}/brand", json=payload, headers=h(admin_tok), timeout=15)
    assert r.status_code == 200
    assert r.json()["company_name"] == "Brianza Serramenti"


# ---------- Social ----------
def test_social_posts_sample(client_tok):
    r = requests.get(f"{API}/social/posts", headers=h(client_tok), timeout=15)
    assert r.status_code == 200
    body = r.json()
    assert body["is_sample"] is True
    assert len(body["items"]) == 5
    assert all(p.get("is_sample") for p in body["items"])


def test_social_config_admin_no_tokens(admin_tok):
    r = requests.get(f"{API}/social/config", headers=h(admin_tok), timeout=15)
    assert r.status_code == 200
    cfg = r.json()
    assert "meta_user_token" not in cfg
    assert "meta_page_token" not in cfg


def test_social_config_strip_at(admin_tok):
    r = requests.put(f"{API}/social/config",
                     json={"instagram_handle": "@brianza_test", "facebook_handle": "@brianzafb"},
                     headers=h(admin_tok), timeout=15)
    assert r.status_code == 200
    cfg = r.json()
    assert cfg["instagram_handle"] == "brianza_test"
    assert cfg["facebook_handle"] == "brianzafb"
    # restore empty
    requests.put(f"{API}/social/config", json={"instagram_handle": "", "facebook_handle": ""},
                 headers=h(admin_tok), timeout=15)


def test_social_connect_bad_token(admin_tok):
    r = requests.post(f"{API}/social/connect",
                      json={"user_token": "not-a-real-token"},
                      headers=h(admin_tok), timeout=30)
    assert r.status_code == 400


def test_social_config_forbidden_client(client_tok):
    r = requests.get(f"{API}/social/config", headers=h(client_tok), timeout=15)
    assert r.status_code == 403


# ---------- Admin stats ----------
def test_admin_stats_active_orders(admin_tok):
    r = requests.get(f"{API}/admin/stats", headers=h(admin_tok), timeout=15).json()
    assert "active_orders" in r
    assert isinstance(r["active_orders"], int)
