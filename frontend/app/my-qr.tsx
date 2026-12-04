import { View, Text, StyleSheet, Pressable, Share, Linking, ActivityIndicator, Platform } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Feather from "@react-native-vector-icons/feather";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { api, backendUrl } from "@/src/api";
import { colors, fonts, spacing } from "@/src/theme";
import { BrandButton } from "@/src/components/ui";

export default function MyQr() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data: t, isLoading } = useQuery({ queryKey: ["myTenant"], queryFn: api.myTenant });

  const share = async () => {
    if (!t) return;
    const message = `Scarica l'app di ${t.name}: ${t.link}\nCodice azienda: ${t.slug}`;
    if (Platform.OS === "web" && typeof navigator !== "undefined" && (navigator as any).share) {
      await (navigator as any).share({ title: t.name, text: message, url: t.link }).catch(() => {});
    } else {
      await Share.share({ message });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable testID="qr-back" onPress={() => router.back()} style={{ padding: spacing.sm }}>
          <Feather name="chevron-left" size={26} color={colors.onSurface} />
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: spacing.xl, alignItems: "center" }}>
        <Text style={styles.eyebrow}>La tua azienda</Text>
        <Text style={styles.title}>QR per i tuoi clienti</Text>
        <Text style={styles.sub}>Stampalo in negozio, mettilo su preventivi e fatture: scansionandolo il cliente apre l'app con il tuo marchio.</Text>
        {isLoading || !t ? (
          <ActivityIndicator color={colors.brand} style={{ marginTop: spacing.xxl }} />
        ) : (
          <>
            <View style={styles.qrBox}>
              <Image testID="my-qr-image" source={{ uri: backendUrl(t.qr_path) }} style={{ width: 240, height: 240 }} contentFit="contain" />
            </View>
            <Text style={styles.code}>Codice azienda: <Text style={{ fontFamily: fonts.bodySemi, color: colors.onSurface }}>{t.slug}</Text></Text>
            <Text style={styles.link}>{t.link}</Text>
            <BrandButton testID="qr-share" title="Condividi link e codice" onPress={share} style={{ alignSelf: "stretch", marginTop: spacing.xl }} />
            <Pressable testID="qr-download" onPress={() => Linking.openURL(backendUrl(t.qr_path))} style={styles.linkBtn}>
              <Feather name="download" size={14} color={colors.brand} />
              <Text style={styles.linkText}>Scarica il QR (PNG)</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  eyebrow: { fontFamily: fonts.bodyMedium, fontSize: 11, letterSpacing: 2.5, textTransform: "uppercase", color: colors.muted },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.onSurface, marginTop: 4, textAlign: "center" },
  sub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.muted, marginTop: spacing.sm, textAlign: "center" },
  qrBox: { padding: spacing.lg, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: colors.border, marginTop: spacing.xxl },
  code: { fontFamily: fonts.body, fontSize: 14, color: colors.muted, marginTop: spacing.lg },
  link: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 4, textAlign: "center" },
  linkBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: spacing.lg, minHeight: 44 },
  linkText: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.brand },
});
