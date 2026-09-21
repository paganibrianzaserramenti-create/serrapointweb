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

export async function apiFetch(path: string, init: RequestInit = {}, retry = true): Promise<any> {
  const access = await tokens.getAccess();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) || {}),
  };
  if (access) headers["Authorization"] = `Bearer ${access}`;

  const res = await fetch(`${BASE}/api${path}`, { ...init, headers });

  if (res.status === 401 && retry) {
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
      msg = j.detail || msg;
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
  updateBrand: (b: any) => apiFetch("/brand", { method: "PUT", body: JSON.stringify(b) }),
  uploadBrandImage: (b: any) => apiFetch("/brand/upload", { method: "POST", body: JSON.stringify(b) }),

  socialPosts: () => apiFetch("/social/posts"),
  socialConfig: () => apiFetch("/social/config"),
  updateSocialConfig: (b: any) => apiFetch("/social/config", { method: "PUT", body: JSON.stringify(b) }),
  socialConnect: (b: any) => apiFetch("/social/connect", { method: "POST", body: JSON.stringify(b) }),
  socialTest: () => apiFetch("/social/test", { method: "POST" }),

  registerPush: (b: any) => apiFetch("/register-push", { method: "POST", body: JSON.stringify(b) }),
};
