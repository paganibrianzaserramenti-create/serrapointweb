import { useMemo, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

const DURATIONS = [60, 75, 90, 120, 180];

export default function AdminOrderNew() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: users } = useQuery({ queryKey: ["adminUsers"], queryFn: api.adminUsers });

  const [search, setSearch] = useState("");
  const [client, setClient] = useState<any | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [duration, setDuration] = useState(90);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (users || []).filter((u: any) => !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q)).slice(0, 6);
  }, [users, search]);

  const submit = async () => {
    setErr(null);
    if (!client) return setErr("Seleziona un cliente");
    if (!title.trim()) return setErr("Descrivi l'ordine (es. 6 finestre PVC + 1 portafinestra)");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr("Data nel formato AAAA-MM-GG");
    setSaving(true);
    try {
      await api.createOrder({ user_id: client.id, title: title.trim(), purchase_date: date, duration_days: duration, internal_note: note });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["adminStats"] });
      router.back();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="order-new-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Nuovo ordine</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Cliente</Text>
        {client ? (
          <View style={styles.selected}>
            <View style={{ flex: 1 }}>
              <Text style={styles.selName}>{client.name}</Text>
              <Text style={styles.selEmail}>{client.email}</Text>
            </View>
            <Pressable testID="order-client-clear" onPress={() => setClient(null)} style={{ padding: spacing.sm }}>
              <Feather name="x" size={18} color={colors.muted} />
            </Pressable>
          </View>
        ) : (
          <>
            <TextInput testID="order-client-search" value={search} onChangeText={setSearch} placeholder="Cerca per nome o email" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" />
            {matches.map((u: any) => (
              <Pressable key={u.id} testID={`order-client-${u.id}`} onPress={() => setClient(u)} style={styles.userRow}>
                <Feather name="user" size={16} color={colors.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.selName}>{u.name}</Text>
                  <Text style={styles.selEmail}>{u.email}</Text>
                </View>
              </Pressable>
            ))}
          </>
        )}

        <Text style={styles.label}>Descrizione ordine (visibile al cliente)</Text>
        <TextInput testID="order-title" value={title} onChangeText={setTitle} placeholder="es. 6 finestre PVC + 1 portafinestra" placeholderTextColor={colors.muted} style={styles.input} />

        <Text style={styles.label}>Data acquisto</Text>
        <TextInput testID="order-date" value={date} onChangeText={setDate} placeholder="AAAA-MM-GG" placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" />

        <Text style={styles.label}>Durata percorso (giorni fino all'installazione)</Text>
        <View style={styles.chips}>
          {DURATIONS.map((d) => (
            <Pressable key={d} testID={`order-duration-${d}`} onPress={() => setDuration(d)} style={[styles.chip, duration === d && styles.chipActive]}>
              <Text style={[styles.chipText, duration === d && { color: colors.onBrand }]}>{d} gg</Text>
            </Pressable>
          ))}
        </View>
        <TextInput testID="order-duration-custom" value={String(duration)} onChangeText={(v) => setDuration(parseInt(v.replace(/\D/g, ""), 10) || 0)} keyboardType="number-pad" placeholder="Durata personalizzata in giorni (nessun limite)" placeholderTextColor={colors.muted} style={styles.input} />

        <Text style={styles.label}>Nota interna (solo admin)</Text>
        <TextInput testID="order-note" value={note} onChangeText={setNote} placeholder="es. vetri in ritardo dal fornitore" placeholderTextColor={colors.muted} style={styles.input} multiline />

        {err && <Text testID="order-error" style={styles.error}>{err}</Text>}

        <BrandButton testID="order-submit" title="Crea ordine e avvia messaggi" onPress={submit} loading={saving} style={{ marginTop: spacing.xl }} />
        <Text style={styles.hint}>Il cliente riceverà subito il messaggio "Ordine confermato" e poi un aggiornamento automatico a ogni fase.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.muted, letterSpacing: 1.5, textTransform: "uppercase", marginTop: spacing.xl, marginBottom: spacing.xs },
  input: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  userRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  selected: { flexDirection: "row", alignItems: "center", padding: spacing.md, backgroundColor: colors.surfaceSecondary },
  selName: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.onSurface },
  selEmail: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  chips: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  error: { fontFamily: fonts.body, color: colors.error, marginTop: spacing.lg },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: spacing.md, lineHeight: 17, textAlign: "center" },
});
