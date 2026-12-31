import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import QRCode from "react-native-qrcode-svg";
import {
  AppleLogo,
  CaretDown,
  DeviceMobile,
  EnvelopeSimple,
  GoogleLogo,
  PaperPlaneTilt,
  Wallet,
} from "phosphor-react-native";
import { Sheet } from "./ui/Sheet";
import { PressableScale } from "./ui/PressableScale";
import { GradientButton } from "./GradientButton";
import { useWallet, type WalletKind } from "../lib/wallet";
import {
  probeAuth,
  requestOtp,
  startSocialSignIn,
  verifyOtp,
  type AuthProviders,
} from "../lib/auth";
import { normalizePhone } from "../lib/phone";
import { type as typeTokens } from "../lib/design-tokens";
import { usePalette } from "../lib/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/// Simple sign-in list: pick one way in. MetaMask first, More for other wallets,
/// then social and phone/email. No separate sign-up step.

const EXTRA_WALLETS: { kind: WalletKind; label: string; detail: string; letter: string; brand?: string }[] = [
  { kind: "passkey", label: "Passkey", detail: "Face ID or fingerprint on this device", letter: "P" },
  { kind: "trust", label: "Trust Wallet", detail: "Opens the app for approval", letter: "T", brand: "#3375BB" },
  { kind: "walletconnect", label: "Other wallets", detail: "Scan with any wallet", letter: "W", brand: "#3B99FC" },
];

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
  const insets = useSafeAreaInsets();
  const [pendingKind, setPendingKind] = useState<WalletKind | null>(null);
  const [forceQr, setForceQr] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [otpChannel, setOtpChannel] = useState<"phone" | "email" | null>(null);
  const [destination, setDestination] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const connecting = status === "connecting";

  useEffect(() => {
    if (!sheetVisible) return;
    probeAuth().then(setProviders);
  }, [sheetVisible]);

  function handleClose() {
    close();
    setOtpChannel(null);
    setDestination("");
    setChallengeId(null);
    setCode("");
    setNotice(null);
    setForceQr(false);
    setShowMore(false);
  }

  async function pick(k: WalletKind) {
    if (connecting) return;
    clearError();
    setNotice(null);
    setPendingKind(k);
    await connect(k);
    setPendingKind(null);
  }

  async function sendCode() {
    if (!otpChannel) return;
    const raw = destination.trim();
    if (!raw) {
      setNotice(otpChannel === "phone" ? "Enter your phone number." : "Enter your email address.");
      return;
    }
    let dest: string;
    if (otpChannel === "phone") {
      const normalized = normalizePhone(raw);
      if (!normalized) {
        setNotice("Enter a valid phone number, e.g. 0803 123 4567 or +234 803 123 4567.");
        return;
      }
      dest = normalized;
    } else {
      dest = raw.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dest)) {
        setNotice("Enter a valid email address.");
        return;
      }
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await requestOtp(otpChannel, dest);
      setDestination(dest);
      setChallengeId(res.challengeId);
      setNotice(`Code sent to ${res.destination ?? dest}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not send code.");
    } finally {
      setBusy(false);
    }
  }

  async function checkCode() {
    if (!challengeId) return;
    setBusy(true);
    setNotice(null);
    try {
      await verifyOtp(challengeId, code.trim());
      setNotice("Signed in. You can close this sheet.");
      setChallengeId(null);
      setCode("");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Code didn’t work.");
    } finally {
      setBusy(false);
    }
  }

  async function social(provider: "google" | "apple") {
    setBusy(true);
    setNotice(null);
    try {
      await startSocialSignIn(provider);
      setNotice(`Continue in your browser to finish signing in with ${provider === "google" ? "Google" : "Apple"}.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : `${provider} sign-in isn’t available yet.`);
    } finally {
      setBusy(false);
    }
  }

  const showQr =
    Boolean(qrUri) &&
    (kind === "walletconnect" || pendingKind === "walletconnect" || forceQr);

  return (
    <Sheet visible={sheetVisible} onClose={handleClose} dismissable={!connecting}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) }}
      >
        <View className="items-center pb-5">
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
              marginTop: 10,
              fontSize: typeTokens.headline.fontSize,
              lineHeight: typeTokens.headline.lineHeight,
              fontWeight: "600",
              color: palette.ink,
            }}
          >
            Sign in to BuyChat
          </Text>
          <Text style={{ marginTop: 3, fontSize: 13, color: palette.ink2 }}>
            No password. Your money stays yours.
          </Text>
        </View>

        <Text style={{ fontSize: 11, fontWeight: "600", color: palette.ink2, marginBottom: 8 }}>
          With a wallet
        </Text>

        {/* MetaMask first */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            borderWidth: 1,
            borderColor: palette.accent,
            borderRadius: 16,
            backgroundColor: palette.surface2,
            paddingHorizontal: 14,
            minHeight: 56,
          }}
        >
          <PressableScale
            onPress={() => pick("metamask")}
            haptic
            disabled={connecting}
            style={{ flex: 1, flexDirection: "row", alignItems: "center" }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: "#F6851B",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>M</Text>
            </View>
            <View className="flex-1 ml-3">
              <Text style={{ fontSize: 15, fontWeight: "600", color: palette.ink }}>MetaMask</Text>
              <Text style={{ fontSize: 12, color: palette.ink2 }}>Opens the app for approval</Text>
            </View>
            {connecting && pendingKind === "metamask" ? (
              <ActivityIndicator color={palette.ink2} />
            ) : null}
          </PressableScale>
          <PressableScale
            onPress={() => setShowMore((v) => !v)}
            haptic
            style={{ paddingVertical: 8, paddingLeft: 10 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink2 }}>More</Text>
              <CaretDown size={13} color={palette.ink2} weight="bold" />
            </View>
          </PressableScale>
        </View>

        {showMore ? (
          <View style={{ marginTop: 8, borderRadius: 16, backgroundColor: palette.surface, overflow: "hidden" }}>
            {EXTRA_WALLETS.map((w, i) => (
              <WalletOption
                key={w.kind}
                label={w.label}
                detail={w.detail}
                brand={w.brand}
                letter={w.letter}
                loading={connecting && pendingKind === w.kind}
                onPress={() => pick(w.kind)}
                disabled={connecting}
                hairline={i < EXTRA_WALLETS.length - 1}
              />
            ))}
          </View>
        ) : null}

        {deepLinkFailed && (pendingKind === "metamask" || pendingKind === "trust" || kind === "trust" || kind === "metamask") ? (
          <View className="flex-row mt-3">
            <PressableScale
              onPress={() =>
                Linking.openURL(
                  kind === "trust" ? "https://trustwallet.com/download" : "https://metamask.io/download/",
                ).catch(() => {})
              }
              haptic
              className="flex-1"
            >
              <View style={{ height: 44, borderRadius: 14, backgroundColor: palette.surface3, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>Get the app</Text>
              </View>
            </PressableScale>
            <View style={{ width: 10 }} />
            <PressableScale onPress={() => setForceQr(true)} haptic className="flex-1">
              <View style={{ height: 44, borderRadius: 14, backgroundColor: palette.surface3, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>Show QR</Text>
              </View>
            </PressableScale>
          </View>
        ) : null}

        {showQr ? (
          <View className="items-center mt-4">
            <View style={{ padding: 14, borderRadius: 20, backgroundColor: "#FFFFFF" }}>
              <QRCode value={qrUri ?? ""} size={160} backgroundColor="#FFFFFF" color="#000000" />
            </View>
            <Text style={{ marginTop: 8, fontSize: 12, color: palette.ink2 }}>Scan with any wallet</Text>
          </View>
        ) : null}

        <View style={{ marginVertical: 16, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: palette.hairline }} />
          <Text style={{ fontSize: 11, color: palette.ink3 }}>or sign in another way</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: palette.hairline }} />
        </View>

        <View style={{ gap: 8 }}>
          <WalletOption
            label="Google"
            detail={providers && !providers.google ? "Not set up yet" : "Continue with Google"}
            icon={<GoogleLogo size={20} color={palette.ink} />}
            loading={busy}
            onPress={() => social("google")}
            standalone
          />
          <WalletOption
            label="Apple"
            detail={providers && !providers.apple ? "Not set up yet" : "Continue with Apple"}
            icon={<AppleLogo size={20} color={palette.ink} weight="fill" />}
            loading={busy}
            onPress={() => social("apple")}
            standalone
          />
          <WalletOption
            label="Phone"
            detail="Get a one-time code"
            icon={<DeviceMobile size={20} color={palette.ink2} />}
            onPress={() => {
              setOtpChannel("phone");
              setChallengeId(null);
              setNotice(null);
            }}
            standalone
          />
          <WalletOption
            label="Email"
            detail="Get a one-time code"
            icon={<EnvelopeSimple size={20} color={palette.ink2} />}
            onPress={() => {
              setOtpChannel("email");
              setChallengeId(null);
              setNotice(null);
            }}
            standalone
          />
          {providers?.telegram ? (
            <WalletOption
              label="Telegram"
              detail="Continue with Telegram"
              icon={<PaperPlaneTilt size={20} color={palette.ink2} />}
              onPress={() => setNotice("Open Telegram sign-in on the web app.")}
              standalone
            />
          ) : null}
        </View>

        {otpChannel ? (
          <View style={{ marginTop: 12, borderRadius: 16, backgroundColor: palette.surface2, padding: 14 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>
              {challengeId ? "Enter your 6-digit code" : otpChannel === "phone" ? "Your phone number" : "Your email address"}
            </Text>
            <TextInput
              value={challengeId ? code : destination}
              onChangeText={challengeId ? setCode : setDestination}
              placeholder={challengeId ? "000000" : otpChannel === "phone" ? "+234…" : "you@example.com"}
              placeholderTextColor={palette.ink3}
              keyboardType={challengeId ? "number-pad" : otpChannel === "phone" ? "phone-pad" : "email-address"}
              autoCapitalize="none"
              style={{
                marginTop: 8,
                height: 48,
                borderRadius: 12,
                backgroundColor: palette.surface,
                paddingHorizontal: 12,
                fontSize: 16,
                color: palette.ink,
              }}
            />
            <View style={{ marginTop: 10, flexDirection: "row", gap: 8 }}>
              <GradientButton
                label={busy ? "Working…" : challengeId ? "Verify" : "Send code"}
                onPress={challengeId ? checkCode : sendCode}
                height={44}
                disabled={busy}
              />
              <PressableScale
                onPress={() => {
                  setOtpChannel(null);
                  setChallengeId(null);
                }}
                haptic
                style={{ justifyContent: "center", paddingHorizontal: 12 }}
              >
                <Text style={{ fontSize: 13, color: palette.ink2 }}>Back</Text>
              </PressableScale>
            </View>
          </View>
        ) : null}

        {notice ? (
          <Text style={{ marginTop: 12, textAlign: "center", fontSize: 12, color: palette.ink2 }}>
            {notice}
          </Text>
        ) : null}
        {error ? (
          <Text style={{ marginTop: 8, textAlign: "center", fontSize: 12, color: palette.danger }}>
            {error}
          </Text>
        ) : null}

        <PressableScale onPress={handleClose} haptic style={{ marginTop: 18, alignItems: "center", paddingVertical: 8 }}>
          <Text style={{ fontSize: 13, color: palette.ink2 }}>Keep browsing</Text>
        </PressableScale>
      </ScrollView>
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
          minHeight: standalone ? 56 : 64,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 14,
          backgroundColor: standalone ? palette.surface : "transparent",
          borderRadius: standalone ? 14 : 0,
          borderWidth: standalone ? 1 : 0,
          borderColor: palette.hairline,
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
            <Text style={{ fontSize: 16, fontWeight: "700", color: brand ? "#FFFFFF" : palette.ink }}>
              {letter}
            </Text>
          )}
        </View>
        <View className="flex-1 ml-3">
          <Text style={{ fontSize: 15, fontWeight: "500", color: palette.ink }}>{label}</Text>
          {detail ? (
            <Text style={{ marginTop: 1, fontSize: 12, color: palette.ink2 }}>{detail}</Text>
          ) : null}
        </View>
        {loading ? <ActivityIndicator color={palette.ink2} /> : null}
      </View>
    </PressableScale>
  );
}
