import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

export default function Products() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading } = useQuery({ queryKey: ["products"], queryFn: api.listProducts });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="prod-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable testID="prod-guides" onPress={() => router.push("/care-guides")} style={{ padding: spacing.sm }}>
          <Feather name="book-open" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.lg }}>
        <Text style={styles.eyebrow}>Catalogo personale</Text>
        <Text style={styles.title}>I tuoi prodotti</Text>
        <Text style={styles.sub}>Serramenti installati, guide d'uso e manutenzione.</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={data || []}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="package" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>Nessun prodotto</Text>
              <Text style={styles.emptySub}>I prodotti installati appariranno qui.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`product-${item.id}`}
              onPress={() => router.push({ pathname: "/care-guides", params: { type: item.product_type } })}
              style={styles.card}
            >
              <View style={styles.iconBox}>
                <Feather name={item.product_type === "pergola" ? "sun" : item.product_type === "vetrata" ? "square" : "layout"} size={22} color={colors.onSurface} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.type}>{item.product_type.toUpperCase()}</Text>
                <Text style={styles.name}>{item.name}</Text>
                {item.model ? <Text style={styles.meta}>Modello: {item.model}</Text> : null}
                {item.location ? <Text style={styles.meta}>Posizione: {item.location}</Text> : null}
                {item.installed_at ? <Text style={styles.meta}>Installato: {item.installed_at}</Text> : null}
              </View>
              <Feather name="chevron-right" size={22} color={colors.muted} />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: spacing.xs, lineHeight: 20 },
  card: { flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  iconBox: { width: 56, height: 56, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  type: { fontFamily: fonts.bodyMedium, fontSize: 10, letterSpacing: 2, color: colors.brand },
  name: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onSurface, marginTop: 2 },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  empty: { alignItems: "center", paddingTop: spacing.xxxl, gap: spacing.md },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  emptySub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
});
