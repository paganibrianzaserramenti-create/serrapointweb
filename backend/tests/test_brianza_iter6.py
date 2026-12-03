"""
Iteration 6 backend tests — multi-tenant, Stripe test proxy, super admin panel,
per-tenant QR, brand profile (whatsapp/gallery), promotions isolation, webhook rejection,
and general regression as Brianza client.

Runs against EXPO_PUBLIC_BACKEND_URL (public preview URL).
"""
import os
import base64
import io
import random
import string
import time

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://window-care-app.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

BRIANZA = "brianza"
BRIANZA_ADMIN = ("admin@brianzaserramenti.it", "BrianzaAdmin2026!")
BRIANZA_CLIENT = ("cliente@brianzaserramenti.it", "Cliente2026!")
SUPERADMIN = ("superadmin@serramenti.app", "SuperAdmin2026!")


def _rand(n=6):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


# ------------------- shared session-scoped fixtures -------------------
@pytest.fixture(scope="session")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(s, email, password, tenant=None):
    h = {"X-Tenant": tenant} if tenant else {}
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password}, headers=h)
    return r


@pytest.fixture(scope="session")
def brianza_admin_token(session):
    r = _login(session, *BRIANZA_ADMIN, tenant=BRIANZA)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def brianza_client_token(session):
    r = _login(session, *BRIANZA_CLIENT, tenant=BRIANZA)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def super_token(session):
    r = _login(session, *SUPERADMIN)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


# unique tenant created for isolation / Stripe tests — this tenant is ACTIVATED
# (via Stripe test-proxy confirm) so it can be used by classes that assume active
# tenant (super admin patch, promotion isolation, etc.). A separate `pending_tenant`
# fixture is used for the Stripe checkout flow tests.
@pytest.fixture(scope="session")
def _register_business(session):
    def _do():
        suffix = _rand(6)
        company = f"Test Infissi {suffix}"
        email = f"owner_{suffix}@example.com"
        password = "Owner2026!"
        payload = {"company_name": company, "name": "Mario Test",
                   "email": email, "password": password, "phone": "+39 331 0000000"}
        r = session.post(f"{API}/auth/register-business", json=payload)
        assert r.status_code == 200, r.text
        data = r.json()
        return {
            "company": company, "email": email, "password": password,
            "token": data["access_token"], "user": data["user"],
            "slug": data["user"]["tenant"]["slug"], "id": data["user"]["tenant"]["id"],
        }
    return _do


@pytest.fixture(scope="session")
def pending_tenant(_register_business):
    """A brand new tenant still in 'pending' state (no Stripe confirm yet)."""
    return _register_business()


@pytest.fixture(scope="session")
def new_tenant(session, _register_business):
    """A brand new tenant that has been activated via Stripe test-proxy confirm."""
    t = _register_business()
    # Create checkout + confirm to activate
    r = session.post(f"{API}/billing/checkout",
                     headers={"Authorization": f"Bearer {t['token']}"},
                     json={"interval": "year"})
    assert r.status_code == 200, r.text
    sid = r.json()["session_id"]
    if sid.startswith("mock_cs_"):
        c = session.post(f"{API}/billing/mock/complete", json={"session_id": sid, "outcome": "success"},
                         headers={"Authorization": f"Bearer {t['token']}"})
        assert c.status_code == 200, c.text
    r2 = session.get(f"{API}/billing/confirm", params={"session_id": sid},
                     headers={"Authorization": f"Bearer {t['token']}"})
    assert r2.status_code == 200, r2.text
    return t


# ------------------- BACKEND tenant scoping -------------------
class TestTenantScoping:
    def test_brand_without_header_404(self, session):
        r = session.get(f"{API}/brand")
        assert r.status_code == 404

    def test_brand_with_brianza(self, session):
        r = session.get(f"{API}/brand", headers={"X-Tenant": BRIANZA})
        assert r.status_code == 200
        b = r.json()
        assert b.get("company_name") == "Brianza Serramenti"
        assert "tenant" in b
        assert b["tenant"]["slug"] == "brianza"
        assert b["tenant"]["status"] == "active"

    def test_brand_unknown_tenant_404(self, session):
        r = session.get(f"{API}/brand", headers={"X-Tenant": "nonesiste-abc"})
        assert r.status_code == 404

    def test_brianza_client_login_requires_tenant(self, session):
        r = _login(session, *BRIANZA_CLIENT, tenant=BRIANZA)
        assert r.status_code == 200
        tok = r.json()["access_token"]
        me = session.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {tok}"})
        assert me.status_code == 200
        mej = me.json()
        assert mej.get("tenant_id")
        assert mej.get("tenant", {}).get("status") == "active"


