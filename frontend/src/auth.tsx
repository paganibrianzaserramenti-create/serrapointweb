import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, tokens, tenant, setTenantBlockedHandler } from "./api";

export type User = {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: "client" | "admin" | "superadmin";
  tenant_id?: string | null;
  tenant?: {
    id: string;
    slug: string;
    name: string;
    status: "active" | "blocked" | "pending";
    billing_status?: string | null;
    billing_exempt?: boolean;
    monthly_cents: number;
    yearly_cents: number;
    trial_end?: string | null;
    current_period_end?: string | null;
    has_subscription?: boolean;
    billing_interval?: "month" | "year" | null;
    stripe_mode?: "mock" | "emergent-test" | "live";
  };
  referral_code: string;
  reward_points: number;
  contract_status: string;
  contract_expires: string | null;
};

type Ctx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: any) => Promise<void>;
  registerBusiness: (data: any) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const access = await tokens.getAccess();
      if (access) await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  // 402 dal backend (abbonamento non attivo) -> ricarica /me così il Gate mostra la schermata di blocco
  useEffect(() => {
    setTenantBlockedHandler(() => {
      refresh();
    });
    return () => setTenantBlockedHandler(null);
  }, [refresh]);

  const login = async (email: string, password: string) => {
    const data = await api.login({ email, password });
    await tokens.save(data.access_token, data.refresh_token);
    if (data.user?.role === "superadmin") await tenant.set(null);
    await refresh();
  };
  const registerBusiness = async (payload: any) => {
    const data = await api.registerBusiness(payload);
    await tokens.save(data.access_token, data.refresh_token);
    if (data.user?.tenant?.slug) await tenant.set(data.user.tenant.slug);
    setUser(data.user);
  };
  const register = async (payload: any) => {
    const data = await api.register(payload);
    await tokens.save(data.access_token, data.refresh_token);
    await refresh();
  };
  const logout = async () => {
    await tokens.clear();
    setUser(null);
  };

  return (
    <AuthCtx.Provider value={{ user, loading, login, register, registerBusiness, logout, refresh }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside provider");
  return c;
}
