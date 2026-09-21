import { Alert, Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isRunningInExpoGo } from "expo";
import { api } from "./api";

/**
 * Tutto l'uso di expo-notifications passa da qui, caricato in modo "lazy" e protetto:
 * - su web non viene mai toccato
 * - in Expo Go (Android) le push remote non esistono: le funzioni diventano no-op
 * Le push reali funzionano solo su build native (Publish → Build).
 */
type NotificationsModule = typeof import("expo-notifications");

let cached: NotificationsModule | null | undefined;
function notifications(): NotificationsModule | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (Platform.OS === "web") return null;
  if (Platform.OS === "android" && isRunningInExpoGo()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-notifications") as NotificationsModule;
  } catch (e) {
    console.warn("expo-notifications non disponibile:", (e as Error).message);
  }
  return cached;
}

/** Handler foreground + canale Android. Chiamare a module scope in app/_layout.tsx. */
export function setupPushPresentation(): void {
  const N = notifications();
  if (!N) return;
  try {
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS === "android") {
      N.setNotificationChannelAsync("default", {
        name: "Aggiornamenti",
        importance: N.AndroidImportance.MAX,
        sound: "default",
      }).catch(() => {});
    }
  } catch (e) {
    console.warn("Push setup skipped:", (e as Error).message);
  }
}

function openUrl(navigate: (url: string) => void, data: any) {
  const url: string | undefined = data?.deeplink || data?.action_url;
  if (!url) return;
  if (url.startsWith("http")) Linking.openURL(url);
  else navigate(url);
}

/** Tap su notifica (app aperta o avviata dalla notifica). Ritorna la funzione di cleanup. */
export function listenNotificationTaps(navigate: (url: string) => void): () => void {
  const N = notifications();
  if (!N) return () => {};
  try {
    const sub = N.addNotificationResponseReceivedListener((r) => openUrl(navigate, r.notification.request.content.data));
    N.getLastNotificationResponseAsync()
      .then((r) => r && openUrl(navigate, r.notification.request.content.data))
      .catch(() => {});
    return () => sub.remove();
  } catch (e) {
    console.warn("Push listeners skipped:", (e as Error).message);
    return () => {};
  }
}

/** Se le notifiche sono negate definitivamente, ricorda una volta a settimana come riattivarle. */
export async function nudgeIfPushDenied(): Promise<void> {
  const N = notifications();
  if (!N) return;
  try {
    const { status, canAskAgain } = await N.getPermissionsAsync();
    if (status !== "denied" || canAskAgain) return;
    const last = await AsyncStorage.getItem("pushNudgeAt");
    if (last && Date.now() - Number(last) <= 7 * 24 * 60 * 60 * 1000) return;
    const stamp = () => AsyncStorage.setItem("pushNudgeAt", String(Date.now())).catch(() => {});
    Alert.alert(
      "Attiva le notifiche",
      "Ricevi gli aggiornamenti del tuo ordine e i promemoria di manutenzione senza dover aprire l'app.",
      [
        { text: "Più tardi", style: "cancel", onPress: () => stamp() },
        { text: "Apri Impostazioni", onPress: () => { stamp(); Linking.openSettings(); } },
      ],
    );
  } catch {}
}

/** Chiede il permesso e registra il token nativo (FCM/APNs) sul backend. Non blocca mai il flusso. */
export async function registerForPush(): Promise<void> {
  const N = notifications();
  if (!N) return;
  try {
    const { status } = await N.requestPermissionsAsync();
    if (status !== "granted") return;
    const tokenResp = await N.getDevicePushTokenAsync();
    await api.registerPush({ platform: Platform.OS, device_token: String(tokenResp.data) });
  } catch (e) {
    console.warn("Push registration skipped:", (e as Error).message);
  }
}
