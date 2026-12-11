import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { CaretLeft } from "phosphor-react-native";
import { useWallet } from "../../lib/wallet";
import {
  acceptSlot,
  bidSlot,
  declineSlot,
  freezeSlot,
  listSlot,
  loadSlot,
  loadSlotBalance,
  type SlotState,
} from "../../lib/foodbarn";
import { nairaToKobo, shortAddress } from "../../contracts";
import { Money } from "../../components/ui/Money";
import { PressableScale } from "../../components/ui/PressableScale";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { StatusDot } from "../../components/ui/StatusDot";
import { useLayout } from "../../lib/layout";
import { usePalette } from "../../lib/theme";

export default function SlotMarketScreen() {
  const palette = usePalette();
  const { isConnected, address, client, open } = useWallet();
  const layout = useLayout();

  const [balance, setBalance] = useState<bigint | null>(null);
  const [slotId, setSlotId] = useState("");
  const [slot, setSlot] = useState<SlotState | null>(null);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBalance = useCallback(async () => {
    if (!address) return;
    setBalance(await loadSlotBalance(address));
  }, [address]);

  useEffect(() => {
    const t = setTimeout(() => loadBalance(), 0);
    return () => clearTimeout(t);
  }, [loadBalance]);

  async function lookup() {
    if (!slotId) return;
    setError(null);
    const state = await loadSlot(BigInt(slotId));
    setSlot(state);
    if (!state) setError("Slot not found.");
  }

  async function list() {
    if (!client() || !address || !ask) return;
    setBusy(true);
    setError(null);
    try {
      const id = await listSlot(client()!, address, nairaToKobo(ask));
      if (id !== null) {
        setSlotId(id.toString());
        setSlot(await loadSlot(id));
      }
      setAsk("");
      await loadBalance();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "List failed");
    } finally {
      setBusy(false);
    }
  }

  async function act(kind: "bid" | "accept" | "decline" | "freeze") {
    if (!client() || !address || !slotId) return;
    setBusy(true);
    setError(null);
    try {
      const id = BigInt(slotId);
      if (kind === "bid") await bidSlot(client()!, address, id);
      if (kind === "accept") await acceptSlot(client()!, address, id);
      if (kind === "decline") await declineSlot(client()!, address, id);
      if (kind === "freeze") await freezeSlot(client()!, address, id);
      setSlot(await loadSlot(id));
      await loadBalance();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? `${kind} failed`);
    } finally {
      setBusy(false);
    }
  }

  const statusColor =
    slot?.status === "OPEN"
      ? palette.accent
      : slot?.status === "BID"
      ? palette.action
      : slot?.status === "ACCEPTED"
      ? palette.healthy
      : slot?.status === "FROZEN"
      ? palette.danger
      : palette.ink3;

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: layout.gutter, paddingTop: 8, paddingBottom: 16 }}>
        <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
          <CaretLeft size={24} color={palette.ink} />
        </PressableScale>
        <Text
          style={{
            marginLeft: 14,
            fontSize: 15,
            fontWeight: "600",
            color: palette.ink,
          }}
        >
          Slot market
        </Text>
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
        {isConnected && balance !== null ? (
          <View className="mb-8">
            <Text style={{ fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
              YOUR SLOT BALANCE
            </Text>
            <View style={{ marginTop: 6 }}>
              <Money value={balance} size="display" compact />
            </View>
          </View>
        ) : !isConnected ? (
          <PressableScale onPress={open} haptic>
            <View
              className="flex-row items-center justify-between px-4 mb-8"
              style={{ height: 56, borderRadius: 16, backgroundColor: palette.surface }}
            >
              <Text style={{ fontSize: 15, color: palette.ink }}>
                Sign in to trade slots
              </Text>
              <Text style={{ fontSize: 13, color: palette.ink2 }}>Connect</Text>
            </View>
          </PressableScale>
        ) : null}

        {/* List */}
        <SectionHeader title="List a slot" />
        <View
          style={{
            borderRadius: 20,
            backgroundColor: palette.surface,
            padding: 16,
            marginBottom: 28,
          }}
        >
          <TextInput
            value={ask}
            onChangeText={setAsk}
            placeholder="Ask price in naira"
            placeholderTextColor={palette.ink3}
            keyboardType="numeric"
            style={{
              height: 48,
              borderRadius: 14,
              backgroundColor: palette.surface2,
              paddingHorizontal: 14,
              fontSize: 15,
              color: palette.ink,
            }}
          />
          <PressableScale onPress={list} haptic disabled={busy || !ask || !isConnected}>
            <View
              style={{
                height: 44,
                borderRadius: 14,
                backgroundColor: palette.surface3,
                alignItems: "center",
                justifyContent: "center",
                marginTop: 10,
                opacity: busy || !ask || !isConnected ? 0.5 : 1,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>
                {busy ? "Working…" : "List slot"}
              </Text>
            </View>
          </PressableScale>
        </View>

        {/* Lookup */}
        <SectionHeader title="Look up a slot" />
        <View className="flex-row mb-5">
          <TextInput
            value={slotId}
            onChangeText={setSlotId}
            placeholder="Slot ID"
            placeholderTextColor={palette.ink3}
            keyboardType="numeric"
            style={{
              flex: 1,
              height: 48,
              borderRadius: 14,
              backgroundColor: palette.surface,
              paddingHorizontal: 14,
              fontSize: 15,
              color: palette.ink,
            }}
          />
          <PressableScale onPress={lookup} haptic>
            <View
              style={{
                height: 48,
                paddingHorizontal: 18,
                borderRadius: 14,
                backgroundColor: palette.surface2,
                alignItems: "center",
                justifyContent: "center",
                marginLeft: 10,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>Load</Text>
            </View>
          </PressableScale>
        </View>

        {/* State */}
        {slot ? (
          <View
            style={{
              borderRadius: 20,
              backgroundColor: palette.surface,
              padding: 16,
            }}
          >
            <View className="flex-row items-center justify-between mb-4">
              <Text style={{ fontSize: 17, fontWeight: "600", color: palette.ink }}>
                Slot {slotId}
              </Text>
              <StatusDot color={statusColor} label={slot.status} />
            </View>

            <InfoRow label="Seller" value={shortAddress(slot.seller)} />
            <InfoRow label="Ask price" value={<Money value={slot.askPrice} size="label" />} />
            {slot.bidder !== "0x0000000000000000000000000000000000000000" ? (
              <InfoRow label="Bidder" value={shortAddress(slot.bidder)} />
            ) : null}
            {slot.bid > 0n ? (
              <InfoRow label="Bid" value={<Money value={slot.bid} size="label" />} />
            ) : null}

            {isConnected ? (
              <View className="flex-row mt-4">
                {slot.status === "OPEN" ? (
                  <Action label="Bid" onPress={() => act("bid")} busy={busy} flex />
                ) : null}
                {slot.status === "BID" ? (
                  <>
                    <Action
                      label="Accept"
                      onPress={() => act("accept")}
                      busy={busy}
                      primary
                      flex
                    />
                    <View style={{ width: 10 }} />
                    <Action label="Decline" onPress={() => act("decline")} busy={busy} flex />
                  </>
                ) : null}
                {slot.status === "ACCEPTED" ? (
                  <Action label="Freeze slot" onPress={() => act("freeze")} busy={busy} flex />
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {error ? (
          <View className="rounded-2xl px-4 py-3 mt-5" style={{ backgroundColor: palette.surface }}>
            <Text style={{ fontSize: 13, color: palette.danger }}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  const palette = usePalette();

  return (
    <View className="flex-row items-center justify-between mb-2">
      <Text style={{ fontSize: 13, color: palette.ink2 }}>{label}</Text>
      {typeof value === "string" ? (
        <Text style={{ fontSize: 13, color: palette.ink }}>{value}</Text>
      ) : (
        value
      )}
    </View>
  );
}

function Action({
  label,
  onPress,
  busy,
  primary = false,
  flex = false,
}: {
  label: string;
  onPress: () => void;
  busy: boolean;
  primary?: boolean;
  flex?: boolean;
}) {
  const palette = usePalette();

  return (
    <PressableScale onPress={onPress} haptic disabled={busy} style={flex ? { flex: 1 } : undefined}>
      <View
        style={{
          height: 44,
          borderRadius: 14,
          backgroundColor: primary ? palette.accent : palette.surface3,
          alignItems: "center",
          justifyContent: "center",
          opacity: busy ? 0.5 : 1,
        }}
      >
        <Text
          style={{
            fontSize: 14,
            fontWeight: "600",
            color: primary ? palette.accentInk : palette.ink,
          }}
        >
          {busy ? "…" : label}
        </Text>
      </View>
    </PressableScale>
  );
}
