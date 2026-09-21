import { View, Text, StyleSheet, Pressable, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing } from "@/src/theme";

function fmt(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("it-IT", { year: "numeric", month: "long", day: "numeric" });
}

export default function Profilo() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const router = useRouter();

  const rows = [
    { icon: "package", label: "I miei prodotti", href: "/products" as const, testID: "p-products" },
    { icon: "book-open", label: "Guide d'uso e manutenzione", href: "/care-guides" as const, testID: "p-guides" },
    { icon: "help-circle", label: "Domande frequenti", href: "/faq" as const, testID: "p-faq" },
    { icon: "gift", label: "Referenze", href: "/referrals" as const, testID: "p-referrals" },
    { icon: "tool", label: "Storico assistenze", href: "/(tabs)/servizio" as const, testID: "p-history" },
    ...(user?.role === "admin" ? [{ icon: "shield", label: "Pannello Admin", href: "/admin" as const, testID: "p-admin" }] : []),
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface }} contentContainerStyle={{ paddingBottom: 120 }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.xl }]}>
        <Text style={styles.eyebrow}>Profilo</Text>
        <Text style={styles.name}>{user?.name}</Text>
        <Text style={styles.email}>{user?.email}</Text>
      </View>

      <View style={styles.contractCard}>
        <View style={styles.contractRow}>
          <Text style={styles.contractLabel}>Contratto</Text>
          <Text style={styles.contractValue}>{user?.contract_status === "active" ? "Attivo" : "Non attivo"}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.contractRow}>
          <Text style={styles.contractLabel}>Scadenza</Text>
          <Text style={styles.contractValue}>{fmt(user?.contract_expires ?? null)}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.contractRow}>
          <Text style={styles.contractLabel}>Codice referenza</Text>
          <Text style={[styles.contractValue, { fontFamily: fonts.bodySemi, color: colors.brand }]}>
            {user?.referral_code}
          </Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.contractRow}>
          <Text style={styles.contractLabel}>Punti fedeltà</Text>
          <Text style={[styles.contractValue, { fontFamily: fonts.bodySemi }]}>{user?.reward_points ?? 0}</Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: spacing.xl, marginTop: spacing.xl }}>
        {rows.map((r, idx) => (
          <Pressable
            key={r.label}
            testID={r.testID}
            onPress={() => router.push(r.href)}
            style={[styles.link, idx === rows.length - 1 && { borderBottomWidth: 0 }]}
          >
            <Feather name={r.icon as any} size={20} color={colors.onSurface} />
            <Text style={styles.linkText}>{r.label}</Text>
            <Feather name="chevron-right" size={20} color={colors.muted} />
          </Pressable>
        ))}
      </View>

      <Pressable
        testID="logout-btn"
        onPress={logout}
        style={styles.logout}
      >
        <Feather name="log-out" size={18} color={colors.error} />
        <Text style={styles.logoutText}>Esci</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  name: { fontFamily: fonts.display, fontSize: 34, color: colors.onSurface, marginTop: 4 },
  email: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: 4 },
  contractCard: { marginHorizontal: spacing.xl, backgroundColor: colors.surfaceSecondary, padding: spacing.lg },
  contractRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: spacing.sm },
  contractLabel: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, letterSpacing: 1, textTransform: "uppercase" },
  contractValue: { fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  link: { flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  linkText: { flex: 1, fontFamily: fonts.body, fontSize: 16, color: colors.onSurface },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, marginTop: spacing.xxl, marginHorizontal: spacing.xl, paddingVertical: spacing.md, borderWidth: 1, borderColor: colors.error },
  logoutText: { fontFamily: fonts.bodySemi, color: colors.error, fontSize: 14, letterSpacing: 1, textTransform: "uppercase" },
});
