import { useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, FlatList, Share, ImageBackground } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/src/auth";
import { useBrand } from "@/src/brand";
import { api } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

const HERO = "https://images.pexels.com/photos/38217526/pexels-photo-38217526.jpeg";

const STATUS: Record<string, { label: string; color: string }> = {
  in_attesa: { label: "In attesa", color: colors.warning },
  contattato: { label: "Contattato", color: colors.info },
  convertito: { label: "Convertito", color: colors.success },
  rifiutato: { label: "Rifiutato", color: colors.muted },
};

export default function Referrals() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { brand } = useBrand();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const { data: refs } = useQuery({ queryKey: ["referrals"], queryFn: api.listReferrals });

  const create = useMutation({
    mutationFn: () => api.createReferral({ friend_name: name, friend_phone: phone, friend_email: email, note }),
    onSuccess: () => {
      setName(""); setPhone(""); setEmail(""); setNote("");
      qc.invalidateQueries({ queryKey: ["referrals"] });
    },
    onError: (e: any) => setErr(e.message),
  });

  const shareCode = async () => {
    try {
      await Share.share({
        message: `Scopri ${brand.company_name}! Usa il mio codice ${user?.referral_code} alla registrazione e ottieni una consulenza dedicata.`,
      });
    } catch {}
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="ref-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>

      <FlatList
        data={refs || []}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingBottom: 120 }}
        ListHeaderComponent={
          <View>
            <ImageBackground source={{ uri: HERO }} style={styles.hero}>
              <LinearGradient colors={["rgba(42,38,36,0.1)", "rgba(42,38,36,0.85)"]} style={StyleSheet.absoluteFill} />
              <View style={{ padding: spacing.xl }}>
                <Text style={styles.heroEyebrow}>Referenze</Text>
                <Text style={styles.heroTitle}>Porta un amico,{"\n"}guadagna 50 punti</Text>
                <Text style={styles.heroBody}>Per ogni contratto sottoscritto ricevi punti convertibili in sconti.</Text>
              </View>
            </ImageBackground>

            <View style={styles.codeCard}>
              <Text style={styles.codeLabel}>Il tuo codice personale</Text>
              <Text testID="referral-code" style={styles.code}>{user?.referral_code}</Text>
              <Pressable testID="share-code" onPress={shareCode} style={styles.shareBtn}>
                <Feather name="share-2" size={16} color={colors.onBrand} />
                <Text style={styles.shareText}>Condividi</Text>
              </Pressable>
            </View>

            <View style={styles.formSection}>
              <Text style={styles.sectionTitle}>Segnala un amico</Text>
              <TextInput testID="friend-name" placeholder="Nome amico" placeholderTextColor={colors.muted} value={name} onChangeText={setName} style={styles.input} />
              <TextInput testID="friend-phone" placeholder="Telefono" placeholderTextColor={colors.muted} keyboardType="phone-pad" value={phone} onChangeText={setPhone} style={styles.input} />
              <TextInput testID="friend-email" placeholder="Email (facoltativa)" placeholderTextColor={colors.muted} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} style={styles.input} />
              <TextInput testID="friend-note" placeholder="Nota (facoltativa)" placeholderTextColor={colors.muted} value={note} onChangeText={setNote} style={styles.input} />
              {err && <Text style={{ color: colors.error, marginTop: spacing.sm }}>{err}</Text>}
              <View style={{ height: spacing.md }} />
              <BrandButton
                testID="submit-referral"
                title="Invia segnalazione"
                loading={create.isPending}
                onPress={() => {
                  if (!name.trim() || !phone.trim()) { setErr("Nome e telefono obbligatori"); return; }
                  setErr(null); create.mutate();
                }}
              />
            </View>

            <Text style={[styles.sectionTitle, { paddingHorizontal: spacing.xl, marginTop: spacing.xl }]}>Le mie segnalazioni</Text>
          </View>
        }
        ListEmptyComponent={
          <Text style={{ textAlign: "center", color: colors.muted, marginTop: spacing.xl, fontFamily: fonts.body }}>
            Non hai ancora inviato segnalazioni.
          </Text>
        }
        renderItem={({ item }) => {
          const s = STATUS[item.status] || STATUS.in_attesa;
          return (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>{item.friend_name}</Text>
                <Text style={styles.rowSub}>{item.friend_phone}</Text>
              </View>
              <View style={[styles.statusPill, { borderColor: s.color }]}>
                <Text style={[styles.statusText, { color: s.color }]}>{s.label}</Text>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  hero: { height: 260, justifyContent: "flex-end" },
  heroEyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.onBrand, opacity: 0.9 },
  heroTitle: { fontFamily: fonts.display, fontSize: 34, color: colors.onBrand, marginTop: 4, lineHeight: 38 },
  heroBody: { fontFamily: fonts.body, fontSize: 14, color: colors.onBrand, opacity: 0.9, marginTop: spacing.sm, lineHeight: 20 },
  codeCard: { margin: spacing.xl, backgroundColor: colors.surfaceInverse, padding: spacing.xl, alignItems: "center" },
  codeLabel: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: colors.onSurfaceInverse, opacity: 0.6 },
  code: { fontFamily: fonts.displayBold, fontSize: 36, color: colors.onSurfaceInverse, marginVertical: spacing.md, letterSpacing: 2 },
  shareBtn: { flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: colors.brand, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  shareText: { fontFamily: fonts.bodySemi, color: colors.onBrand, fontSize: 13, letterSpacing: 1, textTransform: "uppercase" },
  formSection: { paddingHorizontal: spacing.xl, marginTop: spacing.md },
  sectionTitle: { fontFamily: fonts.display, fontSize: 24, color: colors.onSurface, marginBottom: spacing.md },
  input: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: spacing.md, fontFamily: fonts.body, fontSize: 15, color: colors.onSurface },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider, gap: spacing.md },
  rowName: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.onSurface },
  rowSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, marginTop: 2 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  statusText: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 0.5 },
});
