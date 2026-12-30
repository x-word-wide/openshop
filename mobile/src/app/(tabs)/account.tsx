import { useState } from "react";
import { View, Text, ScrollView } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import {
  BellSimple,
  Fingerprint,
  Gear,
  Robot,
  SignOut,
  User,
  Wallet,
} from "phosphor-react-native";
import { useWallet } from "../../lib/wallet";
import { shortAddress } from "../../contracts";
import { Row } from "../../components/ui/Row";
import { StatusDot } from "../../components/ui/StatusDot";
import { PressableScale } from "../../components/ui/PressableScale";
import { GradientButton } from "../../components/GradientButton";
import { Sheet } from "../../components/ui/Sheet";
import { AuroraBackground } from "../../components/AuroraBackground";
import { LinearGradient } from "expo-linear-gradient";
import { brandGradient, type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../../lib/layout";

const KIND_LABEL: Record<string, string> = {
  passkey: "Biometric · this device",
  metamask: "MetaMask",
  trust: "Trust Wallet",
  walletconnect: "WalletConnect",
};

export default function AccountScreen() {
  const palette = usePalette();
  const { isConnected, address, kind, open, signOut } = useWallet();
  const [confirmOut, setConfirmOut] = useState(false);
  const insets = useSafeAreaInsets();
  const layout = useLayout();

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <AuroraBackground />
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 0) + 24,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <View style={{ paddingHorizontal: layout.gutter, paddingTop: 12 }}>
          <Text
            style={{
              fontSize: typeTokens.title.fontSize,
              lineHeight: typeTokens.title.lineHeight,
              fontWeight: "700",
              letterSpacing: typeTokens.title.letterSpacing,
              color: palette.ink,
            }}
          >
            Account
          </Text>
        </View>

        {/* Identity */}
        <View className="items-center pt-10 pb-8">
          <LinearGradient
            colors={[...brandGradient(palette).colors]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              width: 80,
              height: 80,
              borderRadius: 40,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <View
              style={{
                width: 76,
                height: 76,
                borderRadius: 38,
                backgroundColor: palette.surface2,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <User size={32} color={palette.ink2} weight="duotone" />
            </View>
          </LinearGradient>
          <Text
            style={{
              marginTop: 14,
              fontSize: 20,
              fontWeight: "600",
              letterSpacing: -0.2,
              color: palette.ink,
              fontVariant: ["tabular-nums"],
            }}
          >
            {isConnected && address ? shortAddress(address) : "Not signed in"}
          </Text>
          <View style={{ marginTop: 8 }}>
            <StatusDot
              color={isConnected ? palette.healthy : palette.ink3}
              label={isConnected ? KIND_LABEL[kind ?? ""] ?? "Connected" : "No wallet connected"}
              subtle={!isConnected}
            />
          </View>

          {!isConnected ? (
            <GradientButton
              label="Sign in"
              onPress={open}
              height={48}
              style={{ marginTop: 22 }}
            />
          ) : null}
        </View>

        {/* Settings */}
        <View style={{ paddingHorizontal: layout.gutter }}>
          <View
            style={{
              borderRadius: 20,
              backgroundColor: palette.surface,
              overflow: "hidden",
            }}
          >
            <Row
              label="Sign-in method"
              detail={isConnected ? KIND_LABEL[kind ?? ""] ?? "Wallet" : "Passkey or wallet"}
              leading={<Fingerprint size={20} color={palette.ink2} />}
              trailing={
                <Text style={{ fontSize: 13, color: palette.ink2 }}>
                  {isConnected ? "Active" : "Set up"}
                </Text>
              }
              showChevron={false}
              onPress={open}
              hairline
            />
            <Row
              label="Add another wallet"
              detail="WalletConnect"
              leading={<Wallet size={20} color={palette.ink2} />}
              onPress={open}
              hairline
            />
            <Row
              label="Wallet"
              detail="Balance and activity"
              leading={<Wallet size={20} color={palette.ink2} />}
              onPress={() => router.push("/wallet")}
              hairline
            />
            <Row
              label="Notifications"
              detail="Deal updates"
              leading={<BellSimple size={20} color={palette.ink2} />}
              onPress={() => router.push("/notifications")}
              hairline
            />
            <Row
              label="Settings"
              detail="Appearance and helper limit"
              leading={<Gear size={20} color={palette.ink2} />}
              onPress={() => router.push("/settings")}
              hairline
            />
            <Row
              label="OpenCode agent"
              detail="Built-in agent — draft deals, you sign"
              leading={<Robot size={20} color={palette.ink2} />}
              onPress={() => router.push("/account/agent")}
            />
          </View>

          {isConnected ? (
            <View className="mt-6">
              <PressableScale onPress={() => setConfirmOut(true)} haptic>
                <View
                  className="flex-row items-center justify-center"
                  style={{ height: 52, borderRadius: 16, backgroundColor: palette.surface }}
                >
                  <SignOut size={16} color={palette.danger} />
                  <Text
                    style={{ marginLeft: 8, fontSize: 14, fontWeight: "500", color: palette.danger }}
                  >
                    Sign out
                  </Text>
                </View>
              </PressableScale>
            </View>
          ) : null}

          <Text
            style={{
              marginTop: 32,
              textAlign: "center",
              fontSize: 11,
              lineHeight: 16,
              color: palette.ink3,
            }}
          >
            BuyChat 1.0 on Base Sepolia{"\n"}
            Your keys stay on your device or in your wallet.
          </Text>
        </View>
      </ScrollView>

      <Sheet
        visible={confirmOut}
        onClose={() => setConfirmOut(false)}
        title="Sign out?"
        subtitle="Your money and deals stay on-chain. Sign back in with your passkey anytime."
      >
        <PressableScale
          onPress={async () => {
            await signOut();
            setConfirmOut(false);
          }}
          haptic
        >
          <View
            style={{
              height: 56,
              borderRadius: 28,
              backgroundColor: palette.surface2,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: palette.danger }}>
              Sign out
            </Text>
          </View>
        </PressableScale>
        <PressableScale onPress={() => setConfirmOut(false)} haptic>
          <View className="items-center py-4 mb-2">
            <Text style={{ fontSize: 14, color: palette.ink2 }}>Cancel</Text>
          </View>
        </PressableScale>
      </Sheet>
    </SafeAreaView>
  );
}
