import { useState } from "react";
import { Animated, Easing } from "react-native";

/// Lint-safe Animated.Value: created once, never read off a ref during render.
export function useAnimatedValue(initial: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(initial));
  return value;
}

export const spring = {
  press: { damping: 18, stiffness: 320, useNativeDriver: true },
  sheet: { damping: 22, stiffness: 220, useNativeDriver: true },
} as const;

export const ease = {
  enter: { duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true },
  exit: { duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true },
} as const;
