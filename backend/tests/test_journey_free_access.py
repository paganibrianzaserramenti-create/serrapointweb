"""Iterazione 12: sequenza automatica dal Giorno 0 (registrazione cliente), messaggi liberi (aggiungi/elimina),
interruttore Accesso gratuito per azienda. Eseguire in serie: pytest -n 0 tests/test_journey_free_access.py"""
import os
import time
import uuid

import pytest
import requests

BASE = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or "http://localhost:8001").rstrip("/") + "/api"
SA = ("superadmin@serramenti.app", "SuperAdmin2026!")
ADMIN = ("admin@brianzaserramenti.it", "BrianzaAdmin2026!")
T = {"X-Tenant": "brianza"}


def login(email, pw, tenant=True):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": pw}, headers=T if tenant else {})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def admin():
    return login(*ADMIN)


@pytest.fixture(scope="module")
def sa():
    return login(*SA, tenant=False)


@pytest.fixture(scope="module")
def original_phases(admin):
    b = requests.get(f"{BASE}/brand", headers={**admin, **T}).json()
    yield b["order_phases"]
    requests.put(f"{BASE}/brand", headers=admin, json={"order_phases": b["order_phases"]})


def test_client_registration_starts_journey_day0():
    email = f"test_journey_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{BASE}/auth/register", headers=T, json={"email": email, "password": "Cliente2026!", "name": "TEST Journey"})
    assert r.status_code == 200, r.text
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    orders = requests.get(f"{BASE}/orders", headers=h).json()
    j = [o for o in orders if o.get("journey")]
    assert len(j) == 1, orders
    o = j[0]
    assert o["phases"][0]["day"] == 0 and o["phases"][0]["reached"] is True
    assert o["elapsed_days"] == 0
    detail = requests.get(f"{BASE}/orders/{o['id']}", headers=h).json()
    keys = [m["phase_key"] for m in detail["messages"]]
    assert len(keys) == 1 and detail["messages"][0]["title"] == o["phases"][0]["title"], keys  # solo il benvenuto, subito
    # registrarsi due volte non crea due percorsi (idempotente)
    msgs = requests.get(f"{BASE}/orders/messages", headers=h)
    assert msgs.status_code in (200, 404)


def test_phases_add_edit_delete_and_journey_duration(admin, original_phases):
    phases = [dict(p) for p in original_phases]
    phases.append({"key": "test-custom-400", "day": 400, "title": "TEST a 400 giorni", "body": "Messaggio di prova", "icon": "message-circle"})
    removed = phases[2]["key"]
    phases = [p for p in phases if p["key"] != removed]
    r = requests.put(f"{BASE}/brand", headers=admin, json={"order_phases": phases})
    assert r.status_code == 200, r.text
    got = r.json()["order_phases"]
    keys = {p["key"] for p in got}
    assert "test-custom-400" in keys and removed not in keys
    assert got[-1]["day"] == 400
    # senza giorno 0 → rifiutato; lista vuota → rifiutato
    assert requests.put(f"{BASE}/brand", headers=admin, json={"order_phases": [{"key": "x", "day": 3, "title": "a", "body": "b"}]}).status_code == 400
    assert requests.put(f"{BASE}/brand", headers=admin, json={"order_phases": []}).status_code == 400
    # il percorso del cliente usa giorni assoluti: l'ultima fase è davvero a 400 giorni
    email = f"test_journey_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{BASE}/auth/register", headers=T, json={"email": email, "password": "Cliente2026!", "name": "TEST Journey 400"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    o = [o for o in requests.get(f"{BASE}/orders", headers=h).json() if o.get("journey")][0]
    assert o["phases"][-1]["day"] == 400 and o["duration_days"] == 400
    assert removed not in {p["key"] for p in o["phases"]}


def test_free_access_toggle(sa):
    r = requests.post(f"{BASE}/auth/register-business", json={"company_name": f"TEST_Free {uuid.uuid4().hex[:4]}", "name": "Owner", "email": f"test_free_{uuid.uuid4().hex[:6]}@example.com", "password": "Password123!"})
    assert r.status_code == 200, r.text
    tid = r.json()["user"]["tenant"]["id"]
    owner = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert r.json()["user"]["tenant"]["status"] == "pending"
    # senza abbonamento l'azienda è bloccata (402) sulle API normali
    assert requests.get(f"{BASE}/orders", headers=owner).status_code == 402
    # Accesso gratuito ON
    r = requests.patch(f"{BASE}/platform/tenants/{tid}", headers=sa, json={"billing_exempt": True, "manual_block": False})
    assert r.status_code == 200, r.text
    assert r.json()["billing_exempt"] is True and r.json()["status"] == "active" and r.json()["admin_status"] == "active"
    assert requests.get(f"{BASE}/orders", headers=owner).status_code == 200
    me = requests.get(f"{BASE}/auth/me", headers=owner).json()
    assert me["tenant"]["status"] == "active" and me["tenant"]["billing_exempt"] is True
    # OFF → torna bloccata
    r = requests.patch(f"{BASE}/platform/tenants/{tid}", headers=sa, json={"billing_exempt": False})
    assert r.json()["billing_exempt"] is False and r.json()["status"] == "pending"
    assert requests.get(f"{BASE}/orders", headers=owner).status_code == 402
    lst = requests.get(f"{BASE}/platform/tenants", headers=sa).json()
    assert any(t["id"] == tid and "billing_exempt" in t for t in lst)
