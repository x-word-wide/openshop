import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Bell, CaretRight } from "phosphor-react-native";
import { ScreenHeader } from "../components/ScreenHeader";
import { EmptyState } from "../components/ui/EmptyState";
import { useWallet } from "../lib/wallet";
import { usePalette } from "../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../lib/layout";
import { NOTIFY_URL } from "../contracts";
import { payloadFromLink } from "../agreement-link";

type Notice = {
  id: string;
  type?: string;
  title: string;
  body: string;
  createdAt: number;
  args?: { appLink?: string };
};

function opensApproval(notice: Notice): boolean {
  return typeof notice.type === "string" && notice.type.startsWith("approval_");
}

export default function NotificationsScreen() {
  const palette = usePalette();
  const layout = useLayout();
  const insets = useSafeAreaInsets();
  const { address, open } = useWallet();
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const openNotice = (notice: Notice) => {
    const encoded = notice.args?.appLink ? payloadFromLink(notice.args.appLink) : null;
    if (encoded) {
      router.push({ pathname: "/account/agent", params: { payload: encoded } });
    } else if (opensApproval(notice) || notice.args?.appLink) {
      router.push("/account/agent");
    }
  };

  const load = useCallback(async () => {
    if (!address) return;
    setLoading(true);
    try {
      const res = await fetch(`${NOTIFY_URL}/api/v1/notifications/${address}?limit=50`);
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
    fetch(`${NOTIFY_URL}/api/v1/notifications/${address}?limit=50`)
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
            body={failed ? "Check your connection, then try again." : "New updates will show up here."}
            action={failed ? { label: "Try again", onPress: () => void load() } : undefined}
          />
        ) : (
          items.map((n) => (
            <Pressable
              key={n.id}
              onPress={opensApproval(n) || n.args?.appLink ? () => openNotice(n) : undefined}
              disabled={!(opensApproval(n) || n.args?.appLink)}
              style={{
                paddingVertical: 16,
                borderBottomWidth: 0.5,
                borderBottomColor: palette.hairline,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: palette.ink }}>{n.title}</Text>
                <Text style={{ marginTop: 4, fontSize: 13, lineHeight: 19, color: palette.ink2 }}>
                  {n.body}
                </Text>
                {opensApproval(n) || n.args?.appLink ? (
                  <Text style={{ marginTop: 6, fontSize: 12, fontWeight: "600", color: palette.accent }}>
                    Open approval card
                  </Text>
                ) : null}
              </View>
              {opensApproval(n) || n.args?.appLink ? (
                <CaretRight size={16} color={palette.ink3} />
              ) : null}
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
