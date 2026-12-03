import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "./api";
import { applyBrandColors } from "./theme";

export type ProductType = { key: string; label: string; icon?: string; title?: string; usage: string[]; maintenance: string[]; maintenance_interval_months?: number };
export type OrderPhase = { key: string; day: number; title: string; body: string; icon?: string; repeat_every_days?: number };
export type RecurringMessage = { enabled: boolean; every_days: number; title: string; body: string };

export type Brand = {
  company_name: string;
  tagline: string;
  welcome_message: string;
  logo_url: string;
  hero_image_url: string;
  primary_color: string;
  dark_color: string;
  phone: string;
  email: string;
  address: string;
  website: string;
  hours: string;
  notification_signature: string;
  whatsapp: string;
  gallery: string[];
  product_types: ProductType[];
  order_phases: OrderPhase[];
  recurring_message: RecurringMessage;
  tenant?: { slug: string; name: string; status: string };
};

export const DEFAULT_BRAND: Brand = {
  company_name: "SerraPoint",
  tagline: "",
  welcome_message: "Accedi al tuo servizio di manutenzione.",
  logo_url: "",
  hero_image_url: "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg",
  primary_color: "#C25946",
  dark_color: "#2A2624",
  phone: "",
  email: "",
  address: "",
  website: "",
  hours: "",
  notification_signature: "",
  recurring_message: { enabled: false, every_days: 30, title: "Come va con i tuoi serramenti?", body: "" },
  whatsapp: "",
  gallery: [],
  order_phases: [],
  product_types: [
    { key: "finestra", label: "Finestra", icon: "layout", usage: [], maintenance: [] },
    { key: "portafinestra", label: "Portafinestra", icon: "columns", usage: [], maintenance: [] },
    { key: "pergola", label: "Pergola", icon: "sun", usage: [], maintenance: [] },
    { key: "vetrata", label: "Vetrata", icon: "square", usage: [], maintenance: [] },
  ],
};

const BASE = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");

/** Converte gli URL relativi (/api/brand/files/..) in URL assoluti. */
export function assetUrl(url?: string | null): string {
  if (!url) return "";
  return url.startsWith("/") ? `${BASE}${url}` : url;
}

type Ctx = { brand: Brand; loaded: boolean; refresh: () => Promise<Brand>; setBrand: (b: Brand) => void };
const BrandContext = createContext<Ctx>({ brand: DEFAULT_BRAND, loaded: false, refresh: async () => DEFAULT_BRAND, setBrand: () => {} });

export async function loadBrand(): Promise<Brand> {
  const b = { ...DEFAULT_BRAND, ...(await api.getBrand()) } as Brand;
  applyBrandColors(b.primary_color, b.dark_color);
  return b;
}

export function BrandProvider({ initial, children }: { initial: Brand; children: React.ReactNode }) {
  const [brand, setBrandState] = useState<Brand>(initial);

  const setBrand = useCallback((b: Brand) => {
    applyBrandColors(b.primary_color, b.dark_color);
    setBrandState({ ...DEFAULT_BRAND, ...b });
  }, []);

  const refresh = useCallback(async () => {
    const b = await loadBrand();
    setBrandState(b);
    return b;
  }, []);

  useEffect(() => {
    applyBrandColors(initial.primary_color, initial.dark_color);
  }, [initial]);

  return <BrandContext.Provider value={{ brand, loaded: true, refresh, setBrand }}>{children}</BrandContext.Provider>;
}

export function useBrand() {
  return useContext(BrandContext);
}

export function productIcon(brand: Brand, key: string): string {
  return brand.product_types.find((t) => t.key === key)?.icon || "layout";
}
