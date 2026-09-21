import { useState } from "react";
import { View, Text, TextInput, StyleSheet, Pressable, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { useRouter, Link } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function Register() {
  const { register } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", referral_code: "" });
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const setField = (k: string, v: string) => setForm(s => ({ ...s, [k]: v }));

  const submit = async () => {
    setErr(null);
    if (!form.name || !form.email || form.password.length < 6) {
      setErr("Compila nome, email e password (min 6 caratteri)");
      return;
    }
    setLoading(true);
    try {
      await register({ ...form, email: form.email.trim().toLowerCase(), referral_code: form.referral_code || null });
      router.replace("/(tabs)");
    } catch (e: any) {
      setErr(e.message || "Errore");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xxl }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Crea il tuo account</Text>
        <Text style={styles.subtitle}>Attiva il tuo servizio di manutenzione estesa.</Text>

        {[
          { k: "name", label: "Nome e cognome", placeholder: "Mario Rossi" },
          { k: "email", label: "Email", placeholder: "tua@email.it", keyboardType: "email-address" as const },
          { k: "phone", label: "Telefono", placeholder: "+39 ...", keyboardType: "phone-pad" as const },
          { k: "password", label: "Password", placeholder: "Min 6 caratteri", secure: true },
          { k: "referral_code", label: "Codice referenza (opzionale)", placeholder: "BRZ..." },
        ].map((f) => (
          <View key={f.k}>
            <Text style={styles.label}>{f.label}</Text>
            <TextInput
              testID={`reg-${f.k}`}
              value={(form as any)[f.k]}
              onChangeText={(v) => setField(f.k, v)}
              autoCapitalize={f.k === "email" || f.k === "referral_code" ? "none" : "words"}
              keyboardType={f.keyboardType}
              secureTextEntry={f.secure}
              placeholder={f.placeholder}
              placeholderTextColor={colors.muted}
              style={styles.input}
            />
          </View>
        ))}

        {err && <Text testID="reg-error" style={styles.error}>{err}</Text>}

        <View style={{ height: spacing.xl }} />
        <BrandButton testID="reg-submit" title="Registrati" onPress={submit} loading={loading} />

        <View style={{ height: spacing.xl }} />
        <Link href="/(auth)/login" asChild>
          <Pressable testID="go-login">
            <Text style={styles.linkCenter}>
              Hai già un account? <Text style={{ color: colors.brand, fontFamily: fonts.bodySemi }}>Accedi</Text>
            </Text>
          </Pressable>
        </Link>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fonts.display, fontSize: 36, color: colors.onSurface },
  subtitle: { fontFamily: fonts.body, fontSize: 15, color: colors.muted, marginTop: spacing.sm, marginBottom: spacing.xl, lineHeight: 22 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, textTransform: "uppercase", letterSpacing: 1.5, marginTop: spacing.lg, marginBottom: spacing.sm },
  input: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 16, color: colors.onSurface },
  error: { color: colors.error, fontFamily: fonts.bodyMedium, marginTop: spacing.lg },
  linkCenter: { textAlign: "center", fontFamily: fonts.body, color: colors.onSurfaceSecondary },
});
