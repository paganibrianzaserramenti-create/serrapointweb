import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Linking, Switch } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { useBrand } from "@/src/brand";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

type Item = { product_type: string; name: string; model: string; quantity: number; location: string };

async function readBase64(uri: string, webFile?: any): Promise<string> {
  if (Platform.OS === "web" && webFile) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = reject;
      r.readAsDataURL(webFile);
    });
  }
  return await new File(uri).base64();
}

export default function InvoiceUpload() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { brand } = useBrand();
  const PRODUCT_TYPES = brand.product_types;

  const [fileName, setFileName] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ invoice_number: string; purchase_date: string | null; items: Item[] } | null>(null);
  const [createOrder, setCreateOrder] = useState(true);

  const analyze = async (b64: string, mime: string, name: string) => {
    setFileName(name);
    setAnalyzing(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.analyzeInvoice({ file_base64: b64, mime_type: mime });
      if (!r.items?.length) setError("Non ho trovato serramenti in questo documento. Prova con una foto più nitida della fattura.");
      setResult(r);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const pickImage = async (fromCamera: boolean) => {
    setError(null);
    const getPerm = fromCamera ? ImagePicker.getCameraPermissionsAsync : ImagePicker.getMediaLibraryPermissionsAsync;
    const reqPerm = fromCamera ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
    let perm = await getPerm();
    if (!perm.granted && perm.canAskAgain) perm = await reqPerm();
    if (!perm.granted) {
      Alert.alert(
        fromCamera ? "Fotocamera non disponibile" : "Galleria non disponibile",
        "Serve il permesso per leggere la fattura. Puoi abilitarlo dalle impostazioni.",
        [{ text: "Annulla", style: "cancel" }, { text: "Apri Impostazioni", onPress: () => Linking.openSettings() }],
      );
      return;
    }
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true, mediaTypes: ["images"] })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.7, base64: true, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    await analyze(res.assets[0].base64, res.assets[0].mimeType || "image/jpeg", res.assets[0].fileName || "Foto fattura");
  };

  const pickPdf = async () => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/*"], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    try {
      const b64 = await readBase64(a.uri, (a as any).file);
      await analyze(b64, a.mimeType || "application/pdf", a.name || "Documento");
    } catch (e: any) {
      setError("Impossibile leggere il file: " + e.message);
    }
  };

  const updateItem = (idx: number, patch: Partial<Item>) => {
    if (!result) return;
    const items = result.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
    setResult({ ...result, items });
  };

  const removeItem = (idx: number) => {
    if (!result) return;
    setResult({ ...result, items: result.items.filter((_, i) => i !== idx) });
  };

  const addItem = () => {
    if (!result) return;
    setResult({ ...result, items: [...result.items, { product_type: PRODUCT_TYPES[0]?.key || "finestra", name: "", model: "", quantity: 1, location: "" }] });
  };

  const confirm = async () => {
    if (!result) return;
    const items = result.items.filter((it) => it.name.trim());
    if (!items.length) {
      setError("Inserisci almeno un prodotto");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.confirmInvoice({
        invoice_number: result.invoice_number,
        purchase_date: result.purchase_date || undefined,
        items,
        create_order: createOrder,
      });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      Alert.alert(
        "Fattura registrata",
        `${items.reduce((s, it) => s + it.quantity, 0)} prodotti aggiunti${createOrder ? " e tracciamento ordine attivato" : ""}.`,
        [{ text: "OK", onPress: () => router.replace("/products") }],
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="invoice-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>I miei prodotti</Text>
        <Text style={styles.title}>Carica la fattura</Text>
        <Text style={styles.sub}>
          Fotografa o carica la fattura d'acquisto: leggeremo automaticamente i serramenti acquistati e attiveremo il tracciamento dell'ordine.
        </Text>

        <View style={styles.pickRow}>
          <Pressable testID="inv-camera" onPress={() => pickImage(true)} style={styles.pickBtn}>
            <Feather name="camera" size={22} color={colors.onSurface} />
            <Text style={styles.pickText}>Fotografa</Text>
          </Pressable>
          <Pressable testID="inv-gallery" onPress={() => pickImage(false)} style={styles.pickBtn}>
            <Feather name="image" size={22} color={colors.onSurface} />
            <Text style={styles.pickText}>Galleria</Text>
          </Pressable>
          <Pressable testID="inv-pdf" onPress={pickPdf} style={styles.pickBtn}>
            <Feather name="file-text" size={22} color={colors.onSurface} />
            <Text style={styles.pickText}>PDF</Text>
          </Pressable>
        </View>

        {fileName && (
          <View style={styles.fileRow}>
            <Feather name="paperclip" size={14} color={colors.muted} />
            <Text style={styles.fileName} numberOfLines={1}>{fileName}</Text>
          </View>
        )}

        {analyzing && (
          <View style={styles.analyzing}>
            <ActivityIndicator color={colors.brand} />
            <Text style={styles.analyzingText}>Lettura della fattura in corso…</Text>
          </View>
        )}

        {error && <Text testID="inv-error" style={styles.error}>{error}</Text>}

        {result && !analyzing && (
          <View style={{ marginTop: spacing.xl }}>
            <Text style={styles.sectionEyebrow}>Dati fattura</Text>
            <View style={styles.fieldRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Numero</Text>
                <TextInput testID="inv-number" value={result.invoice_number} onChangeText={(v) => setResult({ ...result, invoice_number: v })} placeholder="—" placeholderTextColor={colors.muted} style={styles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Data acquisto</Text>
                <TextInput testID="inv-date" value={result.purchase_date || ""} onChangeText={(v) => setResult({ ...result, purchase_date: v })} placeholder="AAAA-MM-GG" placeholderTextColor={colors.muted} style={styles.input} />
              </View>
            </View>

            <Text style={[styles.sectionEyebrow, { marginTop: spacing.xl }]}>Prodotti rilevati ({result.items.length})</Text>
            <Text style={styles.hint}>Controlla e correggi se necessario.</Text>

            {result.items.map((it, idx) => (
              <View key={idx} style={styles.itemCard} testID={`inv-item-${idx}`}>
                <View style={styles.typeRow}>
                  {PRODUCT_TYPES.map((t) => (
                    <Pressable key={t.key} onPress={() => updateItem(idx, { product_type: t.key })} style={[styles.chip, it.product_type === t.key && styles.chipActive]}>
                      <Text style={[styles.chipText, it.product_type === t.key && { color: colors.onBrand }]}>{t.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput testID={`inv-item-name-${idx}`} value={it.name} onChangeText={(v) => updateItem(idx, { name: v })} placeholder="Descrizione prodotto" placeholderTextColor={colors.muted} style={styles.input} />
                <View style={styles.fieldRow}>
                  <TextInput value={it.model} onChangeText={(v) => updateItem(idx, { model: v })} placeholder="Modello" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1 }]} />
                  <TextInput value={it.location} onChangeText={(v) => updateItem(idx, { location: v })} placeholder="Stanza" placeholderTextColor={colors.muted} style={[styles.input, { flex: 1 }]} />
                </View>
                <View style={styles.qtyRow}>
                  <Text style={styles.label}>Quantità</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
                    <Pressable onPress={() => updateItem(idx, { quantity: Math.max(1, it.quantity - 1) })} style={styles.qtyBtn}><Feather name="minus" size={16} color={colors.onSurface} /></Pressable>
                    <Text style={styles.qty}>{it.quantity}</Text>
                    <Pressable onPress={() => updateItem(idx, { quantity: it.quantity + 1 })} style={styles.qtyBtn}><Feather name="plus" size={16} color={colors.onSurface} /></Pressable>
                  </View>
                  <Pressable testID={`inv-item-remove-${idx}`} onPress={() => removeItem(idx)} style={{ padding: spacing.sm }}>
                    <Feather name="trash-2" size={18} color={colors.error} />
                  </Pressable>
                </View>
              </View>
            ))}

            <Pressable testID="inv-add-item" onPress={addItem} style={styles.addRow}>
              <Feather name="plus-circle" size={18} color={colors.brand} />
              <Text style={styles.addText}>Aggiungi prodotto manualmente</Text>
            </Pressable>

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchTitle}>Attiva tracciamento ordine</Text>
                <Text style={styles.hint}>Riceverai aggiornamenti automatici fino all'installazione (90 giorni).</Text>
              </View>
              <Switch testID="inv-create-order" value={createOrder} onValueChange={setCreateOrder} trackColor={{ true: colors.brand, false: colors.surfaceTertiary }} thumbColor={colors.surface} />
            </View>

            <BrandButton testID="inv-confirm" title="Conferma e salva" onPress={confirm} loading={saving} style={{ marginTop: spacing.xl }} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 32, color: colors.onSurface, marginTop: 4 },
  sub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: spacing.xs, lineHeight: 20 },
  pickRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.xl },
  pickBtn: { flex: 1, height: 84, alignItems: "center", justifyContent: "center", gap: spacing.sm, backgroundColor: colors.surfaceSecondary },
  pickText: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.onSurface, letterSpacing: 0.5 },
  fileRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md },
  fileName: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, flex: 1 },
  analyzing: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.xl, padding: spacing.lg, backgroundColor: colors.brandTertiary },
  analyzingText: { fontFamily: fonts.bodyMedium, color: colors.onBrandTertiary, fontSize: 14 },
  error: { fontFamily: fonts.body, color: colors.error, marginTop: spacing.lg, fontSize: 13, lineHeight: 19 },
  sectionEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: colors.muted },
  hint: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  fieldRow: { flexDirection: "row", gap: spacing.lg },
  label: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.muted, letterSpacing: 1, textTransform: "uppercase", marginTop: spacing.md },
  input: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  itemCard: { marginTop: spacing.lg, padding: spacing.lg, backgroundColor: colors.surfaceSecondary },
  typeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 11, color: colors.onSurface },
  qtyRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.sm },
  qtyBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  qty: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.onSurface, minWidth: 20, textAlign: "center" },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  addText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg, paddingVertical: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  switchTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface },
});
