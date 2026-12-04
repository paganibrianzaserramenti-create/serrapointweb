import { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, Switch, Linking } from "react-native";
import { showAlert } from "@/src/utils/alert";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { useBrand, assetUrl, type Brand, type ProductType, type OrderPhase } from "@/src/brand";
import { colors, fonts, spacing, isLight, mix } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

const PRIMARY_PRESETS = ["#C25946", "#1F4E79", "#2E7D5B", "#B8860B", "#6B4C9A", "#0F7C8C", "#C0392B", "#3D3D3D"];
const DARK_PRESETS = ["#2A2624", "#1B1F2A", "#1E2A24", "#111111"];
const ICONS = ["layout", "columns", "sun", "square", "grid", "home", "shield", "wind", "maximize", "sidebar"];
const HEX = /^#[0-9a-fA-F]{6}$/;

function Section({ icon, title, subtitle, children }: { icon: string; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionIcon}><Feather name={icon as any} size={16} color={colors.onBrand} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {subtitle ? <Text style={styles.sectionSub}>{subtitle}</Text> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

function Field({ label, value, onChange, placeholder, multiline, testID, keyboardType }: any) {
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        testID={testID}
        value={value ?? ""}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        keyboardType={keyboardType}
        autoCapitalize="none"
        style={[styles.input, multiline && { minHeight: 60, textAlignVertical: "top" }]}
      />
    </View>
  );
}

type EmailSettings = {
  inbound_email: string; inbound_enabled: boolean;
  outbound_email: string; outbound_from_name: string; outbound_enabled: boolean;
  smtp_host: string; smtp_port: number; smtp_user: string; smtp_tls: boolean;
  smtp_password_set?: boolean; smtp_configured?: boolean;
};

/** Doppio sistema email: (a) ricezione avvisi per il serramentista, (b) invio automatico aggiornamenti ai clienti via SMTP. */
function EmailSettingsSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["emailSettings"], queryFn: api.getEmailSettings });
  const [edits, setEdits] = useState<Partial<EmailSettings>>({});
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const form: EmailSettings | null = data ? { ...data, ...edits } : null;
  if (isLoading || !form) return <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.lg }} />;
  const set = (p: Partial<EmailSettings>) => setEdits((prev) => ({ ...prev, ...p }));

  const save = async () => {
    setSaving(true);
    try {
      const body: any = { ...form };
      delete body.smtp_password_set;
      delete body.smtp_configured;
      if (!body.inbound_email) delete body.inbound_email;
      if (!body.outbound_email) delete body.outbound_email;
      if (password) body.smtp_password = password;
      const r = await api.updateEmailSettings(body);
      qc.setQueryData(["emailSettings"], r);
      setEdits({});
      setPassword("");
      showAlert("Email salvate", "Le impostazioni email sono state aggiornate.");
    } catch (e: any) {
      showAlert("Salvataggio non riuscito", e.message);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const r = await api.testEmailSettings();
      showAlert("Email di prova inviata", `Controlla la casella ${r.to}.`);
    } catch (e: any) {
      showAlert("Invio non riuscito", e.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section icon="mail" title="Email" subtitle="Due canali separati: dove ricevi gli avvisi e da dove partono gli aggiornamenti automatici ai clienti">
      <Text style={styles.subHead}>A · Email di ricezione avvisi</Text>
      <Text style={styles.help}>Qui arrivano referral, richieste di garanzia e ticket di assistenza aperti dai clienti.</Text>
      <Field testID="email-inbound" label="Indirizzo di ricezione" value={form.inbound_email} onChange={(v: string) => set({ inbound_email: v.trim() })} placeholder="avvisi@tuaazienda.it" keyboardType="email-address" />
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Ricevi avvisi via email</Text>
        <Switch testID="email-inbound-enabled" value={form.inbound_enabled} onValueChange={(v) => set({ inbound_enabled: v })} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
      </View>

      <Text style={[styles.subHead, { marginTop: spacing.xl }]}>B · Email di invio automatico</Text>
      <Text style={styles.help}>Mittente e server SMTP usati per gli aggiornamenti post-vendita ai clienti (fasi ordine, promemoria). Senza SMTP i messaggi restano in-app e push.</Text>
      <Field testID="email-outbound" label="Indirizzo mittente" value={form.outbound_email} onChange={(v: string) => set({ outbound_email: v.trim() })} placeholder="noreply@tuaazienda.it" keyboardType="email-address" />
      <Field testID="email-from-name" label="Nome mittente" value={form.outbound_from_name} onChange={(v: string) => set({ outbound_from_name: v })} placeholder="es. Rossi Serramenti" />
      <Field testID="email-smtp-host" label="Server SMTP" value={form.smtp_host} onChange={(v: string) => set({ smtp_host: v.trim() })} placeholder="smtp.tuoprovider.it" />
      <View style={{ flexDirection: "row", gap: spacing.md }}>
        <View style={{ flex: 1 }}>
          <Field testID="email-smtp-port" label="Porta" value={String(form.smtp_port || "")} onChange={(v: string) => set({ smtp_port: parseInt(v.replace(/\D/g, ""), 10) || 587 })} placeholder="587" keyboardType="number-pad" />
        </View>
        <View style={{ flex: 2 }}>
          <Field testID="email-smtp-user" label="Utente SMTP" value={form.smtp_user} onChange={(v: string) => set({ smtp_user: v.trim() })} placeholder="utente o email" />
        </View>
      </View>
      <View style={{ marginTop: spacing.md }}>
        <Text style={styles.label}>Password SMTP{form.smtp_password_set ? " (salvata — lascia vuoto per non cambiarla)" : ""}</Text>
        <TextInput testID="email-smtp-password" value={password} onChangeText={setPassword} placeholder={form.smtp_password_set ? "••••••••" : "password"} placeholderTextColor={colors.muted} autoCapitalize="none" secureTextEntry style={styles.input} />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Connessione sicura (STARTTLS / porta 465 SSL)</Text>
        <Switch testID="email-smtp-tls" value={form.smtp_tls} onValueChange={(v) => set({ smtp_tls: v })} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Invia aggiornamenti automatici ai clienti</Text>
        <Switch testID="email-outbound-enabled" value={form.outbound_enabled} onValueChange={(v) => set({ outbound_enabled: v })} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: form.smtp_configured ? colors.success : colors.warning }]} />
        <Text style={styles.statusText}>{form.smtp_configured ? "SMTP configurato: le email automatiche vengono inviate" : "SMTP non configurato: gli avvisi restano in-app e push"}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.md }}>
        <Pressable testID="email-save" onPress={save} disabled={saving} style={[styles.smallBtn, { backgroundColor: colors.brand, borderColor: colors.brand }]}>
          {saving ? <ActivityIndicator color={colors.onBrand} /> : <Text style={[styles.smallBtnText, { color: colors.onBrand }]}>Salva email</Text>}
        </Pressable>
        <Pressable testID="email-test" onPress={test} disabled={testing || !form.smtp_configured} style={[styles.smallBtn, !form.smtp_configured && { opacity: 0.5 }]}>
          {testing ? <ActivityIndicator color={colors.onSurface} /> : <Text style={styles.smallBtnText}>Invia email di prova</Text>}
        </Pressable>
      </View>
    </Section>
  );
}


