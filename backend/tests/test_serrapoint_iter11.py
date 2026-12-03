"""
Iteration 11 backend tests — SerraPoint.
 - Pricing: single configurable plan (default_amount_cents / default_period_days) + per-tenant override
 - Billing mock checkout / simulate with period_days
 - Platform stats mrr computed as amount*30/period
 - Brand order_phases repeat_every_days (no 365 cap) + recurring_message (no cap)
 - Orders duration with no cap + repeated / follow-up auto messages
NOTE: run sequentially (fixtures are module-scoped and order-dependent): pytest -n 0 tests/test_serrapoint_iter11.py
"""
import os
import random
import string
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
SUPERADMIN = ("superadmin@serramenti.app", "SuperAdmin2026!")


def _rand(n=6):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


def _login(email, pw, tenant=None):
    h = {"X-Tenant": tenant} if tenant else {}
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def H(tok, tenant=None):
    h = {"Authorization": f"Bearer {tok}"}
    if tenant:
        h["X-Tenant"] = tenant
    return h


@pytest.fixture(scope="module")
def sa():
    return H(_login(*SUPERADMIN))


@pytest.fixture(scope="module")
def tenant(sa):
    """Fresh TEST_ tenant: register business → mock checkout → trialing (active)."""
    email = f"test_iter11_{_rand()}@example.com"
    r = requests.post(f"{API}/auth/register-business", json={
        "company_name": f"TEST_Iter11 {_rand(4)}", "name": "TEST Owner", "email": email, "password": "Password12345"})
    assert r.status_code == 200, r.text
    d = r.json()
    t = d["user"]["tenant"]
    return {"id": t["id"], "slug": t["slug"], "h": H(d["access_token"], t["slug"]), "email": email, "pending": t}


# ---------- Platform settings ----------
class TestPlatformSettings:
    def test_defaults(self, sa):
        r = requests.get(f"{API}/platform/settings", headers=sa)
        assert r.status_code == 200
        d = r.json()
        assert d["default_amount_cents"] == 18700
        assert d["default_period_days"] == 15
        assert "stripe_mode" in d

    def test_update_and_tenant_reflects_then_restore(self, sa, tenant):
        try:
            r = requests.put(f"{API}/platform/settings", headers=sa, json={"default_amount_cents": 20000, "default_period_days": 30})
            assert r.status_code == 200
            assert r.json()["default_amount_cents"] == 20000 and r.json()["default_period_days"] == 30
            me = requests.get(f"{API}/tenants/me", headers=tenant["h"]).json()
            assert me["amount_cents"] == 20000
            assert me["period_days"] == 30
            assert me["price_label"] == "200 € ogni 30 giorni", me["price_label"]
            assert me["custom_price"] is False
        finally:
            r = requests.put(f"{API}/platform/settings", headers=sa, json={"default_amount_cents": 18700, "default_period_days": 15})
            assert r.json()["default_amount_cents"] == 18700 and r.json()["default_period_days"] == 15

    def test_validation_period_zero(self, sa):
        r = requests.put(f"{API}/platform/settings", headers=sa, json={"default_period_days": 0})
        assert r.status_code == 422

    def test_tenant_admin_forbidden(self, tenant):
        r = requests.put(f"{API}/platform/settings", headers=tenant["h"], json={"default_period_days": 10})
        assert r.status_code in (401, 402, 403)


# ---------- Per-tenant override ----------
class TestTenantOverride:
    def test_patch_custom_then_reset(self, sa, tenant):
        url = f"{API}/platform/tenants/{tenant['id']}"
        r = requests.patch(url, headers=sa, json={"amount_cents": 15000, "period_days": 7})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["amount_cents"] == 15000 and d["period_days"] == 7 and d["custom_price"] is True
        for k in ("monthly_cents", "yearly_cents", "billing_interval"):
            assert k not in d
        r = requests.patch(url, headers=sa, json={"custom_amount_fee": 99.5})
        assert r.json()["amount_cents"] == 9950
        assert r.json()["period_days"] == 7
        r = requests.patch(url, headers=sa, json={"amount_cents": 0, "period_days": 0})
        d = r.json()
        assert d["amount_cents"] == 18700 and d["period_days"] == 15 and d["custom_price"] is False
        lst = requests.get(f"{API}/platform/tenants", headers=sa).json()
        me = next(x for x in lst if x["id"] == tenant["id"])
        assert me["amount_cents"] == 18700 and me["custom_price"] is False


# ---------- Billing (mock) ----------
class TestBilling:
    def test_checkout_complete_simulate(self, tenant):
        h = tenant["h"]
        r = requests.post(f"{API}/billing/checkout", headers=h, json={})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["mock"] is True and d["amount_cents"] == 18700 and d["period_days"] == 15 and d["trial_days"] == 14
        r = requests.post(f"{API}/billing/mock/complete", headers=h, json={"session_id": d["session_id"], "outcome": "success"})
        assert r.status_code == 200
        assert r.json()["billing_status"] == "trialing"
        assert r.json()["status"] == "active"
        r = requests.post(f"{API}/billing/simulate", headers=h, json={"event": "paid"})
        assert r.status_code == 200
        d = r.json()
        assert d["billing_status"] == "active"
        end = datetime.fromisoformat(d["current_period_end"])
        delta = (end - datetime.now(timezone.utc)).total_seconds() / 86400
        assert 14.9 < delta < 15.1, delta

    def test_stats_mrr(self, sa, tenant):
        s = requests.get(f"{API}/platform/stats", headers=sa).json()
        assert set(s["plans"].keys()) >= {"default", "custom"}
        tenants = requests.get(f"{API}/platform/tenants", headers=sa).json()
        exp = sum(int(t["amount_cents"] * 30 / max(1, t["period_days"])) for t in tenants
                  if not t["billing_exempt"] and t["billing_status"] == "active" and not t["manual_block"])
        assert s["mrr_cents"] == exp
        assert s["arr_cents"] == exp * 12


