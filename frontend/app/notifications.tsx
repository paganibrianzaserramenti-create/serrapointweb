import { useEffect } from "react";
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, RefreshControl } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

export default function Notifications() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { data, isLoading, refetch, isRefetching } = useQuery({ queryKey: ["notifications"], queryFn: api.listNotifications });

  useEffect(() => {
    if (data && data.unread_count > 0) {
      api.markNotificationsRead().then(() => qc.invalidateQueries({ queryKey: ["notifications"] }));
    }
  }, [data, qc]);

  const items = data?.items || [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="notif-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.lg }}>
        <Text style={styles.eyebrow}>Aggiornamenti</Text>
        <Text style={styles.title}>Notifiche</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingBottom: 120 }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} tintColor={colors.brand} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="bell" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>Nessuna notifica</Text>
              <Text style={styles.emptySub}>Gli aggiornamenti sui tuoi ordini appariranno qui.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`notif-${item.id}`}
              onPress={() => (item.kind === "maintenance" ? router.push({ pathname: "/care-guides", params: { type: item.product_type } }) : router.push(`/order/${item.order_id}`))}
              style={styles.row}
            >
              <View style={[styles.iconBox, !item.read && { backgroundColor: colors.brandTertiary }]}>
                <Feather name={item.icon || "bell"} size={20} color={!item.read ? colors.onBrandTertiary : colors.onSurface} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={styles.meta}>{item.order_title}</Text>
                  <Text style={styles.meta}>{fmtDateTime(item.created_at)}</Text>
                </View>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text style={styles.rowBody}>{item.body}</Text>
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
  row: { flexDirection: "row", gap: spacing.lg, paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  iconBox: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  meta: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface, marginTop: 4 },
  rowBody: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.onSurfaceSecondary, marginTop: 4 },
  empty: { alignItems: "center", paddingTop: spacing.xxxl, gap: spacing.md, paddingHorizontal: spacing.xl },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  emptySub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, textAlign: "center" },
});