function ImageField({ label, url, kind, onUploaded, compact }: { label: string; url: string; kind: "logo" | "hero" | "gallery"; onUploaded: (b: Brand) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    let perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert("Galleria non disponibile", "Abilita l'accesso alle foto dalle impostazioni per caricare il logo.", [
        { text: "Annulla", style: "cancel" }, { text: "Apri Impostazioni", onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ quality: kind === "logo" ? 0.9 : 0.6, base64: true, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    setBusy(true);
    try {
      const b = await api.uploadBrandImage({ image_base64: res.assets[0].base64, kind, mime_type: res.assets[0].mimeType || "image/jpeg" });
      onUploaded(b);
    } catch (e: any) {
      showAlert("Caricamento non riuscito", e.message);
    } finally {
      setBusy(false);
    }
  };
  if (compact) {
    return (
      <Pressable testID={`brand-upload-${kind}`} onPress={pick} disabled={busy} style={[styles.galleryItem, { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }]}>
        {busy ? <ActivityIndicator color={colors.onSurface} /> : <Feather name="plus" size={22} color={colors.muted} />}
      </Pressable>
    );
  }
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.imageRow}>
        <View style={[styles.imagePreview, kind === "hero" && { width: 120 }]}>
          {url ? <Image source={{ uri: assetUrl(url) }} style={{ width: "100%", height: "100%" }} contentFit={kind === "logo" ? "contain" : "cover"} /> : <Feather name="image" size={22} color={colors.muted} />}
        </View>
        <Pressable testID={`brand-upload-${kind}`} onPress={pick} disabled={busy} style={styles.uploadBtn}>
          {busy ? <ActivityIndicator color={colors.onSurface} /> : <><Feather name="upload" size={16} color={colors.onSurface} /><Text style={styles.uploadText}>{url ? "Sostituisci" : "Carica"}</Text></>}
        </Pressable>
      </View>
    </View>
  );
}

function ColorPicker({ label, value, presets, onChange, testID }: { label: string; value: string; presets: string[]; onChange: (v: string) => void; testID: string }) {
  return (
    <View style={{ marginTop: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.swatches}>
        {presets.map((c) => (
          <Pressable key={c} testID={`${testID}-${c.slice(1)}`} onPress={() => onChange(c)} style={[styles.swatch, { backgroundColor: c }, value.toUpperCase() === c && styles.swatchActive]}>
            {value.toUpperCase() === c && <Feather name="check" size={14} color={isLight(c) ? "#000000" : "#FFFFFF"} />}
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View style={[styles.swatch, { backgroundColor: HEX.test(value) ? value : colors.border }]} />
        <TextInput testID={`${testID}-hex`} value={value} onChangeText={(v) => onChange(v.startsWith("#") ? v : `#${v}`)} placeholder="#RRGGBB" placeholderTextColor={colors.muted} autoCapitalize="characters" style={[styles.input, { flex: 1 }]} maxLength={7} />
      </View>
    </View>
  );
}

export default function AdminBrand() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { brand, setBrand } = useBrand();
  const [form, setForm] = useState<Brand>(brand);
  const [saving, setSaving] = useState(false);
  const [dayText, setDayText] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };
  const [showAdvanced, setShowAdvanced] = useState(false);

  const { data: social, refetch: refetchSocial } = useQuery({ queryKey: ["socialConfig"], queryFn: api.socialConfig });
  const [socialForm, setSocialForm] = useState<any>({});
  const [token, setToken] = useState("");
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    if (social) setSocialForm(social);
  }, [social]);

  const set = (patch: Partial<Brand>) => setForm((f) => ({ ...f, ...patch }));
  const setType = (idx: number, patch: Partial<ProductType>) => set({ product_types: form.product_types.map((t, i) => (i === idx ? { ...t, ...patch } : t)) });
  const removeType = (idx: number) => set({ product_types: form.product_types.filter((_, i) => i !== idx) });
  const addType = () => set({ product_types: [...form.product_types, { key: "", label: "", icon: "layout", title: "", usage: [], maintenance: [] }] });
  const addPhase = () => {
    const last = form.order_phases.reduce((m, p) => Math.max(m, p.day), 0);
    set({ order_phases: [...form.order_phases, { key: `msg-${Date.now().toString(36)}`, day: last + 7, title: "", body: "", icon: "message-circle", repeat_every_days: 0 }] });
  };
  const removePhase = (key: string) => {
    if (form.order_phases.length <= 1) return showAlert("Messaggi automatici", "Serve almeno il messaggio di benvenuto del giorno 0.");
    showAlert("Eliminare questo messaggio?", "Non verrà più inviato ai clienti.", [
      { text: "Annulla", style: "cancel" },
      { text: "Elimina", style: "destructive", onPress: () => setForm((f) => ({ ...f, order_phases: f.order_phases.filter((p) => p.key !== key) })) },
    ]);
  };
  const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

  const save = async () => {
    if (!form.company_name.trim()) return showAlert("Manca il nome", "Inserisci il nome dell'azienda.");
    if (!HEX.test(form.primary_color) || !HEX.test(form.dark_color)) return showAlert("Colore non valido", "Usa il formato #RRGGBB.");
    const types = form.product_types.map((t) => ({ ...t, key: t.key || slug(t.label), title: t.title || t.label })).filter((t) => t.label.trim());
    if (!types.length) return showAlert("Prodotti", "Serve almeno un tipo di prodotto.");
    if (!form.order_phases.length) return showAlert("Messaggi automatici", "Serve almeno un messaggio (il benvenuto del giorno 0).");
    if (form.order_phases.some((p) => !p.title.trim() || !p.body.trim())) return showAlert("Messaggi automatici", "Ogni messaggio deve avere titolo e testo.");
    if (Math.min(...form.order_phases.map((p) => p.day)) !== 0) return showAlert("Messaggi automatici", "Il primo messaggio (benvenuto) deve essere al giorno 0.");
    setSaving(true);
    try {
      const { logo_url, hero_image_url, ...rest } = form as any;
      const b = await api.updateBrand({ ...rest, product_types: types });
      await api.updateSocialConfig({
        instagram_handle: socialForm.instagram_handle ?? "",
        facebook_handle: socialForm.facebook_handle ?? "",
        enabled: !!socialForm.enabled,
        ...(showAdvanced ? { meta_page_id: socialForm.meta_page_id ?? "", meta_ig_user_id: socialForm.meta_ig_user_id ?? "" } : {}),
      });
      const colorsChanged = b.primary_color !== brand.primary_color || b.dark_color !== brand.dark_color;
      setBrand(b);
      setForm({ ...form, ...b });
      qc.invalidateQueries({ queryKey: ["care"] });
      qc.invalidateQueries({ queryKey: ["socialPosts"] });
      qc.invalidateQueries({ queryKey: ["socialConfig"] });
      showToast(colorsChanged ? "Salvato ✓ — i nuovi colori saranno visibili al prossimo avvio" : "Impostazioni salvate ✓");
      if (colorsChanged && Platform.OS === "web" && typeof window !== "undefined") {
        setTimeout(() => window.location.reload(), 1200);
        return;
      }
    } catch (e: any) {
      showAlert("Errore", e.message);
    } finally {
      setSaving(false);
    }
  };

  const connect = async () => {
    if (!token.trim()) return showAlert("Token mancante", "Incolla il token utente Meta (Graph API Explorer o Facebook Login for Business).");
    setConnecting(true);
    try {
      const r = await api.socialConnect({ user_token: token.trim() });
      setToken("");
      setSocialForm(r);
      refetchSocial();
      qc.invalidateQueries({ queryKey: ["socialPosts"] });
      showAlert("Social collegati", `Pagina: ${r.page_name || r.meta_page_id}${r.meta_ig_user_id ? "\nInstagram Business collegato" : "\nNessun account Instagram Business trovato sulla pagina"}${r.last_error ? `\nAttenzione: ${r.last_error}` : ""}`);
    } catch (e: any) {
      showAlert("Connessione non riuscita", e.message);
    } finally {
      setConnecting(false);
    }
  };

  const testSocial = async () => {
    try {
      const r = await api.socialTest();
      qc.invalidateQueries({ queryKey: ["socialPosts"] });
      showAlert("Connessione OK", `${r.count} post recuperati.`);
    } catch (e: any) {
      showAlert("Verifica fallita", e.message);
    }
  };

  const previewPrimary = HEX.test(form.primary_color) ? form.primary_color : colors.brand;
  const previewDark = HEX.test(form.dark_color) ? form.dark_color : colors.onSurface;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="brand-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>{"Personalizza l'app"}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>{"Tutto ciò che modifichi qui viene applicato all'app di tutti i clienti, senza bisogno di una nuova pubblicazione."}</Text>

        <Section icon="award" title="Identità" subtitle="Nome, slogan, logo e immagine di copertina">
          <Field testID="brand-name" label="Nome azienda" value={form.company_name} onChange={(v: string) => set({ company_name: v })} placeholder="es. Rossi Serramenti" />
          <Field testID="brand-tagline" label="Slogan / sottotitolo" value={form.tagline} onChange={(v: string) => set({ tagline: v })} placeholder="es. Serramenti · Lombardia" />
          <Field testID="brand-welcome" label="Messaggio di benvenuto (login)" value={form.welcome_message} onChange={(v: string) => set({ welcome_message: v })} placeholder="es. Accedi al tuo servizio di manutenzione." multiline />
          <ImageField label="Logo" url={form.logo_url} kind="logo" onUploaded={(b) => { setBrand(b); set({ logo_url: b.logo_url }); }} />
          <ImageField label="Immagine di copertina (Home)" url={form.hero_image_url} kind="hero" onUploaded={(b) => { setBrand(b); set({ hero_image_url: b.hero_image_url }); }} />
        </Section>

        <Section icon="image" title="Foto dei lavori" subtitle="Galleria mostrata ai clienti nella Home (max 12 foto)">
          <View style={styles.galleryRow}>
            {form.gallery.map((g, i) => (
              <View key={g} style={styles.galleryItem} testID={`brand-gallery-${i}`}>
                <Image source={{ uri: assetUrl(g) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                <Pressable testID={`brand-gallery-remove-${i}`} onPress={() => set({ gallery: form.gallery.filter((x) => x !== g) })} style={styles.galleryRemove}>
                  <Feather name="x" size={12} color="#FFFFFF" />
                </Pressable>
              </View>
            ))}
            {form.gallery.length < 12 && (
              <ImageField label="" url="" kind="gallery" onUploaded={(b) => { setBrand(b); set({ gallery: b.gallery }); }} compact />
            )}
          </View>
          <Text style={styles.help}>{'Le foto rimosse spariranno dopo "Salva modifiche".'}</Text>
        </Section>

        <Section icon="droplet" title="Colori del marchio" subtitle="Colore principale e secondario: scegli dalla palette o inserisci il codice esadecimale">
          <ColorPicker testID="brand-primary" label="Colore principale (pulsanti, accenti)" value={form.primary_color} presets={PRIMARY_PRESETS} onChange={(v) => set({ primary_color: v })} />
          <ColorPicker testID="brand-dark" label="Colore secondario (titoli, testo, sfondi scuri)" value={form.dark_color} presets={DARK_PRESETS} onChange={(v) => set({ dark_color: v })} />
          <View style={styles.preview}>
            <Text style={[styles.previewTitle, { color: previewDark }]}>{form.company_name || "Anteprima"}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, color: mix(previewDark, "#FFFFFF", 0.4) }}>Così appariranno i tuoi colori</Text>
            <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.md }}>
              <View style={[styles.previewBtn, { backgroundColor: previewPrimary }]}><Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: isLight(previewPrimary) ? previewDark : "#FFFFFF" }}>PULSANTE</Text></View>
              <View style={[styles.previewBtn, { backgroundColor: mix(previewPrimary, "#FFFFFF", 0.82) }]}><Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: mix(previewPrimary, "#000000", 0.25) }}>AVVISO</Text></View>
              <View style={[styles.previewBtn, { backgroundColor: previewDark }]}><Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: "#FFFFFF" }}>CARD</Text></View>
            </View>
          </View>
        </Section>

        <Section icon="phone" title="Contatti" subtitle="Mostrati nel profilo del cliente (tocca per chiamare, scrivere, navigare)">
          <Field testID="brand-phone" label="Telefono" value={form.phone} onChange={(v: string) => set({ phone: v })} placeholder="+39 ..." keyboardType="phone-pad" />
          <Field testID="brand-whatsapp" label="WhatsApp (numero con prefisso)" value={form.whatsapp} onChange={(v: string) => set({ whatsapp: v })} placeholder="+39 333 1234567" keyboardType="phone-pad" />
          <Field testID="brand-email" label="Email" value={form.email} onChange={(v: string) => set({ email: v })} placeholder="info@..." keyboardType="email-address" />
          <Field testID="brand-address" label="Indirizzo" value={form.address} onChange={(v: string) => set({ address: v })} placeholder="Via, Città (Prov.)" />
          <Field testID="brand-website" label="Sito web" value={form.website} onChange={(v: string) => set({ website: v })} placeholder="https://..." />
          <Field testID="brand-hours" label="Orari" value={form.hours} onChange={(v: string) => set({ hours: v })} placeholder="Lun–Ven 8:30–18:00" />
        </Section>

        <Section icon="message-square" title="Testi notifiche" subtitle="Firma aggiunta in fondo a ogni aggiornamento automatico ordine">
          <Field testID="brand-signature" label="Firma" value={form.notification_signature} onChange={(v: string) => set({ notification_signature: v })} placeholder="es. Il team di Rossi Serramenti" />
        </Section>

        <EmailSettingsSection />

        <Section icon="instagram" title="Social (Offerte)" subtitle="Gli ultimi 10 post di Instagram e Facebook appaiono nella sezione Offerte">
          <View style={styles.statusRow}>
            <View style={[styles.statusDot, { backgroundColor: socialForm.connected ? colors.success : colors.warning }]} />
            <Text style={styles.statusText}>
              {socialForm.connected ? `Collegato${socialForm.last_sync ? ` · ultimo aggiornamento ${new Date(socialForm.last_sync).toLocaleString("it-IT")}` : ""}` : "Non collegato: l'app mostra post di esempio"}
            </Text>
          </View>
          {socialForm.last_error ? <Text style={styles.errorText}>Ultimo errore: {socialForm.last_error}</Text> : null}

          <Field testID="social-ig" label="Profilo Instagram (nome utente)" value={socialForm.instagram_handle} onChange={(v: string) => setSocialForm({ ...socialForm, instagram_handle: v })} placeholder="es. brianzaserramenti" />
          <Field testID="social-fb" label="Pagina Facebook (nome utente)" value={socialForm.facebook_handle} onChange={(v: string) => setSocialForm({ ...socialForm, facebook_handle: v })} placeholder="es. brianzaserramenti" />

          <Text style={[styles.label, { marginTop: spacing.lg }]}>Collega con token Meta</Text>
          <Text style={styles.help}>
            Genera un token utente da Meta for Developers (Graph API Explorer o Facebook Login for Business) con i permessi pages_show_list, pages_read_engagement e instagram_basic, poi incollalo qui: rileviamo automaticamente Pagina e account Instagram Business.
          </Text>
          <TextInput testID="social-token" value={token} onChangeText={setToken} placeholder="Incolla qui il token…" placeholderTextColor={colors.muted} autoCapitalize="none" secureTextEntry style={styles.input} />
          <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.md }}>
            <Pressable testID="social-connect" onPress={connect} disabled={connecting} style={[styles.smallBtn, { backgroundColor: colors.brand, borderColor: colors.brand }]}>
              {connecting ? <ActivityIndicator color={colors.onBrand} /> : <Text style={[styles.smallBtnText, { color: colors.onBrand }]}>Collega</Text>}
            </Pressable>
            {socialForm.connected ? (
              <Pressable testID="social-test" onPress={testSocial} style={styles.smallBtn}>
                <Text style={styles.smallBtnText}>Verifica</Text>
              </Pressable>
            ) : null}
            <Pressable testID="social-advanced" onPress={() => setShowAdvanced(!showAdvanced)} style={styles.smallBtn}>
              <Text style={styles.smallBtnText}>{showAdvanced ? "Nascondi ID" : "ID manuali"}</Text>
            </Pressable>
          </View>
          {showAdvanced && (
            <>
              <Field testID="social-page-id" label="ID Pagina Facebook" value={socialForm.meta_page_id} onChange={(v: string) => setSocialForm({ ...socialForm, meta_page_id: v })} placeholder="1234567890" />
              <Field testID="social-ig-id" label="ID account Instagram Business" value={socialForm.meta_ig_user_id} onChange={(v: string) => setSocialForm({ ...socialForm, meta_ig_user_id: v })} placeholder="1784..." />
            </>
          )}
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Mostra post social nelle Offerte</Text>
            <Switch testID="social-enabled" value={!!socialForm.enabled} onValueChange={(v) => setSocialForm({ ...socialForm, enabled: v })} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
          </View>
        </Section>

        <Section icon="truck" title="Messaggi automatici (sequenza anti-ansia)" subtitle="Il Giorno 0 è l'istante in cui il cliente attiva l'app con il tuo codice/QR: riceve subito il benvenuto e da lì parte il calendario. Aggiungi, modifica o elimina liberamente giorni e testi (es. 5, 10, 20, 26…), senza limite di giorni. Dopo l'ultimo messaggio parte il ricorrente qui sotto.">
          {[...form.order_phases].sort((a, b) => a.day - b.day).map((p) => {
            // Aggiornamento funzionale: nessuna perdita di caratteri digitando velocemente
            const setPhase = (patch: Partial<OrderPhase>) => setForm((f) => ({ ...f, order_phases: f.order_phases.map((x) => (x.key === p.key ? { ...x, ...patch } : x)) }));
            const dayValue = dayText[p.key] ?? String(p.day);
            const onDayChange = (v: string) => {
              const digits = v.replace(/\D/g, "").slice(0, 4);
              setDayText((d) => ({ ...d, [p.key]: digits }));
              if (digits !== "") setPhase({ day: parseInt(digits, 10) });
            };
            const onDayBlur = () => setDayText((d) => { const n = { ...d }; delete n[p.key]; return n; });
            return (
              <View key={p.key} style={styles.typeCard} testID={`brand-phase-${p.key}`}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
                  <View style={styles.phaseIcon}><Feather name={(p.icon || "circle") as any} size={16} color={colors.onBrand} /></View>
                  <TextInput testID={`brand-phase-title-${p.key}`} value={p.title} onChangeText={(v) => setPhase({ title: v })} placeholder="Titolo messaggio" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1, minWidth: 0 }]} />
                  <View style={styles.dayBox}>
                    <Text style={styles.dayLabel}>Giorno</Text>
                    <TextInput testID={`brand-phase-day-${p.key}`} value={dayValue} onChangeText={onDayChange} onBlur={onDayBlur} selectTextOnFocus keyboardType="number-pad" style={styles.dayInput} maxLength={4} />
                  </View>
                  <Pressable testID={`brand-phase-remove-${p.key}`} onPress={() => removePhase(p.key)} hitSlop={8} style={{ padding: spacing.xs }}>
                    <Feather name="trash-2" size={18} color={colors.error} />
                  </Pressable>
                </View>
                <View style={styles.repeatRow}>
                  <Feather name="repeat" size={14} color={colors.muted} />
                  <Text style={styles.repeatLabel}>Ripeti ogni</Text>
                  <TextInput testID={`brand-phase-repeat-${p.key}`} value={p.repeat_every_days ? String(p.repeat_every_days) : ""} onChangeText={(v) => setPhase({ repeat_every_days: parseInt(v.replace(/\D/g, ""), 10) || 0 })} placeholder="—" placeholderTextColor={colors.muted} keyboardType="number-pad" style={styles.repeatInput} maxLength={4} />
                  <Text style={styles.repeatLabel}>{p.repeat_every_days ? "giorni, finché l'ordine è in corso" : "giorni (vuoto = una sola volta)"}</Text>
                </View>
                <TextInput testID={`brand-phase-body-${p.key}`} value={p.body} onChangeText={(v) => setPhase({ body: v })} placeholder="Messaggio inviato al cliente" placeholderTextColor={colors.muted} multiline numberOfLines={4} scrollEnabled={false} maxLength={600} style={[styles.input, { minHeight: 96, textAlignVertical: "top", marginTop: spacing.sm }]} />
                <Text style={styles.counter}>{p.body.length}/600</Text>
              </View>
            );
          })}
          <Pressable testID="brand-phase-add" onPress={addPhase} style={styles.addRow}>
            <Feather name="plus-circle" size={18} color={colors.brand} />
            <Text style={styles.addText}>Aggiungi messaggio programmato</Text>
          </Pressable>
        </Section>

        <Section icon="repeat" title="Messaggio ricorrente dopo la consegna" subtitle="Resta in contatto con il cliente a tempo indeterminato: un messaggio automatico ogni N giorni dopo l'installazione, senza limite massimo">
          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Attivo</Text>
            <Switch testID="recurring-enabled" value={form.recurring_message.enabled} onValueChange={(v) => set({ recurring_message: { ...form.recurring_message, enabled: v } })} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
          </View>
          <Field testID="recurring-every" label="Ogni quanti giorni" value={form.recurring_message.every_days ? String(form.recurring_message.every_days) : ""} onChange={(v: string) => set({ recurring_message: { ...form.recurring_message, every_days: parseInt(v.replace(/\D/g, ""), 10) || 0 } })} placeholder="30" keyboardType="number-pad" />
          <Field testID="recurring-title" label="Titolo" value={form.recurring_message.title} onChange={(v: string) => set({ recurring_message: { ...form.recurring_message, title: v } })} placeholder="Come va con i tuoi serramenti?" />
          <Field testID="recurring-body" label="Messaggio" value={form.recurring_message.body} onChange={(v: string) => set({ recurring_message: { ...form.recurring_message, body: v } })} placeholder="Testo inviato periodicamente al cliente" multiline />
        </Section>

        <Section icon="package" title="Tipi di prodotto e guide" subtitle="Usati nelle richieste, nella lettura fatture, nelle guide e nei promemoria di manutenzione">
          {form.product_types.map((t, idx) => (
            <View key={idx} style={styles.typeCard} testID={`brand-type-${idx}`}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                <TextInput testID={`brand-type-label-${idx}`} value={t.label} onChangeText={(v) => setType(idx, { label: v, key: t.key || slug(v) })} placeholder="Nome (es. Zanzariera)" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1 }]} />
                <Pressable testID={`brand-type-remove-${idx}`} onPress={() => removeType(idx)} style={{ padding: spacing.sm }}>
                  <Feather name="trash-2" size={18} color={colors.error} />
                </Pressable>
              </View>
              <View style={styles.iconRow}>
                {ICONS.map((ic) => (
                  <Pressable key={ic} onPress={() => setType(idx, { icon: ic })} style={[styles.iconChip, t.icon === ic && styles.iconChipActive]}>
                    <Feather name={ic as any} size={16} color={t.icon === ic ? colors.onBrand : colors.onSurface} />
                  </Pressable>
                ))}
              </View>
              <View style={{ marginTop: spacing.md }}>
                <Text style={styles.label}>Promemoria manutenzione ogni</Text>
                <View style={styles.iconRow}>
                  {[0, 3, 6, 12, 24].map((m) => (
                    <Pressable key={m} testID={`brand-type-interval-${idx}-${m}`} onPress={() => setType(idx, { maintenance_interval_months: m })} style={[styles.intervalChip, (t.maintenance_interval_months ?? 6) === m && styles.iconChipActive]}>
                      <Text style={[styles.intervalText, (t.maintenance_interval_months ?? 6) === m && { color: colors.onBrand }]}>{m === 0 ? "Mai" : `${m} mesi`}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <Field label="Titolo guida" value={t.title} onChange={(v: string) => setType(idx, { title: v })} placeholder={`es. ${t.label || "Prodotto"} in PVC / Alluminio`} />
              <Field label="Uso corretto (una riga per consiglio)" value={t.usage.join("\n")} onChange={(v: string) => setType(idx, { usage: v.split("\n") })} placeholder={"Apri e chiudi con movimenti morbidi\nNon appendere oggetti pesanti"} multiline />
              <Field label="Manutenzione (una riga per consiglio)" value={t.maintenance.join("\n")} onChange={(v: string) => setType(idx, { maintenance: v.split("\n") })} placeholder={"Pulisci ogni 2-3 mesi\nLubrifica le cerniere ogni 6 mesi"} multiline />
            </View>
          ))}
          <Pressable testID="brand-type-add" onPress={addType} style={styles.addRow}>
            <Feather name="plus-circle" size={18} color={colors.brand} />
            <Text style={styles.addText}>Aggiungi tipo di prodotto</Text>
          </Pressable>
        </Section>
      </ScrollView>

      {toast ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 84 }]} testID="brand-toast">
          <Feather name="check-circle" size={16} color={colors.onBrand} />
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      ) : null}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <BrandButton testID="brand-save" title="Salva modifiche" onPress={save} loading={saving} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  intro: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.muted, marginBottom: spacing.md },
  section: { marginTop: spacing.xl, padding: spacing.lg, backgroundColor: colors.surfaceSecondary },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  sectionIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand },
  sectionTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  sectionSub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.muted, letterSpacing: 1.5, textTransform: "uppercase", marginBottom: 2 },
  help: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted, marginBottom: spacing.sm },
  subHead: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onSurface, marginTop: spacing.md, marginBottom: 4 },
  input: { borderBottomWidth: 1, borderBottomColor: colors.borderStrong, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  galleryRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  galleryItem: { width: 96, height: 96, overflow: "hidden", backgroundColor: colors.surfaceTertiary },
  galleryRemove: { position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  imageRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm },
  imagePreview: { width: 96, height: 64, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  uploadBtn: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, height: 44, borderWidth: 1, borderColor: colors.onSurface },
  uploadText: { fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 1, textTransform: "uppercase", color: colors.onSurface },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginVertical: spacing.sm },
  swatch: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(0,0,0,0.08)" },
  swatchActive: { borderWidth: 3, borderColor: colors.onSurface },
  preview: { marginTop: spacing.lg, padding: spacing.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  previewTitle: { fontFamily: fonts.display, fontSize: 24 },
  previewBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusText: { flex: 1, fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.onSurface },
  errorText: { fontFamily: fonts.body, fontSize: 12, color: colors.error, marginTop: spacing.xs },
  smallBtn: { minHeight: 40, paddingHorizontal: spacing.lg, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  smallBtnText: { fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 1, textTransform: "uppercase", color: colors.onSurface },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  switchLabel: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.onSurface, flex: 1 },
  typeCard: { marginTop: spacing.md, padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  iconRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.sm },
  iconChip: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  iconChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  intervalChip: { height: 36, paddingHorizontal: spacing.md, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  intervalText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.onSurface },
  phaseIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand },
  dayBox: { alignItems: "center", width: 56, flexShrink: 0 },
  dayLabel: { fontFamily: fonts.bodyMedium, fontSize: 9, letterSpacing: 1, textTransform: "uppercase", color: colors.muted },
  counter: { fontFamily: fonts.body, fontSize: 10, color: colors.muted, textAlign: "right", marginTop: 2 },
  toast: { position: "absolute", left: spacing.xl, right: spacing.xl, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.onSurface, ...Platform.select({ web: { boxShadow: "0 6px 20px rgba(0,0,0,0.25)" } as any, default: { elevation: 6 } }) },
  toastText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onBrand },
  repeatRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: spacing.sm },
  repeatLabel: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  repeatInput: { minWidth: 56, textAlign: "center", fontFamily: fonts.bodySemi, fontSize: 14, color: colors.onSurface, borderBottomWidth: 1, borderBottomColor: colors.borderStrong, paddingVertical: 2 },
  dayInput: { width: 52, textAlign: "center", fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onSurface, borderBottomWidth: 1, borderBottomColor: colors.borderStrong, paddingVertical: 4 },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  addText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.xl, paddingTop: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
});
