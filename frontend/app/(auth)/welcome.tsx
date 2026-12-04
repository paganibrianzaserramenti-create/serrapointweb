import { useState } from "react";
import { View, Text, StyleSheet, TextInput, Pressable, KeyboardAvoidingView, Platform, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { api, tenant, telemetry } from "@/src/api";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function Welcome() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refresh } = useBrand();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const enter = async () => {
    const slug = code.trim().toLowerCase();
    if (!slug) return setErr("Inserisci il codice azienda");
    setBusy(true);
    setErr(null);
    try {
      const t = await api.tenantLookup(slug);
      await tenant.set(t.slug);
      telemetry.hit(t.slug, "install");
      telemetry.hit(t.slug, "open");
      await refresh();
      router.replace("/(auth)/login");
      if (Platform.OS === "web" && typeof window !== "undefined") window.location.replace(`/?tenant=${t.slug}`);
    } catch (e: any) {
      setErr(e.message === "Errore 404" ? "Codice azienda non trovato" : e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.wrap, { paddingTop: insets.top + spacing.xxxl, paddingBottom: insets.bottom + spacing.xl }]}>
        <Text style={styles.eyebrow}>SerraPoint</Text>
        <Text style={styles.title}>La tua app serramenti</Text>
        <Text style={styles.sub}>Scansiona il QR del tuo serramentista con la fotocamera del telefono oppure inserisci il codice azienda che ti ha fornito.</Text>

        <View style={styles.codeRow}>
          <Feather name="hash" size={18} color={colors.muted} />
          <TextInput
            testID="welcome-code"
            value={code}
            onChangeText={setCode}
            placeholder="codice azienda (es. brianza)"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
            onSubmitEditing={enter}
          />
        </View>
        {err && <Text testID="welcome-error" style={styles.error}>{err}</Text>}
        <BrandButton testID="welcome-enter" title="Entra" onPress={enter} loading={busy} style={{ marginTop: spacing.lg }} />

        <View style={styles.divider}>
          <View style={styles.line} />
          <Text style={styles.or}>oppure</Text>
          <View style={styles.line} />
        </View>

        <Pressable testID="welcome-register-business" onPress={() => router.push("/(auth)/register-business")} style={styles.bizCard}>
          <View style={styles.bizIcon}><Feather name="briefcase" size={20} color={colors.onBrand} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.bizTitle}>Sei un serramentista?</Text>
            <Text style={styles.bizSub}>Registra la tua azienda: 14 giorni gratis, poi abbonamento con carta. App a tuo marchio per i tuoi clienti.</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.onSurface} />
        </Pressable>
        {busy && <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.lg }} />}
        <View style={{ flex: 1 }} />
        <Pressable testID="welcome-superadmin" onPress={() => router.push("/(auth)/login")} style={styles.saLink} hitSlop={8}>
          <Feather name="shield" size={14} color={colors.muted} />
          <Text style={styles.saText}>Amministratore piattaforma? Accedi</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: spacing.xl },
  saLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, minHeight: 44, marginTop: spacing.lg },
  saText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.muted },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 36, color: colors.onSurface, marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, marginTop: spacing.md },
  codeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xxl, borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  input: { flex: 1, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 16, color: colors.onSurface },
  error: { fontFamily: fonts.body, color: colors.error, marginTop: spacing.md, fontSize: 13 },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginVertical: spacing.xxl },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  or: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  bizCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, backgroundColor: colors.surfaceSecondary },
  bizIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand },
  bizTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface },
  bizSub: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted, marginTop: 2 },
});
