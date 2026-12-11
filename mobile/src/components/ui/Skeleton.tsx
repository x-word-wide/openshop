import { useEffect } from "react";
import { Animated, type ViewStyle } from "react-native";
import { usePalette } from "../../lib/theme";
import { useAnimatedValue } from "../../lib/animation";

type SkeletonProps = {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: ViewStyle;
};

/// Quiet shimmer block. Replaces spinners on content screens.
export function Skeleton({ width = "100%", height = 16, radius = 8, style }: SkeletonProps) {
  const palette = usePalette();
  const opacity = useAnimatedValue(0.35);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.7,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.35,
          duration: 900,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: palette.surface2,
          opacity,
        },
        style,
      ]}
    />
  );
}
