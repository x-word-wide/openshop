import { useEffect, useState } from "react";
import { Appearance, Text, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CaretLeft, Moon, Sun, Gear } from "phosphor-react-native";
import { PressableScale } from "../components/ui/PressableScale";
import { GradientButton } from "../components/GradientButton";
import { usePalette } from "../lib/theme";
import { useLayout, TAB_BAR_HEIGHT } from "../lib/layout";


const LIMIT_KEY = "openshop.agent.dailyLimitKobo";
const PAUSED_KEY = "openshop.agent.paused";
const MODE_KEY = "openshop.appearance";

type Mode = "system" | "light" | "dark";

export default function SettingsScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const [mode, setMode] = useState<Mode>("system");
  const [limit, setLimit] = useState("5000");
  const [paused, setPaused] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([LIMIT_KEY, PAUSED_KEY, MODE_KEY]).then((pairs) => {
      const map = Object.fromEntries(pairs);
      if (map[LIMIT_KEY]) setLimit(String(Number(map[LIMIT_KEY]) / 100));
      setPaused(map[PAUSED_KEY] === "true");
      if (map[MODE_KEY] === "light" || map[MODE_KEY] === "dark" || map[MODE_KEY] === "system") {
        setMode(map[MODE_KEY] as Mode);
      }
    });
  }, []);

  function chooseMode(next: Mode) {
    setMode(next);
    Appearance.setColorScheme(next === "system" ? "unspecified" : next);
    AsyncStorage.setItem(MODE_KEY, next).catch(() => {});
  }

  function save() {
    const n = Number(limit);
    if (!Number.isFinite(n) || n <= 0) return;
    const kobo = BigInt(Math.round(n * 100));
    AsyncStorage.multiSet([
      [LIMIT_KEY, kobo.toString()],
      [PAUSED_KEY, String(paused)],
    ]).catch(() => {});
    setSaved(true);
  }

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: layout.gutter,
          paddingTop: 8,
          paddingBottom: 16,
        }}
      >
        <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
          <CaretLeft size={24} color={palette.ink} />
        </PressableScale>
        <Text style={{ marginLeft: 14, fontSize: 17, fontWeight: "600", color: palette.ink }}>
          Settings
        </Text>
      </View>

      <View style={{ flex: 1, paddingHorizontal: layout.gutter, paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 24 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink2, marginBottom: 10 }}>
          Appearance
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["system", "light", "dark"] as Mode[]).map((m) => (
            <PressableScale key={m} onPress={() => chooseMode(m)} haptic style={{ flex: 1 }}>
              <View
                style={{
                  minHeight: 52,
                  borderRadius: 14,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: 6,
                  backgroundColor: mode === m ? palette.surface2 : palette.surface,
                  borderWidth: 1,
                  borderColor: mode === m ? palette.accent : palette.hairline,
                }}
              >
                {m === "light" ? <Sun size={16} color={palette.ink} /> : m === "dark" ? <Moon size={16} color={palette.ink} /> : <Gear size={16} color={palette.ink} />}
                <Text style={{ fontSize: 13, fontWeight: "600", textTransform: "capitalize", color: palette.ink }}>
                  {m}
                </Text>
              </View>
            </PressableScale>
          ))}
        </View>

        <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink2, marginTop: 28, marginBottom: 10 }}>
          Helper daily limit (naira)
        </Text>
        <TextInputLike value={limit} onChangeText={(v) => { setLimit(v.replace(/[^0-9.]/g, "")); setSaved(false); }} />

        <PressableScale
          onPress={() => { setPaused((v) => !v); setSaved(false); }}
          haptic
          style={{ marginTop: 16 }}
        >
          <View style={{ minHeight: 56, borderRadius: 14, backgroundColor: palette.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center" }}>
            <View className="flex-1">
              <Text style={{ fontSize: 15, fontWeight: "500", color: palette.ink }}>
                {paused ? "Helper paused" : "Helper live"}
              </Text>
              <Text style={{ fontSize: 12, color: palette.ink2 }}>
                {paused ? "No new deals suggested" : "Suggests deals within your daily limit"}
              </Text>
            </View>
            <Text style={{ fontSize: 13, fontWeight: "600", color: paused ? palette.ink3 : palette.accent }}>
              {paused ? "Off" : "On"}
            </Text>
          </View>
        </PressableScale>

        <GradientButton
          label={saved ? "Saved" : "Save changes"}
          onPress={save}
          height={52}
          style={{ marginTop: 20 }}
        />

        <Text style={{ marginTop: 24, fontSize: 12, lineHeight: 18, color: palette.ink3, textAlign: "center" }}>
          Your money moves only when you sign. Saved locally on this device.
        </Text>
      </View>
    </SafeAreaView>
  );
}

function TextInputLike({ value, onChangeText }: { value: string; onChangeText: (v: string) => void }) {
  const palette = usePalette();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      keyboardType="decimal-pad"
      placeholder="5000"
      placeholderTextColor={palette.ink3}
      style={{
        height: 52,
        borderRadius: 14,
        backgroundColor: palette.surface,
        paddingHorizontal: 14,
        fontSize: 16,
        color: palette.ink,
      }}
    />
  );
}
