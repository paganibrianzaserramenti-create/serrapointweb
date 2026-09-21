import { useMemo } from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";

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
  const scheme: ColorScheme = system && themes[system] ? system : defaultScheme;
  return { scheme, colors: themes[scheme] ?? themes.light };
}

export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  factory: (colors: ThemeColors) => T & StyleSheet.NamedStyles<any>,
): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}

export const colors = light;
