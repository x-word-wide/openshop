import { useState } from "react";
import { ActivityIndicator, Linking, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  Fingerprint,
  Wallet,
  Cube,
} from "phosphor-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Sheet } from "./ui/Sheet";
import { PressableScale } from "./ui/PressableScale";
import { useWallet, type WalletKind } from "../lib/wallet";
import { brandGradient, type as typeTokens } from "../lib/design-tokens";
import { usePalette } from "../lib/theme";

/// The way in. Passkey first, then MetaMask / Trust, then WalletConnect.
/// Everything below is our own sheet - no third-party modal.

export function SignInSheet() {
  const {
    sheetVisible,
    close,
    connect,
    status,
    error,
    qrUri,
    deepLinkFailed,
    kind,
    clearError,
  } = useWallet();
  const palette = usePalette();
  const [pendingKind, setPendingKind] = useState<WalletKind | null>(null);
  const [forceQr, setForceQr] = useState(false);

  const connecting = status === "connecting";

  async function pick(k: WalletKind) {
    if (connecting) return;
    clearError();
    setPendingKind(k);
    await connect(k);
    setPendingKind(null);
  }

  const showQr =
    Boolean(qrUri) &&
    (kind === "walletconnect" || pendingKind === "walletconnect" || forceQr);

  return (
    <Sheet visible={sheetVisible} onClose={close} dismissable={!connecting}>
      <View className="items-center pb-7">
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            backgroundColor: palette.accent,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Wallet size={24} color={palette.accentInk} weight="fill" />
        </View>
        <Text
          style={{
            marginTop: 12,
            fontSize: typeTokens.headline.fontSize,
            lineHeight: typeTokens.headline.lineHeight,
            fontWeight: "600",
            letterSpacing: -0.2,
            color: palette.ink,
          }}
        >
          BuyChat
        </Text>
        <Text
          style={{
            marginTop: 4,
            fontSize: typeTokens.caption.fontSize,
            color: palette.ink2,
          }}
        >
          Your money, protected by escrow.
        </Text>
      </View>

      {/* 1. Passkey */}
      <PressableScale
        onPress={() => pick("passkey")}
        haptic
        disabled={connecting}
        style={{ opacity: connecting && pendingKind !== "passkey" ? 0.5 : 1 }}
      >
        <LinearGradient
          colors={brandGradient(palette).colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            height: 56,
            borderRadius: 16,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {connecting && pendingKind === "passkey" ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Fingerprint size={20} color="#FFFFFF" weight="fill" />
          )}
          <View className="ml-2.5">
            <Text
              style={{
                fontSize: typeTokens.body.fontSize,
                fontWeight: "600",
                color: "#FFFFFF",
              }}
            >
              Continue with Passkey
            </Text>
          </View>
        </LinearGradient>
      </PressableScale>
      <Text
        style={{
          marginTop: 8,
          marginBottom: 16,
          textAlign: "center",
          fontSize: typeTokens.micro.fontSize,
          color: palette.ink3,
        }}
      >
        Face ID or fingerprint on this device. No seed phrase.
      </Text>

      {error ? (
        <Text
          style={{
            marginTop: -6,
            marginBottom: 14,
            textAlign: "center",
            fontSize: typeTokens.caption.fontSize,
            lineHeight: 18,
            color: palette.danger,
          }}
        >
          {error}
        </Text>
      ) : null}

      {/* 2 + 3. Mobile wallets */}
      <View
        style={{
          borderRadius: 20,
          backgroundColor: palette.surface2,
          overflow: "hidden",
        }}
      >
        <WalletOption
          label="MetaMask"
          detail="Opens the app for approval"
          brand="#F6851B"
          letter="M"
          loading={connecting && pendingKind === "metamask"}
          onPress={() => pick("metamask")}
          disabled={connecting}
          hairline
        />
        <WalletOption
          label="Trust Wallet"
          detail="Opens the app for approval"
          brand="#3375BB"
          letter="T"
          loading={connecting && pendingKind === "trust"}
          onPress={() => pick("trust")}
          disabled={connecting}
        />
      </View>

      {deepLinkFailed && (pendingKind === "metamask" || pendingKind === "trust") && (
        <View className="flex-row mt-3">
          <PressableScale
            onPress={() => {
              const url =
                kind === "trust"
                  ? "https://trustwallet.com/download"
                  : "https://metamask.io/download/";
              Linking.openURL(url).catch(() => {});
            }}
            haptic
            className="flex-1"
          >
            <View
              style={{
                height: 44,
                borderRadius: 14,
                backgroundColor: palette.surface3,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>
                Get the app
              </Text>
            </View>
          </PressableScale>
          <View style={{ width: 10 }} />
          <PressableScale onPress={() => setForceQr(true)} haptic className="flex-1">
            <View
              style={{
                height: 44,
                borderRadius: 14,
                backgroundColor: palette.surface3,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>
                Show QR
              </Text>
            </View>
          </PressableScale>
        </View>
      )}

      {/* 4. WalletConnect - last */}
      <View className="items-center my-4">
        <Text style={{ fontSize: typeTokens.micro.fontSize, color: palette.ink3 }}>
          or
        </Text>
      </View>

      <WalletOption
        label="More wallets"
        detail="WalletConnect. Scan with any wallet"
        icon={<Cube size={20} color={palette.ink2} weight="duotone" />}
        loading={connecting && pendingKind === "walletconnect"}
        onPress={() => {
          setForceQr(true);
          pick("walletconnect");
        }}
        disabled={connecting}
        standalone
      />

      {showQr && qrUri ? (
        <View className="items-center mt-5">
          <View
            style={{
              padding: 14,
              borderRadius: 20,
              backgroundColor: "#FFFFFF",
            }}
          >
            <QRCode value={qrUri} size={176} backgroundColor="#FFFFFF" color="#000000" />
          </View>
          <Text
            style={{
              marginTop: 10,
              fontSize: typeTokens.caption.fontSize,
              color: palette.ink2,
            }}
          >
            Scan with any wallet
          </Text>
        </View>
      ) : null}


      <Text
        style={{
          marginTop: 20,
          textAlign: "center",
          fontSize: typeTokens.micro.fontSize,
          lineHeight: 16,
          color: palette.ink3,
        }}
      >
        No seed phrase, and we never hold your money.{"\n"}
        Sign in with any method you like. Your keys stay yours.
      </Text>
    </Sheet>
  );
}

function WalletOption({
  label,
  detail,
  brand,
  letter,
  icon,
  loading,
  onPress,
  disabled,
  hairline = false,
  standalone = false,
}: {
  label: string;
  detail?: string;
  brand?: string;
  letter?: string;
  icon?: React.ReactNode;
  loading?: boolean;
  onPress: () => void;
  disabled?: boolean;
  hairline?: boolean;
  standalone?: boolean;
}) {
  const palette = usePalette();

  return (
    <PressableScale onPress={onPress} haptic disabled={disabled} scaleTo={0.99}>
      <View
        style={{
          minHeight: 64,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
          backgroundColor: standalone ? palette.surface2 : "transparent",
          borderRadius: standalone ? 16 : 0,
          borderBottomWidth: hairline ? 0.5 : 0,
          borderBottomColor: palette.hairline,
          opacity: disabled && !loading ? 0.5 : 1,
        }}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            backgroundColor: brand ? brand : palette.surface3,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {icon ? (
            icon
          ) : (
            <Text
              style={{
                fontSize: 17,
                fontWeight: "700",
                color: brand ? "#FFFFFF" : palette.ink,
              }}
            >
              {letter}
            </Text>
          )}
        </View>
        <View className="flex-1 ml-3">
          <Text
            style={{
              fontSize: typeTokens.body.fontSize,
              fontWeight: "500",
              color: palette.ink,
            }}
          >
            {label}
          </Text>
          {detail ? (
            <Text
              style={{
                marginTop: 1,
                fontSize: typeTokens.caption.fontSize,
                color: palette.ink2,
              }}
            >
              {detail}
            </Text>
          ) : null}
        </View>
        {loading ? <ActivityIndicator color={palette.ink2} /> : null}
      </View>
    </PressableScale>
  );
}
