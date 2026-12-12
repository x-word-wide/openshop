import { useEffect } from "react";
import { Animated, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useIsDark, usePalette } from "../../lib/theme";
import { useAnimatedValue } from "../../lib/animation";

type SkeletonProps = {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: ViewStyle;
};

/// Shimmer block: a base tone with a warm light sweep travelling across it.
/// Replaces spinners on content screens — loading should feel like light
/// moving over the surface, not a grey pulse.
export function Skeleton({ width = "100%", height = 16, radius = 8, style }: SkeletonProps) {
  const palette = usePalette();
  const isDark = useIsDark();
  const sweep = useAnimatedValue(-1);
  
  // Shimmer opacity: stronger in light mode (gold on cream needs more contrast)
  const shimmerOpacity = isDark ? "26" : "40";

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(sweep, {
          toValue: -1,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [sweep]);

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: palette.surface2,
          overflow: "hidden",
        },
        style,
      ]}
    >
      <Animated.View
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          width: "60%",
          transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: ["-100%", "260%"] }) }],
        }}
      >
        <LinearGradient
          colors={["transparent", `${palette.gold}${shimmerOpacity}`, "transparent"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </Animated.View>
  );
}