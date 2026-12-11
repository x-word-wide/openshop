import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { CaretLeft, Warning } from "phosphor-react-native";
import type { Address } from "viem";
import { useWallet } from "../../lib/wallet";
import { useLayout } from "../../lib/layout";
import { createAgreement, resolveHandle } from "../../lib/escrow";
import { nairaToKobo, shortAddress } from "../../contracts";
import { PressableScale } from "../../components/ui/PressableScale";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";

/// New deal — the shortest path from "I'm buying from someone" to an on-chain
/// agreement. Three fields: who, how much, how long. The seller is identified
/// by @handle when the Resolver knows it, otherwise by address.

const DEFAULT_FEE_BPS = 100n; // 1% — the same default the web parser uses.

export default function NewDealScreen() {
  const { isConnected, address, client, open } = useWallet();
  const palette = usePalette();
  const layout = useLayout();

  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountKobo = nairaToKobo(amount);
  const windowDays = Number(days);
  const canSubmit =
    isConnected &&
    who.trim().length > 0 &&
    amountKobo > 0n &&
    Number.isFinite(windowDays) &&
    windowDays > 0 &&
    !busy;

  async function handleCreate() {
    if (!client() || !address) return;
    setBusy(true);
    setError(null);
    try {
      const seller = await resolveSeller(who);
      if (!seller) {
        setError(
          who.trim().startsWith("0x")
            ? "That doesn't look like an address."
            : `No one is using ${who.trim().startsWith("@") ? who.trim() : `@${who.trim()}`}.`,
        );
        return;
      }
      if (seller.toLowerCase() === address.toLowerCase()) {
        setError("You can't deal with yourself. Pick the other party.");
        return;
      }

      const id = await createAgreement(client()!, address, {
        seller,
        amountKobo,
        feeBps: DEFAULT_FEE_BPS,
        windowDays,
      });

      if (!id) {
        setError("Created, but the agreement id wasn't returned. Check Activity.");
        return;
      }

      router.replace({
        pathname: "/deal/[id]",
        params: { id, title: what.trim() || "Escrow agreement" },
      });
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "Could not create the agreement.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView
      className="flex-1"
      style={{ backgroundColor: palette.canvas }}
      edges={["top"]}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: layout.gutter,
          paddingTop: 8,
          paddingBottom: 8,
        }}
      >
        <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
          <CaretLeft size={24} color={palette.ink} />
        </PressableScale>
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: layout.gutter,
            paddingBottom: 40,
            width: "100%",
            maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
            alignSelf: "center",
          }}
        >
          <Text
            style={{
              marginTop: 4,
              fontSize: typeTokens.title.fontSize,
              lineHeight: typeTokens.title.lineHeight,
              fontWeight: "700",
              letterSpacing: -0.6,
              color: palette.ink,
            }}
          >
            New deal
          </Text>
          <Text style={{ marginTop: 6, fontSize: 14, color: palette.ink2 }}>
            You are the buyer. The money sits in escrow until you release it.
          </Text>

          <Field label="Who are you dealing with" hint="A @handle, or a 0x address">
            <TextInput
              value={who}
              onChangeText={setWho}
              placeholder="@kemi or 0x…"
              placeholderTextColor={palette.ink3}
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                backgroundColor: palette.surface2,
                borderRadius: 14,
                paddingHorizontal: 14,
                height: 52,
                fontSize: 16,
                color: palette.ink,
              }}
            />
          </Field>

          <Field label="What's the deal" hint="Optional — appears on the deal">
            <TextInput
              value={what}
              onChangeText={setWhat}
              placeholder="iPhone 13, 128GB"
              placeholderTextColor={palette.ink3}
              style={{
                backgroundColor: palette.surface2,
                borderRadius: 14,
                paddingHorizontal: 14,
                height: 52,
                fontSize: 16,
                color: palette.ink,
              }}
            />
          </Field>

          <Field label="Amount" hint="Held in escrow, released by you">
            <View
              className="flex-row items-center"
              style={{
                backgroundColor: palette.surface2,
                borderRadius: 14,
                paddingHorizontal: 14,
                height: 52,
              }}
            >
              <Text style={{ fontSize: 16, color: palette.ink3, marginRight: 6 }}>₦</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="45000"
                placeholderTextColor={palette.ink3}
                keyboardType="number-pad"
                style={{ flex: 1, fontSize: 16, color: palette.ink }}
              />
            </View>
          </Field>

          <Field label="Days to deliver" hint="After this, the deal can auto-release">
            <TextInput
              value={days}
              onChangeText={setDays}
              placeholder="7"
              placeholderTextColor={palette.ink3}
              keyboardType="number-pad"
              style={{
                backgroundColor: palette.surface2,
                borderRadius: 14,
                paddingHorizontal: 14,
                height: 52,
                fontSize: 16,
                color: palette.ink,
              }}
            />
          </Field>

          {error ? (
            <View className="flex-row items-start mt-4">
              <Warning size={16} color={palette.danger} />
              <Text style={{ marginLeft: 8, flex: 1, fontSize: 13, color: palette.danger }}>
                {error}
              </Text>
            </View>
          ) : null}

          {!isConnected ? (
            <PressableScale onPress={open} haptic style={{ marginTop: 24 }}>
              <View
                style={{
                  height: 52,
                  borderRadius: 16,
                  backgroundColor: palette.accent,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: palette.accentInk }}>
                  Sign in to create a deal
                </Text>
              </View>
            </PressableScale>
          ) : (
            <PressableScale
              onPress={handleCreate}
              haptic
              disabled={!canSubmit}
              style={{ marginTop: 24, opacity: canSubmit ? 1 : 0.45 }}
            >
              <View
                style={{
                  height: 52,
                  borderRadius: 16,
                  backgroundColor: palette.accent,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {busy ? (
                  <ActivityIndicator color={palette.accentInk} />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "600", color: palette.accentInk }}>
                    {amountKobo > 0n
                      ? `Hold ${formatAmount(amount)} in escrow`
                      : "Create agreement"}
                  </Text>
                )}
              </View>
            </PressableScale>
          )}

          <Text
            style={{
              marginTop: 14,
              fontSize: 12,
              lineHeight: 18,
              color: palette.ink3,
              textAlign: "center",
            }}
          >
            {isConnected && address
              ? `You sign as ${shortAddress(address)}. Nothing moves until you fund it.`
              : "Your wallet signs. Nobody else can move the money."}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function formatAmount(input: string): string {
  const n = Number(input);
  if (!Number.isFinite(n) || n <= 0) return "";
  return `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

/// `@kemi` resolves through the Resolver; a raw address is used as-is.
async function resolveSeller(input: string): Promise<Address | null> {
  const value = input.trim();
  if (value.startsWith("0x")) {
    return /^0x[a-fA-F0-9]{40}$/.test(value) ? (value as Address) : null;
  }
  return resolveHandle(value);
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const palette = usePalette();

  return (
    <View style={{ marginTop: 22 }}>
      <Text style={{ fontSize: 13, fontWeight: "500", color: palette.ink }}>{label}</Text>
      {hint ? (
        <Text style={{ marginTop: 2, marginBottom: 8, fontSize: 12, color: palette.ink3 }}>
          {hint}
        </Text>
      ) : (
        <View style={{ height: 8 }} />
      )}
      {children}
    </View>
  );
}
