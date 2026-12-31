import { View, Text } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Compass } from "phosphor-react-native";
import { PressableScale } from "../components/ui/PressableScale";
import { GradientButton } from "../components/GradientButton";
import { usePalette } from "../lib/theme";

/// Friendly landing for an unknown link or stale deep link — never a blank screen.
export default function NotFoundScreen() {
  const palette = usePalette();

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <View className="flex-1 items-center justify-center px-8">
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 20,
            backgroundColor: palette.surface2,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Compass size={30} color={palette.accent} weight="duotone" />
        </View>
        <Text
          style={{
            marginTop: 18,
            fontSize: 20,
            fontWeight: "600",
            letterSpacing: -0.2,
            color: palette.ink,
            textAlign: "center",
          }}
        >
          This link took a wrong turn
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
          The page doesn’t exist or the link has expired. Your wallet and deals are fine.
        </Text>
        <GradientButton
          label="Back to home"
          onPress={() => router.replace("/(tabs)")}
          height={52}
          style={{ marginTop: 24, alignSelf: "stretch" }}
        />
        <PressableScale
          onPress={() => router.replace("/(tabs)/account")}
          haptic
          style={{ marginTop: 10, alignSelf: "stretch" }}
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
            <Text style={{ fontSize: 14, fontWeight: "600", color: palette.ink }}>Open account</Text>
          </View>
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}
