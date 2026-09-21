import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

const STATUS_FLOW = ["nuova", "in_lavorazione", "programmata", "completata"];

export default function Admin() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"stats" | "services" | "referrals">("stats");

  const { data: stats } = useQuery({ queryKey: ["adminStats"], queryFn: api.adminStats, enabled: user?.role === "admin" });
  const { data: services } = useQuery({ queryKey: ["services"], queryFn: api.listServiceRequests, enabled: user?.role === "admin" && tab === "services" });
  const { data: refs } = useQuery({ queryKey: ["referrals"], queryFn: api.listReferrals, enabled: user?.role === "admin" && tab === "referrals" });

  const updService = useMutation({
    mutationFn: ({ id, status }: any) => api.updateServiceStatus(id, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });

  const approveRef = useMutation({
    mutationFn: (id: string) => api.updateReferralStatus(id, { status: "convertito", reward_points: 50 }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["referrals"] }),
  });

  if (user?.role !== "admin") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontFamily: fonts.body, color: colors.muted }}>Accesso riservato agli amministratori</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="admin-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Amministrazione</Text>
        <View style={{ width: 32 }} />
      </View>

      <View style={styles.tabs}>
        {[
          { k: "stats", label: "Dati" },
          { k: "services", label: "Richieste" },
          { k: "referrals", label: "Referenze" },
        ].map((t) => (
          <Pressable key={t.k} testID={`admin-tab-${t.k}`} onPress={() => setTab(t.k as any)} style={[styles.tab, tab === t.k && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t.k && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 60 }}>
        {tab === "stats" && stats && (
          <View style={{ gap: spacing.md }}>
            {[
              { label: "Clienti totali", value: stats.total_users },
              { label: "Richieste totali", value: stats.total_requests },
              { label: "Richieste aperte", value: stats.open_requests },
              { label: "Referenze totali", value: stats.total_referrals },
              { label: "Referenze in attesa", value: stats.pending_referrals },
              { label: "Promozioni attive", value: stats.active_promotions },
            ].map((s) => (
              <View key={s.label} style={styles.statCard}>
                <Text style={styles.statLabel}>{s.label}</Text>
                <Text style={styles.statValue}>{s.value}</Text>
              </View>
            ))}
          </View>
        )}

        {tab === "services" && (
          (services || []).length === 0 ? (
            <Text style={{ color: colors.muted, fontFamily: fonts.body }}>Nessuna richiesta.</Text>
          ) : (
            (services || []).map((s: any) => (
              <View key={s.id} style={styles.itemCard}>
                <Text style={styles.itemMeta}>{s.user_name} · {s.product_type}</Text>
                <Text style={styles.itemTitle}>{s.description}</Text>
                <Text style={styles.itemStatus}>Stato: {s.status.toUpperCase()}</Text>
                <View style={styles.actions}>
                  {STATUS_FLOW.map((st) => (
                    <Pressable
                      key={st}
                      testID={`svc-${s.id}-${st}`}
                      onPress={() => updService.mutate({ id: s.id, status: st })}
                      style={[styles.actBtn, s.status === st && { backgroundColor: colors.brand, borderColor: colors.brand }]}
                    >
                      <Text style={[styles.actText, s.status === st && { color: colors.onBrand }]}>{st}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ))
          )
        )}

        {tab === "referrals" && (
          (refs || []).length === 0 ? (
            <Text style={{ color: colors.muted, fontFamily: fonts.body }}>Nessuna referenza.</Text>
          ) : (
            (refs || []).map((r: any) => (
              <View key={r.id} style={styles.itemCard}>
                <Text style={styles.itemMeta}>Da: {r.referrer_name || r.referrer_email}</Text>
                <Text style={styles.itemTitle}>{r.friend_name}</Text>
                <Text style={styles.itemStatus}>{r.friend_phone} · {r.status.toUpperCase()}</Text>
                {r.status === "in_attesa" && (
                  <Pressable
                    testID={`ref-approve-${r.id}`}
                    onPress={() => approveRef.mutate(r.id)}
                    style={styles.approveBtn}
                  >
                    <Text style={styles.approveText}>Approva e assegna 50 punti</Text>
                  </Pressable>
                )}
              </View>
            ))
          )
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  tab: { flex: 1, paddingVertical: spacing.md, alignItems: "center" },
  tabActive: { borderBottomWidth: 2, borderBottomColor: colors.brand },
  tabText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.muted, letterSpacing: 1, textTransform: "uppercase" },
  tabTextActive: { color: colors.brand },
  statCard: { padding: spacing.lg, backgroundColor: colors.surfaceSecondary, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  statLabel: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurfaceSecondary },
  statValue: { fontFamily: fonts.display, fontSize: 26, color: colors.onSurface },
  itemCard: { padding: spacing.lg, backgroundColor: colors.surfaceSecondary, marginBottom: spacing.md },
  itemMeta: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", color: colors.muted },
  itemTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface, marginTop: 4 },
  itemStatus: { fontFamily: fonts.body, fontSize: 12, color: colors.brand, marginTop: 4, letterSpacing: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.md },
  actBtn: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
  actText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.onSurface },
  approveBtn: { marginTop: spacing.md, backgroundColor: colors.brand, paddingVertical: spacing.md, alignItems: "center" },
  approveText: { fontFamily: fonts.bodySemi, color: colors.onBrand, fontSize: 13, letterSpacing: 1, textTransform: "uppercase" },
});
