import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme, type ViewStyle, type TextStyle, type ImageStyle } from "react-native";

export type ColorScheme = "light" | "dark";

const light = {
  // Surfaces
  surface: "#F9F8F6",
  onSurface: "#2A2624",
  surfaceSecondary: "#F1EFEA",
  onSurfaceSecondary: "#3A3532",
  surfaceTertiary: "#E5E1DA",
  onSurfaceTertiary: "#4A4541",
  surfaceInverse: "#2A2624",
  onSurfaceInverse: "#F9F8F6",
  muted: "#7A736E",

  // Brand
  brand: "#C25946",
  onBrand: "#FFFFFF",
  brandPrimary: "#C25946",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#E8A296",
  onBrandSecondary: "#2A2624",
  brandTertiary: "#F4DBD7",
  onBrandTertiary: "#993B2B",

  // Status
  success: "#4A5D23",
  onSuccess: "#FFFFFF",
  warning: "#D4A373",
  onWarning: "#2A2624",
  error: "#9B2C2C",
  onError: "#FFFFFF",
  info: "#6B705C",
  onInfo: "#FFFFFF",

  // Lines
  border: "#E5E1DA",
  borderStrong: "#CFC9C0",
  divider: "#E5E1DA",
};

export type ThemeColors = typeof light;

export const defaultScheme = "light" satisfies ColorScheme;
export const themes: { light: ThemeColors; dark?: ThemeColors } = { light };

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
};

export const radius = { sm: 0, md: 0, lg: 4, pill: 999 };

export const fonts = {
  display: "CormorantGaramond_500Medium",
  displayBold: "CormorantGaramond_700Bold",
  body: "Inter_400Regular",
  bodyMedium: "Inter_500Medium",
  bodySemi: "Inter_600SemiBold",
};

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}
setColorScheme?.(themes.dark ? null : defaultScheme);

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const scheme: ColorScheme = system === "dark" && themes.dark ? "dark" : system === "light" ? "light" : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function makeStyles<T extends NamedStyles<T> | NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const colors = light;

function hexToRgb(hex: string) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r: number, g: number, b: number) {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
}
export function mix(hex: string, target: string, ratio: number) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  return rgbToHex(a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio);
}
export function isLight(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return (r * 299 + g * 587 + b * 114) / 1000 > 160;
}

/** Applica i colori del brand al tema (da chiamare PRIMA del primo render delle schermate). */
export function applyBrandColors(primary?: string | null, dark?: string | null) {
  const p = /^#[0-9a-fA-F]{6}$/.test(primary || "") ? (primary as string) : "#C25946";
  const d = /^#[0-9a-fA-F]{6}$/.test(dark || "") ? (dark as string) : "#2A2624";
  const onP = isLight(p) ? d : "#FFFFFF";
  Object.assign(light, {
    brand: p,
    onBrand: onP,
    brandPrimary: p,
    onBrandPrimary: onP,
    brandSecondary: mix(p, "#FFFFFF", 0.45),
    onBrandSecondary: d,
    brandTertiary: mix(p, "#FFFFFF", 0.82),
    onBrandTertiary: mix(p, "#000000", 0.25),
    onSurface: d,
    onSurfaceSecondary: mix(d, "#FFFFFF", 0.1),
    onSurfaceTertiary: mix(d, "#FFFFFF", 0.2),
    surfaceInverse: d,
    onWarning: d,
  });
}
