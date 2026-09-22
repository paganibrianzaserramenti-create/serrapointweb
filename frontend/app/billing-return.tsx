import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ActivityIndicator } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import Feather from "@react-native-vector-icons/feather";
import { useAuth } from "@/src/auth";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function BillingReturn() {
  const router = useRouter();
  const { session_id, cancelled } = useLocalSearchParams<{ session_id?: string; cancelled?: string }>();
  const { user, refresh, loading } = useAuth();
  const [state, setState] = useState<"working" | "ok" | "cancelled" | "error">(cancelled ? "cancelled" : "working");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (loading || cancelled) return;
    if (!user) return; // il Gate porterà al login; al rientro l'utente potrà premere "aggiorna stato"
    if (!session_id) {
      setState("error");
      setMsg("Sessione di pagamento mancante");
      return;
    }
    (async () => {
      try {
        const r = await api.billingConfirm(session_id);
        await refresh();
        setState(r.status === "active" ? "ok" : "working");
        if (r.status !== "active") setMsg("Il pagamento è in elaborazione: lo stato si aggiornerà a breve.");
      } catch (e: any) {
        setState("error");
        setMsg(e.message);
      }
    })();
  }, [session_id, cancelled, user, loading, refresh]);

  return (
    <View style={styles.wrap}>
      {state === "working" && !msg ? (
        <>
          <ActivityIndicator color={colors.brand} />
          <Text style={styles.title}>Conferma del pagamento…</Text>
        </>
      ) : (
        <>
          <Feather name={state === "ok" ? "check-circle" : state === "cancelled" ? "x-circle" : "alert-circle"} size={48} color={state === "ok" ? colors.success : colors.brand} />
          <Text testID="billing-return-title" style={styles.title}>
            {state === "ok" ? "Abbonamento attivo!" : state === "cancelled" ? "Pagamento annullato" : "Attendi un momento"}
          </Text>
          <Text style={styles.sub}>
            {state === "ok"
              ? "La tua app è attiva. Personalizza logo, colori e contatti e condividi il QR con i tuoi clienti."
              : state === "cancelled"
                ? "Nessun addebito effettuato. Puoi riprovare quando vuoi."
                : msg}
          </Text>
          <BrandButton
            testID="billing-return-continue"
            title={state === "ok" ? "Vai alla mia app" : "Torna all'abbonamento"}
            onPress={() => router.replace(state === "ok" ? "/(tabs)" : "/billing")}
            style={{ marginTop: spacing.xl, alignSelf: "stretch" }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md, backgroundColor: colors.surface },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.onSurface, textAlign: "center" },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, textAlign: "center" },
});
