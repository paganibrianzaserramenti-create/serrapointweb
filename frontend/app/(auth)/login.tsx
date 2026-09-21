import { useState } from "react";
import { View, Text, TextInput, StyleSheet, Pressable, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { useRouter, Link } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing, radius } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    setErr(null);
    setLoading(true);
    try {
      await login(email.trim(), password);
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
        contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + spacing.xxxl, paddingBottom: insets.bottom + spacing.xxl }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.brand}>Brianza</Text>
        <Text style={styles.brandSub}>Serramenti · Lombardia</Text>

        <Text style={styles.title}>Bentornato</Text>
        <Text style={styles.subtitle}>
          Accedi al tuo servizio di manutenzione premium.
        </Text>

        <Text style={styles.label}>Email</Text>
        <TextInput
          testID="login-email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="tua@email.it"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          testID="login-password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="La tua password"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />

        {err && <Text testID="login-error" style={styles.error}>{err}</Text>}

        <View style={{ height: spacing.xl }} />
        <BrandButton testID="login-submit" title="Accedi" onPress={onSubmit} loading={loading} />

        <View style={{ height: spacing.xl }} />
        <Link href="/(auth)/register" asChild>
          <Pressable testID="go-register">
            <Text style={styles.linkCenter}>
              Non hai un account? <Text style={{ color: colors.brand, fontFamily: fonts.bodySemi }}>Registrati</Text>
            </Text>
          </Pressable>
        </Link>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  brand: { fontFamily: fonts.displayBold, fontSize: 34, color: colors.onSurface, letterSpacing: 0.5 },
  brandSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, letterSpacing: 2, textTransform: "uppercase", marginTop: 4 },
  title: { fontFamily: fonts.display, fontSize: 40, color: colors.onSurface, marginTop: spacing.xxxl },
  subtitle: { fontFamily: fonts.body, fontSize: 15, color: colors.muted, marginTop: spacing.sm, marginBottom: spacing.xxl, lineHeight: 22 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, textTransform: "uppercase", letterSpacing: 1.5, marginTop: spacing.lg, marginBottom: spacing.sm },
  input: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing.md,
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.onSurface,
  },
  error: { color: colors.error, fontFamily: fonts.bodyMedium, marginTop: spacing.lg },
  linkCenter: { textAlign: "center", fontFamily: fonts.body, color: colors.onSurfaceSecondary },
});
