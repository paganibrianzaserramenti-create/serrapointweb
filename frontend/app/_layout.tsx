import { QueryClientProvider } from "@tanstack/react-query";
import { Stack, useRouter, useSegments } from "expo-router";
import { LogBox, View, ActivityIndicator, Platform, Alert, Linking } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useEffect, useState } from "react";
import * as Font from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { ErrorBoundary } from "@/src/components/error-boundary";
import { queryClient } from "@/src/query-client";
import { AuthProvider, useAuth } from "@/src/auth";
import { BrandProvider, DEFAULT_BRAND, loadBrand, type Brand } from "@/src/brand";
import { registerForPush } from "@/src/push";
import { colors } from "@/src/theme";

LogBox.ignoreAllLogs(true);

// Push: comportamento in foreground (module scope, mai su web)
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
// Push: canale Android creato subito, prima che arrivi qualsiasi notifica
if (Platform.OS === "android") {
  Notifications.setNotificationChannelAsync("default", {
    name: "Aggiornamenti",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
  }).catch(() => {});
}

// Prewarm the icon font asset for expo go android
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Font.loadAsync({ Feather: require("@react-native-vector-icons/feather/fonts/Feather.ttf") });
} catch {}

SplashScreen.preventAutoHideAsync().catch(() => {});

function openFromNotification(router: ReturnType<typeof useRouter>, response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const data: any = response.notification.request.content.data || {};
  const url: string | undefined = data.deeplink || data.action_url;
  if (!url) return;
  if (url.startsWith("http")) Linking.openURL(url);
  else router.push(url as any);
}

function Gate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const inAuth = segments[0] === "(auth)";
    if (!user && !inAuth) router.replace("/(auth)/login");
    else if (user && inAuth) router.replace("/(tabs)");
  }, [user, loading, segments, router]);

  // Registra il dispositivo per le push a ogni apertura con utente loggato (i token possono ruotare)
  useEffect(() => {
    if (user) registerForPush();
  }, [user?.id]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const tapSub = Notifications.addNotificationResponseReceivedListener((r) => openFromNotification(router, r));
    Notifications.getLastNotificationResponseAsync().then((r) => openFromNotification(router, r)).catch(() => {});

    // Promemoria settimanale se le notifiche sono state negate definitivamente
    (async () => {
      try {
        const { status, canAskAgain } = await Notifications.getPermissionsAsync();
        if (status !== "denied" || canAskAgain) return;
        const last = await AsyncStorage.getItem("pushNudgeAt");
        if (last && Date.now() - Number(last) <= 7 * 24 * 60 * 60 * 1000) return;
        const stamp = () => AsyncStorage.setItem("pushNudgeAt", String(Date.now()));
        Alert.alert(
          "Attiva le notifiche",
          "Ricevi gli aggiornamenti del tuo ordine e i promemoria di manutenzione senza dover aprire l'app.",
          [
            { text: "Più tardi", style: "cancel", onPress: () => { stamp(); } },
            { text: "Apri Impostazioni", onPress: () => { stamp(); Linking.openSettings(); } },
          ],
        );
      } catch {}
    })();

    return () => {
      tapSub.remove();
    };
  }, [router]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />
  );
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [brand, setBrand] = useState<Brand>(DEFAULT_BRAND);

  useEffect(() => {
    (async () => {
      try {
        const b = await loadBrand().catch((e) => {
          console.warn("Brand load", e);
          return DEFAULT_BRAND;
        });
        setBrand(b);
        await Font.loadAsync({
          CormorantGaramond_500Medium: {
            uri: "https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_s06GnM.ttf",
          },
          CormorantGaramond_700Bold: {
            uri: "https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_hg9GnM.ttf",
          },
          Inter_400Regular: {
            uri: "https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuLyfMZg.ttf",
          },
          Inter_500Medium: {
            uri: "https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuI6fMZg.ttf",
          },
          Inter_600SemiBold: {
            uri: "https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuGKYMZg.ttf",
          },
        });
      } catch (e) {
        console.warn("Font load", e);
      } finally {
        setReady(true);
        SplashScreen.hideAsync().catch(() => {});
      }
    })();
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <BrandProvider initial={brand}>
              <AuthProvider>
                <Gate />
              </AuthProvider>
            </BrandProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