# ------------------- register-business & isolation -------------------
class TestRegisterBusinessAndIsolation:
    def test_register_business_returns_pending_tenant(self, pending_tenant):
        assert pending_tenant["user"]["tenant"]["status"] == "pending"
        assert pending_tenant["token"]

    def test_orders_blocked_when_pending(self, session, pending_tenant):
        r = session.get(f"{API}/orders",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 402
        assert r.json().get("detail") == "tenant_blocked"

    def test_auth_me_ok_when_pending(self, session, pending_tenant):
        r = session.get(f"{API}/auth/me",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200

    def test_tenants_me_returns_qr_and_link(self, session, pending_tenant):
        r = session.get(f"{API}/tenants/me",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200
        j = r.json()
        assert j.get("qr_url", "").endswith(f"/api/t/{pending_tenant['slug']}/qr.png")
        assert f"?tenant={pending_tenant['slug']}" in j.get("link", "")

    def test_brand_new_tenant_has_company_name(self, session, pending_tenant):
        r = session.get(f"{API}/brand", headers={"X-Tenant": pending_tenant["slug"]})
        assert r.status_code == 200
        assert r.json().get("company_name") == pending_tenant["company"]


# ------------------- Stripe (test proxy) -------------------
class TestStripe:
    def test_checkout_month(self, session, pending_tenant):
        r = session.post(f"{API}/billing/checkout",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"},
                         json={"interval": "month"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert "/mock-checkout?session_id=" in j["url"] or j["url"].startswith("https://checkout.stripe.com")
        assert j["session_id"].startswith(("mock_cs_", "cs_test_"))
        pending_tenant["_month_session"] = j["session_id"]

    def test_checkout_year(self, session, pending_tenant):
        r = session.post(f"{API}/billing/checkout",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"},
                         json={"interval": "year"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert "/mock-checkout?session_id=" in j["url"] or j["url"].startswith("https://checkout.stripe.com")
        assert j["session_id"].startswith(("mock_cs_", "cs_test_"))
        pending_tenant["_year_session"] = j["session_id"]

    def test_confirm_wrong_session_403(self, session, pending_tenant):
        r = session.get(f"{API}/billing/confirm",
                        params={"session_id": "cs_test_wrong_xxxxxxxxxxxxxx"},
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 403

    def test_confirm_last_session_activates(self, session, pending_tenant):
        last = pending_tenant.get("_year_session")
        assert last, "year checkout must have been created first"
        if last.startswith("mock_cs_"):  # modalità demo: la "carta" viene accettata sulla pagina simulata
            c = session.post(f"{API}/billing/mock/complete", json={"session_id": last, "outcome": "success"},
                             headers={"Authorization": f"Bearer {pending_tenant['token']}"})
            assert c.status_code == 200, c.text
        r = session.get(f"{API}/billing/confirm",
                        params={"session_id": last},
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("status") == "active"
        assert j.get("billing_status") == "trialing"
        assert j.get("trial_end")

    def test_orders_unblocked_after_confirm(self, session, pending_tenant):
        r = session.get(f"{API}/orders",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200

    def test_products_isolated_empty(self, session, pending_tenant):
        r = session.get(f"{API}/products",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200
        assert r.json() == []

    def test_portal_400_on_test_proxy(self, session, pending_tenant):
        r = session.post(f"{API}/billing/portal",
                         headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 400

    def test_billing_status_active(self, session, pending_tenant):
        r = session.get(f"{API}/billing/status",
                        headers={"Authorization": f"Bearer {pending_tenant['token']}"})
        assert r.status_code == 200
        assert r.json().get("status") == "active"


# ------------------- Super admin -------------------
class TestSuperAdmin:
    def test_login_without_tenant_role_superadmin(self, session, super_token):
        me = session.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {super_token}"})
        assert me.status_code == 200
        assert me.json().get("role") == "superadmin"

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_list_tenants(self, session, super_token, new_tenant):
        r = session.get(f"{API}/platform/tenants",
                        headers={"Authorization": f"Bearer {super_token}"})
        assert r.status_code == 200
        arr = r.json()
        by_slug = {t["slug"]: t for t in arr}
        assert BRIANZA in by_slug
        b = by_slug[BRIANZA]
        assert b["status"] == "active"
        assert b.get("billing_exempt") is True
        assert b.get("clients", 0) >= 1
        assert new_tenant["slug"] in by_slug
        nt = by_slug[new_tenant["slug"]]
        assert nt["monthly_cents"] == 50000

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_settings_get_and_put(self, session, super_token):
        r = session.get(f"{API}/platform/settings",
                        headers={"Authorization": f"Bearer {super_token}"})
        assert r.status_code == 200
        s = r.json()
        assert s["default_monthly_cents"] == 50000
        assert s["default_yearly_cents"] == 500000

        # Update to 60000
        r2 = session.put(f"{API}/platform/settings",
                         headers={"Authorization": f"Bearer {super_token}"},
                         json={"default_monthly_cents": 60000})
        assert r2.status_code == 200
        assert r2.json()["default_monthly_cents"] == 60000

        # Reflected in tenants without custom price
        r3 = session.get(f"{API}/platform/tenants",
                         headers={"Authorization": f"Bearer {super_token}"})
        assert r3.status_code == 200
        # find any tenant with no custom monthly price -> should show 60000
        found = False
        for t in r3.json():
            if not t.get("custom_price"):
                assert t["monthly_cents"] == 60000
                found = True
                break
        assert found

        # Restore
        r4 = session.put(f"{API}/platform/settings",
                         headers={"Authorization": f"Bearer {super_token}"},
                         json={"default_monthly_cents": 50000})
        assert r4.status_code == 200
        assert r4.json()["default_monthly_cents"] == 50000

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_patch_custom_price(self, session, super_token, new_tenant):
        r = session.patch(f"{API}/platform/tenants/{new_tenant['id']}",
                          headers={"Authorization": f"Bearer {super_token}"},
                          json={"monthly_cents": 30000, "yearly_cents": 300000})
        assert r.status_code == 200
        j = r.json()
        assert j["monthly_cents"] == 30000
        assert j["yearly_cents"] == 300000
        assert j["custom_price"] is True

    def test_manual_block_flow(self, session, super_token, new_tenant):
        # block
        r = session.patch(f"{API}/platform/tenants/{new_tenant['id']}",
                          headers={"Authorization": f"Bearer {super_token}"},
                          json={"manual_block": True})
        assert r.status_code == 200
        assert r.json()["status"] == "blocked"
        # tenant admin now gets 402
        o = session.get(f"{API}/orders",
                        headers={"Authorization": f"Bearer {new_tenant['token']}"})
        assert o.status_code == 402
        # unblock
        r2 = session.patch(f"{API}/platform/tenants/{new_tenant['id']}",
                           headers={"Authorization": f"Bearer {super_token}"},
                           json={"manual_block": False})
        assert r2.status_code == 200
        assert r2.json()["status"] == "active"

    def test_brianza_admin_cannot_access_platform(self, session, brianza_admin_token):
        r = session.get(f"{API}/platform/tenants",
                        headers={"Authorization": f"Bearer {brianza_admin_token}"})
        assert r.status_code == 403


# ------------------- QR public endpoints -------------------
class TestQR:
    def test_qr_brianza_png(self, session):
        r = session.get(f"{API}/t/{BRIANZA}/qr.png")
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("image/png")
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"

    def test_tenant_lookup(self, session):
        r = session.get(f"{API}/t/{BRIANZA}")
        assert r.status_code == 200
        j = r.json()
        assert j["slug"] == BRIANZA
        assert j["status"] == "active"
        assert "primary_color" in j

    def test_tenant_lookup_missing(self, session):
        r = session.get(f"{API}/t/nonesiste-xyz")
        assert r.status_code == 404


# ------------------- Brand profile & promotions -------------------
PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)


class TestBrandAndPromotions:
    def test_put_whatsapp(self, session, brianza_admin_token):
        r = session.put(f"{API}/brand",
                        headers={"Authorization": f"Bearer {brianza_admin_token}"},
                        json={"whatsapp": "+39 333 0000000"})
        assert r.status_code == 200
        # verify saved via GET
        g = session.get(f"{API}/brand", headers={"X-Tenant": BRIANZA})
        assert g.status_code == 200
        assert g.json().get("whatsapp") == "+39 333 0000000"

    def test_upload_gallery(self, session, brianza_admin_token):
        b64 = base64.b64encode(PNG_1PX).decode()
        r = session.post(f"{API}/brand/upload",
                         headers={"Authorization": f"Bearer {brianza_admin_token}"},
                         json={"image_base64": b64, "kind": "gallery", "mime_type": "image/png"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert isinstance(j.get("gallery"), list) and len(j["gallery"]) >= 1

    def test_upload_promo(self, session, brianza_admin_token):
        b64 = base64.b64encode(PNG_1PX).decode()
        r = session.post(f"{API}/brand/upload",
                         headers={"Authorization": f"Bearer {brianza_admin_token}"},
                         json={"image_base64": b64, "kind": "promo", "mime_type": "image/png"})
        assert r.status_code == 200
        assert "url" in r.json()

    def test_cleanup_brand(self, session, brianza_admin_token):
        r = session.put(f"{API}/brand",
                        headers={"Authorization": f"Bearer {brianza_admin_token}"},
                        json={"gallery": [], "whatsapp": ""})
        assert r.status_code == 200
        g = session.get(f"{API}/brand", headers={"X-Tenant": BRIANZA})
        assert g.json().get("gallery") == []
        assert g.json().get("whatsapp") == ""

    def test_promotion_isolation(self, session, brianza_admin_token,
                                 brianza_client_token, new_tenant):
        # Create promo as Brianza admin
        r = session.post(f"{API}/promotions",
                         headers={"Authorization": f"Bearer {brianza_admin_token}"},
                         json={"title": "TEST_promo_iter6",
                               "subtitle": "sub", "body": "body-test", "active": True})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]

        # Brianza client sees it
        rc = session.get(f"{API}/promotions",
                         headers={"Authorization": f"Bearer {brianza_client_token}"})
        assert rc.status_code == 200
        ids = [p["id"] for p in rc.json()]
        assert pid in ids

        # New tenant admin does not see it
        rn = session.get(f"{API}/promotions",
                         headers={"Authorization": f"Bearer {new_tenant['token']}"})
        assert rn.status_code == 200
        assert pid not in [p["id"] for p in rn.json()]

        # Delete
        rd = session.delete(f"{API}/promotions/{pid}",
                            headers={"Authorization": f"Bearer {brianza_admin_token}"})
        assert rd.status_code == 200
        rc2 = session.get(f"{API}/promotions",
                          headers={"Authorization": f"Bearer {brianza_client_token}"})
        assert pid not in [p["id"] for p in rc2.json()]


# ------------------- Stripe webhook rejection -------------------
class TestStripeWebhook:
    def test_invalid_body_rejected(self, session):
        r = session.post(f"{API}/stripe/webhook", data="not-json",
                         headers={"Content-Type": "application/json"})
        assert r.status_code == 400

    def test_missing_signature_rejected(self, session):
        r = session.post(f"{API}/stripe/webhook", json={"id": "evt_fake_xxx"})
        assert r.status_code == 400


# ------------------- Regression as Brianza client -------------------
class TestBrianzaClientRegression:
    def _h(self, tok):
        return {"Authorization": f"Bearer {tok}"}

    def test_notifications(self, session, brianza_client_token):
        r = session.get(f"{API}/notifications", headers=self._h(brianza_client_token))
        assert r.status_code == 200
        body = r.json()
        # Endpoint returns {items: [...], unread_count: int}
        assert isinstance(body, dict) and isinstance(body.get("items"), list)

    def test_orders(self, session, brianza_client_token):
        r = session.get(f"{API}/orders", headers=self._h(brianza_client_token))
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_products(self, session, brianza_client_token):
        r = session.get(f"{API}/products", headers=self._h(brianza_client_token))
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_care_guides(self, session, brianza_client_token):
        r = session.get(f"{API}/care-guides", headers=self._h(brianza_client_token))
        assert r.status_code == 200
        body = r.json()
        # Backend returns a dict keyed by product_type (finestra, portafinestra, ...)
        assert isinstance(body, dict) and len(body) >= 1
