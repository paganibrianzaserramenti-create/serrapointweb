"""
Iteration 8 backend tests — SerraPoint MOCK Stripe mode.
Covers:
 - /api/auth/register-business creates pending tenant.
 - /api/billing/checkout in mock mode returns mock: true, url containing /mock-checkout?session_id=mock_cs_ and amount_cents/interval/trial_days.
 - /api/billing/mock/complete declined keeps tenant pending; success activates trialing then active flows.
 - /api/billing/simulate: payment_failed → blocked/past_due, other endpoints return 402 tenant_blocked, paid → active, canceled → blocked/canceled.
 - After canceled, a new checkout+mock success → active (trial_days 0, no second trial).
 - Superadmin: /api/platform/tenants/{id}/simulate, /api/platform/settings, /api/platform/stats structure.
 - /api/billing/portal → 400 in mock mode.
"""
import os
import random
import string
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

BRIANZA = "brianza"
SUPERADMIN = ("superadmin@serramenti.app", "SuperAdmin2026!")


def _rand(n=6):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


@pytest.fixture(scope="session")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def super_token(session):
    r = session.post(f"{API}/auth/login", json={"email": SUPERADMIN[0], "password": SUPERADMIN[1]})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _super_headers(super_token):
    return {"Authorization": f"Bearer {super_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def new_tenant(session):
    """Register a fresh business tenant in pending state (no subscription)."""
    slug_seed = _rand()
    company = f"TEST_Iter8_{slug_seed}"
    email = f"test-iter8-{slug_seed}@example.com"
    payload = {
        "company_name": company,
        "name": "Admin Test",
        "email": email,
        "password": "TestIter8Pass2026!",
        "phone": "+39 000 0000000",
    }
    r = session.post(f"{API}/auth/register-business", json=payload)
    assert r.status_code == 200, r.text
    data = r.json()
    tenant = data["user"]["tenant"]
    return {
        "token": data["access_token"],
        "tenant_id": tenant["id"],
        "slug": tenant["slug"],
        "email": email,
        "company": company,
    }


def _admin_headers(token, slug):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "X-Tenant": slug}


