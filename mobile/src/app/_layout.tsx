import "../../global.css";
import { useEffect } from "react";
import * as SystemUI from "expo-system-ui";
import * as Notifications from "expo-notifications";
import { Stack, router } from "expo-router";
import "../lib/push";
import { StatusBar } from "expo-status-bar";
import { WalletProvider } from "../lib/wallet";
import { SignInSheet } from "../components/SignInSheet";
import { useIsDark, usePalette } from "../lib/theme";
import { payloadFromLink } from "../agreement-link";
import { registerPush } from "../lib/push";
import { useWallet } from "../lib/wallet";

export default function RootLayout() {
  return (
    <WalletProvider>
      <ThemedShell />
    </WalletProvider>
  );
}

/// Everything that lives outside React's own painting: the native window
/// background (seen during navigation transitions and before the first frame),
/// the status bar glyphs, and the stack scene colour.
function ThemedShell() {
  const palette = usePalette();
  const isDark = useIsDark();
  const { address } = useWallet();

  useEffect(() => {
    // Android draws the window background behind the root view; iOS paints it
    // around the safe area during a modal dismissal.
    SystemUI.setBackgroundColorAsync(palette.canvas).catch(() => {});
  }, [palette.canvas]);

  // Register this device for approval / deal push notifications as soon as a
  // wallet connects — the user doesn't need to visit the agent screen first.
  useEffect(() => {
    if (!address) return;
    registerPush(address).catch(() => {});
  }, [address]);

  useEffect(() => {
    // Tapping an approval notification opens the approval card (Face ID gate) with
    // the sign payload preloaded so the user lands on the exact action.
    type PushData = { approval?: boolean; appLink?: string };
    const openFromData = (data: PushData | undefined) => {
      if (!data) return;
      const encoded = typeof data.appLink === "string" ? payloadFromLink(data.appLink) : null;
      if (encoded) {
        router.push({ pathname: "/account/agent", params: { payload: encoded } });
      } else if (data.approval) {
        router.push("/account/agent");
      }
    };
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      openFromData(response.notification.request.content.data as PushData | undefined);
    };
    const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);
    // Cold start: if the app was launched by tapping a notification, route to the
    // approval card instead of leaving the user on the home tab.
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response) return;
        handleResponse(response);
        Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
      })
      .catch(() => {});
    return () => sub.remove();
  }, []);

  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.canvas },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="deal/new" />
        <Stack.Screen name="deal/[id]" />
        <Stack.Screen
          name="account/agent"
          options={{ presentation: "modal", animation: "slide_from_bottom" }}
        />
        <Stack.Screen name="foodbarn/market" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="settings" />
      </Stack>
      <SignInSheet />
      <StatusBar style={isDark ? "light" : "dark"} animated />
    </>
  );
}
