import { useMemo, useState } from "react";
import { View, Text, StyleSheet, FlatList, Pressable, TextInput, Alert, Linking, Modal, ActivityIndicator, RefreshControl, Switch } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

import { eur } from "@/src/utils/money";
const toCents = (v: string) => Math.round(parseFloat(v.replace(",", ".")) * 100);

const STATUS: Record<string, { label: string; color: string }> = {
  active: { label: "Attivo", color: colors.success },
  blocked: { label: "Bloccato", color: colors.error },
  pending: { label: "In attesa di pagamento", color: colors.warning },
};
const FILTERS = [
  { k: "all", label: "Tutte" },
  { k: "active", label: "Attive" },
  { k: "pending", label: "In attesa" },
  { k: "blocked", label: "Bloccate" },
] as const;

export default function SuperAdmin() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { logout } = useAuth();
  const tenants = useQuery({ queryKey: ["platformTenants"], queryFn: api.platformTenants });
  const settings = useQuery({ queryKey: ["platformSettings"], queryFn: api.platformSettings });
  const [feeTarget, setFeeTarget] = useState<any | null>(null); // tenant oppure {global:true}
  const [monthly, setMonthly] = useState("");
  const [yearly, setYearly] = useState("");
  const [qrTenant, setQrTenant] = useState<any | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["k"]>("all");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["platformTenants"] });
    qc.invalidateQueries({ queryKey: ["platformSettings"] });
  };
  const patch = useMutation({ mutationFn: ({ id, body }: any) => api.platformPatchTenant(id, body), onSuccess: invalidate, onError: (e: any) => Alert.alert("Errore", e.message) });
  const saveSettings = useMutation({ mutationFn: (b: any) => api.platformUpdateSettings(b), onSuccess: invalidate, onError: (e: any) => Alert.alert("Errore", e.message) });

  const openFee = (target: any) => {
    setFeeTarget(target);
    if (target.global) {
      setMonthly(String((settings.data?.default_monthly_cents || 0) / 100));
      setYearly(String((settings.data?.default_yearly_cents || 0) / 100));
    } else {
      setMonthly(String(target.monthly_cents / 100));
      setYearly(String(target.yearly_cents / 100));
    }
  };

  const saveFee = () => {
    const m = toCents(monthly);
    const y = toCents(yearly);
    if (!(m > 0) || !(y > 0)) return Alert.alert("Importo non valido", "Inserisci importi in euro maggiori di zero.");
    if (feeTarget.global) saveSettings.mutate({ default_monthly_cents: m, default_yearly_cents: y });
    else patch.mutate({ id: feeTarget.id, body: { monthly_cents: m, yearly_cents: y } });
    setFeeTarget(null);
  };

  const resetFee = () => {
    patch.mutate({ id: feeTarget.id, body: { monthly_cents: 0, yearly_cents: 0 } });
    setFeeTarget(null);
  };

  const toggleBlock = (t: any) => {
    const block = t.status !== "blocked" || !t.manual_block ? !t.manual_block : false;
    Alert.alert(
      t.manual_block ? "Riattivare l'accesso?" : "Bloccare l'accesso?",
      t.manual_block ? `${t.name} e i suoi clienti potranno di nuovo usare l'app (se l'abbonamento è in regola).` : `${t.name} e i suoi clienti non potranno più usare l'app finché non lo riattivi.`,
      [
        { text: "Annulla", style: "cancel" },
        { text: t.manual_block ? "Riattiva" : "Blocca", style: t.manual_block ? "default" : "destructive", onPress: () => patch.mutate({ id: t.id, body: { manual_block: block } }) },
      ],
    );
  };

  const list = useMemo(() => tenants.data || [], [tenants.data]);
  const active = list.filter((t: any) => t.status === "active").length;
  const pending = list.filter((t: any) => t.status === "pending").length;
  const clients = list.reduce((s: number, t: any) => s + (t.clients || 0), 0);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((t: any) => (filter === "all" || t.status === filter) && (!q || t.name.toLowerCase().includes(q) || t.slug.includes(q) || (t.owner_email || "").toLowerCase().includes(q)));
  }, [list, search, filter]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>SerraPoint · Amministratore generale</Text>
          <Text style={styles.title}>Aziende clienti</Text>
        </View>
        <Pressable testID="super-logout" onPress={logout} style={{ padding: spacing.sm }}>
          <Feather name="log-out" size={22} color={colors.onSurface} />
        </Pressable>
      </View>

      <View style={styles.statsRow}>
        {[
          { label: "Aziende", value: list.length },
          { label: "Attive", value: active },
          { label: "In attesa", value: pending },
          { label: "Clienti finali", value: clients },
        ].map((s) => (
          <View key={s.label} style={styles.stat}>
            <Text style={styles.statValue}>{s.value}</Text>
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>

      <Pressable testID="super-global-fee" onPress={() => openFee({ global: true })} style={styles.feeCard}>
        <Feather name="tag" size={18} color={colors.onBrand} />
        <View style={{ flex: 1 }}>
          <Text style={styles.feeTitle}>Tariffa generale</Text>
          <Text style={styles.feeSub}>
            {settings.data ? `${eur(settings.data.default_monthly_cents)}/mese · ${eur(settings.data.default_yearly_cents)}/anno` : "…"} — applicata a chi non ha una tariffa personalizzata
          </Text>
        </View>
        <Feather name="edit-2" size={16} color={colors.onBrand} />
      </Pressable>

      <View style={styles.searchRow}>
        <Feather name="search" size={16} color={colors.muted} />
        <TextInput testID="super-search" value={search} onChangeText={setSearch} placeholder="Cerca azienda, codice o email" placeholderTextColor={colors.muted} style={styles.searchInput} autoCapitalize="none" autoCorrect={false} />
        {search ? (
          <Pressable onPress={() => setSearch("")} style={{ padding: 4 }}>
            <Feather name="x" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.chips}>
        {FILTERS.map((f) => (
          <Pressable key={f.k} testID={`super-filter-${f.k}`} onPress={() => setFilter(f.k)} style={[styles.chip, filter === f.k && styles.chipActive]}>
            <Text style={[styles.chipText, filter === f.k && { color: colors.onBrand }]}>{f.label}</Text>
          </Pressable>
        ))}
      </View>

      {tenants.isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 120, gap: spacing.md }}
          refreshControl={<RefreshControl refreshing={tenants.isRefetching} onRefresh={() => tenants.refetch()} tintColor={colors.brand} />}
          ListEmptyComponent={<Text style={styles.empty}>{list.length ? "Nessuna azienda corrisponde ai filtri." : "Nessuna azienda registrata."}</Text>}
          renderItem={({ item: t }) => {
            const st = STATUS[t.status] || STATUS.pending;
            return (
              <View style={styles.card} testID={`tenant-${t.slug}`}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                  <View style={[styles.dot, { backgroundColor: st.color }]} />
                  <Text style={[styles.status, { color: st.color }]}>{st.label}{t.manual_block ? " (manuale)" : ""}{t.billing_exempt ? " · esente" : ""}</Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.xs }}>
                  <View style={[styles.logoBox, { backgroundColor: t.primary_color || colors.brand }]}>
                    {t.logo_url ? <Image source={{ uri: t.logo_url }} style={{ width: 44, height: 44 }} contentFit="contain" /> : <Text style={styles.logoLetter}>{t.name?.[0]?.toUpperCase()}</Text>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{t.name}</Text>
                    <Text style={styles.meta}>Codice: {t.slug} · {t.clients} clienti · dal {t.created_at ? new Date(t.created_at).toLocaleDateString("it-IT") : "—"}</Text>
                  </View>
                </View>
                <Text style={styles.meta}>{t.owner_email}{t.whatsapp ? ` · WhatsApp ${t.whatsapp}` : ""}{t.instagram_handle ? ` · @${t.instagram_handle}` : ""}{t.facebook_handle ? ` · fb/${t.facebook_handle}` : ""}</Text>
                <Text style={styles.meta}>
                  Tariffa: {eur(t.monthly_cents)}/mese · {eur(t.yearly_cents)}/anno{t.custom_price ? " (personalizzata)" : ""}
                  {t.billing_interval ? ` · piano ${t.billing_interval === "year" ? "annuale" : "mensile"}` : ""}
                  {t.billing_status ? ` · Stripe: ${t.billing_status}` : ""}
                  {t.trial_end && t.billing_status === "trialing" ? ` · prova fino al ${new Date(t.trial_end).toLocaleDateString("it-IT")}` : ""}
                  {t.current_period_end && t.billing_status === "active" ? ` · rinnovo ${new Date(t.current_period_end).toLocaleDateString("it-IT")}` : ""}
                </Text>
                <View style={styles.actions}>
                  <Pressable testID={`tenant-toggle-${t.slug}`} onPress={() => toggleBlock(t)} style={[styles.actBtn, !t.manual_block && { borderColor: colors.error }]}>
                    <Feather name={t.manual_block ? "unlock" : "lock"} size={14} color={t.manual_block ? colors.success : colors.error} />
                    <Text style={[styles.actText, { color: t.manual_block ? colors.success : colors.error }]}>{t.manual_block ? "Attiva" : "Blocca"}</Text>
                  </Pressable>
                  <Pressable testID={`tenant-fee-${t.slug}`} onPress={() => openFee(t)} style={styles.actBtn}>
                    <Feather name="tag" size={14} color={colors.onSurface} />
                    <Text style={styles.actText}>Tariffa</Text>
                  </Pressable>
                  <Pressable testID={`tenant-qr-${t.slug}`} onPress={() => setQrTenant(t)} style={styles.actBtn}>
                    <Feather name="grid" size={14} color={colors.onSurface} />
                    <Text style={styles.actText}>QR</Text>
                  </Pressable>
                  <Pressable testID={`tenant-open-${t.slug}`} onPress={() => Linking.openURL(t.link)} style={styles.actBtn}>
                    <Feather name="external-link" size={14} color={colors.onSurface} />
                    <Text style={styles.actText}>Apri app</Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}

      <Modal visible={!!feeTarget} transparent animationType="fade" onRequestClose={() => setFeeTarget(null)}>
        <Pressable style={styles.backdrop} onPress={() => setFeeTarget(null)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={styles.sheetTitle}>{feeTarget?.global ? "Tariffa generale" : `Tariffa per ${feeTarget?.name}`}</Text>
          <Text style={styles.label}>Mensile (€ / mese)</Text>
          <TextInput testID="fee-monthly" value={monthly} onChangeText={setMonthly} keyboardType="decimal-pad" style={styles.input} placeholder="500" placeholderTextColor={colors.muted} />
          <Text style={styles.label}>Annuale (€ / anno)</Text>
          <TextInput testID="fee-yearly" value={yearly} onChangeText={setYearly} keyboardType="decimal-pad" style={styles.input} placeholder="5000" placeholderTextColor={colors.muted} />
          {!feeTarget?.global && (
            <>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Esente da pagamento</Text>
                  <Text style={styles.hint}>{"L'azienda resta attiva senza abbonamento Stripe (es. partner o uso interno)."}</Text>
                </View>
                <Switch
                  testID="fee-exempt"
                  value={!!feeTarget?.billing_exempt}
                  onValueChange={(v) => {
                    setFeeTarget({ ...feeTarget, billing_exempt: v });
                    patch.mutate({ id: feeTarget.id, body: { billing_exempt: v } });
                  }}
                  trackColor={{ true: colors.brand, false: colors.border }}
                />
              </View>
              <Text style={styles.hint}>{"Se l'azienda ha già un abbonamento Stripe, il nuovo importo si applica dal prossimo rinnovo."}</Text>
            </>
          )}
          <BrandButton testID="fee-save" title="Salva tariffa" onPress={saveFee} style={{ marginTop: spacing.lg }} />
          {!feeTarget?.global && feeTarget?.custom_price && (
            <Pressable testID="fee-reset" onPress={resetFee} style={styles.linkBtn}>
              <Text style={styles.linkText}>Usa la tariffa generale</Text>
            </Pressable>
          )}
        </View>
      </Modal>

      <Modal visible={!!qrTenant} transparent animationType="fade" onRequestClose={() => setQrTenant(null)}>
        <Pressable style={styles.backdrop} onPress={() => setQrTenant(null)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl, alignItems: "center" }]}>
          <Text style={styles.sheetTitle}>QR di {qrTenant?.name}</Text>
          {qrTenant && <Image source={{ uri: qrTenant.qr_url }} style={{ width: 220, height: 220, marginVertical: spacing.lg }} contentFit="contain" />}
          <Text style={[styles.hint, { textAlign: "center" }]}>{qrTenant?.link}</Text>
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg }}>
            <Pressable testID="qr-download" onPress={() => qrTenant && Linking.openURL(qrTenant.qr_url)} style={styles.actBtn}>
              <Feather name="download" size={14} color={colors.onSurface} />
              <Text style={styles.actText}>Scarica PNG</Text>
            </Pressable>
            <Pressable testID="qr-open" onPress={() => qrTenant && Linking.openURL(qrTenant.link)} style={styles.actBtn}>
              <Feather name="external-link" size={14} color={colors.onSurface} />
              <Text style={styles.actText}>Apri link</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.onSurface, marginTop: 2 },
  statsRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xl },
  stat: { flex: 1, padding: spacing.md, backgroundColor: colors.surfaceSecondary },
  statValue: { fontFamily: fonts.display, fontSize: 24, color: colors.onSurface },
  statLabel: { fontFamily: fonts.body, fontSize: 10, color: colors.muted },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginHorizontal: spacing.xl, borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  searchInput: { flex: 1, paddingVertical: spacing.sm, minHeight: 44, fontFamily: fonts.body, fontSize: 14, color: colors.onSurface },
  chips: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.md },
  chip: { paddingHorizontal: spacing.md, minHeight: 36, justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.onSurface },
  logoBox: { width: 44, height: 44, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  logoLetter: { fontFamily: fonts.display, fontSize: 22, color: colors.onBrand },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.lg },
  switchTitle: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.onSurface },
  feeCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginHorizontal: spacing.xl, marginVertical: spacing.lg, padding: spacing.lg, backgroundColor: colors.brand },
  feeTitle: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.onBrand },
  feeSub: { fontFamily: fonts.body, fontSize: 12, color: colors.onBrand, opacity: 0.9, marginTop: 2 },
  card: { padding: spacing.lg, backgroundColor: colors.surfaceSecondary },
  dot: { width: 8, height: 8, borderRadius: 4 },
  status: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase" },
  name: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  meta: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 4, lineHeight: 17 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  actBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, minHeight: 40, borderWidth: 1, borderColor: colors.border },
  actText: { fontFamily: fonts.bodySemi, fontSize: 11, letterSpacing: 1, textTransform: "uppercase", color: colors.onSurface },
  empty: { fontFamily: fonts.body, color: colors.muted, textAlign: "center", marginTop: spacing.xxl },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { backgroundColor: colors.surface, padding: spacing.xl },
  sheetTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.onSurface },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.muted, letterSpacing: 1.5, textTransform: "uppercase", marginTop: spacing.lg },
  input: { borderBottomWidth: 1, borderBottomColor: colors.borderStrong, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 18, color: colors.onSurface },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: spacing.md, lineHeight: 17 },
  linkBtn: { alignItems: "center", paddingVertical: spacing.lg, minHeight: 44 },
  linkText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
});
