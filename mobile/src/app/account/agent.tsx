import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  Share,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowSquareOut,
  CheckCircle,
  Link as LinkIcon,
  Robot,
  ShareNetwork,
  X,
} from "phosphor-react-native";
import { decodeEventLog, type Hex } from "viem";
import { useWallet, requireBiometric } from "../../lib/wallet";
import {
  decodeSignPayload,
  partyRole,
  payloadFromLink,
  toCreateAgreementArgs,
  verifyPayload,
  type SignPayload,
  type VerifyResult,
} from "../../agreement-link";
import { CONTRACTS, WEB_URL, escrowAbi, formatKobo, shortAddress } from "../../contracts";
import { publicClient } from "../../lib/chain";
import { useApprovalWindow } from "../../lib/approval-window";
import { PressableScale } from "../../components/ui/PressableScale";
import { GradientButton } from "../../components/GradientButton";
import { StatusDot } from "../../components/ui/StatusDot";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { useLayout } from "../../lib/layout";

export default function AgentScreen() {
  const palette = usePalette();
  const { isConnected, address, client, open } = useWallet();
  const layout = useLayout();

  const params = useLocalSearchParams<{ payload?: string; missing?: string }>();
  const incomingPayload =
    typeof params.payload === "string"
      ? params.payload
      : Array.isArray(params.payload)
        ? params.payload[0]
        : null;
  const missingPayload = Boolean(params.missing);
  const handledLink = useRef<string | null>(null);
  const [input, setInput] = useState("");
  const [payload, setPayload] = useState<SignPayload | null>(null);
  const [check, setCheck] = useState<VerifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const window = useApprovalWindow(payload?.expiresAt ?? null);

  function inspect(raw: string) {
    setError(null);
    setTx(null);
    setPayload(null);
    setCheck(null);
    const input = raw.trim();
    if (!input) {
      setError("Paste a sign link from your AI first.");
      return;
    }
    const encoded = payloadFromLink(input);
    if (!encoded) {
      // A link that looks like a sign page but carries no payload means the approval
      // window closed or the link was cut off — treat it like an expired session, not
      // a wrong input.
      if (/\/deal\/new|openshop:\/\/sign/i.test(input)) {
        setError(
          "This approval link has no payload — the 5-minute window likely closed or the link was cut off. Please sign in and ask your AI to prepare a fresh sign link. Nothing was signed.",
        );
      } else {
        setError("That is not an OpenShop sign link. Paste the link from your AI, or ask it to prepare the agreement again.");
      }
      return;
    }
    try {
      const decoded = decodeSignPayload(encoded);
      const result = verifyPayload(decoded, { escrow: CONTRACTS.escrow });
      setPayload(decoded);
      setCheck(result);
      if (!result.ok) setError(result.reason ?? "This link could not be verified.");
    } catch {
      setError(
        "This sign link is incomplete or unreadable — ask your AI to prepare the agreement again. Nothing was signed.",
      );
    }
  }

  // Deep link / notification handoff: prefill and verify automatically.
  useEffect(() => {
    if (incomingPayload) {
      if (handledLink.current === incomingPayload) return;
      handledLink.current = incomingPayload;
      setInput(incomingPayload);
      inspect(incomingPayload);
    } else if (missingPayload && handledLink.current !== "missing") {
      handledLink.current = "missing";
      setInput("");
      setError(
        "This approval link has no payload — the 5-minute window likely closed or the link was cut off. Please sign in and ask your AI to prepare a fresh sign link. Nothing was signed.",
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingPayload, missingPayload]);

  async function sign() {
    if (!client() || !address) {
      setError("Sign in first.");
      return;
    }
    if (!payload || !check?.ok) return;
    if (!partyRole(payload, address)) {
      setError("This link is for a different wallet.");
      return;
    }
    if (window.expired) {
      setError("Approval expired — ask your AI to prepare the agreement again.");
      return;
    }
    // Face ID / fingerprint gate, immediately before the wallet signs.
    const amount = payload.draft.amountKobo ? formatKobo(payload.draft.amountKobo) : "this escrow";
    if (!(await requireBiometric(`Approve & sign ${amount} escrow`))) {
      setError("Approval cancelled — Face ID / fingerprint required to sign.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const hash = await client()!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account: address,
        args: toCreateAgreementArgs(payload.request),
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (decoded.eventName === "Created") {
            created = (decoded.args as any).agreementId as Hex;
            break;
          }
        } catch {}
      }
      if (!created) {
        setTx(hash);
        return;
      }
      // Close the loop: a created agreement is only useful if you can see it.
      router.replace({
        pathname: "/deal/[id]",
        params: {
          id: created,
          title: payload.draft.terms || "Escrow agreement",
        },
      });
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "createAgreement failed");
    } finally {
      setBusy(false);
    }
  }

  function reject() {
    setPayload(null);
    setCheck(null);
    setInput("");
    setTx(null);
    setError("Rejected — the agent cannot confirm this deal. Ask it to prepare again.");
  }

  const draft = payload?.draft;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: layout.gutter, paddingTop: 8, paddingBottom: 16 }}>
        <View style={{ width: 24 }} />
        <Text style={{ fontSize: 15, fontWeight: "600", color: palette.ink }}>
          Your assistant
        </Text>
        <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
          <X size={22} color={palette.ink2} />
        </PressableScale>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingBottom: 40,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <View className="items-center pt-2 pb-7">
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 18,
              backgroundColor: palette.surface2,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Robot size={28} color={palette.accent} weight="duotone" />
          </View>
          <Text
            style={{
              marginTop: 14,
              fontSize: typeTokens.headline.fontSize,
              fontWeight: "600",
              letterSpacing: -0.2,
              color: palette.ink,
              textAlign: "center",
            }}
          >
            Built-in OpenCode agent
          </Text>
          <Text
            style={{
              marginTop: 8,
              fontSize: 14,
              lineHeight: 20,
              color: palette.ink2,
              textAlign: "center",
            }}
          >
            OpenCode is embedded in the host (services/opencode/run.mjs, Node ≥ 24) —
            no model to download. The agent drafts the deal, you confirm it, then
            sign with this wallet. It never holds keys or moves money.
          </Text>
        </View>

        {/* Host command */}
        <View
          style={{
            borderRadius: 20,
            backgroundColor: palette.surface,
            padding: 16,
            marginBottom: 24,
          }}
        >
          <Text style={{ fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
            HOST COMMAND
          </Text>
          <Text
            selectable
            style={{ marginTop: 6, fontSize: 13, color: palette.ink, fontFamily: "Menlo" }}
          >
            OPENCODE_MODEL_ID=&lt;model&gt; OPENCODE_PROVIDER_ID=&lt;provider&gt; node services/opencode/run.mjs &quot;Draft a deal…&quot;
          </Text>
          <View className="flex-row mt-4">
            <PressableScale
              onPress={() =>
                Share.share({
                  message:
                    `Built-in OpenCode agent for OpenShop.\nWeb: ${WEB_URL}\n\n` +
                    "Ask your assistant to draft an agreement, approve the preview, then open the sign link it returns.",
                }).catch(() => {})
              }
              haptic
              style={{ flex: 1, marginRight: 8 }}
            >
              <View
                style={{
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: palette.surface2,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ShareNetwork size={15} color={palette.ink} />
                <Text style={{ marginLeft: 6, fontSize: 13, fontWeight: "500", color: palette.ink }}>
                  Share
                </Text>
              </View>
            </PressableScale>
            <PressableScale
              onPress={() => Linking.openURL(WEB_URL).catch(() => {})}
              haptic
              style={{ flex: 1, marginLeft: 8 }}
            >
              <View
                style={{
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: palette.surface2,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ArrowSquareOut size={15} color={palette.ink} />
                <Text style={{ marginLeft: 6, fontSize: 13, fontWeight: "500", color: palette.ink }}>
                  Web app
                </Text>
              </View>
            </PressableScale>
          </View>
        </View>

        {/* Sign link */}
        <View className="flex-row items-center mb-2">
          <LinkIcon size={14} color={palette.ink3} />
          <Text style={{ marginLeft: 6, fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
            SIGN LINK FROM YOUR AI
          </Text>
        </View>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={`${WEB_URL}/deal/new#…`}
          placeholderTextColor={palette.ink3}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          style={{
            minHeight: 88,
            borderRadius: 16,
            backgroundColor: palette.surface,
            padding: 14,
            fontSize: 13,
            color: palette.ink,
            textAlignVertical: "top",
          }}
        />
        <PressableScale
          onPress={() => inspect(input)}
          haptic
          disabled={busy}
          style={{ marginTop: 12 }}
        >
          <View
            style={{
              height: 48,
              borderRadius: 16,
              backgroundColor: palette.surface2,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>
              Verify link
            </Text>
          </View>
        </PressableScale>

        {error ? (
          <View style={{ marginTop: 14 }}>
            <Text style={{ fontSize: 13, lineHeight: 19, color: palette.danger }}>{error}</Text>
            {!isConnected ? (
              <PressableScale onPress={open} haptic style={{ marginTop: 10 }}>
                <View
                  style={{
                    alignSelf: "flex-start",
                    height: 40,
                    paddingHorizontal: 16,
                    borderRadius: 14,
                    backgroundColor: palette.surface2,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>
                    Sign in to continue
                  </Text>
                </View>
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        {/* Preview */}
        {payload && check?.ok && draft ? (
          <View
            style={{
              marginTop: 22,
              borderRadius: 20,
              backgroundColor: palette.surface,
              padding: 16,
            }}
          >
            <View className="flex-row items-center mb-4">
              <CheckCircle size={16} color={palette.healthy} weight="fill" />
              <Text style={{ marginLeft: 6, fontSize: 13, fontWeight: "600", color: palette.healthy }}>
                Link verified
              </Text>
            </View>

            <PreviewRow label="Kind" value={draft.kind} />
            <PreviewRow label="Buyer" value={`@${draft.buyerHandle}`} />
            <PreviewRow label="Seller" value={`@${draft.sellerHandle}`} />
            <PreviewRow label="Amount" value={formatKobo(draft.amountKobo)} />
            <PreviewRow
              label="Milestones"
              value={`${draft.milestones.length} · ${draft.disputeWindowDays}d dispute window`}
            />

            <View style={{ marginTop: 14 }}>
              <StatusDot
                color={isConnected ? palette.healthy : palette.action}
                label={isConnected ? `Signing as ${shortAddress(address!)}` : "Sign in to sign"}
                subtle={!isConnected}
              />
            </View>
            {window.hasExpiry ? (
              <View style={{ marginTop: 8 }}>
                <StatusDot
                  color={window.expired ? palette.danger : palette.action}
                  label={
                    window.expired
                      ? "Approval expired — ask your AI to prepare it again"
                      : `Approval expires in ${window.label}`
                  }
                  subtle={!window.expired}
                />
              </View>
            ) : null}

            <Text style={{ marginTop: 14, fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
              {window.expired
                ? "APPROVAL WINDOW CLOSED — NOTHING WAS SIGNED"
                : "APPROVAL REQUIRED — THE AGENT CANNOT SIGN FOR YOU"}
            </Text>
            <GradientButton
              label={
                window.expired
                  ? "Approval expired"
                  : busy
                  ? "Signing…"
                  : isConnected
                  ? `Approve & sign ${formatKobo(draft.amountKobo)}`
                  : "Sign in to sign"
              }
              onPress={isConnected ? sign : open}
              disabled={busy || window.expired}
              busy={busy}
              height={56}
              style={{ marginTop: 10 }}
            />
            <PressableScale
              onPress={reject}
              haptic
              disabled={busy}
              style={{ marginTop: 10 }}
            >
              <View
                style={{
                  height: 48,
                  borderRadius: 16,
                  backgroundColor: palette.surface2,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>
                  Reject
                </Text>
              </View>
            </PressableScale>
          </View>
        ) : null}

        {tx ? (
          <View
            style={{
              marginTop: 16,
              borderRadius: 16,
              backgroundColor: palette.surface,
              padding: 14,
            }}
          >
            <Text style={{ fontSize: 11, color: palette.ink3 }}>TRANSACTION SENT</Text>
            <Text style={{ marginTop: 4, fontSize: 12, color: palette.healthy }}>
              {tx}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  const palette = usePalette();

  return (
    <View className="flex-row items-center justify-between mb-2">
      <Text style={{ fontSize: 13, color: palette.ink2 }}>{label}</Text>
      <Text
        style={{
          fontSize: 13,
          color: palette.ink,
          fontVariant: ["tabular-nums"],
          maxWidth: "65%",
          textAlign: "right",
        }}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}