# ------------------------- Registration + pending -------------------------
class TestRegistration:
    def test_register_creates_pending_tenant(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.get(f"{API}/tenants/me", headers=h)
        assert r.status_code == 200, r.text
        t = r.json()
        assert t["status"] == "pending"
        assert t["billing_status"] is None
        assert t["has_subscription"] is False
        assert t["stripe_mode"] == "mock"


# ------------------------- Mock checkout + decline + success -------------------------
class TestMockCheckoutFlow:
    def test_checkout_year_mock_response(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/checkout", json={"interval": "year"}, headers=h)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("mock") is True
        assert data.get("test_mode") is True
        # iter11: single plan "importo ogni N giorni" (default 187 € / 15 gg)
        assert data.get("amount_cents") == 18700
        assert data.get("period_days") == 15
        assert data.get("trial_days") == 14
        sid = data.get("session_id")
        assert sid and sid.startswith("mock_cs_")
        assert "/mock-checkout?session_id=" in data.get("url", "")
        assert "mock_cs_" in data["url"]
        new_tenant["session_id"] = sid

    def test_mock_complete_declined_keeps_pending(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        sid = new_tenant["session_id"]
        r = session.post(f"{API}/billing/mock/complete", json={"session_id": sid, "outcome": "declined"}, headers=h)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "declined"
        assert "rifiutata" in j["message"].lower()
        # tenant should still be pending
        me = session.get(f"{API}/tenants/me", headers=h).json()
        assert me["status"] == "pending"
        assert me["billing_status"] is None

    def test_confirm_wrong_session_returns_403(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.get(f"{API}/billing/confirm?session_id=mock_cs_wrong_xxx", headers=h)
        assert r.status_code == 403

    def test_mock_complete_success_activates_trialing(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        sid = new_tenant["session_id"]
        r = session.post(f"{API}/billing/mock/complete", json={"session_id": sid, "outcome": "success"}, headers=h)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active"
        assert j["billing_status"] == "trialing"
        assert j["has_subscription"] is True
        assert j["period_days"] == 15  # iter11 model
        # trial_end ~ 14 days from now
        trial_end = datetime.fromisoformat(j["trial_end"].replace("Z", "+00:00"))
        delta_days = (trial_end - datetime.now(timezone.utc)).days
        assert 12 <= delta_days <= 14, f"trial_end delta days={delta_days}"

    def test_confirm_returns_active(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        sid = new_tenant["session_id"]
        r = session.get(f"{API}/billing/confirm", params={"session_id": sid}, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "active"


# ------------------------- Simulate events (payment_failed / paid / canceled) -------------------------
class TestSimulate:
    def test_payment_failed_blocks_tenant(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/simulate", json={"event": "payment_failed"}, headers=h)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "blocked"
        assert j["billing_status"] == "past_due"
        # any other endpoint (e.g. /api/products) should return 402 tenant_blocked
        r2 = session.get(f"{API}/products", headers=h)
        assert r2.status_code == 402, r2.text
        assert "tenant_blocked" in r2.text

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_paid_reactivates_year_period(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/simulate", json={"event": "paid"}, headers=h)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active"
        assert j["billing_status"] == "active"
        assert j["has_subscription"] is True
        # current_period_end ~365 days from now (yearly)
        cpe = datetime.fromisoformat(j["current_period_end"].replace("Z", "+00:00"))
        delta_days = (cpe - datetime.now(timezone.utc)).days
        assert 360 <= delta_days <= 366, f"period_end delta days={delta_days}"

    def test_canceled_blocks_and_clears_subscription(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/simulate", json={"event": "canceled"}, headers=h)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "blocked"
        assert j["billing_status"] == "canceled"
        assert j["has_subscription"] is False

    def test_new_checkout_after_cancel_no_second_trial(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/checkout", json={"interval": "year"}, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["mock"] is True
        assert d["trial_days"] == 0, "trial already used, should be 0"
        sid = d["session_id"]
        r2 = session.post(f"{API}/billing/mock/complete", json={"session_id": sid, "outcome": "success"}, headers=h)
        assert r2.status_code == 200, r2.text
        j = r2.json()
        assert j["status"] == "active"
        assert j["billing_status"] == "active"  # no second trial

    def test_billing_portal_returns_400_in_mock(self, session, new_tenant):
        h = _admin_headers(new_tenant["token"], new_tenant["slug"])
        r = session.post(f"{API}/billing/portal", headers=h)
        assert r.status_code == 400, r.text


# ------------------------- Superadmin endpoints -------------------------
class TestSuperadmin:
    def test_platform_settings_includes_mock_mode(self, session, super_token):
        r = session.get(f"{API}/platform/settings", headers=_super_headers(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("stripe_mode") == "mock"

    def test_platform_stats_shape(self, session, super_token):
        r = session.get(f"{API}/platform/stats", headers=_super_headers(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        for k in ["mrr_cents", "arr_cents", "trial_mrr_cents", "paying", "trialing", "exempt", "blocked", "pending", "plans", "months", "signups_this_month", "clients_this_month"]:
            assert k in j, f"missing key {k}"
        assert isinstance(j["months"], list) and len(j["months"]) == 12
        for m in j["months"]:
            assert set(["month", "label", "tenants", "clients"]).issubset(m.keys())
        assert j["arr_cents"] == j["mrr_cents"] * 12
        assert isinstance(j["plans"], dict)

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_mrr_reflects_active_paying_tenant(self, session, super_token, new_tenant):
        # tenant is currently active with yearly plan (500000 cents/year -> 41666 MRR)
        r = session.get(f"{API}/platform/stats", headers=_super_headers(super_token))
        j = r.json()
        assert j["paying"] >= 1
        assert j["plans"].get("year", 0) >= 1
        # yearly counted as /12
        assert j["mrr_cents"] >= int(500000 / 12)

    def test_platform_simulate_payment_failed_then_paid(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        h = _super_headers(super_token)
        r = session.post(f"{API}/platform/tenants/{tid}/simulate", json={"event": "payment_failed"}, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "blocked"
        r2 = session.post(f"{API}/platform/tenants/{tid}/simulate", json={"event": "paid"}, headers=h)
        assert r2.status_code == 200, r2.text
        assert r2.json()["status"] == "active"


# ------------------------- Cleanup -------------------------
@pytest.fixture(scope="module", autouse=True)
def _cleanup(new_tenant, session, super_token):
    yield
    # Try to block/delete via superadmin (no delete endpoint; just leave with TEST_ prefix, easy to spot)
    # Best-effort: put tenant into blocked state
    try:
        tid = new_tenant["tenant_id"]
        session.post(f"{API}/platform/tenants/{tid}/simulate", json={"event": "canceled"}, headers=_super_headers(super_token))
    except Exception:
        pass
