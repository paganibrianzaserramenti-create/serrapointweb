import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { OrderProgressBar, fmtDate } from "@/src/components/order-progress";

const STATUS_FLOW = ["nuova", "in_lavorazione", "programmata", "completata"];

export default function Admin() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"stats" | "services" | "referrals" | "orders" | "products">("stats");

  const { data: stats } = useQuery({ queryKey: ["adminStats"], queryFn: api.adminStats, enabled: user?.role === "admin" });
  const { data: services } = useQuery({ queryKey: ["services"], queryFn: api.listServiceRequests, enabled: user?.role === "admin" && tab === "services" });
  const { data: refs } = useQuery({ queryKey: ["referrals"], queryFn: api.listReferrals, enabled: user?.role === "admin" && tab === "referrals" });
  const { data: orders } = useQuery({ queryKey: ["orders"], queryFn: api.listOrders, enabled: user?.role === "admin" && tab === "orders" });
  const { data: products } = useQuery({ queryKey: ["products"], queryFn: api.listProducts, enabled: user?.role === "admin" && tab === "products" });

  const updService = useMutation({
    mutationFn: ({ id, status }: any) => api.updateServiceStatus(id, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["services"] }),
  });

  const approveRef = useMutation({
    mutationFn: (id: string) => api.updateReferralStatus(id, { status: "convertito", reward_points: 50 }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["referrals"] }),
  });

  const updOrder = useMutation({
    mutationFn: ({ id, body }: any) => api.updateOrder(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["adminStats"] });
    },
  });

  const delProduct = useMutation({
    mutationFn: (id: string) => api.deleteProduct(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["products"] }),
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
        <Pressable testID="admin-brand-btn" onPress={() => router.push("/admin-brand")} style={{ padding: spacing.sm }}>
          <Feather name="sliders" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsWrap} contentContainerStyle={styles.tabs}>
        {[
          { k: "stats", label: "Dati" },
          { k: "orders", label: "Ordini" },
          { k: "services", label: "Richieste" },
          { k: "referrals", label: "Referenze" },
          { k: "products", label: "Prodotti" },
        ].map((t) => (
          <Pressable key={t.k} testID={`admin-tab-${t.k}`} onPress={() => setTab(t.k as any)} style={[styles.tab, tab === t.k && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t.k && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 60 }}>
        {tab === "stats" && stats && (
          <View style={{ gap: spacing.md }}>
            <Pressable testID="admin-brand-card" onPress={() => router.push("/admin-brand")} style={styles.brandCard}>
              <Feather name="sliders" size={20} color={colors.onBrand} />
              <View style={{ flex: 1 }}>
                <Text style={styles.brandCardTitle}>Personalizza l'app</Text>
                <Text style={styles.brandCardSub}>Nome, logo, colori, contatti, tipi di prodotto</Text>
              </View>
              <Feather name="chevron-right" size={20} color={colors.onBrand} />
            </Pressable>
            {[
              { label: "Clienti totali", value: stats.total_users },
              { label: "Ordini in corso", value: stats.active_orders },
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

        {tab === "orders" && (
          <View>
            <Pressable testID="admin-order-new" onPress={() => router.push("/admin-order-new")} style={styles.approveBtn}>
              <Text style={styles.approveText}>+ Nuovo ordine cliente</Text>
            </Pressable>
            <Text style={styles.hint}>Il cliente vede solo le fasi di cortesia (90 giorni). Le note interne restano private.</Text>
            {(orders || []).length === 0 ? (
              <Text style={{ color: colors.muted, fontFamily: fonts.body, marginTop: spacing.lg }}>Nessun ordine.</Text>
            ) : (
              (orders || []).map((o: any) => (
                <View key={o.id} style={[styles.itemCard, { marginTop: spacing.md }]} testID={`admin-order-${o.id}`}>
                  <Text style={styles.itemMeta}>{o.user_name} · {o.user_email}</Text>
                  <Text style={styles.itemTitle}>{o.title}</Text>
                  <Text style={styles.itemStatus}>
                    {o.status.replace("_", " ").toUpperCase()} · {o.current_phase.title} · giorno {Math.min(o.elapsed_days, o.duration_days)}/{o.duration_days}
                  </Text>
                  <OrderProgressBar progress={o.progress} />
                  <Text style={styles.itemMetaSmall}>Acquisto {fmtDate(o.purchase_date)} · previsto {fmtDate(o.estimated_date)}</Text>
                  {o.internal_note ? <Text style={styles.note}>Nota interna: {o.internal_note}</Text> : null}
                  {o.status === "in_corso" && (
                    <View style={styles.actions}>
                      <Pressable testID={`order-extend-${o.id}`} onPress={() => updOrder.mutate({ id: o.id, body: { duration_days: Math.min(365, o.duration_days + 7) } })} style={styles.actBtn}>
                        <Text style={styles.actText}>+7 giorni</Text>
                      </Pressable>
                      <Pressable testID={`order-shorten-${o.id}`} onPress={() => updOrder.mutate({ id: o.id, body: { duration_days: Math.max(7, o.duration_days - 7) } })} style={styles.actBtn}>
                        <Text style={styles.actText}>−7 giorni</Text>
                      </Pressable>
                      <Pressable testID={`order-complete-${o.id}`} onPress={() => updOrder.mutate({ id: o.id, body: { status: "completato" } })} style={[styles.actBtn, { backgroundColor: colors.success, borderColor: colors.success }]}>
                        <Text style={[styles.actText, { color: colors.onSuccess }]}>Installato ✓</Text>
                      </Pressable>
                      <Pressable testID={`order-cancel-${o.id}`} onPress={() => updOrder.mutate({ id: o.id, body: { status: "annullato" } })} style={styles.actBtn}>
                        <Text style={[styles.actText, { color: colors.error }]}>Annulla</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {tab === "products" && (
          (products || []).length === 0 ? (
            <Text style={{ color: colors.muted, fontFamily: fonts.body }}>Nessun prodotto.</Text>
          ) : (
            (products || []).map((p: any) => (
              <View key={p.id} style={styles.itemCard}>
                <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemMeta}>{p.user_name || "—"} · {p.product_type}</Text>
                    <Text style={styles.itemTitle}>{p.name}</Text>
                    <Text style={styles.itemMetaSmall}>
                      {[p.model && `Mod. ${p.model}`, p.location, p.invoice_number && `Fattura ${p.invoice_number}`, p.source === "fattura" && "da fattura cliente"].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  <Pressable testID={`admin-product-del-${p.id}`} onPress={() => delProduct.mutate(p.id)} style={{ padding: spacing.sm }}>
                    <Feather name="trash-2" size={18} color={colors.muted} />
                  </Pressable>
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
  tabsWrap: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  tabs: { flexDirection: "row", paddingHorizontal: spacing.md },
  tab: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg, alignItems: "center" },
  tabActive: { borderBottomWidth: 2, borderBottomColor: colors.brand },
  tabText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.muted, letterSpacing: 1, textTransform: "uppercase" },
  tabTextActive: { color: colors.brand },
  brandCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, backgroundColor: colors.brand },
  brandCardTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onBrand },
  brandCardSub: { fontFamily: fonts.body, fontSize: 12, color: colors.onBrand, opacity: 0.85, marginTop: 2 },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: spacing.md, lineHeight: 17 },
  note: { fontFamily: fonts.body, fontSize: 12, color: colors.onSurfaceSecondary, marginTop: spacing.sm, fontStyle: "italic" },
  itemMetaSmall: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 4 },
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
