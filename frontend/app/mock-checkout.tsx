import { useState } from "react";
import { View, Text, StyleSheet, TextInput, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";
import { eur } from "@/src/utils/money";

/** Pagina di pagamento SIMULATA (modalità demo, nessun account Stripe). Stesso flusso della Checkout reale. */
export default function MockCheckout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session_id, interval: intervalParam, amount } = useLocalSearchParams<{ session_id?: string; interval?: string; amount?: string }>();
  const { user, loading } = useAuth();
  const t = user?.tenant;
  const interval = intervalParam === "year" ? "year" : t?.billing_interval === "year" ? "year" : "month";
  const price = amount ? parseInt(amount, 10) : interval === "year" ? t?.yearly_cents || 0 : t?.monthly_cents || 0;
  const trial = !t?.has_subscription && t?.status === "pending";
  const [card, setCard] = useState("4242 4242 4242 4242");
  const [exp, setExp] = useState("12/30");
  const [cvc, setCvc] = useState("123");
  const [busy, setBusy] = useState<"success" | "declined" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const pay = async (outcome: "success" | "declined") => {
    if (!session_id) return setErr("Sessione di pagamento mancante");
    setBusy(outcome);
    setErr(null);
    try {
      const r = await api.billingMockComplete(session_id, outcome);
      if (r.status === "declined") {
        setErr(r.message);
        return;
      }
      router.replace({ pathname: "/billing-return", params: { session_id } });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(null);
    }
  };

  if (loading || !t) {
    return (
      <View style={[styles.wrap, { justifyContent: "center", alignItems: "center" }]}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.lg, paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        <View style={styles.demoBanner} testID="mock-banner">
          <Feather name="info" size={14} color={colors.onBrand} />
          <Text style={styles.demoText}>MODALITÀ DEMO · pagamento simulato, nessun addebito reale</Text>
        </View>

        <View style={styles.topRow}>
          <Pressable testID="mock-cancel" onPress={() => router.replace({ pathname: "/billing-return", params: { cancelled: "1" } })} style={styles.backBtn}>
            <Feather name="chevron-left" size={18} color={colors.muted} />
            <Text style={styles.backText}>Annulla</Text>
          </Pressable>
          <View style={styles.lock}>
            <Feather name="lock" size={12} color={colors.muted} />
            <Text style={styles.lockText}>Pagamento sicuro</Text>
          </View>
        </View>

        <Text style={styles.merchant}>SerraPoint</Text>
        <Text style={styles.subLabel}>Abbonamento app {t.name} ({interval === "year" ? "annuale" : "mensile"})</Text>
        <Text testID="mock-amount" style={styles.amount}>{eur(price)} <Text style={styles.per}>/ {interval === "year" ? "anno" : "mese"}</Text></Text>
        {trial ? <Text testID="mock-trial" style={styles.trial}>14 giorni gratis, poi {eur(price)} {interval === "year" ? "all'anno" : "al mese"}. Annulli quando vuoi.</Text> : null}

        <View style={styles.form}>
          <Text style={styles.label}>Email</Text>
          <Text style={styles.value}>{user?.email}</Text>
          <Text style={styles.label}>Numero carta</Text>
          <View style={styles.inputRow}>
            <Feather name="credit-card" size={16} color={colors.muted} />
            <TextInput testID="mock-card" value={card} onChangeText={setCard} keyboardType="number-pad" style={styles.input} placeholderTextColor={colors.muted} />
          </View>
          <View style={{ flexDirection: "row", gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Scadenza</Text>
              <TextInput value={exp} onChangeText={setExp} keyboardType="number-pad" style={[styles.input, styles.inputBox]} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>CVC</Text>
              <TextInput value={cvc} onChangeText={setCvc} keyboardType="number-pad" secureTextEntry style={[styles.input, styles.inputBox]} />
            </View>
          </View>
        </View>

        {err ? <Text testID="mock-error" style={styles.error}>{err}</Text> : null}

        <BrandButton testID="mock-pay" title={trial ? "Inizia la prova gratuita" : `Paga ${eur(price)}`} onPress={() => pay("success")} loading={busy === "success"} style={{ marginTop: spacing.xl }} />
        <Pressable testID="mock-decline" onPress={() => pay("declined")} disabled={!!busy} style={styles.declineBtn}>
          <Feather name="x-octagon" size={14} color={colors.error} />
          <Text style={styles.declineText}>Simula carta rifiutata</Text>
        </Pressable>
        <Text style={styles.hint}>
          Quando collegherai il tuo account Stripe (chiave in STRIPE_API_KEY), questa pagina sarà sostituita dalla Checkout ufficiale di Stripe con lo stesso flusso.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.surface },
  demoBanner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.brand },
  demoText: { fontFamily: fonts.bodySemi, fontSize: 10, letterSpacing: 1, color: colors.onBrand },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.lg },
  backBtn: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingRight: spacing.sm },
  backText: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  lock: { flexDirection: "row", alignItems: "center", gap: 4 },
  lockText: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  merchant: { fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1, textTransform: "uppercase", color: colors.muted, marginTop: spacing.lg },
  subLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.onSurface, marginTop: 4 },
  amount: { fontFamily: fonts.display, fontSize: 40, color: colors.onSurface, marginTop: spacing.sm },
  per: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  trial: { fontFamily: fonts.body, fontSize: 13, color: colors.success, marginTop: 4 },
  form: { marginTop: spacing.xl, padding: spacing.lg, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", color: colors.muted, marginTop: spacing.md },
  value: { fontFamily: fonts.body, fontSize: 15, color: colors.onSurface, paddingVertical: spacing.sm },
  inputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md },
  input: { flex: 1, minHeight: 48, fontFamily: fonts.body, fontSize: 16, color: colors.onSurface },
  inputBox: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md },
  error: { fontFamily: fonts.body, fontSize: 13, color: colors.error, marginTop: spacing.lg },
  declineBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, marginTop: spacing.sm },
  declineText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.error },
  hint: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: "center", marginTop: spacing.lg },
});
