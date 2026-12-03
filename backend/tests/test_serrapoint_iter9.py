"""
Iteration 9 backend tests — SerraPoint.
Covers new endpoints/behaviours introduced in iter 8+9:
 - Superadmin /platform/tenants/{id}/simulate (403 for tenant admin)
 - /platform/stats extended shape (mrr/arr/trial_mrr/plans/months/telemetry/signups...)
 - /platform/settings exposes stripe_mode; tenant.stripe_mode present in listing
 - Dynamic pricing via PATCH custom_monthly_fee/custom_yearly_fee → reflected in checkout amount_cents
 - admin_status segmented control: auto/active/trial/paused → status/billing_exempt/manual_block
 - Telemetry POST /api/t/{slug}/hit (install / qr_open / errors) and per-tenant fields in /platform/tenants
 - Regression: mock checkout amount_cents, /billing/confirm status.
"""
import os
import random
import string
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

BRIANZA = "brianza"
SUPERADMIN = ("superadmin@serramenti.app", "SuperAdmin2026!")


def _rand(n=6):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


# ------------------------- Fixtures -------------------------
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


def _super_h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def _admin_h(token, slug):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "X-Tenant": slug}


@pytest.fixture(scope="module")
def new_tenant(session):
    suffix = _rand()
    company = f"TEST_Iter9_{suffix}"
    email = f"test-iter9-{suffix}@example.com"
    r = session.post(f"{API}/auth/register-business", json={
        "company_name": company, "name": "Owner Iter9",
        "email": email, "password": "Iter9Pass2026!", "phone": "+39 331 0000000",
    })
    assert r.status_code == 200, r.text
    d = r.json()
    return {
        "token": d["access_token"],
        "tenant_id": d["user"]["tenant"]["id"],
        "slug": d["user"]["tenant"]["slug"],
        "email": email,
    }


