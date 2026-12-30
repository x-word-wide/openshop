import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  ScrollView,
  TextInput,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Svg, { Circle } from "react-native-svg";
import {
  ArrowsClockwise,
  Basket,
  CaretRight,
  Coins,
  Users,
} from "phosphor-react-native";
import { useWallet } from "../../lib/wallet";
import {
  contributeToPot,
  joinCircle,
  loadCircle,
  loadFoodBarnBalance,
  loadFoodBarnPot,
  settleCircle,
  type CircleState,
  type FoodBarnBalance,
  type FoodBarnPot,
} from "../../lib/foodbarn";
import { formatKoboCompact, nairaToKobo } from "../../contracts";
import { Money } from "../../components/ui/Money";
import { PressableScale } from "../../components/ui/PressableScale";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { Skeleton } from "../../components/ui/Skeleton";
import { StatusDot } from "../../components/ui/StatusDot";
import { Sheet } from "../../components/ui/Sheet";
import { AuroraBackground } from "../../components/AuroraBackground";
import { goldGradient, type as typeTokens } from "../../lib/design-tokens";
import { LinearGradient } from "expo-linear-gradient";
import { usePalette } from "../../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../../lib/layout";

/// FoodBarn - group layaway as an object. One pot, one progress ring,
/// one action. Slot trading lives one level down, in Market.

