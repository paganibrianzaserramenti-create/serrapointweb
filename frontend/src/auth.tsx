import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, tokens } from "./api";

export type User = {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: "client" | "admin";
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

  const login = async (email: string, password: string) => {
    const data = await api.login({ email, password });
    await tokens.save(data.access_token, data.refresh_token);
    setUser(data.user);
  };
  const register = async (payload: any) => {
    const data = await api.register(payload);
    await tokens.save(data.access_token, data.refresh_token);
    setUser(data.user);
  };
  const logout = async () => {
    await tokens.clear();
    setUser(null);
  };

  return (
    <AuthCtx.Provider value={{ user, loading, login, register, logout, refresh }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside provider");
  return c;
}
