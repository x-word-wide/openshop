import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Bell } from "phosphor-react-native";
import { ScreenHeader } from "../components/ScreenHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { useWallet } from "../lib/wallet";
import { usePalette } from "../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../lib/layout";
import { INDEXER_URL } from "../contracts";

type Notice = { id: string; title: string; body: string; createdAt: number };

export default function NotificationsScreen() {
  const palette = usePalette();
  const layout = useLayout();
  const insets = useSafeAreaInsets();
  const { address, open } = useWallet();
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      const res = await fetch(`${INDEXER_URL}/api/v1/notifications/${address}?limit=50`);
      if (!res.ok) throw new Error("offline");
      const json = (await res.json()) as { notifications?: Notice[] };
      setItems(json.notifications ?? []);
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
    fetch(`${INDEXER_URL}/api/v1/notifications/${address}?limit=50`)
      .then((res) => {
        if (!res.ok) throw new Error("offline");
        return res.json();
      })
      .then((json: { notifications?: Notice[] }) => {
        if (!cancelled) {
          setItems(json.notifications ?? []);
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
      <ScreenHeader title="Notifications" />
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
            icon={<Bell size={44} color={palette.ink3} weight="duotone" />}
            title="Sign in to see updates"
            body="Deal updates and payment notices appear here."
            action={{ label: "Sign in", onPress: open }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Bell size={44} color={palette.ink3} weight="duotone" />}
            title={failed ? "Notifications are offline" : "You’re all caught up"}
            body={failed ? "Pull to try again." : "New updates will show up here."}
          />
        ) : (
          items.map((n) => (
            <View
              key={n.id}
              style={{ paddingVertical: 16, borderBottomWidth: 0.5, borderBottomColor: palette.hairline }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: palette.ink }}>{n.title}</Text>
              <Text style={{ marginTop: 4, fontSize: 13, lineHeight: 19, color: palette.ink2 }}>
                {n.body}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
