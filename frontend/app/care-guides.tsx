import { useMemo, useState, useEffect } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";

export default function CareGuides() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { brand } = useBrand();
  const TYPES = brand.product_types;
  const params = useLocalSearchParams<{ type?: string }>();
  const { data } = useQuery({ queryKey: ["care"], queryFn: api.careGuides });
  const [active, setActive] = useState<string>(params.type || TYPES[0]?.key || "finestra");

  useEffect(() => {
    if (params.type) setActive(String(params.type));
  }, [params.type]);

  const guide = data?.[active];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="care-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Guide d'uso</Text>
        <View style={{ width: 32 }} />
      </View>

      <View style={styles.chipRowWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {TYPES.map((t) => (
            <Pressable
              key={t.key}
              testID={`guide-tab-${t.key}`}
              onPress={() => setActive(t.key)}
              style={[styles.chip, active === t.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, active === t.key && styles.chipTextActive]}>{t.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 60 }}>
        {guide ? (
          <>
            <Text style={styles.eyebrow}>Guida</Text>
            <Text style={styles.title}>{guide.title}</Text>

            {guide.usage.length === 0 && guide.maintenance.length === 0 && (
              <Text style={{ color: colors.muted, fontFamily: fonts.body }}>Nessuna guida disponibile per questo prodotto.</Text>
            )}

            {guide.usage.length > 0 && <Text style={styles.sectionH}>Uso corretto</Text>}
            {guide.usage.map((t: string, i: number) => (
              <View key={i} style={styles.item}>
                <Feather name="check" size={16} color={colors.brand} />
                <Text style={styles.itemText}>{t}</Text>
              </View>
            ))}

            {guide.maintenance.length > 0 && <Text style={styles.sectionH}>Manutenzione consigliata</Text>}
            {guide.maintenance.map((t: string, i: number) => (
              <View key={i} style={styles.item}>
                <Feather name="tool" size={16} color={colors.brand} />
                <Text style={styles.itemText}>{t}</Text>
              </View>
            ))}
          </>
        ) : (
          <Text style={{ color: colors.muted }}>Caricamento...</Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  chipRowWrap: { height: 56, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.xl, alignItems: "center", height: 56 },
  chip: { flexShrink: 0, paddingHorizontal: spacing.lg, height: 36, borderRadius: 999, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: colors.onSurface, borderColor: colors.onSurface },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  chipTextActive: { color: colors.surface },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.onSurface, marginTop: 4, marginBottom: spacing.lg },
  sectionH: { fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1.5, textTransform: "uppercase", color: colors.onSurface, marginTop: spacing.xl, marginBottom: spacing.md },
  item: { flexDirection: "row", gap: spacing.md, paddingVertical: spacing.sm },
  itemText: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.onSurfaceSecondary, lineHeight: 22 },
});
