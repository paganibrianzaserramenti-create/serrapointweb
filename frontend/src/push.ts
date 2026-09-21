import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { api } from "./api";

/** Chiede il permesso e registra il token nativo (FCM/APNs) sul backend. Non blocca mai il flusso. */
export async function registerForPush(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") return;
    const tokenResp = await Notifications.getDevicePushTokenAsync();
    await api.registerPush({ platform: Platform.OS, device_token: String(tokenResp.data) });
  } catch (e) {
    console.warn("Push registration skipped:", (e as Error).message);
  }
}
