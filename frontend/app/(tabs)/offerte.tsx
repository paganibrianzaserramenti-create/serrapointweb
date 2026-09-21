import { View, Text, StyleSheet, FlatList, ImageBackground, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

export default function Offerte() {
  const insets = useSafeAreaInsets();
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["promotions"],
    queryFn: api.listPromotions,
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.eyebrow}>Esclusiva</Text>
        <Text style={styles.title}>Offerte per te</Text>
      </View>
      {isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={data || []}
          keyExtractor={(i) => i.id}
          onRefresh={refetch}
          refreshing={isFetching}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Nessuna offerta al momento</Text>
              <Text style={styles.emptySub}>Torna a trovarci a breve.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <ImageBackground
              testID={`promo-${item.id}`}
              source={{ uri: item.image_url || "https://images.pexels.com/photos/5563471/pexels-photo-5563471.jpeg" }}
              style={styles.card}
            >
              <LinearGradient
                colors={["rgba(42,38,36,0)", "rgba(42,38,36,0.85)"]}
                style={StyleSheet.absoluteFill}
              />
              {item.discount_label ? (
                <View style={styles.discountBadge}>
                  <Text style={styles.discountText}>{item.discount_label}</Text>
                </View>
              ) : null}
              <View style={styles.cardBody}>
                <Text style={styles.cardSub}>{item.subtitle}</Text>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.cardBodyText} numberOfLines={3}>{item.body}</Text>
              </View>
            </ImageBackground>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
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
