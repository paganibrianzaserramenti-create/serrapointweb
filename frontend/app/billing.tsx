import { useState } from "react";
import { View, Text, StyleSheet, Pressable, Linking, Alert, ScrollView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";
import { eur } from "@/src/utils/money";

export default function Billing() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, refresh, logout } = useAuth();
  const t = user?.tenant;
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const r = await api.billingCheckout(interval);
      if (r.mock) {
        router.push({ pathname: "/mock-checkout", params: { session_id: r.session_id, interval: r.interval, amount: String(r.amount_cents) } });
        return;
      }
      if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(r.url);
      else await Linking.openURL(r.url);
    } catch (e: any) {
      Alert.alert("Pagamento non avviato", e.message);
    } finally {
      setBusy(false);
    }
  };

  const simulate = async (event: "paid" | "payment_failed" | "canceled") => {
    setBusy(true);
    try {
      await api.billingSimulate(event);
      await refresh();
    } catch (e: any) {
      Alert.alert("Simulazione non riuscita", e.message);
    } finally {
      setBusy(false);
    }
  };

  const portal = async () => {
    try {
      const r = await api.billingPortal();
      await Linking.openURL(r.url);
    } catch (e: any) {
      Alert.alert("Portale non disponibile", e.message);
    }
  };

  const check = async () => {
    setBusy(true);
    try {
      await api.billingStatus();
      await refresh();
      if (user?.tenant?.status === "active") router.replace("/(tabs)");
    } finally {
      setBusy(false);
    }
  };

  if (!t) return null;
  const isPending = t.status === "pending";
  const trialEnd = t.trial_end ? new Date(t.trial_end).toLocaleDateString("it-IT") : null;
  const price = interval === "month" ? t.monthly_cents : t.yearly_cents;
  const saving = Math.max(0, t.monthly_cents * 12 - t.yearly_cents);
  const demo = t.stripe_mode !== "live";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.xl, paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + 40 }}>
        {demo ? (
          <View style={styles.demoBanner} testID="billing-demo-banner">
            <Feather name="info" size={14} color={colors.onBrand} />
            <Text style={styles.demoText}>Modalità demo: pagamenti simulati, nessun addebito reale</Text>
          </View>
        ) : null}
        <Text style={styles.eyebrow}>{t.name}</Text>
        <Text style={styles.title}>{isPending ? "Attiva la tua app" : t.status === "active" ? "Il tuo abbonamento" : "Abbonamento non attivo"}</Text>
        <Text style={styles.sub}>
          {isPending
            ? "Prova gratuita di 14 giorni, senza impegno: il primo addebito avviene solo alla fine della prova. Puoi annullare quando vuoi."
            : t.status === "active"
              ? `Stato: attivo${trialEnd && t.billing_status === "trialing" ? ` · prova fino al ${trialEnd}` : ""}${t.current_period_end && t.billing_status !== "trialing" ? ` · rinnovo ${new Date(t.current_period_end).toLocaleDateString("it-IT")}` : ""}`
              : "Il pagamento non è andato a buon fine o l'abbonamento è stato annullato. Regolarizza per riattivare subito l'app per te e i tuoi clienti."}
        </Text>

        {(isPending || t.status === "blocked") && (
          <>
            <View style={styles.toggle} testID="plan-toggle">
              {(["month", "year"] as const).map((k) => (
                <Pressable key={k} testID={`plan-${k}`} onPress={() => setInterval(k)} style={[styles.toggleBtn, interval === k && styles.toggleActive]}>
                  <Text style={[styles.toggleText, interval === k && { color: colors.onBrand }]}>{k === "month" ? "Mensile" : "Annuale"}</Text>
                  {k === "year" && saving > 0 ? (
                    <View style={[styles.savePill, interval === k && { backgroundColor: colors.onBrand }]}>
                      <Text style={[styles.savePillText, interval === k && { color: colors.brand }]}>-{Math.round((saving / (t.monthly_cents * 12)) * 100)}%</Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </View>

            <View style={styles.planCard} testID="plan-card">
              <Text style={styles.planLabel}>{interval === "month" ? "Piano Mensile" : "Piano Annuale"}</Text>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
                <Text style={styles.planPrice}>{eur(price)}</Text>
                <Text style={styles.planPer}>{interval === "month" ? "/ mese" : "/ anno"}</Text>
              </View>
              {interval === "year" && saving > 0 ? (
                <Text testID="plan-saving" style={styles.planBadge}>Risparmi {eur(saving)} rispetto al mensile</Text>
              ) : (
                <Text style={styles.planNote}>{saving > 0 ? `Con il piano annuale risparmi ${eur(saving)}` : "Addebito ogni mese, annulli quando vuoi"}</Text>
              )}
              <View style={styles.features}>
                {["App a tuo marchio per i clienti", "Tracking ordini e notifiche push", "Assistenza, offerte e referral", "QR e codice azienda dedicati"].map((f) => (
                  <View key={f} style={styles.featureRow}>
                    <Feather name="check" size={14} color={colors.success} />
                    <Text style={styles.featureText}>{f}</Text>
                  </View>
                ))}
              </View>
            </View>
            <BrandButton testID="billing-start" title={isPending ? "Inizia 14 giorni gratis" : "Regolarizza il pagamento"} onPress={start} loading={busy} style={{ marginTop: spacing.xl }} />
            <Text style={styles.hint}>Pagamento sicuro con carta tramite Stripe. Verrai reindirizzato alla pagina di pagamento e poi riportato nell'app.</Text>
            <Pressable testID="billing-check" onPress={check} style={styles.linkBtn}>
              <Feather name="refresh-cw" size={14} color={colors.brand} />
              <Text style={styles.linkText}>Ho già pagato, aggiorna lo stato</Text>
            </Pressable>
          </>
        )}

        {t.has_subscription && !demo && (
          <Pressable testID="billing-portal" onPress={portal} style={[styles.rowBtn, { marginTop: spacing.xl }]}>
            <Feather name="credit-card" size={18} color={colors.onSurface} />
            <Text style={styles.rowText}>Gestisci carta, fatture e disdetta</Text>
            <Feather name="external-link" size={16} color={colors.muted} />
          </Pressable>
        )}

        {demo && (t.has_subscription || t.status === "blocked") && (
          <View style={styles.demoBox} testID="billing-demo-controls">
            <Text style={styles.demoTitle}>Simula eventi Stripe (demo)</Text>
            <Text style={styles.hint}>Quando avrai collegato Stripe, questi eventi arriveranno automaticamente dal webhook.</Text>
            <View style={styles.demoRow}>
              <Pressable testID="sim-paid" disabled={busy} onPress={() => simulate("paid")} style={styles.simBtn}>
                <Feather name="check-circle" size={14} color={colors.success} />
                <Text style={[styles.simText, { color: colors.success }]}>Rinnovo pagato</Text>
              </Pressable>
              <Pressable testID="sim-failed" disabled={busy} onPress={() => simulate("payment_failed")} style={styles.simBtn}>
                <Feather name="alert-triangle" size={14} color={colors.warning} />
                <Text style={[styles.simText, { color: colors.warning }]}>Pagamento fallito</Text>
              </Pressable>
              <Pressable testID="sim-canceled" disabled={busy} onPress={() => simulate("canceled")} style={styles.simBtn}>
                <Feather name="x-circle" size={14} color={colors.error} />
                <Text style={[styles.simText, { color: colors.error }]}>Disdetta</Text>
              </Pressable>
            </View>
          </View>
        )}

        {t.status === "active" && (
          <Pressable testID="billing-back" onPress={() => router.back()} style={styles.rowBtn}>
            <Feather name="chevron-left" size={18} color={colors.onSurface} />
            <Text style={styles.rowText}>Torna all'app</Text>
          </Pressable>
        )}

        <Pressable testID="billing-logout" onPress={logout} style={styles.linkBtn}>
          <Feather name="log-out" size={14} color={colors.muted} />
          <Text style={[styles.linkText, { color: colors.muted }]}>Esci</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, marginTop: spacing.sm },
  toggle: { flexDirection: "row", marginTop: spacing.xxl, padding: 4, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  toggleBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44 },
  toggleActive: { backgroundColor: colors.brand },
  toggleText: { fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 0.5, color: colors.onSurface },
  savePill: { paddingHorizontal: 6, paddingVertical: 2, backgroundColor: colors.brand },
  savePillText: { fontFamily: fonts.bodySemi, fontSize: 10, color: colors.onBrand },
  planCard: { marginTop: spacing.lg, padding: spacing.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
  planLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", color: colors.muted },
  planPrice: { fontFamily: fonts.display, fontSize: 40, color: colors.onSurface, marginTop: spacing.sm },
  planPer: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, paddingBottom: 8 },
  planBadge: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.success, marginTop: spacing.sm },
  planNote: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: spacing.sm },
  features: { marginTop: spacing.lg, gap: spacing.sm },
  featureRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  featureText: { fontFamily: fonts.body, fontSize: 13, color: colors.onSurface },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: spacing.md, textAlign: "center", lineHeight: 17 },
  linkBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: spacing.lg, minHeight: 44 },
  linkText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
  rowBtn: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider, minHeight: 52 },
  rowText: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  demoBanner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.brand, marginBottom: spacing.lg },
  demoText: { fontFamily: fonts.bodySemi, fontSize: 11, color: colors.onBrand },
  demoBox: { marginTop: spacing.xl, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
  demoTitle: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onSurface },
  demoRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  simBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, minHeight: 40, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  simText: { fontFamily: fonts.bodySemi, fontSize: 11, letterSpacing: 0.5 },
});
