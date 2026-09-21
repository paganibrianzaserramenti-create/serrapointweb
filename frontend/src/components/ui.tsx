import React from "react";
import { Pressable, StyleSheet, Text, View, ActivityIndicator, ViewStyle } from "react-native";
import { colors, fonts, radius, spacing } from "../theme";

type Props = {
  title: string;
  onPress?: () => void;
  variant?: "primary" | "outline" | "ghost";
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  style?: ViewStyle;
};

export function BrandButton({ title, onPress, variant = "primary", disabled, loading, testID, style }: Props) {
  const isPrimary = variant === "primary";
  const isOutline = variant === "outline";
  return (
    <Pressable
      testID={testID}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        isPrimary && { backgroundColor: colors.brand },
        isOutline && { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.onSurface },
        variant === "ghost" && { backgroundColor: "transparent" },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? colors.onBrand : colors.onSurface} />
      ) : (
        <Text
          style={[
            styles.label,
            { color: isPrimary ? colors.onBrand : colors.onSurface },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 52,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  label: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
});

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.divider }} />;
}
