import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Wallet } from "phosphor-react-native";
import { ScreenHeader } from "../components/ScreenHeader";
import { Money } from "../components/ui/Money";
import { EmptyState } from "../components/ui/EmptyState";
import { useWallet } from "../lib/wallet";
import { usePalette } from "../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../lib/layout";
import { INDEXER_URL } from "../contracts";

type Snapshot = {
  balance: { available: string; foodPool: string; foodOnly: string; lockedKobo: string };
  activity: { id: string; label: string; amountKobo: string | null; block: string }[];
};

export default function WalletScreen() {
  const palette = usePalette();
  const layout = useLayout();
  const insets = useSafeAreaInsets();
  const { address, open } = useWallet();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      const res = await fetch(`${INDEXER_URL}/api/v1/wallet/${address}`);
      if (!res.ok) throw new Error("offline");
      setSnap((await res.json()) as Snapshot);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [address]);

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    fetch(`${INDEXER_URL}/api/v1/wallet/${address}`)
      .then((res) => {
        if (!res.ok) throw new Error("offline");
        return res.json();
      })
      .then((json: Snapshot) => {
        if (!cancelled) {
          setSnap(json);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [address]);

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <ScreenHeader title="Wallet" />
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 24,
        }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={palette.accent} />}
      >
        {!address ? (
          <EmptyState
            icon={<Wallet size={44} color={palette.ink3} weight="duotone" />}
            title="Sign in to see your balance"
            body="Your money and deals stay yours."
            action={{ label: "Sign in", onPress: open }}
          />
        ) : (
          <>
            <View style={{ borderRadius: 20, backgroundColor: palette.surface, padding: 20, marginTop: 6 }}>
              <Text style={{ fontSize: 12, color: palette.ink2 }}>Available</Text>
              <View style={{ marginTop: 6 }}>
                <Money value={snap?.balance.available ?? "0"} size="title" />
              </View>
              <View style={{ marginTop: 16, flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 12, color: palette.ink2 }}>Food credit</Text>
                <Money value={snap?.balance.foodOnly ?? "0"} size="caption" />
              </View>
              <View style={{ marginTop: 6, flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ fontSize: 12, color: palette.ink2 }}>Held safely</Text>
                <Money value={snap?.balance.lockedKobo ?? "0"} size="caption" />
              </View>
            </View>

            <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink, marginTop: 24, marginBottom: 8 }}>
              Activity
            </Text>
            {failed ? (
              <Text style={{ fontSize: 13, color: palette.ink2 }}>Activity is offline. Pull to try again.</Text>
            ) : (snap?.activity ?? []).length === 0 ? (
              <Text style={{ fontSize: 13, color: palette.ink2 }}>No activity yet.</Text>
            ) : (
              (snap?.activity ?? []).map((a) => (
                <View
                  key={a.id}
                  style={{
                    paddingVertical: 14,
                    borderBottomWidth: 0.5,
                    borderBottomColor: palette.hairline,
                    flexDirection: "row",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 13, color: palette.ink }}>{a.label}</Text>
                  {a.amountKobo ? <Money value={a.amountKobo} size="caption" /> : null}
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
