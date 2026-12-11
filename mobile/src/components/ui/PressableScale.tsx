import {
  Animated,
  Pressable,
  type PressableProps,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { motion } from "../../lib/design-tokens";
import { spring, useAnimatedValue } from "../../lib/animation";

type PressableScaleProps = PressableProps & {
  children: React.ReactNode;
  haptic?: boolean;
  style?: ViewStyle | ViewStyle[];
  scaleTo?: number;
};

/// Every tappable in the app. 0.98 press + optional selection haptic.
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

  const pressIn = (e: any) => {
    Animated.spring(scale, { toValue: scaleTo, ...spring.press }).start();
    if (haptic) Haptics.selectionAsync().catch(() => {});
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
