import { useCallback, useEffect, useState } from "react";
import { View, Text, RefreshControl, ScrollView, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { CaretRight, Package, PlusIcon, Wallet } from "phosphor-react-native";
import { useWallet } from "../../lib/wallet";
import { fetchWallet, type WalletSnapshot } from "../../indexer";
import { formatKoboCompact, shortAddress } from "../../contracts";
import { MoneyRing } from "../../components/MoneyRing";
import { Money } from "../../components/ui/Money";
import { PressableScale } from "../../components/ui/PressableScale";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatusDot } from "../../components/ui/StatusDot";
import { Skeleton } from "../../components/ui/Skeleton";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { useLayout } from "../../lib/layout";
import { EmptyState } from "../../components/ui/EmptyState";

/// Home — your money's sky view.
///
/// One hero: where the money sits. One state line. Then activity as rows.
/// State colour appears as a dot, never as a card.

export default function HomeScreen() {
  const palette = usePalette();
  const { isConnected, address, open, kind } = useWallet();
  const router = useRouter();
  const layout = useLayout();

  const [snap, setSnap] = useState<WalletSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!isConnected || !address) {
      setSnap(null);
      return;
    }
    setError(null);
    try {
      setSnap(await fetchWallet(address));
    } catch (e: any) {
      setError(e?.message ?? "Live activity is offline.");
    }
  }, [isConnected, address]);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const available = BigInt(snap?.balance.available ?? "0");
  const foodPool = BigInt(snap?.balance.foodPool ?? "0");
  const locked = BigInt(snap?.balance.lockedKobo ?? "0");

  const activity = snap?.activity ?? [];
  const loading = isConnected && !snap && !error;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: 32,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.accent} />
        }
      >
        {/* Header */}
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingHorizontal: layout.gutter, paddingTop: 12, paddingBottom: 8 }}>
          <View>
            <Text
              style={{
                fontSize: 20,
                fontWeight: "600",
                letterSpacing: -0.3,
                color: palette.ink,
              }}
            >
              OpenShop
            </Text>
            <Text
              style={{
                marginTop: 2,
                fontSize: typeTokens.micro.fontSize,
                letterSpacing: 0.3,
                color: palette.ink3,
              }}
            >
              BASE · SEPOLIA
            </Text>
          </View>

          {isConnected && address ? (
            <PressableScale onPress={() => router.push("/account")} haptic>
              <View
                className="flex-row items-center rounded-full px-3 py-2"
                style={{ backgroundColor: palette.surface2 }}
              >
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: palette.healthy,
                    marginRight: 7,
                  }}
                />
                <Text style={{ fontSize: 13, color: palette.ink }}>
                  {shortAddress(address)}
                </Text>
              </View>
            </PressableScale>
          ) : (
            <PressableScale onPress={open} haptic>
              <View
                  className="flex-row items-center rounded-full px-4 py-2"
                  style={{ backgroundColor: palette.surface2 }}
                >
                <Wallet size={15} color={palette.ink} />
                <Text style={{ marginLeft: 6, fontSize: 13, fontWeight: "600", color: palette.ink }}>
                  Sign in
                </Text>
              </View>
            </PressableScale>
          )}
        </View>

        {/* Hero */}
        <View style={{ alignItems: "center", paddingTop: 12, paddingBottom: 18 }}>
          {!isConnected ? (
            <MoneyRing
              segments={[]}
              centerLabel="sign in to see your money"
              centerValue="₦0"
              size={layout.ringSize}
            />
          ) : loading ? (
            <View
              style={{
                height: layout.ringSize,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Skeleton
                width={layout.ringSize - 48}
                height={layout.ringSize - 48}
                radius={(layout.ringSize - 48) / 2}
              />
            </View>
          ) : (
            <MoneyRing
              segments={[
                { value: locked, color: palette.accent },
                { value: foodPool, color: palette.healthy },
                { value: available, color: palette.ink3 },
              ]}
              centerLabel="protected in escrow"
              centerValue={formatKoboCompact(locked)}
              size={layout.ringSize}
            />
          )}
        </View>

        {/* State line + balance strip */}
        <View style={{ paddingHorizontal: layout.gutter }}>
          <View className="items-center mb-6">
            {isConnected ? (
              <StatusDot
                color={locked > 0n ? palette.healthy : palette.ink3}
                label={
                  locked > 0n
                    ? "Funds held by the contract, not a person"
                    : "Nothing at risk right now"
                }
                subtle={locked === 0n}
              />
            ) : (
              <StatusDot
                color={palette.ink3}
                label={
                  kind === "passkey"
                    ? "Passkey session ended"
                    : "Money stays in escrow until you say so"
                }
                subtle
              />
            )}
          </View>

          {isConnected && snap ? (
            <View className="flex-row justify-between mb-7">
              <Stat label="Available" value={snap.balance.available} />
              <Stat label="Food pool" value={snap.balance.foodPool} />
              <Stat label="In escrow" value={snap.balance.lockedKobo} align="right" />
            </View>
          ) : !isConnected ? (
            <PressableScale onPress={open} haptic>
              <View
                className="flex-row items-center justify-between rounded-2xl px-4 py-4 mb-7"
                style={{ backgroundColor: palette.surface }}
              >
                <View className="flex-1">
                  <Text style={{ fontSize: 15, fontWeight: "500", color: palette.ink }}>
                    Sign in to track your deals
                  </Text>
                  <Text style={{ marginTop: 2, fontSize: 13, color: palette.ink2 }}>
                    Passkey, MetaMask, Trust Wallet
                  </Text>
                </View>
                <CaretRight size={16} color={palette.ink3} />
              </View>
            </PressableScale>
          ) : null}

          {/* The primary action of the screen. Available signed in or out —
              the create screen asks for a sign-in itself. */}
          <PressableScale
            onPress={() => router.push("/deal/new")}
            haptic
            style={{ marginBottom: 28 }}
          >
            <View
              style={{
                height: 52,
                borderRadius: 16,
                backgroundColor: palette.accent,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <PlusIcon size={17} color={palette.accentInk} weight="bold" />
              <Text
                style={{
                  marginLeft: 8,
                  fontSize: 15,
                  fontWeight: "600",
                  color: palette.accentInk,
                }}
              >
                New deal
              </Text>
            </View>
          </PressableScale>
        </View>

        {/* Activity */}
        <View style={{ paddingHorizontal: layout.gutter }}>
          <SectionHeader
            title="Activity"
            action={activity.length > 0 ? "Refresh" : undefined}
            onAction={onRefresh}
          />

          {loading ? (
            <View>
              {[0, 1, 2].map((i) => (
                <View key={i} className="py-4" style={{ borderBottomWidth: 0.5, borderBottomColor: palette.hairline }}>
                  <Skeleton width="62%" height={14} />
                  <Skeleton width="38%" height={11} style={{ marginTop: 8 }} />
                </View>
              ))}
            </View>
          ) : error ? (
            <Pressable
              onPress={load}
              className="rounded-2xl px-4 py-4"
              style={{ backgroundColor: palette.surface }}
            >
              <Text style={{ fontSize: 14, color: palette.ink }}>Live activity is offline</Text>
              <Text style={{ marginTop: 2, fontSize: 13, color: palette.ink2 }}>
                Tap to retry. Your money is still on-chain.
              </Text>
            </Pressable>
          ) : activity.length === 0 ? (
            <EmptyState
              icon={<Package size={48} color={palette.ink3} weight="duotone" />}
              title={isConnected ? "No activity yet" : "Your deals will appear here"}
              body={
                isConnected
                  ? "Fund an escrow to start."
                  : "Sign in, or browse the marketplace first."
              }
              action={{ label: "Browse", onPress: () => router.push("/browse") }}
              compact
            />
          ) : (
            <View>
              {activity.map((item, index) => (
                <View
                  key={item.id}
                  style={{
                    minHeight: 64,
                    flexDirection: "row",
                    alignItems: "center",
                    borderBottomWidth: index < activity.length - 1 ? 0.5 : 0,
                    borderBottomColor: palette.hairline,
                  }}
                >
                  <View className="flex-1 pr-3">
                    <Text
                      style={{ fontSize: 15, fontWeight: "500", color: palette.ink }}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    <Text
                      style={{ marginTop: 2, fontSize: 13, color: palette.ink2 }}
                      numberOfLines={1}
                    >
                      {item.surface} · {item.event}
                    </Text>
                  </View>
                  {item.amountKobo ? (
                    <Money value={item.amountKobo} size="label" />
                  ) : (
                    <CaretRight size={14} color={palette.ink3} />
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({
  label,
  value,
  align = "left",
}: {
  label: string;
  value: string;
  align?: "left" | "right";
}) {
  const palette = usePalette();

  return (
    <View style={{ alignItems: align === "right" ? "flex-end" : "flex-start" }}>
      <Text style={{ fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
        {label.toUpperCase()}
      </Text>
      <View style={{ marginTop: 4 }}>
        <Money value={value} size="label" />
      </View>
    </View>
  );
}