# ------------------------- Superadmin simulate (RBAC) -------------------------
class TestSuperadminSimulate:
    def test_superadmin_simulate_paid(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.post(f"{API}/platform/tenants/{tid}/simulate",
                         json={"event": "paid"}, headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active"
        assert j["billing_status"] == "active"

    def test_superadmin_simulate_payment_failed(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.post(f"{API}/platform/tenants/{tid}/simulate",
                         json={"event": "payment_failed"}, headers=_super_h(super_token))
        assert r.status_code == 200
        j = r.json()
        assert j["status"] == "blocked"
        assert j["billing_status"] == "past_due"

    def test_superadmin_simulate_canceled(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.post(f"{API}/platform/tenants/{tid}/simulate",
                         json={"event": "canceled"}, headers=_super_h(super_token))
        assert r.status_code == 200
        j = r.json()
        assert j["status"] == "blocked"
        assert j["has_subscription"] is False

    def test_tenant_admin_cannot_call_platform_simulate(self, session):
        """Use an active tenant admin (Brianza, billing_exempt) so we bypass the
        /api/... 402 blocked guard and actually reach the superadmin RBAC 403.
        Brianza is not altered because 403 short-circuits before any DB write."""
        r_login = session.post(f"{API}/auth/login",
                               json={"email": "admin@brianzaserramenti.it", "password": "BrianzaAdmin2026!"},
                               headers={"X-Tenant": BRIANZA})
        assert r_login.status_code == 200, r_login.text
        admin_token = r_login.json()["access_token"]
        tenant_id = r_login.json()["user"]["tenant_id"]
        r = session.post(f"{API}/platform/tenants/{tenant_id}/simulate",
                         json={"event": "paid"}, headers=_admin_h(admin_token, BRIANZA))
        assert r.status_code == 403, r.text


# ------------------------- Platform stats shape -------------------------
class TestPlatformStats:
    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")
    def test_stats_shape_and_totals(self, session, super_token):
        r = session.get(f"{API}/platform/stats", headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        expected_keys = {
            "mrr_cents", "arr_cents", "trial_mrr_cents",
            "paying", "trialing", "exempt", "blocked", "pending",
            "plans", "total_tenants", "total_clients",
            "signups_this_month", "clients_this_month",
            "months", "telemetry",
        }
        missing = expected_keys - set(j.keys())
        assert not missing, f"missing keys: {missing}"

        # arr = mrr * 12
        assert j["arr_cents"] == j["mrr_cents"] * 12
        # plans dict
        assert isinstance(j["plans"], dict)
        assert "month" in j["plans"] and "year" in j["plans"]
        # months → 12 entries with keys
        assert isinstance(j["months"], list) and len(j["months"]) == 12
        for m in j["months"]:
            assert {"month", "label", "tenants", "clients"}.issubset(m.keys())
        # telemetry totals
        tk = {"qr_opens", "installs", "active_clients_30d", "interactions"}
        assert tk.issubset(set(j["telemetry"].keys())), j["telemetry"]

    def test_settings_stripe_mode_mock(self, session, super_token):
        r = session.get(f"{API}/platform/settings", headers=_super_h(super_token))
        assert r.status_code == 200
        assert r.json().get("stripe_mode") == "mock"

    def test_tenants_have_stripe_mode(self, session, super_token):
        r = session.get(f"{API}/platform/tenants", headers=_super_h(super_token))
        assert r.status_code == 200
        arr = r.json()
        assert arr and all(t.get("stripe_mode") == "mock" for t in arr)


# ------------------------- Dynamic pricing -------------------------
class TestDynamicPricing:
    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")
    def test_set_custom_fee_and_reflected_in_checkout(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        # Set custom pricing via aliases (EUR)
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"custom_monthly_fee": 200, "custom_yearly_fee": 2000},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["monthly_cents"] == 20000
        assert j["yearly_cents"] == 200000
        assert j["custom_price"] is True
        assert abs(float(j["custom_monthly_fee"]) - 200.0) < 0.001
        assert abs(float(j["custom_yearly_fee"]) - 2000.0) < 0.001

        # Ensure the tenant is not blocked so it can call /billing/checkout.
        # Prior tests may have left it in canceled/blocked state.
        r_status = session.patch(f"{API}/platform/tenants/{tid}",
                                 json={"admin_status": "auto"},
                                 headers=_super_h(super_token))
        assert r_status.status_code == 200

        # New tenant admin runs checkout month → amount_cents = 20000
        r2 = session.post(f"{API}/billing/checkout", json={"interval": "month"},
                          headers=_admin_h(new_tenant["token"], new_tenant["slug"]))
        assert r2.status_code == 200, r2.text
        d = r2.json()
        assert d.get("mock") is True
        assert d.get("amount_cents") == 20000
        assert d.get("interval") == "month"

    @pytest.mark.skip(reason="obsolete since iter11: monthly/yearly pricing replaced by amount/period_days; covered by test_serrapoint_iter11.py")

    def test_reset_pricing_to_default(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"monthly_cents": 0, "yearly_cents": 0},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["monthly_cents"] == 50000
        assert j["yearly_cents"] == 500000
        assert j["custom_price"] is False


# ------------------------- admin_status segmented control -------------------------
class TestAdminStatusControl:
    def test_admin_status_paused_blocks(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"admin_status": "paused"},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "blocked"
        assert j["admin_status"] == "paused"
        assert j["manual_block"] is True

    def test_admin_status_active_exempt(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"admin_status": "active"},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active"
        assert j["billing_exempt"] is True
        assert j["admin_status"] == "active"

    def test_admin_status_trial(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"admin_status": "trial"},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active"
        assert j["billing_status"] == "trialing"
        assert j["admin_status"] == "trial"
        assert j.get("trial_end")
        end = datetime.fromisoformat(j["trial_end"].replace("Z", "+00:00"))
        delta = (end - datetime.now(timezone.utc)).days
        assert 12 <= delta <= 14

    def test_admin_status_auto_clears_admin_trial(self, session, super_token, new_tenant):
        tid = new_tenant["tenant_id"]
        r = session.patch(f"{API}/platform/tenants/{tid}",
                          json={"admin_status": "auto"},
                          headers=_super_h(super_token))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["billing_exempt"] is False
        assert j["manual_block"] is False
        assert j["admin_status"] == "auto"
        # After clearing admin_trial with no other sub → pending
        assert j["status"] in ("pending", "active", "blocked")  # depends on sub state


# ------------------------- Telemetry -------------------------
class TestTelemetry:
    def test_install_unknown_slug_404(self, session):
        r = session.post(f"{API}/t/nonesiste-xyz-9999/hit",
                         json={"kind": "install", "device_id": "dev-x"})
        assert r.status_code == 404

    def test_install_missing_device_id_400(self, session):
        r = session.post(f"{API}/t/{BRIANZA}/hit", json={"kind": "install"})
        assert r.status_code == 400

    def test_install_new_then_repeat(self, session, super_token):
        dev = f"test-dev-{_rand(8)}"
        # baseline installs count
        pre = session.get(f"{API}/platform/tenants", headers=_super_h(super_token)).json()
        pre_brianza = next(t for t in pre if t["slug"] == BRIANZA)
        pre_installs = int(pre_brianza.get("telemetry", {}).get("installs", 0))
        pre_qr = int(pre_brianza.get("telemetry", {}).get("qr_opens", 0))

        r1 = session.post(f"{API}/t/{BRIANZA}/hit", json={"kind": "install", "device_id": dev})
        assert r1.status_code == 201, r1.text
        j1 = r1.json()
        assert j1["ok"] is True and j1["new"] is True

        r2 = session.post(f"{API}/t/{BRIANZA}/hit", json={"kind": "install", "device_id": dev})
        assert r2.status_code == 201
        assert r2.json()["new"] is False

        r3 = session.post(f"{API}/t/{BRIANZA}/hit", json={"kind": "qr_open", "device_id": dev})
        assert r3.status_code == 201

        # Verify /platform/tenants incremented
        post = session.get(f"{API}/platform/tenants", headers=_super_h(super_token)).json()
        post_brianza = next(t for t in post if t["slug"] == BRIANZA)
        assert post_brianza["telemetry"]["installs"] >= pre_installs + 1
        assert post_brianza["telemetry"]["qr_opens"] >= pre_qr + 1
        # per-tenant telemetry shape
        tkeys = {"qr_opens", "installs", "opens_30d", "clients", "active_clients_30d", "interactions"}
        assert tkeys.issubset(set(post_brianza["telemetry"].keys()))


# ------------------------- Cleanup: leave a benign trace -------------------------
@pytest.fixture(scope="module", autouse=True)
def _cleanup(new_tenant, session, super_token):
    yield
    try:
        session.patch(f"{API}/platform/tenants/{new_tenant['tenant_id']}",
                      json={"admin_status": "paused"},
                      headers=_super_h(super_token))
    except Exception:
        pass
