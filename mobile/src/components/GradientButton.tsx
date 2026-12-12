import { ActivityIndicator, Text, View, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { PressableScale } from "./ui/PressableScale";
import { brandGradient } from "../lib/design-tokens";
import { usePalette } from "../lib/theme";

type GradientButtonProps = {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  disabled?: boolean;
  height?: number;
  /** Show a spinner instead of the label (e.g. while a transaction is pending). */
  busy?: boolean;
};

/// The brand CTA: BuyChat sunset gradient (terracotta → gold), white ink,
/// impact haptic on press. For the one action a screen exists for.
export function GradientButton({
  label,
  onPress,
  icon,
  style,
  disabled = false,
  height = 52,
  busy = false,
}: GradientButtonProps) {
  const palette = usePalette();
  const gradient = brandGradient(palette);

  return (
    <PressableScale
      onPress={() => {
        if (disabled || busy) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        onPress();
      }}
      disabled={disabled || busy}
      style={style}
    >
      <LinearGradient
        colors={[...gradient.colors]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          height,
          borderRadius: 16,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          opacity: disabled || busy ? 0.6 : 1,
        }}
      >
        {busy ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            {icon}
            <Text
              style={{
                marginLeft: icon ? 8 : 0,
                fontSize: 15,
                fontWeight: "600",
                color: "#FFFFFF",
              }}
            >
              {label}
            </Text>
          </>
        )}
      </LinearGradient>
    </PressableScale>
  );
}

/// A quieter gradient surface — for hero cards and highlight moments that
/// aren't buttons. Same sunset, no press behaviour.
export function GradientSurface({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
}) {
  const palette = usePalette();
  const gradient = brandGradient(palette);

  return (
    <LinearGradient
      colors={[...gradient.colors]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ borderRadius: 20, overflow: "hidden" }, style]}
    >
      {children}
    </LinearGradient>
  );
}

/// Gold accent chip — Naija gold for rewards, stakes, FoodBarn highlights.
export function GoldChip({ label }: { label: string }) {
  const palette = usePalette();

  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 9999,
        backgroundColor: `${palette.gold}22`,
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: "600", letterSpacing: 0.3, color: palette.gold }}>
        {label}
      </Text>
    </View>
  );
}