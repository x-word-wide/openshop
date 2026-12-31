import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { NOTIFY_URL } from "../contracts";

/// Show approval / deal notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/// Ask for notification permission, get the device's Expo push token, and register
/// it against the wallet address with the notification service. Best-effort:
/// returns null (never throws) when permission is denied, there is no EAS project
/// id, or the device is offline. No wallet key or personal data leaves the phone.
export async function registerPush(address: string): Promise<string | null> {
  try {
    if (Platform.OS === "web") return null;
    const current = await Notifications.getPermissionsAsync();
    let status = current.status;
    if (status !== "granted") {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== "granted") return null;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("approvals", {
        name: "Approvals",
        // AndroidImportance.HIGH (4) — the enum is not surfaced in the JS namespace.
        importance: 4,
      });
    }

    const projectId =
      Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra as any)?.eas?.projectId;
    if (!projectId) return null;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const res = await fetch(`${NOTIFY_URL}/api/v1/push-token/${address}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
    return res.ok ? token : null;
  } catch {
    return null;
  }
}
