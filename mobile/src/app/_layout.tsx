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

  useEffect(() => {
    // Android draws the window background behind the root view; iOS paints it
    // around the safe area during a modal dismissal.
    SystemUI.setBackgroundColorAsync(palette.canvas).catch(() => {});
  }, [palette.canvas]);

  useEffect(() => {
    // Tapping an approval notification opens the approval card (Face ID gate).
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { approval?: boolean } | undefined;
      if (data?.approval) router.push("/account/agent");
    });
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