# ---------- Brand phases / recurring / orders ----------
@pytest.fixture(scope="module")
def client_user(tenant):
    """Client registered on the fresh tenant (tenant must be active → depends on billing test)."""
    em = f"test_cli_{_rand()}@example.com"
    r = requests.post(f"{API}/auth/register", headers={"X-Tenant": tenant["slug"]},
                      json={"email": em, "password": "Password123", "name": "TEST Client"})
    assert r.status_code == 200, r.text
    return r.json()["user"]["id"]


class TestBrandAndOrders:
    def test_phases_day400_repeat_persist(self, tenant):
        h = tenant["h"]
        b = requests.get(f"{API}/brand", headers=h).json()
        phases = b["order_phases"]
        assert len(phases) == 9, len(phases)
        new = [dict(p) for p in phases]
        new[-1]["day"] = 400
        new[-1]["repeat_every_days"] = 10
        r = requests.put(f"{API}/brand", headers=h, json={"order_phases": new})
        assert r.status_code == 200, r.text
        got = {p["key"]: p for p in requests.get(f"{API}/brand", headers=h).json()["order_phases"]}
        assert got[new[-1]["key"]]["day"] == 400
        assert got[new[-1]["key"]]["repeat_every_days"] == 10

    def test_recurring_message_no_cap_and_validation(self, tenant):
        h = tenant["h"]
        rm = {"enabled": True, "every_days": 500, "title": "TEST_Ricorrente", "body": "TEST body"}
        r = requests.put(f"{API}/brand", headers=h, json={"recurring_message": rm})
        assert r.status_code == 200, r.text
        got = requests.get(f"{API}/brand", headers=h).json()["recurring_message"]
        assert got["enabled"] is True and got["every_days"] == 500 and got["title"] == "TEST_Ricorrente"
        r = requests.put(f"{API}/brand", headers=h, json={"recurring_message": {**rm, "every_days": 0}})
        assert r.status_code == 422

    def test_order_repeat_messages(self, tenant, client_user):
        h = tenant["h"]
        b = requests.get(f"{API}/brand", headers=h).json()
        phases = [dict(p) for p in b["order_phases"]]
        for p in phases:
            p["repeat_every_days"] = 10 if p["day"] == 0 else 0
        day0 = [p["key"] for p in phases if p["day"] == 0]
        assert day0, "no phase with day 0"
        assert requests.put(f"{API}/brand", headers=h, json={
            "order_phases": phases, "recurring_message": {"enabled": False, "every_days": 30, "title": "x", "body": "y"}}).status_code == 200
        pd = (datetime.now(timezone.utc).date() - timedelta(days=60)).isoformat()
        r = requests.post(f"{API}/orders", headers=h, json={"user_id": client_user, "title": "TEST_Ordine repeat", "purchase_date": pd, "duration_days": 400})
        assert r.status_code == 200, r.text
        oid = r.json()["id"]
        assert r.json()["duration_days"] == 400
        o = requests.get(f"{API}/orders/{oid}", headers=h).json()
        keys = {m["phase_key"] for m in o["messages"]}
        for k in range(1, 7):
            assert f"{day0[0]}#{k}" in keys, sorted(keys)
        assert f"{day0[0]}#7" not in keys

    def test_order_followup_messages(self, tenant, client_user):
        h = tenant["h"]
        b = requests.get(f"{API}/brand", headers=h).json()
        phases = [dict(p, repeat_every_days=0) for p in b["order_phases"]]
        assert requests.put(f"{API}/brand", headers=h, json={
            "order_phases": phases,
            "recurring_message": {"enabled": True, "every_days": 7, "title": "TEST_Follow", "body": "TEST follow body"}}).status_code == 200
        pd = (datetime.now(timezone.utc).date() - timedelta(days=120)).isoformat()
        r = requests.post(f"{API}/orders", headers=h, json={"user_id": client_user, "title": "TEST_Ordine follow", "purchase_date": pd, "duration_days": 30})
        assert r.status_code == 200, r.text
        oid = r.json()["id"]
        o = requests.get(f"{API}/orders/{oid}", headers=h).json()
        keys = {m["phase_key"] for m in o["messages"]}
        # estimated = purchase+30 → 90 days elapsed since → 12 followups (7*12=84 ≤ 90 < 91)
        for k in range(1, 13):
            assert f"followup#{k}" in keys, sorted(keys)
        assert "followup#13" not in keys
        msgs = [m for m in o["messages"] if m["phase_key"].startswith("followup#")]
        assert msgs[0]["title"] == "TEST_Follow"

    def test_restore_brand(self, tenant):
        h = tenant["h"]
        b = requests.get(f"{API}/brand", headers=h).json()
        phases = [dict(p, repeat_every_days=0) for p in b["order_phases"]]
        r = requests.put(f"{API}/brand", headers=h, json={
            "order_phases": phases, "recurring_message": {"enabled": False, "every_days": 30, "title": "Come va con i tuoi serramenti?", "body": "Siamo sempre a disposizione."}})
        assert r.status_code == 200
        assert requests.get(f"{API}/brand", headers=h).json()["recurring_message"]["enabled"] is False
