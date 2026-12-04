import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const ACCESS = "brz_access_token";
const REFRESH = "brz_refresh_token";

const webStore = {
  get: (k: string) => Promise.resolve(typeof window !== "undefined" ? window.localStorage.getItem(k) : null),
  set: (k: string, v: string) => {
    if (typeof window !== "undefined") window.localStorage.setItem(k, v);
    return Promise.resolve();
  },
  del: (k: string) => {
    if (typeof window !== "undefined") window.localStorage.removeItem(k);
    return Promise.resolve();
  },
};

export const tokens = {
  getAccess: () => (Platform.OS === "web" ? webStore.get(ACCESS) : SecureStore.getItemAsync(ACCESS)),
  getRefresh: () => (Platform.OS === "web" ? webStore.get(REFRESH) : SecureStore.getItemAsync(REFRESH)),
  save: async (a: string, r: string) => {
    if (Platform.OS === "web") {
      await webStore.set(ACCESS, a);
      await webStore.set(REFRESH, r);
    } else {
      await SecureStore.setItemAsync(ACCESS, a);
      await SecureStore.setItemAsync(REFRESH, r);
    }
  },
  clear: async () => {
    if (Platform.OS === "web") {
      await webStore.del(ACCESS);
      await webStore.del(REFRESH);
    } else {
      await SecureStore.deleteItemAsync(ACCESS);
      await SecureStore.deleteItemAsync(REFRESH);
    }
  },
};

const BASE = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");
/** URL assoluto di una risorsa servita dal backend (es. immagine QR): il sito web non inoltra /api. */
export const backendUrl = (path: string) => `${BASE}${path}`;

// ---- Tenant (azienda) corrente: selezionata da QR / link / codice, persistita localmente ----
const TENANT_KEY = "brz_tenant_slug";
let tenantSlug: string | null = null;
export const tenant = {
  get: () => tenantSlug,
  load: async () => {
    tenantSlug = Platform.OS === "web" ? await webStore.get(TENANT_KEY) : await SecureStore.getItemAsync(TENANT_KEY);
    return tenantSlug;
  },
  set: async (slug: string | null) => {
    tenantSlug = slug ? slug.toLowerCase().trim() : null;
    if (Platform.OS === "web") return tenantSlug ? webStore.set(TENANT_KEY, tenantSlug) : webStore.del(TENANT_KEY);
    return tenantSlug ? SecureStore.setItemAsync(TENANT_KEY, tenantSlug) : SecureStore.deleteItemAsync(TENANT_KEY);
  },
};

// ---- Telemetria anonima per il pannello generale: installazioni (per dispositivo) e aperture da QR ----
const DEVICE_KEY = "brz_device_id";
const store = { get: (k: string) => (Platform.OS === "web" ? webStore.get(k) : SecureStore.getItemAsync(k)), set: (k: string, v: string) => (Platform.OS === "web" ? webStore.set(k, v) : SecureStore.setItemAsync(k, v)) };
export const telemetry = {
  hit: async (slug: string, kind: "qr_open" | "install" | "open") => {
    try {
      let device_id = await store.get(DEVICE_KEY);
      if (!device_id) {
        device_id = `${Platform.OS}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        await store.set(DEVICE_KEY, device_id);
      }
      if (kind === "install") {
        const flag = `brz_installed_${slug}`;
        if (await store.get(flag)) return;
        await store.set(flag, "1");
      }
      await fetch(`${BASE}/api/t/${encodeURIComponent(slug)}/hit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, device_id }) });
    } catch {
      // telemetria best-effort: mai bloccare l'app
    }
  },
};

/** Chiamato quando il backend risponde 402 tenant_blocked (abbonamento non attivo). */
let onTenantBlocked: (() => void) | null = null;
export function setTenantBlockedHandler(fn: (() => void) | null) {
  onTenantBlocked = fn;
}

