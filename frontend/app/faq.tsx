import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

export default function FAQ() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading } = useQuery({ queryKey: ["faqs"], queryFn: api.listFaqs });
  const [open, setOpen] = useState<string | null>(null);
  const [cat, setCat] = useState<string>("Tutte");

  const categories: string[] = ["Tutte", ...Array.from(new Set<string>((data || []).map((f: any) => String(f.category))))];
  const filtered = (data || []).filter((f: any) => cat === "Tutte" || f.category === cat);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="faq-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Aiuto</Text>
        <View style={{ width: 32 }} />
      </View>

      <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.md }}>
        <Text style={styles.eyebrow}>Domande frequenti</Text>
        <Text style={styles.title}>Come possiamo aiutarti?</Text>
      </View>

      <View style={styles.chipRowWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categories.map((c) => (
            <Pressable key={c} onPress={() => setCat(c)} style={[styles.chip, cat === c && styles.chipActive]} testID={`faq-cat-${c}`}>
              <Text style={[styles.chipText, cat === c && styles.chipTextActive]}>{c}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
          {filtered.map((f: any) => {
            const isOpen = open === f.id;
            return (
              <Pressable key={f.id} testID={`faq-${f.id}`} onPress={() => setOpen(isOpen ? null : f.id)} style={styles.item}>
                <View style={styles.qRow}>
                  <Text style={styles.q}>{f.question}</Text>
                  <Feather name={isOpen ? "minus" : "plus"} size={20} color={colors.muted} />
                </View>
                {isOpen && <Text style={styles.a}>{f.answer}</Text>}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.onSurface, marginTop: 4 },
  chipRowWrap: { height: 56 },
  chipRow: { gap: spacing.sm, paddingHorizontal: spacing.xl, alignItems: "center", height: 56 },
  chip: { flexShrink: 0, paddingHorizontal: spacing.lg, height: 36, borderRadius: 999, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: colors.onSurface, borderColor: colors.onSurface },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  chipTextActive: { color: colors.surface },
  item: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  qRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  q: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface, lineHeight: 22 },
  a: { fontFamily: fonts.body, fontSize: 14, color: colors.onSurfaceSecondary, marginTop: spacing.md, lineHeight: 22 },
});
