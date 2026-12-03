"""
Iteration 7 backend tests — SerraPoint iteration:
 - GET /api/platform/tenants returns new tenant fields (logo_url, primary_color,
   whatsapp, instagram_handle, facebook_handle) + existing (status, monthly_cents,
   yearly_cents, clients, link, qr_url, created_at, billing_interval).
 - PATCH /api/platform/tenants/{id} {billing_exempt: true} activates pending tenant;
   {billing_exempt: false} reverts to pending.
 - POST /api/billing/checkout {interval: month|year} returns Stripe test proxy URL +
   session_id, and /api/tenants/me billing_interval reflects last checkout.
 - GET /api/t/{slug}/qr.png returns image/png; GET /api/t/{slug} returns brand info.
"""
import os
import random
import string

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


@pytest.fixture(scope="session")
def pending_tenant(session):
    """Register a fresh business (pending status, no Stripe confirm)."""
    suffix = _rand(6)
    payload = {
        "company_name": f"SP Iter7 {suffix}",
        "name": "Owner Iter7",
        "email": f"owner_i7_{suffix}@example.com",
        "password": "Owner2026!",
        "phone": "+39 331 0000000",
    }
    r = session.post(f"{API}/auth/register-business", json=payload)
    assert r.status_code == 200, r.text
    data = r.json()
    return {
        "token": data["access_token"],
        "user": data["user"],
        "slug": data["user"]["tenant"]["slug"],
        "id": data["user"]["tenant"]["id"],
        "email": payload["email"],
    }


# ------------------- Platform tenants list new fields -------------------
class TestPlatformTenantsFields:
    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")
    def test_list_has_new_fields(self, session, super_token, pending_tenant):
        r = session.get(f"{API}/platform/tenants",
                        headers={"Authorization": f"Bearer {super_token}"})
        assert r.status_code == 200
        arr = r.json()
        by_slug = {t["slug"]: t for t in arr}
        assert BRIANZA in by_slug
        assert pending_tenant["slug"] in by_slug

        # Iteration 7: every tenant must expose these keys
        required_keys = {
            "logo_url", "primary_color", "whatsapp",
            "instagram_handle", "facebook_handle",
            "status", "monthly_cents", "yearly_cents",
            "clients", "link", "qr_url", "created_at",
        }
        for slug, t in by_slug.items():
            missing = required_keys - set(t.keys())
            assert not missing, f"tenant {slug} missing keys: {missing}"

        # billing_interval key is expected to be present (may be None on pending)
        for slug, t in by_slug.items():
            assert "billing_interval" in t, f"{slug} missing billing_interval"

        # Defaults for pending tenant
        pt = by_slug[pending_tenant["slug"]]
        assert pt["status"] == "pending"
        assert pt["monthly_cents"] == 50000
        assert pt["yearly_cents"] == 500000
        # New tenant has no branding set yet
        assert pt["logo_url"] in (None, "")
        assert pt["whatsapp"] in (None, "")
        assert pt["instagram_handle"] in (None, "")
        assert pt["facebook_handle"] in (None, "")
        assert pt["primary_color"]  # must have a default primary_color
        assert pt["link"] and pt["qr_url"]
        assert pt["qr_url"].endswith(f"/api/t/{pending_tenant['slug']}/qr.png")


# ------------------- billing_exempt toggle -------------------
class TestBillingExemptToggle:
    def test_exempt_true_activates_pending(self, session, super_token, pending_tenant):
        # confirm still pending
        r0 = session.get(f"{API}/platform/tenants",
                         headers={"Authorization": f"Bearer {super_token}"})
        pt0 = next(t for t in r0.json() if t["id"] == pending_tenant["id"])
        assert pt0["status"] == "pending"

        r = session.patch(f"{API}/platform/tenants/{pending_tenant['id']}",
                          headers={"Authorization": f"Bearer {super_token}"},
                          json={"billing_exempt": True})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("billing_exempt") is True
        assert j.get("status") == "active"

        # tenant admin now unblocked
        o = session.get(f"{API}/orders",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert o.status_code == 200

    def test_exempt_false_reverts_to_pending(self, session, super_token, pending_tenant):
        r = session.patch(f"{API}/platform/tenants/{pending_tenant['id']}",
                          headers={"Authorization": f"Bearer {super_token}"},
                          json={"billing_exempt": False})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("billing_exempt") is False
        # Should revert to pending (no Stripe subscription yet)
        assert j.get("status") == "pending"

        # tenant admin blocked again
        o = session.get(f"{API}/orders",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert o.status_code == 402


# ------------------- Stripe checkout month/year -> tenants/me billing_interval ---
class TestBillingCheckoutInterval:
    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")
    def test_checkout_month_updates_interval(self, session, pending_tenant):
        r = session.post(f"{API}/billing/checkout",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"},
                         json={"interval": "month"})
        assert r.status_code == 200, r.text
        j = r.json()
        # Iter-8+: Stripe mock mode → URL points to /mock-checkout and session_id is mock_cs_
        if j.get("mock"):
            assert "/mock-checkout?session_id=" in j["url"]
            assert j["session_id"].startswith("mock_cs_")
        else:
            assert j["url"].startswith("https://checkout.stripe.com")
            assert j["session_id"].startswith("cs_test_")

        me = session.get(f"{API}/tenants/me",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert me.status_code == 200
        assert me.json().get("billing_interval") == "month"

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_checkout_year_updates_interval(self, session, pending_tenant):
        r = session.post(f"{API}/billing/checkout",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"},
                         json={"interval": "year"})
        assert r.status_code == 200, r.text
        j = r.json()
        if j.get("mock"):
            assert "/mock-checkout?session_id=" in j["url"]
            assert j["session_id"].startswith("mock_cs_")
        else:
            assert j["url"].startswith("https://checkout.stripe.com")
            assert j["session_id"].startswith("cs_test_")

        me = session.get(f"{API}/tenants/me",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert me.status_code == 200
        assert me.json().get("billing_interval") == "year"


# ------------------- Public tenant endpoints -------------------
class TestPublicTenantEndpoints:
    def test_qr_png(self, session):
        r = session.get(f"{API}/t/{BRIANZA}/qr.png")
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("image/png")
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"

    def test_tenant_lookup_shape(self, session):
        r = session.get(f"{API}/t/{BRIANZA}")
        assert r.status_code == 200
        j = r.json()
        assert j["slug"] == BRIANZA
        assert j.get("status") == "active"
        assert "name" in j
        assert "logo_url" in j
        assert "primary_color" in j
