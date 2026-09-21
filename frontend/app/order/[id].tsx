import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { OrderProgressBar, OrderStatusLabel, fmtDate } from "@/src/components/order-progress";

export default function OrderDetail() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: order, isLoading } = useQuery({ queryKey: ["order", id], queryFn: () => api.getOrder(id!), enabled: !!id });

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="order-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>

      {isLoading || !order ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
          <View style={{ paddingHorizontal: spacing.xl }}>
            <OrderStatusLabel status={order.status} />
            <Text style={styles.title}>{order.title}</Text>
            <Text style={styles.sub}>Acquisto del {fmtDate(order.purchase_date)}</Text>
          </View>

          <View style={styles.heroCard}>
            <Text style={styles.heroEyebrow}>Fase attuale</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm }}>
              <Feather name={order.current_phase.icon} size={26} color={colors.onSurfaceInverse} />
              <Text style={styles.heroPhase}>{order.current_phase.title}</Text>
            </View>
            <Text style={styles.heroBody}>{order.current_phase.body}</Text>
            <OrderProgressBar progress={order.progress} inverse />
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: spacing.sm }}>
              <Text style={styles.heroMeta}>Giorno {Math.min(order.elapsed_days, order.duration_days)} di {order.duration_days}</Text>
              <Text style={styles.heroMeta}>Installazione prevista: {fmtDate(order.estimated_date)}</Text>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.eyebrow}>Percorso del tuo ordine</Text>
            {order.phases.map((p: any, idx: number) => {
              const isCurrent = p.key === order.current_phase.key && order.status !== "completato";
              const last = idx === order.phases.length - 1;
              return (
                <View key={p.key} style={styles.stepRow} testID={`phase-${p.key}`}>
                  <View style={{ alignItems: "center", width: 28 }}>
                    <View style={[styles.dot, p.reached && styles.dotReached, isCurrent && styles.dotCurrent]}>
                      {p.reached && !isCurrent && <Feather name="check" size={12} color={colors.onBrand} />}
                    </View>
                    {!last && <View style={[styles.line, p.reached && order.phases[idx + 1].reached && { backgroundColor: colors.brand }]} />}
                  </View>
                  <View style={{ flex: 1, paddingBottom: last ? 0 : spacing.lg }}>
                    <Text style={[styles.stepTitle, !p.reached && { color: colors.muted }]}>{p.title}</Text>
                    <Text style={styles.stepDate}>{p.reached ? fmtDate(p.date) : `Previsto ${fmtDate(p.date)}`}</Text>
                    {isCurrent && <Text style={styles.stepBody}>{p.body}</Text>}
                  </View>
                </View>
              );
            })}
          </View>

          <View style={styles.infoBox}>
            <Feather name="message-circle" size={18} color={colors.onBrandTertiary} />
            <Text style={styles.infoText}>
              Riceverai un aggiornamento automatico in app a ogni fase. Non serve chiamare: se hai bisogno, apri una richiesta dalla sezione Assistenza.
            </Text>
          </View>

          {(order.messages || []).length > 0 && (
            <View style={styles.section}>
              <Text style={styles.eyebrow}>Aggiornamenti ricevuti</Text>
              {order.messages.map((m: any) => (
                <View key={m.id} style={styles.msg}>
                  <Text style={styles.msgDate}>{fmtDate(m.created_at)}</Text>
                  <Text style={styles.msgTitle}>{m.title}</Text>
                  <Text style={styles.msgBody}>{m.body}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.onSurface, marginTop: 4, lineHeight: 34 },
  sub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: spacing.xs },
  heroCard: { marginHorizontal: spacing.xl, marginTop: spacing.xl, padding: spacing.xl, backgroundColor: colors.surfaceInverse },
  heroEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: colors.onSurfaceInverse, opacity: 0.6 },
  heroPhase: { fontFamily: fonts.display, fontSize: 28, color: colors.onSurfaceInverse, flex: 1 },
  heroBody: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.onSurfaceInverse, opacity: 0.85, marginTop: spacing.md },
  heroMeta: { fontFamily: fonts.body, fontSize: 11, color: colors.onSurfaceInverse, opacity: 0.7 },
  section: { paddingHorizontal: spacing.xl, paddingTop: spacing.xxl },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted, marginBottom: spacing.lg },
  stepRow: { flexDirection: "row", gap: spacing.md },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  dotReached: { backgroundColor: colors.brand, borderColor: colors.brand },
  dotCurrent: { backgroundColor: colors.surface, borderColor: colors.brand, borderWidth: 4 },
  line: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 4 },
  stepTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface },
  stepDate: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  stepBody: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.onSurfaceSecondary, marginTop: spacing.sm },
  infoBox: { flexDirection: "row", gap: spacing.md, marginHorizontal: spacing.xl, marginTop: spacing.xxl, padding: spacing.lg, backgroundColor: colors.brandTertiary },
  infoText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.onBrandTertiary },
  msg: { paddingVertical: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  msgDate: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1, textTransform: "uppercase", color: colors.muted },
  msgTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface, marginTop: 4 },
  msgBody: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.onSurfaceSecondary, marginTop: 4 },
});
