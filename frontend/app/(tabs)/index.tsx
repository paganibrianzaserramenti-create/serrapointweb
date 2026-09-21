import { View, Text, StyleSheet, ScrollView, Pressable, ImageBackground } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

const HERO = "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg";

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

const QUICK_ACTIONS = [
  { icon: "tool", title: "Richiedi Assistenza", subtitle: "Servizio tecnico e diagnosi AI", href: "/service-new" as const, testID: "qa-service" },
  { icon: "gift", title: "Programma Referenze", subtitle: "Invita amici, guadagna punti", href: "/referrals" as const, testID: "qa-referrals" },
  { icon: "package", title: "I Miei Prodotti", subtitle: "Guide d'uso e manutenzione", href: "/products" as const, testID: "qa-products" },
  { icon: "help-circle", title: "Domande Frequenti", subtitle: "Risolvi da solo i piccoli problemi", href: "/faq" as const, testID: "qa-faq" },
];

export default function Home() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();

  const days = daysUntil(user?.contract_expires ?? null);

  const { data: services } = useQuery({ queryKey: ["services"], queryFn: api.listServiceRequests });
  const openCount = (services || []).filter((s: any) => s.status !== "completata" && s.status !== "annullata").length;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface }} contentContainerStyle={{ paddingBottom: spacing.xxxl }}>
      <ImageBackground source={{ uri: HERO }} style={[styles.hero, { paddingTop: insets.top + spacing.lg }]}>
        <LinearGradient
          colors={["rgba(42,38,36,0.2)", "rgba(42,38,36,0.9)"]}
          style={StyleSheet.absoluteFill}
        />
        <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.xl }}>
          <Text style={styles.brand}>Brianza Serramenti</Text>
          <Text style={styles.hello}>Buongiorno,{"\n"}{user?.name?.split(" ")[0] || "Cliente"}</Text>
          <View style={styles.badge}>
            <View style={styles.dot} />
            <Text style={styles.badgeText}>
              {user?.contract_status === "active" ? "Contratto Manutenzione Attivo" : "Contratto non attivo"}
              {days !== null ? ` · ${days} giorni` : ""}
            </Text>
          </View>
        </View>
      </ImageBackground>

      {user?.role === "admin" && (
        <Pressable testID="admin-entry" onPress={() => router.push("/admin")} style={styles.adminBanner}>
          <Feather name="shield" size={18} color={colors.onBrand} />
          <Text style={styles.adminText}>Apri Pannello Amministratore</Text>
          <Feather name="chevron-right" size={18} color={colors.onBrand} />
        </Pressable>
      )}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionEyebrow}>La tua area</Text>
          <Text style={styles.sectionTitle}>Servizi rapidi</Text>
        </View>

        {openCount > 0 && (
          <Pressable
            testID="open-requests-card"
            onPress={() => router.push("/(tabs)/servizio")}
            style={styles.alertRow}
          >
            <Feather name="clock" size={20} color={colors.brand} />
            <Text style={styles.alertText}>
              {openCount} richiest{openCount > 1 ? "e" : "a"} di assistenza in corso
            </Text>
            <Feather name="chevron-right" size={20} color={colors.muted} />
          </Pressable>
        )}

        {QUICK_ACTIONS.map((a, idx) => (
          <Pressable
            key={a.title}
            testID={a.testID}
            onPress={() => router.push(a.href)}
            style={[styles.row, idx === QUICK_ACTIONS.length - 1 && { borderBottomWidth: 0 }]}
          >
            <View style={styles.iconWrap}>
              <Feather name={a.icon as any} size={20} color={colors.onSurface} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{a.title}</Text>
              <Text style={styles.rowSub}>{a.subtitle}</Text>
            </View>
            <Feather name="chevron-right" size={22} color={colors.muted} />
          </Pressable>
        ))}
      </View>

      <View style={[styles.pointsCard]}>
        <View>
          <Text style={styles.pointsLabel}>Punti Fedeltà</Text>
          <Text style={styles.pointsValue}>{user?.reward_points ?? 0}</Text>
        </View>
        <Pressable testID="points-cta" onPress={() => router.push("/referrals")} style={styles.pointsCta}>
          <Text style={styles.pointsCtaText}>Guadagna di più</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: { height: 340, justifyContent: "flex-end" },
  brand: { fontFamily: fonts.bodyMedium, color: colors.onBrand, fontSize: 12, letterSpacing: 3, textTransform: "uppercase", opacity: 0.9 },
  hello: { fontFamily: fonts.display, color: colors.onBrand, fontSize: 40, lineHeight: 44, marginTop: spacing.sm },
  badge: { flexDirection: "row", alignItems: "center", marginTop: spacing.lg, alignSelf: "flex-start", paddingVertical: 6, paddingHorizontal: 12, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 999 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#8BBF6B", marginRight: 8 },
  badgeText: { fontFamily: fonts.bodyMedium, color: colors.onBrand, fontSize: 12, letterSpacing: 0.5 },
  adminBanner: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.brand, paddingVertical: spacing.md, paddingHorizontal: spacing.xl },
  adminText: { flex: 1, color: colors.onBrand, fontFamily: fonts.bodySemi, fontSize: 14 },
  section: { paddingHorizontal: spacing.xl, paddingTop: spacing.xxl },
  sectionHead: { marginBottom: spacing.lg },
  sectionEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  sectionTitle: { fontFamily: fonts.display, fontSize: 28, color: colors.onSurface, marginTop: 4 },
  alertRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.md, backgroundColor: colors.brandTertiary, marginBottom: spacing.lg },
  alertText: { flex: 1, fontFamily: fonts.bodyMedium, color: colors.onBrandTertiary },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider, gap: spacing.lg },
  iconWrap: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onSurface },
  rowSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: 2 },
  pointsCard: { marginHorizontal: spacing.xl, marginTop: spacing.xxl, padding: spacing.xl, backgroundColor: colors.surfaceInverse, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  pointsLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: colors.onSurfaceInverse, opacity: 0.6 },
  pointsValue: { fontFamily: fonts.display, fontSize: 42, color: colors.onSurfaceInverse, marginTop: 4 },
  pointsCta: { backgroundColor: colors.brand, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  pointsCtaText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.onBrand, letterSpacing: 1, textTransform: "uppercase" },
});
