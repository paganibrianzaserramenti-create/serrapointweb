import { useMemo, useState } from "react";
import { View, Text, StyleSheet, FlatList, Pressable, TextInput, Linking, Switch, Modal, ActivityIndicator, RefreshControl } from "react-native";
import { showAlert } from "@/src/utils/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, backendUrl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

import { eur } from "@/src/utils/money";
const toCents = (v: string) => Math.round(parseFloat(v.replace(",", ".")) * 100);
const periodLabel = (d: number) => (d === 1 ? "ogni giorno" : `ogni ${d} giorni`);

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
  const stats = useQuery({ queryKey: ["platformStats"], queryFn: api.platformStats });
  const [showReport, setShowReport] = useState(false);
  const [feeTarget, setFeeTarget] = useState<any | null>(null); // tenant oppure {global:true}
  const [amount, setAmount] = useState("");   // Importo (€)
  const [period, setPeriod] = useState("");   // Frequenza di addebito (giorni)
  const [qrTenant, setQrTenant] = useState<any | null>(null);
  const [urlEdit, setUrlEdit] = useState<string | null>(null); // Indirizzo web app (QR e link)
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["k"]>("all");

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["platformTenants"] });
    qc.invalidateQueries({ queryKey: ["platformSettings"] });
    qc.invalidateQueries({ queryKey: ["platformStats"] });
  };
  const patch = useMutation({ mutationFn: ({ id, body }: any) => api.platformPatchTenant(id, body), onSuccess: invalidate, onError: (e: any) => showAlert("Errore", e.message) });
  const saveSettings = useMutation({ mutationFn: (b: any) => api.platformUpdateSettings(b), onSuccess: invalidate, onError: (e: any) => showAlert("Errore", e.message) });
  const simulate = useMutation({ mutationFn: ({ id, event }: any) => api.platformSimulate(id, event), onSuccess: invalidate, onError: (e: any) => showAlert("Errore", e.message) });
  const demo = settings.data?.stripe_mode && settings.data.stripe_mode !== "live";

  const openFee = (target: any) => {
    setFeeTarget(target);
    if (target.global) {
      setAmount(String((settings.data?.default_amount_cents || 0) / 100));
      setPeriod(String(settings.data?.default_period_days || 15));
    } else {
      setAmount(String(target.amount_cents / 100));
      setPeriod(String(target.period_days));
    }
  };

  const saveFee = () => {
    const a = toCents(amount);
    const d = parseInt(period.replace(/\D/g, ""), 10);
    if (!(a > 0)) return showAlert("Importo non valido", "Inserisci un importo in euro maggiore di zero.");
    if (!(d >= 1)) return showAlert("Frequenza non valida", "Inserisci ogni quanti giorni addebitare (minimo 1).");
    if (feeTarget.global) saveSettings.mutate({ default_amount_cents: a, default_period_days: d });
    else patch.mutate({ id: feeTarget.id, body: { amount_cents: a, period_days: d } });
    setFeeTarget(null);
  };

  const saveUrl = () => {
    const v = (urlEdit || "").trim().replace(/\/$/, "");
    if (!/^https?:\/\/[^\s/]+/.test(v)) return showAlert("Indirizzo non valido", "Inserisci l'indirizzo completo della web app, es. https://app.serrapoint.it");
    saveSettings.mutate({ public_app_url: v }, { onSuccess: () => { invalidate(); setUrlEdit(null); showAlert("Salvato", "QR e link delle aziende ora puntano a " + v); } });
  };

  const resetFee = () => {
    patch.mutate({ id: feeTarget.id, body: { amount_cents: 0, period_days: 0 } });
    setFeeTarget(null);
  };

  const setStatus = (t: any, k: "auto" | "active" | "trial" | "paused") => {
    const labels: Record<string, [string, string]> = {
      paused: ["Mettere in pausa?", `${t.name} e i suoi clienti non potranno usare l'app finché non la riattivi.`],
      active: ["Attivare senza pagamento?", `${t.name} resterà attiva anche senza abbonamento Stripe (esente).`],
      trial: ["Concedere 14 giorni di prova?", `${t.name} sarà attiva in prova per 14 giorni, poi dovrà abbonarsi.`],
      auto: ["Tornare allo stato automatico?", `Lo stato di ${t.name} seguirà di nuovo l'abbonamento Stripe.`],
    };
    const [title, msg] = labels[k];
    showAlert(title, msg, [
      { text: "Annulla", style: "cancel" },
      { text: "Conferma", style: k === "paused" ? "destructive" : "default", onPress: () => patch.mutate({ id: t.id, body: { admin_status: k } }) },
    ]);
  };

  const setFree = (t: any, on: boolean) => {
    showAlert(
      on ? "Attivare l'accesso gratuito?" : "Disattivare l'accesso gratuito?",
      on ? `${t.name} userà tutta l'app senza pagare nulla e non verrà mai bloccata per mancato abbonamento.`
         : `${t.name} tornerà a dipendere dall'abbonamento: senza pagamento (o prova) verrà bloccata.`,
      [
        { text: "Annulla", style: "cancel" },
        { text: "Conferma", onPress: () => patch.mutate({ id: t.id, body: on ? { billing_exempt: true, manual_block: false } : { billing_exempt: false } }) },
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

  const header = (
    <View>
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
            {settings.data ? `${eur(settings.data.default_amount_cents)} ${periodLabel(settings.data.default_period_days)}` : "…"} — applicata a chi non ha una tariffa personalizzata
          </Text>
        </View>
        <Feather name="edit-2" size={16} color={colors.onBrand} />
      </Pressable>

      <View style={styles.urlCard} testID="super-app-url">
        <Feather name="globe" size={16} color={colors.onSurface} />
        <View style={{ flex: 1 }}>
          <Text style={styles.urlTitle}>Indirizzo web app (QR e link clienti)</Text>
          {urlEdit === null ? (
            <Text style={styles.urlValue} numberOfLines={1}>{settings.data?.app_url || "Non impostato"}</Text>
          ) : (
            <TextInput testID="app-url-input" value={urlEdit} onChangeText={setUrlEdit} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://app.serrapoint.it" placeholderTextColor={colors.muted} style={[styles.input, { marginTop: spacing.xs }]} />
          )}
        </View>
        {urlEdit === null ? (
          <Pressable testID="app-url-edit" onPress={() => setUrlEdit(settings.data?.app_url || "https://")} hitSlop={8} style={{ padding: spacing.xs }}>
            <Feather name="edit-2" size={16} color={colors.brand} />
          </Pressable>
        ) : (
          <Pressable testID="app-url-save" onPress={saveUrl} hitSlop={8} style={{ padding: spacing.xs }}>
            <Feather name="check" size={20} color={colors.success} />
          </Pressable>
        )}
      </View>

      <Pressable testID="super-report-toggle" onPress={() => setShowReport((v) => !v)} style={styles.reportHead}>
        <Feather name="bar-chart-2" size={16} color={colors.onSurface} />
        <Text style={styles.reportTitle}>Report ricavi e iscrizioni</Text>
        <Text style={styles.reportMrr}>{stats.data ? `MRR ${eur(stats.data.mrr_cents)}` : ""}</Text>
        <Feather name={showReport ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {showReport && stats.data && (
        <View style={styles.report} testID="super-report">
          <View style={styles.kpiRow}>
            <View style={[styles.kpi, { backgroundColor: colors.brand }]}>
              <Text style={[styles.kpiLabel, { color: colors.onBrand }]}>MRR (ricavo mensile)</Text>
              <Text testID="report-mrr" style={[styles.kpiValue, { color: colors.onBrand }]}>{eur(stats.data.mrr_cents)}</Text>
              <Text style={[styles.kpiSub, { color: colors.onBrand }]}>ARR {eur(stats.data.arr_cents)} · {stats.data.paying} paganti</Text>
            </View>
            <View style={styles.kpi}>
              <Text style={styles.kpiLabel}>In prova (potenziale)</Text>
              <Text testID="report-trial" style={styles.kpiValue}>{eur(stats.data.trial_mrr_cents)}</Text>
              <Text style={styles.kpiSub}>{stats.data.trialing} aziende in prova</Text>
            </View>
          </View>
          <View style={styles.kpiRow}>
            {[
              { l: "Tariffa generale", v: stats.data.plans?.default || 0 },
              { l: "Tariffa personalizzata", v: stats.data.plans?.custom || 0 },
              { l: "Esenti", v: stats.data.exempt },
              { l: "Bloccate", v: stats.data.blocked },
            ].map((k) => (
              <View key={k.l} style={styles.miniKpi}>
                <Text style={styles.statValue}>{k.v}</Text>
                <Text style={styles.statLabel}>{k.l}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.chartTitle}>Telemetria app (tutte le aziende)</Text>
          <View style={styles.kpiRow}>
            {[
              { l: "Installazioni", v: stats.data.telemetry?.installs ?? 0 },
              { l: "Scansioni QR", v: stats.data.telemetry?.qr_opens ?? 0 },
              { l: "Clienti attivi 30g", v: stats.data.telemetry?.active_clients_30d ?? 0 },
              { l: "Interazioni", v: stats.data.telemetry?.interactions ?? 0 },
            ].map((k) => (
              <View key={k.l} style={styles.miniKpi} testID={`report-tele-${k.l}`}>
                <Text style={styles.statValue}>{k.v}</Text>
                <Text style={styles.statLabel}>{k.l}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.chartTitle}>Nuove iscrizioni per mese · ultimi 12 mesi</Text>
          <View style={styles.legend}>
            <View style={[styles.legendDot, { backgroundColor: colors.brand }]} /><Text style={styles.legendText}>Aziende ({stats.data.signups_this_month} questo mese)</Text>
            <View style={[styles.legendDot, { backgroundColor: colors.borderStrong, marginLeft: spacing.md }]} /><Text style={styles.legendText}>Clienti finali ({stats.data.clients_this_month})</Text>
          </View>
          <View style={styles.chart} testID="report-chart">
            {stats.data.months.map((m: any) => {
              const max = Math.max(1, ...stats.data.months.map((x: any) => Math.max(x.tenants, x.clients)));
              return (
                <View key={m.month} style={styles.barCol}>
                  <View style={styles.bars}>
                    <View style={[styles.bar, { height: Math.max(m.tenants ? 4 : 1, (m.tenants / max) * 72), backgroundColor: colors.brand }]} />
                    <View style={[styles.bar, { height: Math.max(m.clients ? 4 : 1, (m.clients / max) * 72), backgroundColor: colors.borderStrong }]} />
                  </View>
                  <Text style={styles.barVal}>{m.tenants || ""}</Text>
                  <Text style={styles.barLabel}>{m.label}</Text>
                </View>
              );
            })}
          </View>
        </View>
      )}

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
    </View>
  );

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

      {tenants.isLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(t) => t.id}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 120, gap: spacing.md }}
          refreshControl={<RefreshControl refreshing={tenants.isRefetching} onRefresh={() => { tenants.refetch(); stats.refetch(); }} tintColor={colors.brand} />}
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
                  Tariffa: {eur(t.amount_cents)} {periodLabel(t.period_days)}{t.custom_price ? " (personalizzata)" : ""}
                  {t.billing_status ? ` · Stripe: ${t.billing_status}` : ""}
                  {t.trial_end && t.billing_status === "trialing" ? ` · prova fino al ${new Date(t.trial_end).toLocaleDateString("it-IT")}` : ""}
                  {t.current_period_end && t.billing_status === "active" ? ` · rinnovo ${new Date(t.current_period_end).toLocaleDateString("it-IT")}` : ""}
                </Text>
                {t.telemetry ? (
                  <View style={styles.teleRow} testID={`tenant-telemetry-${t.slug}`}>
                    {[
                      { i: "smartphone", v: t.telemetry.installs, l: "installazioni" },
                      { i: "maximize", v: t.telemetry.qr_opens, l: "scansioni QR" },
                      { i: "users", v: t.telemetry.active_clients_30d, l: "clienti attivi 30g" },
                      { i: "activity", v: t.telemetry.interactions, l: "interazioni" },
                    ].map((k) => (
                      <View key={k.l} style={styles.tele}>
                        <Feather name={k.i as any} size={12} color={colors.muted} />
                        <Text style={styles.teleVal}>{k.v}</Text>
                        <Text style={styles.teleLabel}>{k.l}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <View style={styles.segment} testID={`tenant-status-${t.slug}`}>
                  {([
                    { k: "auto", l: "Auto (Stripe)" },
                    { k: "active", l: "Attivo" },
                    { k: "trial", l: "Prova" },
                    { k: "paused", l: "In pausa" },
                  ] as const).map((s) => {
                    const on = t.admin_status === s.k;
                    return (
                      <Pressable key={s.k} testID={`tenant-status-${s.k}-${t.slug}`} onPress={() => !on && setStatus(t, s.k)} style={[styles.segBtn, on && styles.segOn, on && s.k === "paused" && { backgroundColor: colors.error }]}>
                        <Text style={[styles.segText, on && { color: colors.onBrand }]}>{s.l}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.freeRow} testID={`tenant-free-${t.slug}`}>
                  <Feather name="gift" size={16} color={t.billing_exempt ? colors.success : colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.freeTitle}>Accesso gratuito</Text>
                    <Text style={styles.freeSub}>{t.billing_exempt ? "Esente da pagamento: nessun addebito, mai bloccata" : "Segue l'abbonamento: senza pagamento viene bloccata"}</Text>
                  </View>
                  <Switch testID={`tenant-free-switch-${t.slug}`} value={!!t.billing_exempt} onValueChange={(v) => setFree(t, v)} trackColor={{ true: colors.success, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
                </View>
                <View style={styles.actions}>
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
                {demo && !t.billing_exempt ? (
                  <View style={styles.simRow}>
                    <Text style={styles.simLabel}>Demo Stripe:</Text>
                    {([
                      { e: "paid", l: "Pagato", c: colors.success },
                      { e: "payment_failed", l: "Fallito", c: colors.warning },
                      { e: "canceled", l: "Disdetta", c: colors.error },
                    ] as const).map((s) => (
                      <Pressable key={s.e} testID={`tenant-sim-${s.e}-${t.slug}`} onPress={() => simulate.mutate({ id: t.id, event: s.e })} style={styles.simBtn}>
                        <Text style={[styles.simText, { color: s.c }]}>{s.l}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          }}
        />
      )}

      <Modal visible={!!feeTarget} transparent animationType="fade" onRequestClose={() => setFeeTarget(null)}>
        <Pressable style={styles.backdrop} onPress={() => setFeeTarget(null)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl }]}>
          <Text style={styles.sheetTitle}>{feeTarget?.global ? "Tariffa generale" : `Tariffa per ${feeTarget?.name}`}</Text>
          <Text style={styles.hint}>Tariffa negoziabile: importo e ogni quanti giorni viene addebitato (es. 187 € ogni 15 giorni).</Text>
          <View style={styles.presets}>
            {[100, 187, 250, 500].map((p) => {
              const on = toCents(amount || "0") === p * 100;
              return (
                <Pressable key={p} testID={`fee-preset-${p}`} onPress={() => setAmount(String(p))} style={[styles.preset, on && styles.presetOn]}>
                  <Text style={[styles.presetText, on && { color: colors.onBrand }]}>{p} €</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.label}>Importo (€)</Text>
          <TextInput testID="fee-amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={styles.input} placeholder="187" placeholderTextColor={colors.muted} />
          <Text style={styles.label}>Frequenza di addebito (ogni quanti giorni)</Text>
          <TextInput testID="fee-period" value={period} onChangeText={setPeriod} keyboardType="number-pad" style={styles.input} placeholder="15" placeholderTextColor={colors.muted} />
          <Text style={styles.hint}>Anteprima: {amount && period ? `${amount} € ${periodLabel(parseInt(period, 10) || 0)}` : "—"}</Text>
          {!feeTarget?.global && (
            <Text style={styles.hint}>{"L'importo viene usato nel checkout Stripe dell'azienda. Se ha già un abbonamento, si applica dal prossimo rinnovo."}</Text>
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
          {qrTenant && <Image source={{ uri: backendUrl(qrTenant.qr_path) }} style={{ width: 220, height: 220, marginVertical: spacing.lg }} contentFit="contain" />}
          <Text style={[styles.hint, { textAlign: "center" }]}>{qrTenant?.link}</Text>
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg }}>
            <Pressable testID="qr-download" onPress={() => qrTenant && Linking.openURL(backendUrl(qrTenant.qr_path))} style={styles.actBtn}>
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
  statsRow: { flexDirection: "row", gap: spacing.sm },
  stat: { flex: 1, padding: spacing.md, backgroundColor: colors.surfaceSecondary },
  statValue: { fontFamily: fonts.display, fontSize: 24, color: colors.onSurface },
  statLabel: { fontFamily: fonts.body, fontSize: 10, color: colors.muted },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  searchInput: { flex: 1, paddingVertical: spacing.sm, minHeight: 44, fontFamily: fonts.body, fontSize: 14, color: colors.onSurface },
  chips: { flexDirection: "row", gap: spacing.sm, paddingVertical: spacing.md },
  reportHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg },
  reportTitle: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onSurface },
  reportMrr: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.brand },
  report: { marginTop: -spacing.lg, marginBottom: spacing.lg, padding: spacing.md, borderWidth: 1, borderTopWidth: 0, borderColor: colors.border, gap: spacing.sm },
  kpiRow: { flexDirection: "row", gap: spacing.sm },
  kpi: { flex: 1, padding: spacing.md, backgroundColor: colors.surfaceSecondary },
  kpiLabel: { fontFamily: fonts.bodyMedium, fontSize: 10, letterSpacing: 1, textTransform: "uppercase", color: colors.muted },
  kpiValue: { fontFamily: fonts.display, fontSize: 24, color: colors.onSurface, marginTop: 4 },
  kpiSub: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 2 },
  miniKpi: { flex: 1, padding: spacing.sm, backgroundColor: colors.surfaceSecondary },
  chartTitle: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.onSurface, marginTop: spacing.sm },
  legend: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 2, marginTop: spacing.sm },
  barCol: { flex: 1, alignItems: "center" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 72 },
  bar: { width: 8 },
  barVal: { fontFamily: fonts.bodySemi, fontSize: 9, color: colors.brand, marginTop: 2, minHeight: 11 },
  barLabel: { fontFamily: fonts.body, fontSize: 9, color: colors.muted },
  chip: { paddingHorizontal: spacing.md, minHeight: 36, justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.onSurface },
  logoBox: { width: 44, height: 44, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  logoLetter: { fontFamily: fonts.display, fontSize: 22, color: colors.onBrand },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  preset: { paddingHorizontal: spacing.md, minHeight: 36, justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  presetOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  urlCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surfaceSecondary, borderRadius: 14, padding: spacing.lg, marginTop: spacing.md },
  urlTitle: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  urlValue: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  freeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  freeTitle: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  freeSub: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 2 },

  presetText: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.onSurface },
  teleRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  tele: { flex: 1, alignItems: "center", paddingVertical: spacing.sm, backgroundColor: colors.surface, gap: 2 },
  teleVal: { fontFamily: fonts.display, fontSize: 18, color: colors.onSurface },
  teleLabel: { fontFamily: fonts.body, fontSize: 9, color: colors.muted, textAlign: "center" },
  segment: { flexDirection: "row", marginTop: spacing.md, padding: 3, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segBtn: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: colors.brand },
  segText: { fontFamily: fonts.bodySemi, fontSize: 10, letterSpacing: 0.3, color: colors.onSurface, textAlign: "center" },
  feeCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginVertical: spacing.lg, padding: spacing.lg, backgroundColor: colors.brand },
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
  simRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  simLabel: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  simBtn: { paddingHorizontal: spacing.sm, minHeight: 32, justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  simText: { fontFamily: fonts.bodySemi, fontSize: 11 },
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
