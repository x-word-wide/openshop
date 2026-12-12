import {
  Animated,
  Pressable,
  type PressableProps,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { motion } from "../../lib/design-tokens";
import { spring, useAnimatedValue } from "../../lib/animation";

/// Haptic intensity for a press. "selection" is the quiet tick for
/// low-stakes taps; "impact" is the deliberate thunk for money actions;
/// "success" confirms something landed.
export type HapticLevel = "none" | "selection" | "impact" | "success";

type PressableScaleProps = PressableProps & {
  children: React.ReactNode;
  haptic?: boolean | HapticLevel;
  style?: ViewStyle | ViewStyle[];
  scaleTo?: number;
};

const HAPTIC_MAP: Record<Exclude<HapticLevel, "none">, () => Promise<void>> = {
  selection: () => Haptics.selectionAsync(),
  impact: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
};

/// Every tappable in the app. 0.98 press + optional haptic.
/// `haptic` accepts a boolean (quiet selection tick) or an intensity level.
export function PressableScale({
  children,
  haptic = false,
  onPressIn,
  onPressOut,
  onPress,
  style,
  scaleTo = motion.press.scale,
  ...rest
}: PressableScaleProps) {
  const scale = useAnimatedValue(1);

  const level: HapticLevel = haptic === true ? "selection" : haptic === false ? "none" : haptic;

  const pressIn = (e: any) => {
    Animated.spring(scale, { toValue: scaleTo, ...spring.press }).start();
    if (level !== "none") HAPTIC_MAP[level]().catch(() => {});
    onPressIn?.(e);
  };

  const pressOut = (e: any) => {
    Animated.spring(scale, { toValue: 1, ...spring.press }).start();
    onPressOut?.(e);
  };

  return (
    <Pressable
      onPressIn={pressIn}
      onPressOut={pressOut}
      onPress={onPress}
      style={style}
      {...rest}
    >
      <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>
    </Pressable>
  );
}