export async function apiFetch(path: string, init: RequestInit = {}, retry = true): Promise<any> {
  const access = await tokens.getAccess();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) || {}),
  };
  if (access) headers["Authorization"] = `Bearer ${access}`;
  if (tenantSlug) headers["X-Tenant"] = tenantSlug;

  const res = await fetch(`${BASE}/api${path}`, { ...init, headers });

  if (res.status === 402) {
    onTenantBlocked?.();
    throw new Error("Abbonamento non attivo");
  }

  if (res.status === 401 && retry && !path.startsWith("/auth/login") && !path.startsWith("/auth/register")) {
    const refresh = await tokens.getRefresh();
    if (refresh) {
      const rr = await fetch(`${BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (rr.ok) {
        const data = await rr.json();
        await tokens.save(data.access_token, data.refresh_token);
        return apiFetch(path, init, false);
      }
    }
    await tokens.clear();
    throw new Error("Sessione scaduta");
  }

  if (!res.ok) {
    let msg = `Errore ${res.status}`;
    try {
      const j = await res.json();
      const d = j.detail;
      // Errori di validazione (422): FastAPI restituisce una lista → testo leggibile
      if (Array.isArray(d)) msg = d.map((e: any) => `${(e.loc || []).slice(1).join(".") || "campo"}: ${e.msg}`).join("\n");
      else if (typeof d === "string") msg = d;
      else if (d && typeof d === "object") msg = d.message || d.error || JSON.stringify(d);
    } catch {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  register: (b: any) => apiFetch("/auth/register", { method: "POST", body: JSON.stringify(b) }),
  login: (b: any) => apiFetch("/auth/login", { method: "POST", body: JSON.stringify(b) }),
  me: () => apiFetch("/auth/me"),

  listServiceRequests: () => apiFetch("/services/requests"),
  createServiceRequest: (b: any) =>
    apiFetch("/services/requests", { method: "POST", body: JSON.stringify(b) }),
  updateServiceStatus: (id: string, b: any) =>
    apiFetch(`/services/requests/${id}/status`, { method: "PUT", body: JSON.stringify(b) }),

  aiDiagnose: (b: any) => apiFetch("/ai/diagnose", { method: "POST", body: JSON.stringify(b) }),

  listReferrals: () => apiFetch("/referrals"),
  createReferral: (b: any) => apiFetch("/referrals", { method: "POST", body: JSON.stringify(b) }),
  updateReferralStatus: (id: string, b: any) =>
    apiFetch(`/referrals/${id}/status`, { method: "PUT", body: JSON.stringify(b) }),

  listPromotions: () => apiFetch("/promotions"),
  createPromotion: (b: any) => apiFetch("/promotions", { method: "POST", body: JSON.stringify(b) }),
  deletePromotion: (id: string) => apiFetch(`/promotions/${id}`, { method: "DELETE" }),

  listProducts: () => apiFetch("/products"),
  careGuides: () => apiFetch("/care-guides"),
  listFaqs: () => apiFetch("/faqs"),

  adminStats: () => apiFetch("/admin/stats"),
  adminUsers: () => apiFetch("/admin/users"),

  listOrders: () => apiFetch("/orders"),
  getOrder: (id: string) => apiFetch(`/orders/${id}`),
  createOrder: (b: any) => apiFetch("/orders", { method: "POST", body: JSON.stringify(b) }),
  updateOrder: (id: string, b: any) => apiFetch(`/orders/${id}`, { method: "PUT", body: JSON.stringify(b) }),

  listNotifications: () => apiFetch("/notifications"),
  markNotificationsRead: () => apiFetch("/notifications/read", { method: "PUT" }),

  analyzeInvoice: (b: any) => apiFetch("/invoices/analyze", { method: "POST", body: JSON.stringify(b) }),
  confirmInvoice: (b: any) => apiFetch("/invoices/confirm", { method: "POST", body: JSON.stringify(b) }),
  updateProduct: (id: string, b: any) => apiFetch(`/products/${id}`, { method: "PUT", body: JSON.stringify(b) }),
  deleteProduct: (id: string) => apiFetch(`/products/${id}`, { method: "DELETE" }),

  getBrand: () => apiFetch("/brand"),
  getEmailSettings: () => apiFetch("/brand/email"),
  updateEmailSettings: (b: any) => apiFetch("/brand/email", { method: "PUT", body: JSON.stringify(b) }),
  testEmailSettings: (to?: string) => apiFetch("/brand/email/test", { method: "POST", body: JSON.stringify({ to: to || null }) }),
  updateBrand: (b: any) => apiFetch("/brand", { method: "PUT", body: JSON.stringify(b) }),
  uploadBrandImage: (b: any) => apiFetch("/brand/upload", { method: "POST", body: JSON.stringify(b) }),

  socialPosts: () => apiFetch("/social/posts"),
  socialConfig: () => apiFetch("/social/config"),
  updateSocialConfig: (b: any) => apiFetch("/social/config", { method: "PUT", body: JSON.stringify(b) }),
  socialConnect: (b: any) => apiFetch("/social/connect", { method: "POST", body: JSON.stringify(b) }),
  socialTest: () => apiFetch("/social/test", { method: "POST" }),

  registerPush: (b: any) => apiFetch("/register-push", { method: "POST", body: JSON.stringify(b) }),

  tenantLookup: (slug: string) => apiFetch(`/t/${encodeURIComponent(slug)}`),
  registerBusiness: (b: any) => apiFetch("/auth/register-business", { method: "POST", body: JSON.stringify(b) }),
  myTenant: () => apiFetch("/tenants/me"),
  billingCheckout: () => apiFetch("/billing/checkout", { method: "POST", body: JSON.stringify({}) }),
  billingConfirm: (sessionId: string) => apiFetch(`/billing/confirm?session_id=${encodeURIComponent(sessionId)}`),
  billingPortal: () => apiFetch("/billing/portal", { method: "POST" }),
  billingStatus: () => apiFetch("/billing/status"),
  billingMockComplete: (session_id: string, outcome: "success" | "declined") => apiFetch("/billing/mock/complete", { method: "POST", body: JSON.stringify({ session_id, outcome }) }),
  billingSimulate: (event: "paid" | "payment_failed" | "canceled") => apiFetch("/billing/simulate", { method: "POST", body: JSON.stringify({ event }) }),
  platformSimulate: (id: string, event: "paid" | "payment_failed" | "canceled") => apiFetch(`/platform/tenants/${id}/simulate`, { method: "POST", body: JSON.stringify({ event }) }),
  platformTenants: () => apiFetch("/platform/tenants"),
  platformStats: () => apiFetch("/platform/stats"),
  platformPatchTenant: (id: string, b: any) => apiFetch(`/platform/tenants/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  platformSettings: () => apiFetch("/platform/settings"),
  platformUpdateSettings: (b: any) => apiFetch("/platform/settings", { method: "PUT", body: JSON.stringify(b) }),
};
