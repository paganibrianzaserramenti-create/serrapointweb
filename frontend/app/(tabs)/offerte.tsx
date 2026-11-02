import { View, Text, StyleSheet, FlatList, ImageBackground, ActivityIndicator, Pressable, Linking } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import Feather from "@react-native-vector-icons/feather";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing } from "@/src/theme";

function fmt(iso?: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long" });
}

export default function Offerte() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const promos = useQuery({ queryKey: ["promotions"], queryFn: api.listPromotions });
  const social = useQuery({ queryKey: ["socialPosts"], queryFn: api.socialPosts });

  const items = [
    ...(promos.data || []).map((p: any) => ({ kind: "promo", key: `p-${p.id}`, data: p })),
    ...((social.data?.items || []).length ? [{ kind: "heading", key: "h-social" }] : []),
    ...(social.data?.items || []).map((p: any) => ({ kind: "post", key: `s-${p.source}-${p.id}`, data: p })),
  ];

  const refetch = () => {
    promos.refetch();
    social.refetch();
  };

  const openPost = (p: any) => {
    if (p.permalink) Linking.openURL(p.permalink);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.eyebrow}>Esclusiva</Text>
        <Text style={styles.title}>Offerte per te</Text>
      </View>
      {promos.isLoading && social.isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.key}
          onRefresh={() => { refetch(); }}
          refreshing={promos.isFetching || social.isFetching}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListHeaderComponent={
            social.data?.is_sample && user?.role === "admin" ? (
              <Pressable testID="social-connect-banner" onPress={() => router.push("/admin-brand")} style={styles.sampleBanner}>
                <Feather name="instagram" size={18} color={colors.onBrandTertiary} />
                <Text style={styles.sampleText}>Post di esempio: collega Instagram e Facebook dal pannello per mostrare gli ultimi 10 post reali.</Text>
                <Feather name="chevron-right" size={18} color={colors.onBrandTertiary} />
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Nessuna offerta al momento</Text>
              <Text style={styles.emptySub}>Torna a trovarci a breve.</Text>
            </View>
          }
          renderItem={({ item }) => {
            if (item.kind === "heading") {
              return (
                <View style={styles.socialHead}>
                  <Text style={styles.eyebrow}>Dai nostri social</Text>
                  <Text style={styles.socialTitle}>Ultime novità</Text>
                  <View style={{ flexDirection: "row", gap: spacing.lg, marginTop: spacing.sm }}>
                    {social.data?.instagram_handle ? (
                      <Pressable onPress={() => Linking.openURL(`https://instagram.com/${social.data.instagram_handle}`)} style={styles.handle}>
                        <Feather name="instagram" size={14} color={colors.brand} />
                        <Text style={styles.handleText}>@{social.data.instagram_handle}</Text>
                      </Pressable>
                    ) : null}
                    {social.data?.facebook_handle ? (
                      <Pressable onPress={() => Linking.openURL(`https://facebook.com/${social.data.facebook_handle}`)} style={styles.handle}>
                        <Feather name="facebook" size={14} color={colors.brand} />
                        <Text style={styles.handleText}>{social.data.facebook_handle}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            }
            if (item.kind === "post") {
              const p = item.data;
              return (
                <Pressable testID={`social-${p.id}`} onPress={() => openPost(p)} style={styles.post}>
                  <Image source={{ uri: p.image }} style={styles.postImage} contentFit="cover" transition={200} />
                  <View style={styles.postBody}>
                    <View style={styles.postMeta}>
                      <Feather name={p.source === "instagram" ? "instagram" : "facebook"} size={14} color={colors.brand} />
                      <Text style={styles.postSource}>{p.source === "instagram" ? "Instagram" : "Facebook"}</Text>
                      <Text style={styles.postDate}>· {fmt(p.timestamp)}</Text>
                      {p.is_sample ? <Text style={styles.sampleTag}>ESEMPIO</Text> : null}
                    </View>
                    <Text style={styles.postCaption} numberOfLines={4}>{p.caption}</Text>
                  </View>
                </Pressable>
              );
            }
            const promo = item.data;
            return (
              <ImageBackground
                testID={`promo-${promo.id}`}
                source={{ uri: promo.image_url || "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg" }}
                style={styles.card}
              >
                <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.8)"]} style={StyleSheet.absoluteFill} />
                {promo.discount_label ? (
                  <View style={styles.discountBadge}>
                    <Text style={styles.discountText}>{promo.discount_label}</Text>
                  </View>
                ) : null}
                <View style={styles.cardBody}>
                  <Text style={styles.cardSub}>{promo.subtitle}</Text>
                  <Text style={styles.cardTitle}>{promo.title}</Text>
                  <Text style={styles.cardBodyText} numberOfLines={3}>{promo.body}</Text>
                </View>
              </ImageBackground>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  sampleBanner: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, backgroundColor: colors.brandTertiary },
  sampleText: { flex: 1, fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.onBrandTertiary },
  socialHead: { paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  socialTitle: { fontFamily: fonts.display, fontSize: 28, color: colors.onSurface, marginTop: 4 },
  handle: { flexDirection: "row", alignItems: "center", gap: 6 },
  handleText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.brand },
  post: { marginHorizontal: spacing.xl, marginBottom: spacing.lg, backgroundColor: colors.surfaceSecondary },
  postImage: { width: "100%", height: 260, backgroundColor: colors.surfaceTertiary },
  postBody: { padding: spacing.lg },
  postMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  postSource: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", color: colors.brand },
  postDate: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  sampleTag: { marginLeft: "auto", fontFamily: fonts.bodyMedium, fontSize: 9, letterSpacing: 1, color: colors.muted, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 2 },
  postCaption: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.onSurface, marginTop: spacing.sm },
  card: { height: 380, justifyContent: "flex-end", marginBottom: spacing.xs },
  cardBody: { padding: spacing.xl },
  cardSub: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.onBrand, opacity: 0.85 },
  cardTitle: { fontFamily: fonts.display, fontSize: 34, color: colors.onBrand, marginTop: 6, lineHeight: 38 },
  cardBodyText: { fontFamily: fonts.body, fontSize: 14, color: colors.onBrand, marginTop: spacing.md, opacity: 0.9, lineHeight: 20 },
  discountBadge: { position: "absolute", top: spacing.xl, right: spacing.xl, backgroundColor: colors.brand, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  discountText: { fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1, color: colors.onBrand },
  empty: { alignItems: "center", paddingTop: spacing.xxxl, paddingHorizontal: spacing.xl, gap: spacing.md },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  emptySub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
});