export default function FoodBarnScreen() {
  const palette = usePalette();
  const { isConnected, address, client, open } = useWallet();
  const insets = useSafeAreaInsets();
  const layout = useLayout();

  const [balance, setBalance] = useState<FoodBarnBalance | null>(null);
  const [pot, setPot] = useState<FoodBarnPot | null>(null);
  const [circle, setCircle] = useState<CircleState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [potSheet, setPotSheet] = useState(false);
  const [potAmount, setPotAmount] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bal, potState, circleState] = await Promise.all([
        address ? loadFoodBarnBalance(address) : Promise.resolve(null),
        loadFoodBarnPot(),
        address ? loadCircle(address) : Promise.resolve(null),
      ]);
      setBalance(bal);
      setPot(potState);
      setCircle(circleState);
    } catch (e: any) {
      setError(e?.message ?? "Could not read FoodBarn.");
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function handleContribute() {
    if (!client() || !address || !potAmount) return;
    setBusy(true);
    setError(null);
    try {
      await contributeToPot(client()!, address, nairaToKobo(potAmount));
      setPotAmount("");
      setPotSheet(false);
      await load();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "Contribute failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleCircle(kind: "join" | "settle") {
    if (!client() || !address) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === "join") await joinCircle(client()!, address);
      else await settleCircle(client()!, address);
      await load();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? `${kind} failed`);
    } finally {
      setBusy(false);
    }
  }

  const progress =
    pot && pot.unitTarget > 0n
      ? Math.min(Number((pot.currentPot * 100n) / pot.unitTarget), 100)
      : 0;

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
            FoodBarn
          </Text>
          <Text style={{ marginTop: 4, fontSize: 13, color: palette.ink2 }}>
            Chip in together, eat together.
          </Text>
        </View>

        {/* Pot hero */}
        <View className="items-center pt-8 pb-6">
          {loading ? (
            <Skeleton width={layout.ringSize} height={layout.ringSize} radius={layout.ringSize / 2} />
          ) : (
            <PotRing
              size={layout.ringSize}
              progress={progress}
              center={pot ? formatKoboCompact(pot.currentPot) : "₦0"}
              label={pot ? `of ${formatKoboCompact(pot.unitTarget)}` : "in the pot"}
            />
          )}
          <View style={{ marginTop: 14 }}>
            <StatusDot
              color={
                progress >= 100 ? palette.healthy : progress > 0 ? palette.action : palette.ink3
              }
              label={
                pot
                  ? `${pot.unlockedUnits.toString()} unit${pot.unlockedUnits === 1n ? "" : "s"} unlocked`
                  : "Reading the pot…"
              }
              subtle={!pot}
            />
          </View>
        </View>

        <View style={{ paddingHorizontal: layout.gutter }}>
          {error ? (
            <View className="rounded-2xl px-4 py-3 mb-5" style={{ backgroundColor: palette.surface }}>
              <Text style={{ fontSize: 13, color: palette.danger }}>{error}</Text>
            </View>
          ) : null}

          {/* One action - gold gradient, the FoodBarn signature */}
          <PressableScale
            onPress={() => (isConnected ? setPotSheet(true) : open())}
            haptic="impact"
          >
            <LinearGradient
              colors={[...goldGradient(palette).colors]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                height: 56,
                borderRadius: 28,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Coins size={18} color="#3A2A00" weight="fill" />
              <Text
                style={{
                  marginLeft: 8,
                  fontSize: 16,
                  fontWeight: "600",
                  color: "#3A2A00",
                }}
              >
                {isConnected ? "Add to the pot" : "Sign in to contribute"}
              </Text>
            </LinearGradient>
          </PressableScale>

          {/* Your balance */}
          {isConnected && balance ? (
            <View className="mt-8">
              <SectionHeader title="Your balance" />
              <View
                style={{
                  borderRadius: 20,
                  backgroundColor: palette.surface,
                  overflow: "hidden",
                }}
              >
                <BalanceRow label="Available" value={balance.available} hairline />
                <BalanceRow label="Food pool" value={balance.foodPool} hairline />
                <BalanceRow label="Food-only" value={balance.foodOnly} hairline />
                <BalanceRow label="Pending fee" value={balance.pendingFee} />
              </View>
            </View>
          ) : null}

          {/* Circle */}
          {circle ? (
            <View className="mt-8">
              <SectionHeader title="Savings circle" />
              <View
                style={{
                  borderRadius: 20,
                  backgroundColor: palette.surface,
                  padding: 16,
                }}
              >
                <View className="flex-row items-center justify-between mb-4">
                  <View className="flex-row items-center">
                    <ArrowsClockwise size={16} color={palette.info} />
                    <Text style={{ marginLeft: 6, fontSize: 13, color: palette.ink2 }}>
                      Cycle {circle.cycle.toString()}
                    </Text>
                  </View>
                  <View className="flex-row items-center">
                    <Users size={14} color={palette.ink3} />
                    <Text style={{ marginLeft: 5, fontSize: 12, color: palette.ink2 }}>
                      {circle.capacity.toString()} seats
                    </Text>
                  </View>
                </View>

                <Money value={circle.collected} size="headline" />
                <Text style={{ marginTop: 2, fontSize: 12, color: palette.ink3 }}>
                  collected this cycle
                </Text>

                <View className="flex-row justify-between mt-5">
                  <View>
                    <Text style={{ fontSize: 11, color: palette.ink3 }}>YOUR CONTRIBUTION</Text>
                    <View style={{ marginTop: 3 }}>
                      <Money value={circle.contribution} size="label" />
                    </View>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontSize: 11, color: palette.ink3 }}>PAID OUT</Text>
                    <View style={{ marginTop: 3 }}>
                      <Money value={circle.totalPaidOut} size="label" />
                    </View>
                  </View>
                </View>

                {isConnected ? (
                  <PressableScale
                    onPress={() => handleCircle(circle.hasTaken ? "settle" : "join")}
                    haptic
                    disabled={busy}
                  >
                    <View
                      style={{
                        height: 44,
                        borderRadius: 14,
                        backgroundColor: palette.surface3,
                        alignItems: "center",
                        justifyContent: "center",
                        marginTop: 16,
                        opacity: busy ? 0.5 : 1,
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>
                        {busy ? "Working…" : circle.hasTaken ? "Settle payout" : "Join circle"}
                      </Text>
                    </View>
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Market link */}
          <View className="mt-8">
            <PressableScale onPress={() => router.push("/foodbarn/market")} haptic>
              <View
                className="flex-row items-center justify-between px-4"
                style={{
                  height: 64,
                  borderRadius: 20,
                  backgroundColor: palette.surface,
                }}
              >
                <View className="flex-row items-center">
                  <Basket size={18} color={palette.ink2} />
                  <View className="ml-3">
                    <Text style={{ fontSize: 15, fontWeight: "500", color: palette.ink }}>
                      Slot market
                    </Text>
                    <Text style={{ marginTop: 1, fontSize: 12, color: palette.ink3 }}>
                      List, bid on, and settle FoodBarn slots
                    </Text>
                  </View>
                </View>
                <CaretRight size={16} color={palette.ink3} />
              </View>
            </PressableScale>
          </View>

          {/* Closing line - anchors the page and states the guarantee */}
          <View style={{ alignItems: "center", marginTop: 36 }}>
            <StatusDot
              color={palette.ink3}
              label="Nobody holds the pot. The contract does."
              subtle
            />
          </View>
        </View>
      </ScrollView>

      <Sheet
        visible={potSheet}
        onClose={() => setPotSheet(false)}
        title="Add to the pot"
        subtitle="Each contribution unlocks units for everyone in the circle."
      >
        <TextInput
          value={potAmount}
          onChangeText={setPotAmount}
          placeholder="Amount in naira"
          placeholderTextColor={palette.ink3}
          keyboardType="numeric"
          style={{
            height: 56,
            borderRadius: 16,
            backgroundColor: palette.surface2,
            paddingHorizontal: 16,
            fontSize: 18,
            color: palette.ink,
          }}
        />
        <View className="flex-row mt-3">
          {["1000", "5000", "10000"].map((amount) => (
            <PressableScale
              key={amount}
              onPress={() => setPotAmount(amount)}
              haptic
              style={{ marginRight: 8 }}
            >
              <View
                style={{
                  borderRadius: 999,
                  backgroundColor: palette.surface2,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                }}
              >
                <Text style={{ fontSize: 12, color: palette.ink2 }}>
                  ₦{Number(amount).toLocaleString("en-NG")}
                </Text>
              </View>
            </PressableScale>
          ))}
        </View>
        <PressableScale
          onPress={handleContribute}
          haptic
          disabled={busy || !potAmount}
        >
          <LinearGradient
            colors={goldGradient(palette).colors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              height: 56,
              borderRadius: 28,
              alignItems: "center",
              justifyContent: "center",
              marginTop: 20,
              marginBottom: 8,
              opacity: busy || !potAmount ? 0.5 : 1,
            }}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={{ fontSize: 16, fontWeight: "600", color: "#FFFFFF" }}>
                Contribute
              </Text>
            )}
          </LinearGradient>
        </PressableScale>
      </Sheet>
    </SafeAreaView>
  );
}

