import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, Alert } from "react-native";
import { useRouter, Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

const PRODUCT_TYPES = [
  { key: "finestra", label: "Finestra" },
  { key: "portafinestra", label: "Portafinestra" },
  { key: "pergola", label: "Pergola" },
  { key: "vetrata", label: "Vetrata" },
];

const URGENCY = [
  { key: "bassa", label: "Bassa" },
  { key: "media", label: "Media" },
  { key: "alta", label: "Alta" },
];

export default function ServiceNew() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();

  const [productType, setProductType] = useState("finestra");
  const [description, setDescription] = useState("");
  const [urgency, setUrgency] = useState("media");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoB64, setPhotoB64] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (fromCamera: boolean) => {
    setError(null);
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Permesso negato per accedere " + (fromCamera ? "alla fotocamera" : "alla galleria"));
      return;
    }
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.6, base64: true, mediaTypes: ["images"] })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, base64: true, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    setPhotoUri(asset.uri);
    setPhotoB64(asset.base64 || null);
    setDiagnosis(null);
  };

  const analyze = async () => {
    if (!photoB64) return;
    setAnalyzing(true);
    setError(null);
    try {
      const r = await api.aiDiagnose({ photo_base64: photoB64, product_type: productType });
      setDiagnosis(r.diagnosis);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const submit = async () => {
    if (!description.trim()) {
      setError("Aggiungi una descrizione del problema");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.createServiceRequest({
        product_type: productType,
        description,
        urgency,
        photo_base64: photoB64 || undefined,
        ai_diagnosis: diagnosis || undefined,
      });
      qc.invalidateQueries({ queryKey: ["services"] });
      router.replace("/(tabs)/servizio");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.surface }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
          <Pressable testID="back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
            <Feather name="chevron-left" size={26} color={colors.onSurface} />
          </Pressable>
          <Text style={styles.headerTitle}>Nuova richiesta</Text>
          <View style={{ width: 32 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Tipo di prodotto</Text>
          <View style={styles.chipRow}>
            {PRODUCT_TYPES.map((p) => (
              <Pressable
                key={p.key}
                testID={`type-${p.key}`}
                onPress={() => setProductType(p.key)}
                style={[styles.chip, productType === p.key && styles.chipActive]}
              >
                <Text style={[styles.chipText, productType === p.key && styles.chipTextActive]}>{p.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Descrivi il problema</Text>
          <TextInput
            testID="description"
            value={description}
            onChangeText={setDescription}
            placeholder="Es. La maniglia non chiude bene, sento aria..."
            placeholderTextColor={colors.muted}
            multiline
            style={styles.textarea}
          />

          <Text style={styles.label}>Urgenza</Text>
          <View style={styles.chipRow}>
            {URGENCY.map((u) => (
              <Pressable
                key={u.key}
                testID={`urg-${u.key}`}
                onPress={() => setUrgency(u.key)}
                style={[styles.chip, urgency === u.key && styles.chipActive]}
              >
                <Text style={[styles.chipText, urgency === u.key && styles.chipTextActive]}>{u.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Foto del problema (facoltativo)</Text>
          {photoUri ? (
            <View>
              <Image source={{ uri: photoUri }} style={styles.photo} contentFit="cover" />
              <View style={styles.photoActions}>
                <Pressable testID="photo-replace" style={styles.photoBtn} onPress={() => pick(false)}>
                  <Feather name="refresh-cw" size={16} color={colors.onSurface} />
                  <Text style={styles.photoBtnText}>Cambia</Text>
                </Pressable>
                <Pressable
                  testID="analyze-photo"
                  style={[styles.photoBtn, { backgroundColor: colors.brand }]}
                  onPress={analyze}
                  disabled={analyzing}
                >
                  {analyzing ? (
                    <ActivityIndicator color={colors.onBrand} />
                  ) : (
                    <>
                      <Feather name="cpu" size={16} color={colors.onBrand} />
                      <Text style={[styles.photoBtnText, { color: colors.onBrand }]}>Analizza con AI</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.photoPickBox}>
              <Pressable testID="pick-camera" style={styles.pickBtn} onPress={() => pick(true)}>
                <Feather name="camera" size={22} color={colors.onSurface} />
                <Text style={styles.pickText}>Fotocamera</Text>
              </Pressable>
              <Pressable testID="pick-gallery" style={styles.pickBtn} onPress={() => pick(false)}>
                <Feather name="image" size={22} color={colors.onSurface} />
                <Text style={styles.pickText}>Galleria</Text>
              </Pressable>
            </View>
          )}

          {diagnosis && (
            <View style={styles.diagBox} testID="ai-diagnosis">
              <View style={styles.diagHead}>
                <Feather name="cpu" size={16} color={colors.onBrandTertiary} />
                <Text style={styles.diagTitle}>Diagnosi AI preliminare</Text>
              </View>
              <Text style={styles.diagText}>{diagnosis}</Text>
            </View>
          )}

          {error && <Text testID="form-error" style={styles.error}>{error}</Text>}
        </ScrollView>

        <View style={[styles.stickyBottom, { paddingBottom: insets.bottom + spacing.md }]}>
          <BrandButton testID="submit-request" title="Invia richiesta" onPress={submit} loading={submitting} />
        </View>
      </KeyboardAvoidingView>
    </>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingBottom: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  headerTitle: { fontFamily: fonts.display, fontSize: 22, color: colors.onSurface },
  label: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.muted, textTransform: "uppercase", letterSpacing: 1.5, marginTop: spacing.xl, marginBottom: spacing.sm },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { paddingHorizontal: spacing.lg, height: 36, borderRadius: 999, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: colors.onSurface, borderColor: colors.onSurface },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  chipTextActive: { color: colors.surface },
  textarea: { minHeight: 100, borderWidth: 1, borderColor: colors.border, padding: spacing.md, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface, textAlignVertical: "top" },
  photo: { width: "100%", height: 220, backgroundColor: colors.surfaceSecondary },
  photoActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  photoBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: spacing.md, backgroundColor: colors.surfaceSecondary },
  photoBtnText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onSurface, letterSpacing: 0.5 },
  photoPickBox: { flexDirection: "row", gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderStyle: "dashed", padding: spacing.md },
  pickBtn: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: spacing.xl },
  pickText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.onSurface },
  diagBox: { marginTop: spacing.lg, backgroundColor: colors.brandTertiary, padding: spacing.lg },
  diagHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  diagTitle: { fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: colors.onBrandTertiary },
  diagText: { fontFamily: fonts.body, fontSize: 14, color: colors.onBrandTertiary, marginTop: spacing.sm, lineHeight: 20 },
  error: { color: colors.error, fontFamily: fonts.bodyMedium, marginTop: spacing.lg },
  stickyBottom: { position: "absolute", left: 0, right: 0, bottom: 0, padding: spacing.xl, paddingBottom: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
});
