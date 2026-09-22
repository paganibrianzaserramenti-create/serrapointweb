import { View, Text, StyleSheet, ScrollView, Pressable, ImageBackground } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/src/auth";
import { useBrand, assetUrl } from "@/src/brand";
import { Image } from "expo-image";
import { api } from "@/src/api";
import { colors, fonts, spacing, mix } from "@/src/theme";
import { OrderProgressBar } from "@/src/components/order-progress";

const HERO = "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg";

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
}

const QUICK_ACTIONS = [
  { icon: "tool", title: "Richiedi Assistenza", subtitle: "Servizio tecnico e diagnosi AI", href: "/service-new" as const, testID: "qa-service" },
  { icon: "truck", title: "I Miei Ordini", subtitle: "Segui l'avanzamento fino all'installazione", href: "/orders" as const, testID: "qa-orders" },
  { icon: "gift", title: "Programma Referenze", subtitle: "Invita amici, guadagna punti", href: "/referrals" as const, testID: "qa-referrals" },
  { icon: "package", title: "I Miei Prodotti", subtitle: "Fattura, guide d'uso e manutenzione", href: "/products" as const, testID: "qa-products" },
  { icon: "help-circle", title: "Domande Frequenti", subtitle: "Risolvi da solo i piccoli problemi", href: "/faq" as const, testID: "qa-faq" },
];

export default function Home() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { brand } = useBrand();
  const router = useRouter();

  const days = daysUntil(user?.contract_expires ?? null);

  const { data: services } = useQuery({ queryKey: ["services"], queryFn: api.listServiceRequests });
  const openCount = (services || []).filter((s: any) => s.status !== "completata" && s.status !== "annullata").length;
  const { data: orders } = useQuery({ queryKey: ["orders"], queryFn: api.listOrders, enabled: user?.role !== "admin" });
  const activeOrder = (orders || []).find((o: any) => o.status === "in_corso");
  const { data: notif } = useQuery({ queryKey: ["notifications"], queryFn: api.listNotifications, refetchInterval: 60000 });
  const unread = notif?.unread_count || 0;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface }} contentContainerStyle={{ paddingBottom: spacing.xxxl }}>
      <ImageBackground source={{ uri: assetUrl(brand.hero_image_url) || HERO }} style={[styles.hero, { paddingTop: insets.top + spacing.lg }]}>
        <LinearGradient
          colors={["rgba(0,0,0,0.15)", mix(colors.surfaceInverse, "#000000", 0.1) + "E6"]}
          style={StyleSheet.absoluteFill}
        />
        <Pressable testID="notif-bell" onPress={() => router.push("/notifications")} style={[styles.bell, { top: insets.top + spacing.sm }]}>
          <Feather name="bell" size={22} color={colors.onBrand} />
          {unread > 0 && (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>{unread > 9 ? "9+" : unread}</Text>
            </View>
          )}
        </Pressable>
        <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.xl }}>
          {brand.logo_url ? <Image source={{ uri: assetUrl(brand.logo_url) }} style={styles.logo} contentFit="contain" /> : null}
          <Text style={styles.brand}>{brand.company_name}</Text>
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

        {activeOrder && (
          <Pressable testID="active-order-card" onPress={() => router.push(`/order/${activeOrder.id}`)} style={styles.orderCard}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={styles.orderEyebrow}>Il tuo ordine</Text>
              <Text style={styles.orderEyebrow}>Giorno {Math.min(activeOrder.elapsed_days, activeOrder.duration_days)}/{activeOrder.duration_days}</Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm }}>
              <Feather name={activeOrder.current_phase.icon} size={18} color={colors.brand} />
              <Text style={styles.orderPhase}>{activeOrder.current_phase.title}</Text>
            </View>
            <Text style={styles.orderTitle} numberOfLines={1}>{activeOrder.title}</Text>
            <OrderProgressBar progress={activeOrder.progress} />
          </Pressable>
        )}

        {brand.gallery?.length > 0 && (
          <View style={{ marginBottom: spacing.lg }}>
            <Text style={styles.orderEyebrow}>I nostri lavori</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {brand.gallery.map((g) => (
                <Image key={g} source={{ uri: assetUrl(g) }} style={{ width: 160, height: 120, backgroundColor: colors.surfaceTertiary }} contentFit="cover" />
              ))}
            </ScrollView>
          </View>
        )}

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
  bell: { position: "absolute", right: spacing.lg, width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 22 },
  bellBadge: { position: "absolute", top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  bellBadgeText: { fontFamily: fonts.bodySemi, fontSize: 10, color: colors.onBrand },
  logo: { width: 96, height: 40, marginBottom: spacing.sm, alignSelf: "flex-start" },
  orderCard: { padding: spacing.lg, backgroundColor: colors.surfaceSecondary, marginBottom: spacing.lg },
  orderEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: colors.muted },
  orderPhase: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  orderTitle: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: 2 },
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
