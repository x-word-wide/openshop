import { useEffect } from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { usePalette } from "../lib/theme";
import { useAnimatedValue } from "../lib/animation";

type AuroraBackgroundProps = {
  style?: StyleProp<ViewStyle>;
  /** Scale the whole wash down for small containers (cards, sheets). */
  compact?: boolean;
};

/// Ambient brand wash: three slow-drifting colour blobs (terracotta, gold,
/// ember) behind screen content. Purely decorative — pointerEvents none,
/// native-driver transforms only, and it never fights the content above it.
export function AuroraBackground({ style, compact = false }: AuroraBackgroundProps) {
  const palette = usePalette();
  const drift1 = useAnimatedValue(0);
  const drift2 = useAnimatedValue(0);
  const drift3 = useAnimatedValue(0);

  useEffect(() => {
    const loops = [
      Animated.loop(
        Animated.sequence([
          Animated.timing(drift1, { toValue: 1, duration: 14000, useNativeDriver: true }),
          Animated.timing(drift1, { toValue: 0, duration: 14000, useNativeDriver: true }),
        ]),
      ),
      Animated.loop(
        Animated.sequence([
          Animated.timing(drift2, { toValue: 1, duration: 18000, useNativeDriver: true }),
          Animated.timing(drift2, { toValue: 0, duration: 18000, useNativeDriver: true }),
        ]),
      ),
      Animated.loop(
        Animated.sequence([
          Animated.timing(drift3, { toValue: 1, duration: 22000, useNativeDriver: true }),
          Animated.timing(drift3, { toValue: 0, duration: 22000, useNativeDriver: true }),
        ]),
      ),
    ];
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [drift1, drift2, drift3]);

  const scale = compact ? 0.5 : 1;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {/* Blob 1 — terracotta, top-left */}
      <Animated.View
        style={[
          styles.blob,
          {
            backgroundColor: palette.blob1,
            width: 340 * scale,
            height: 340 * scale,
            top: -110 * scale,
            left: -90 * scale,
            transform: [
              { translateX: drift1.interpolate({ inputRange: [0, 1], outputRange: [0, 46 * scale] }) },
              { translateY: drift1.interpolate({ inputRange: [0, 1], outputRange: [0, 30 * scale] }) },
              { scale: drift1.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) },
            ],
          },
        ]}
      />
      {/* Blob 2 — gold, right side */}
      <Animated.View
        style={[
          styles.blob,
          {
            backgroundColor: palette.blob2,
            width: 300 * scale,
            height: 300 * scale,
            top: 140 * scale,
            right: -120 * scale,
            transform: [
              { translateX: drift2.interpolate({ inputRange: [0, 1], outputRange: [0, -38 * scale] }) },
              { translateY: drift2.interpolate({ inputRange: [0, 1], outputRange: [0, 52 * scale] }) },
              { scale: drift2.interpolate({ inputRange: [0, 1], outputRange: [1.12, 1] }) },
            ],
          },
        ]}
      />
      {/* Blob 3 — ember, bottom */}
      <Animated.View
        style={[
          styles.blob,
          {
            backgroundColor: palette.blob3,
            width: 380 * scale,
            height: 380 * scale,
            bottom: -160 * scale,
            left: -40 * scale,
            transform: [
              { translateX: drift3.interpolate({ inputRange: [0, 1], outputRange: [0, 60 * scale] }) },
              { translateY: drift3.interpolate({ inputRange: [0, 1], outputRange: [0, -34 * scale] }) },
              { scale: drift3.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) },
            ],
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  blob: {
    position: "absolute",
    borderRadius: 9999,
  },
});