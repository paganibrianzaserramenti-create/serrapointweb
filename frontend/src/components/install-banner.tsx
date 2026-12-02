import { useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable, Platform } from "react-native";
import Feather from "@react-native-vector-icons/feather";
import { colors, fonts, spacing } from "@/src/theme";

const KEY = "serrapoint_install_banner_dismissed";

/** Banner (solo web mobile, non in modalità standalone) con le istruzioni per installare la PWA. */
export function InstallBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    try {
      const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (window.navigator as any).standalone === true;
      const dismissed = window.localStorage.getItem(KEY) === "1";
      if (!standalone && !dismissed) setVisible(true);
    } catch {
      // nessun accesso allo storage: non mostrare il banner
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(KEY, "1");
    } catch {
      // ignora
    }
  };

  return (
    <View style={styles.wrap} testID="install-banner">
      <View style={styles.icon}>
        <Feather name="download" size={18} color={colors.onBrand} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Installa SerraPoint sul tuo telefono</Text>
        <Text style={styles.text}>Su iPhone: tocca Condividi → Aggiungi alla schermata Home.</Text>
        <Text style={styles.text}>Su Android: tocca Menu → Installa app.</Text>
      </View>
      <Pressable testID="install-banner-close" onPress={dismiss} hitSlop={10} style={styles.close} accessibilityLabel="Chiudi">
        <Feather name="x" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, padding: spacing.md, marginBottom: spacing.xl, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border },
  icon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand },
  title: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.onSurface, marginBottom: 2 },
  text: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted },
  close: { padding: 4, minWidth: 28, minHeight: 28, alignItems: "center", justifyContent: "center" },
});
