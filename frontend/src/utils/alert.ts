import { Alert, Platform, type AlertButton } from "react-native";

/**
 * Alert cross-platform: su iOS/Android usa Alert.alert; su web (dove Alert.alert è un no-op)
 * usa window.alert / window.confirm così gli errori e le conferme sono sempre visibili.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (Platform.OS !== "web" || typeof window === "undefined") {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  if (!buttons || buttons.length <= 1) {
    window.alert(text);
    buttons?.[0]?.onPress?.();
    return;
  }
  const confirmBtn = buttons.find((b) => b.style !== "cancel") || buttons[buttons.length - 1];
  const cancelBtn = buttons.find((b) => b.style === "cancel");
  if (window.confirm(`${text}\n\n[OK] ${confirmBtn.text || "Conferma"}  ·  [Annulla] ${cancelBtn?.text || "Annulla"}`)) confirmBtn.onPress?.();
  else cancelBtn?.onPress?.();
}
