import { View, Text, StyleSheet, Pressable, ScrollView, Linking } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";

function fmt(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("it-IT", { year: "numeric", month: "long", day: "numeric" });
}

export default function Profilo() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { brand } = useBrand();
  const router = useRouter();

  const rows = [
    { icon: "truck", label: "I miei ordini", href: "/orders" as const, testID: "p-orders" },
    { icon: "bell", label: "Notifiche", href: "/notifications" as const, testID: "p-notifications" },
    { icon: "package", label: "I miei prodotti", href: "/products" as const, testID: "p-products" },
    { icon: "file-text", label: "Carica fattura", href: "/invoice-upload" as const, testID: "p-invoice" },
    { icon: "book-open", label: "Guide d'uso e manutenzione", href: "/care-guides" as const, testID: "p-guides" },
    { icon: "help-circle", label: "Domande frequenti", href: "/faq" as const, testID: "p-faq" },
    { icon: "gift", label: "Referenze", href: "/referrals" as const, testID: "p-referrals" },
    { icon: "tool", label: "Storico assistenze", href: "/(tabs)/servizio" as const, testID: "p-history" },
    ...(user?.role === "admin"
      ? [
          { icon: "shield", label: "Pannello Admin", href: "/admin" as const, testID: "p-admin" },
          { icon: "credit-card", label: "Abbonamento app", href: "/billing" as const, testID: "p-billing" },
          { icon: "grid", label: "QR e link della mia azienda", href: "/my-qr" as const, testID: "p-qr" },
        ]
      : []),
  ];

  const contacts = [
    { icon: "phone", value: brand.phone, onPress: () => Linking.openURL(`tel:${brand.phone.replace(/\s/g, "")}`) },
    { icon: "message-circle", value: brand.whatsapp ? `WhatsApp ${brand.whatsapp}` : "", onPress: () => Linking.openURL(`https://wa.me/${brand.whatsapp.replace(/[^\d]/g, "")}`) },
    { icon: "mail", value: brand.email, onPress: () => Linking.openURL(`mailto:${brand.email}`) },
    { icon: "map-pin", value: brand.address, onPress: () => Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(brand.address)}`) },
    { icon: "globe", value: brand.website, onPress: () => Linking.openURL(brand.website.startsWith("http") ? brand.website : `https://${brand.website}`) },
    { icon: "clock", value: brand.hours, onPress: undefined },
  ].filter((c) => c.value);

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

      {contacts.length > 0 && (
        <View style={{ paddingHorizontal: spacing.xl, marginTop: spacing.xxl }}>
          <Text style={styles.eyebrow}>Contatti {brand.company_name}</Text>
          <View style={[styles.contractCard, { marginHorizontal: 0, marginTop: spacing.md }]}>
            {contacts.map((c, idx) => (
              <Pressable key={c.icon} onPress={c.onPress} disabled={!c.onPress} style={[styles.contactRow, idx < contacts.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
                <Feather name={c.icon as any} size={16} color={colors.brand} />
                <Text style={styles.contactText}>{c.value}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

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
  contactRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  contactText: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.onSurface },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, marginTop: spacing.xxl, marginHorizontal: spacing.xl, paddingVertical: spacing.md, borderWidth: 1, borderColor: colors.error },
  logoutText: { fontFamily: fonts.bodySemi, color: colors.error, fontSize: 14, letterSpacing: 1, textTransform: "uppercase" },
});
