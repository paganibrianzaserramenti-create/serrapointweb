import { useState } from "react";
import { View, Text, StyleSheet, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function RegisterBusiness() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { registerBusiness } = useAuth();
  const { refresh } = useBrand();
  const [f, setF] = useState({ company_name: "", name: "", email: "", phone: "", password: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setErr(null);
    if (f.company_name.trim().length < 2) return setErr("Inserisci il nome dell'azienda");
    if (!f.name.trim() || !f.email.trim()) return setErr("Nome e email sono obbligatori");
    if (f.password.length < 8) return setErr("La password deve avere almeno 8 caratteri");
    setBusy(true);
    try {
      await registerBusiness({ ...f, email: f.email.trim().toLowerCase() });
      await refresh().catch(() => {});
      router.replace("/billing");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const Field = ({ k, label, placeholder, secure, keyboardType }: any) => (
    <View style={{ marginTop: spacing.lg }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={`biz-${k}`}
        value={(f as any)[k]}
        onChangeText={(v) => setF({ ...f, [k]: v })}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        secureTextEntry={secure}
        keyboardType={keyboardType}
        autoCapitalize={k === "email" || k === "password" ? "none" : "words"}
        style={styles.input}
      />
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="biz-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>SerraPoint · Per serramentisti</Text>
        <Text style={styles.title}>Registra la tua azienda</Text>
        <Text style={styles.sub}>Avrai un'app a tuo marchio per i tuoi clienti: assistenza, tracciamento ordini, offerte e promemoria. 14 giorni gratis, poi abbonamento mensile o annuale.</Text>

        <Field k="company_name" label="Nome azienda" placeholder="es. Rossi Serramenti" />
        <Field k="name" label="Il tuo nome" placeholder="Nome e cognome" />
        <Field k="email" label="Email (accesso amministratore)" placeholder="nome@azienda.it" keyboardType="email-address" />
        <Field k="phone" label="Telefono" placeholder="+39 ..." keyboardType="phone-pad" />
        <Field k="password" label="Password" placeholder="Minimo 8 caratteri" secure />

        {err && <Text testID="biz-error" style={styles.error}>{err}</Text>}
        <BrandButton testID="biz-submit" title="Crea la mia app" onPress={submit} loading={busy} style={{ marginTop: spacing.xl }} />
        <Text style={styles.hint}>Dopo la registrazione potrai attivare la prova gratuita e personalizzare logo, colori e contatti.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, marginTop: spacing.sm },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.muted, letterSpacing: 1.5, textTransform: "uppercase" },
  input: { borderBottomWidth: 1, borderBottomColor: colors.borderStrong, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 16, color: colors.onSurface },
  error: { fontFamily: fonts.body, color: colors.error, marginTop: spacing.lg, fontSize: 13 },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: spacing.md, textAlign: "center", lineHeight: 17 },
});
