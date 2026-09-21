import { View, Text, StyleSheet } from "react-native";
import { colors, fonts, spacing } from "../theme";

export function fmtDate(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
}

export function OrderProgressBar({ progress, inverse }: { progress: number; inverse?: boolean }) {
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return (
    <View style={[styles.track, inverse && { backgroundColor: "rgba(255,255,255,0.18)" }]}>
      <View style={[styles.fill, { width: `${pct}%` }]} />
    </View>
  );
}

export function OrderStatusLabel({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string }> = {
    in_corso: { label: "In corso", color: colors.brand },
    completato: { label: "Completato", color: colors.success },
    annullato: { label: "Annullato", color: colors.muted },
  };
  const s = map[status] || map.in_corso;
  return <Text style={[styles.status, { color: s.color }]}>{s.label}</Text>;
}

const styles = StyleSheet.create({
  track: { height: 4, backgroundColor: colors.surfaceTertiary, overflow: "hidden", marginTop: spacing.md },
  fill: { height: 4, backgroundColor: colors.brand },
  status: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase" },
});
