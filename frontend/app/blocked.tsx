import { View, Text, StyleSheet, Pressable } from "react-native";
import { useRouter } from "expo-router";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function Blocked() {
  const router = useRouter();
  const { user, logout, refresh } = useAuth();
  const { brand } = useBrand();
  const isAdmin = user?.role === "admin";
  const pending = user?.tenant?.status === "pending";

  return (
    <View style={styles.wrap}>
      <View style={styles.iconBox}>
        <Feather name={pending ? "clock" : "lock"} size={30} color={colors.onBrandTertiary} />
      </View>
      <Text style={styles.eyebrow}>{user?.tenant?.name || brand.company_name}</Text>
      <Text testID="blocked-title" style={styles.title}>
        {isAdmin ? (pending ? "Attiva la tua app" : "Accesso sospeso") : "Servizio temporaneamente non disponibile"}
      </Text>
      <Text style={styles.sub}>
        {isAdmin
          ? pending
            ? "Completa l'attivazione con 14 giorni di prova gratuita per usare la tua app e renderla disponibile ai clienti."
            : "L'abbonamento risulta non pagato o annullato. Regolarizza il pagamento per riattivare immediatamente l'app per te e per i tuoi clienti."
          : "L'app di questa azienda non è al momento attiva. Per assistenza contatta direttamente il tuo serramentista."}
      </Text>
      {isAdmin ? (
        <BrandButton testID="blocked-pay" title={pending ? "Attiva la prova gratuita" : "Regolarizza il pagamento"} onPress={() => router.replace("/billing")} style={{ alignSelf: "stretch", marginTop: spacing.xl }} />
      ) : (
        <Pressable testID="blocked-retry" onPress={refresh} style={styles.linkBtn}>
          <Feather name="refresh-cw" size={14} color={colors.brand} />
          <Text style={styles.linkText}>Riprova</Text>
        </Pressable>
      )}
      <Pressable testID="blocked-logout" onPress={logout} style={styles.linkBtn}>
        <Feather name="log-out" size={14} color={colors.muted} />
        <Text style={[styles.linkText, { color: colors.muted }]}>Esci</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, backgroundColor: colors.surface },
  iconBox: { width: 64, height: 64, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandTertiary, marginBottom: spacing.lg },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.onSurface, textAlign: "center", marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, textAlign: "center", marginTop: spacing.md },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: spacing.lg, minHeight: 44 },
  linkText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
});
