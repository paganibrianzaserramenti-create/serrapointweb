import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, RefreshControl } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { OrderProgressBar, OrderStatusLabel, fmtDate } from "@/src/components/order-progress";

export default function Orders() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, refetch, isRefetching } = useQuery({ queryKey: ["orders"], queryFn: api.listOrders });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="orders-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.lg }}>
        <Text style={styles.eyebrow}>Tracciamento</Text>
        <Text style={styles.title}>I tuoi ordini</Text>
        <Text style={styles.sub}>Segui l'avanzamento dei tuoi serramenti, dalla conferma all'installazione.</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={data || []}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 120, gap: spacing.md }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} tintColor={colors.brand} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="shopping-bag" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>Nessun ordine attivo</Text>
              <Text style={styles.emptySub}>Quando acquisti nuovi serramenti, qui seguirai il loro percorso.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable testID={`order-${item.id}`} onPress={() => router.push(`/order/${item.id}`)} style={styles.card}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <OrderStatusLabel status={item.status} />
                <Text style={styles.meta}>Acquisto {fmtDate(item.purchase_date)}</Text>
              </View>
              <Text style={styles.name}>{item.title}</Text>
              <View style={styles.phaseRow}>
                <Feather name={item.current_phase.icon} size={16} color={colors.brand} />
                <Text style={styles.phase}>{item.current_phase.title}</Text>
              </View>
              <OrderProgressBar progress={item.progress} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: spacing.sm }}>
                <Text style={styles.meta}>Giorno {Math.min(item.elapsed_days, item.duration_days)} di {item.duration_days}</Text>
                <Text style={styles.meta}>Installazione prevista: {fmtDate(item.estimated_date)}</Text>
              </View>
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
  card: { padding: spacing.lg, backgroundColor: colors.surfaceSecondary },
  name: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onSurface, marginTop: spacing.sm },
  phaseRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm },
  phase: { fontFamily: fonts.display, fontSize: 20, color: colors.onSurface },
  meta: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  empty: { alignItems: "center", paddingTop: spacing.xxxl, gap: spacing.md, paddingHorizontal: spacing.xl },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  emptySub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, textAlign: "center" },
});