function BalanceRow({
  label,
  value,
  hairline = false,
}: {
  label: string;
  value: bigint;
  hairline?: boolean;
}) {
  const palette = usePalette();

  return (
    <View
      className="flex-row items-center justify-between px-4"
      style={{
        height: 52,
        borderBottomWidth: hairline ? 0.5 : 0,
        borderBottomColor: palette.hairline,
      }}
    >
      <Text style={{ fontSize: 14, color: palette.ink2 }}>{label}</Text>
      <Money value={value} size="label" />
    </View>
  );
}

function PotRing({
  progress,
  center,
  label,
  size = 232,
}: {
  progress: number;
  center: string;
  label: string;
  size?: number;
}) {
  const palette = usePalette();
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (Math.min(Math.max(progress, 0), 100) / 100) * circumference;

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          position: "absolute",
          width: size * 0.6,
          height: size * 0.6,
          borderRadius: size * 0.3,
          backgroundColor: palette.gold,
          opacity: 0.07,
        }}
      />
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={palette.surface3}
          strokeWidth={stroke}
          fill="none"
        />
        {dash > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={palette.gold}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${dash} ${circumference - dash}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
      <View style={{ position: "absolute", alignItems: "center" }}>
        <Text
          style={{
            fontSize: 36,
            lineHeight: 38,
            fontWeight: "700",
            letterSpacing: -1,
            color: palette.ink,
            fontVariant: ["tabular-nums"],
          }}
        >
          {center}
        </Text>
        <Text style={{ marginTop: 4, fontSize: 12, color: palette.ink2 }}>{label}</Text>
      </View>
    </View>
  );
}
