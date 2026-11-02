import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  nuova: { label: "Nuova", color: colors.info },
  in_lavorazione: { label: "In lavorazione", color: colors.warning },
  programmata: { label: "Programmata", color: colors.brand },
  completata: { label: "Completata", color: colors.success },
  annullata: { label: "Annullata", color: colors.muted },
};

export default function Servizio() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["services"],
    queryFn: api.listServiceRequests,
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
        <Text style={styles.eyebrow}>Assistenza</Text>
        <Text style={styles.title}>Le tue richieste</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator style={{ marginTop: spacing.xxl }} color={colors.brand} />
      ) : (
        <FlatList
          data={data || []}
          keyExtractor={(i) => i.id}
          onRefresh={() => { refetch(); }}
          refreshing={isFetching}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Feather name="inbox" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>Nessuna richiesta</Text>
              <Text style={styles.emptySub}>Apri una richiesta di assistenza per iniziare.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const s = STATUS_LABEL[item.status] || STATUS_LABEL.nuova;
            return (
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowType}>{item.product_type.toUpperCase()}</Text>
                  <Text style={styles.rowDesc} numberOfLines={2}>{item.description}</Text>
                  <View style={styles.metaRow}>
                    <View style={[styles.statusPill, { borderColor: s.color }]}>
                      <View style={[styles.statusDot, { backgroundColor: s.color }]} />
                      <Text style={[styles.statusText, { color: s.color }]}>{s.label}</Text>
                    </View>
                    <Text style={styles.date}>{new Date(item.created_at).toLocaleDateString("it-IT")}</Text>
                  </View>
                </View>
              </View>
            );
          }}
        />
      )}

      <Pressable
        testID="new-service-fab"
        onPress={() => router.push("/service-new")}
        style={[styles.fab, { bottom: insets.bottom + 80 }]}
      >
        <Feather name="plus" size={22} color={colors.onBrand} />
        <Text style={styles.fabText}>Nuova richiesta</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  row: { paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  rowType: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, color: colors.brand },
  rowDesc: { fontFamily: fonts.body, fontSize: 15, color: colors.onSurface, marginTop: 4, lineHeight: 22 },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 0.5 },
  date: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  empty: { alignItems: "center", paddingTop: spacing.xxxl, paddingHorizontal: spacing.xl, gap: spacing.md },
  emptyTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  emptySub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, textAlign: "center" },
  fab: { position: "absolute", right: spacing.xl, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.brand, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  fabText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onBrand, letterSpacing: 0.5, textTransform: "uppercase" },
});
