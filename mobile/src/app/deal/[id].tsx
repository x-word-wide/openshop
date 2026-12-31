import { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import {
  CaretLeft,
  CheckCircle,
  CircleIcon,
  ShieldCheck,
  Warning,
} from "phosphor-react-native";
import type { Hex } from "viem";
import { useWallet } from "../../lib/wallet";
import { useLayout } from "../../lib/layout";
import {
  loadAgreement,
  approveMilestone,
  raiseDispute,
  type AgreementState,
} from "../../lib/escrow";
import { formatKobo, shortDealId, shortAddress } from "../../contracts";
import { ProductHero } from "../../components/ProductHero";
import { SlideToConfirm } from "../../components/SlideToConfirm";
import { Money } from "../../components/ui/Money";
import { PressableScale } from "../../components/ui/PressableScale";
import { GradientButton } from "../../components/GradientButton";
import { StatusDot } from "../../components/ui/StatusDot";
import { Skeleton } from "../../components/ui/Skeleton";
import { tintFor, type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";

/// Deal detail - the object view.
/// Product first, money second, mechanics last. Irreversible moves slide.

export default function DealDetailScreen() {
  const { id, title: titleParam } = useLocalSearchParams<{ id: string; title?: string }>();
  const { isConnected, address, client, open } = useWallet();
  const insets = useSafeAreaInsets();
  const layout = useLayout();

  const [agreement, setAgreement] = useState<AgreementState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    const state = await loadAgreement(id as Hex);
    setAgreement(state);
    setLoading(false);
  }, [id]);

  useEffect(() => {
    const t = setTimeout(() => reload(), 0);
    return () => clearTimeout(t);
  }, [reload]);

  async function handleRelease() {
    if (!client() || !address || !id) return;
    setBusy(true);
    setError(null);
    try {
      await approveMilestone(client()!, address, id as Hex);
      await reload();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "Release failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDispute() {
    if (!client() || !address || !id) return;
    setBusy(true);
    setError(null);
    try {
      await raiseDispute(client()!, address, id as Hex);
      await reload();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "Dispute failed");
    } finally {
      setBusy(false);
    }
  }

  const status = agreement?.status ?? "NONE";
  const funded = agreement?.fundedAmount ?? 0n;
  const released = agreement?.releasedAmount ?? 0n;
  const fee = agreement?.fee ?? 0n;
  const held = funded > released ? funded - released : 0n;
  const title = titleParam ?? "Escrow agreement";

  const palette = usePalette();
  const tint = tintFor(
    status === "FUNDED"
      ? "awaiting-approval"
      : status === "DISPUTED"
      ? "disputed"
      : status === "SETTLED"
      ? "settled"
      : "healthy",
    palette,
  );

  const showRelease = isConnected && status === "FUNDED";
  const footerHeight = showRelease ? 150 : isConnected ? 100 : 90;

  return (
    <SafeAreaView
      className="flex-1"
      style={{ backgroundColor: tint }}
      edges={["top"]}
    >
      {/* Nav */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: layout.gutter,
          paddingTop: 8,
          paddingBottom: 16,
        }}
      >
        <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
          <CaretLeft size={24} color={palette.ink} />
        </PressableScale>
        <Text
          style={{
            fontSize: 15,
            fontWeight: "600",
            letterSpacing: -0.1,
            color: palette.ink,
          }}
        >
          Deal
        </Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: footerHeight + 40,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <View style={{ paddingHorizontal: layout.gutter }}>
          {loading ? (
            <View>
              <Skeleton height={layout.heroHeight} radius={20} />
              <Skeleton width="60%" height={20} style={{ marginTop: 20 }} />
              <Skeleton width="40%" height={12} style={{ marginTop: 10 }} />
              <Skeleton width="70%" height={40} style={{ marginTop: 24 }} />
              <Skeleton height={8} style={{ marginTop: 28 }} />
            </View>
          ) : !agreement ? (
            <View>
              <ProductHero title={title} height={layout.heroHeight} />
              <Text
                style={{
                  marginTop: 20,
                  fontSize: typeTokens.headline.fontSize,
                  fontWeight: "600",
                  color: palette.ink,
                }}
              >
                Agreement not found
              </Text>
              <Text style={{ marginTop: 6, fontSize: 14, color: palette.ink2 }}>
                No escrow exists at {shortDealId(id ?? "")} on Base Sepolia. Check the link, or
                head back to see your deals.
              </Text>
              <GradientButton
                label="Back to home"
                onPress={() => router.replace("/(tabs)")}
                height={52}
                style={{ marginTop: 20 }}
              />
            </View>
          ) : (
            <>
              <ProductHero title={title} height={layout.heroHeight} label={shortDealId(id ?? "")} />

              {/* Identity */}
              <View className="mt-5">
                <Text
                  style={{
                    fontSize: typeTokens.headline.fontSize,
                    lineHeight: typeTokens.headline.lineHeight,
                    fontWeight: "600",
                    letterSpacing: -0.2,
                    color: palette.ink,
                  }}
                  numberOfLines={2}
                >
                  {title}
                </Text>
                <Text style={{ marginTop: 4, fontSize: 13, color: palette.ink2 }}>
                  Agreement {shortDealId(id ?? "")}
                  {address ? ` · you are ${shortAddress(address)}` : ""}
                </Text>
              </View>

              {/* Who you are dealing with - the parties are on-chain, so they
                  are shown even before funding. */}
              {agreement?.seller || agreement?.buyer ? (
                <View className="mt-4">
                  <Party
                    role="Seller"
                    address={agreement?.seller ?? null}
                    handle={agreement?.sellerHandle ?? null}
                    me={address}
                  />
                  <Party
                    role="Buyer"
                    address={agreement?.buyer ?? null}
                    handle={null}
                    me={address}
                  />
                </View>
              ) : null}

              {/* Amount */}
              <View className="mt-6">
                <Money value={funded} size="display" compact />
                <View className="mt-2">
                  <StatusDot
                    color={
                      status === "DISPUTED"
                        ? palette.danger
                        : status === "SETTLED"
                        ? palette.healthy
                        : status === "FUNDED"
                        ? palette.action
                        : palette.ink3
                    }
                    label={
                      status === "DISPUTED"
                        ? "Disputed, funds frozen"
                        : status === "SETTLED"
                        ? "Settled"
                        : status === "REFUNDED"
                        ? "Refunded"
                        : status === "CANCELLED"
                        ? "Cancelled, never funded"
                        : status === "FUNDED"
                        ? "Held in escrow"
                        : "Awaiting funding"
                    }
                  />
                </View>
              </View>

              {/* Segmented money bar */}
              <View className="mt-7">
                <View
                  style={{
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: palette.surface3,
                    overflow: "hidden",
                    flexDirection: "row",
                  }}
                >
                  <Segment value={released} total={funded} color={palette.healthy} />
                  <Segment value={held} total={funded} color={palette.accent} />
                  <Segment value={fee} total={funded} color={palette.ink3} />
                </View>
                <View className="flex-row justify-between mt-3">
                  <Legend label="Released" value={released} color={palette.healthy} />
                  <Legend label="Held" value={held} color={palette.accent} />
                  <Legend label="Fee" value={fee} color={palette.ink3} />
                </View>
              </View>

              {/* Milestones */}
              <View className="mt-8">
                <Text style={{ fontSize: 17, fontWeight: "600", color: palette.ink }}>
                  Milestones
                </Text>
                <View className="mt-4">
                  {milestonesFor(status).map((m, i, arr) => (
                    <Milestone
                      key={m.label}
                      label={m.label}
                      meta={m.meta}
                      state={m.state}
                      last={i === arr.length - 1}
                    />
                  ))}
                </View>
              </View>

              {/* Trust */}
              <View className="mt-8 flex-row flex-wrap">
                <TrustChip icon={<ShieldCheck size={13} color={palette.healthy} />} label="Contract verified" />
                <TrustChip icon={<CheckCircle size={13} color={palette.healthy} />} label="Funds held by code" />
                <TrustChip
                  icon={
                    status === "DISPUTED" ? (
                      <Warning size={13} color={palette.danger} />
                    ) : (
                      <CheckCircle size={13} color={palette.healthy} />
                    )
                  }
                  label={status === "DISPUTED" ? "Problem being reviewed" : "No problems reported"}
                />
              </View>

              {error ? (
                <View className="mt-6 rounded-2xl px-4 py-3" style={{ backgroundColor: palette.surface }}>
                  <Text style={{ fontSize: 13, color: palette.danger }}>{error}</Text>
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      {/* Footer */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: layout.gutter,
          paddingBottom: insets.bottom + 12,
          paddingTop: 14,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <LinearGradient
          colors={[`${tint}00`, tint]}
          style={{ position: "absolute", left: 0, right: 0, top: -56, height: 56 }}
        />
        {!isConnected ? (
          <GradientButton
            label="Sign in to act on this deal"
            onPress={open}
            height={56}
          />
        ) : showRelease ? (
          <>
            <SlideToConfirm
              onConfirm={handleRelease}
              label={`Slide to release ${formatKobo(held)}`}
              disabled={busy}
            />
            <Pressable
              onPress={handleDispute}
              disabled={busy}
              className="items-center mt-3"
            >
              <Text style={{ fontSize: 13, fontWeight: "500", color: palette.ink2 }}>
                Raise a dispute
              </Text>
            </Pressable>
          </>
        ) : (
          <Text
            style={{
              textAlign: "center",
              fontSize: 13,
              color: palette.ink3,
              paddingBottom: 6,
            }}
          >
            {status === "SETTLED"
              ? "This deal is closed."
              : status === "DISPUTED"
              ? "Waiting for a decision."
              : "Nothing to do here yet."}
          </Text>
        )}
      </View>
    </SafeAreaView>
  );
}

function Segment({ value, total, color }: { value: bigint; total: bigint; color: string }) {
  if (total <= 0n || value <= 0n) return null;
  const pct = Math.min(Number((value * 1000n) / total) / 10, 100);
  return <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color }} />;
}

function Legend({ label, value, color }: { label: string; value: bigint; color: string }) {
  const palette = usePalette();

  return (
    <View>
      <View className="flex-row items-center">
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
        <Text style={{ marginLeft: 6, fontSize: 11, color: palette.ink3 }}>{label}</Text>
      </View>
      <View style={{ marginTop: 3 }}>
        <Money value={value} size="label" />
      </View>
    </View>
  );
}

function Milestone({
  label,
  meta,
  state,
  last,
}: {
  label: string;
  meta: string;
  state: "done" | "active" | "todo";
  last: boolean;
}) {
  const palette = usePalette();
  const color =
    state === "done" ? palette.healthy : state === "active" ? palette.accent : palette.ink3;
  return (
    <View className="flex-row">
      <View className="items-center mr-3" style={{ width: 20 }}>
        {state === "done" ? (
          <CheckCircle size={20} color={color} weight="fill" />
        ) : state === "active" ? (
          <View
            style={{
              width: 12,
              height: 12,
              borderRadius: 6,
              backgroundColor: color,
              marginTop: 4,
            }}
          />
        ) : (
          <CircleIcon size={16} color={color} style={{ marginTop: 2 }} />
        )}
        {!last ? (
          <View
            style={{
              width: 1,
              flex: 1,
              minHeight: 26,
              backgroundColor: palette.surface3,
              marginVertical: 4,
            }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : 18 }}>
        <Text
          style={{
            fontSize: 15,
            fontWeight: state === "todo" ? "400" : "500",
            color: state === "todo" ? palette.ink2 : palette.ink,
          }}
        >
          {label}
        </Text>
        <Text style={{ marginTop: 2, fontSize: 12, color: palette.ink3 }}>{meta}</Text>
      </View>
    </View>
  );
}

/// One counterparty line. Handles are the human identity; the address is the
/// receipt. Both, when both exist.
function Party({
  role,
  address,
  handle,
  me,
}: {
  role: string;
  address: string | null;
  handle: string | null;
  me?: string | null;
}) {
  const palette = usePalette();
  if (!address || address === "0x0000000000000000000000000000000000000000") return null;

  const isMe = !!me && address.toLowerCase() === me.toLowerCase();
  const who = handle ? `@${handle} · ${shortAddress(address)}` : shortAddress(address);

  return (
    <View
      className="flex-row items-center justify-between"
      style={{ minHeight: 28 }}
    >
      <Text style={{ fontSize: 13, color: palette.ink3 }}>{role}</Text>
      <Text
        numberOfLines={1}
        style={{
          fontSize: 13,
          color: isMe ? palette.ink2 : palette.ink,
          fontVariant: ["tabular-nums"],
        }}
      >
        {who}
        {isMe ? "  · you" : ""}
      </Text>
    </View>
  );
}

function TrustChip({ icon, label }: { icon: React.ReactNode; label: string }) {
  const palette = usePalette();

  return (
    <View
      className="flex-row items-center mr-2 mb-2"
      style={{
        backgroundColor: palette.surface2,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 6,
      }}
    >
      {icon}
      <Text style={{ marginLeft: 5, fontSize: 11, color: palette.ink2 }}>{label}</Text>
    </View>
  );
}

function milestonesFor(status: string) {
  switch (status) {
    case "FUNDED":
      return [
        { label: "Funded", meta: "Buyer committed the money", state: "done" as const },
        { label: "Held in escrow", meta: "Seller ships after confirmation", state: "active" as const },
        { label: "Release", meta: "Needs your approval", state: "todo" as const },
      ];
    case "DISPUTED":
      return [
        { label: "Funded", meta: "Money committed", state: "done" as const },
        { label: "Disputed", meta: "Funds frozen while resolved", state: "active" as const },
        { label: "Resolution", meta: "Waiting on the resolver", state: "todo" as const },
      ];
    case "SETTLED":
      return [
        { label: "Funded", meta: "Money committed", state: "done" as const },
        { label: "Released", meta: "Paid to the seller", state: "done" as const },
        { label: "Settled", meta: "Agreement closed", state: "done" as const },
      ];
    case "REFUNDED":
      return [
        { label: "Funded", meta: "Money committed", state: "done" as const },
        { label: "Refunded", meta: "Returned to the buyer", state: "done" as const },
      ];
    case "CANCELLED":
      return [
        { label: "Cancelled", meta: "Never funded before expiry", state: "done" as const },
        { label: "No money moved", meta: "Both parties are released", state: "done" as const },
      ];
    default:
      return [
        { label: "Awaiting funding", meta: "Nothing is paid yet", state: "active" as const },
        { label: "Held in escrow", meta: "Starts on funding", state: "todo" as const },
        { label: "Release", meta: "Needs your approval", state: "todo" as const },
      ];
  }
}
