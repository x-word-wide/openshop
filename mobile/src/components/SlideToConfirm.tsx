import { useEffect, useState } from "react";
import {
  Animated,
  PanResponder,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { ArrowRight, Check } from "phosphor-react-native";
import * as Haptics from "expo-haptics";
import { type as typeTokens } from "../lib/design-tokens";
import { usePalette } from "../lib/theme";
import { useLayout } from "../lib/layout";
import { useAnimatedValue } from "../lib/animation";

type SlideToConfirmProps = {
  onConfirm: () => void;
  label: string;
  disabled?: boolean;
};

/// The intentionality filter. Full width, 56px, spring thumb, haptic on commit.
/// Dangerous money actions never happen on a tap.
export function SlideToConfirm({ onConfirm, label, disabled = false }: SlideToConfirmProps) {
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const layout = useLayout();
  const trackWidth = Math.min(width - layout.gutter * 2, layout.actionWidth);
  const THUMB = 48;
  const PAD = 4;
  const MAX = trackWidth - THUMB - PAD * 2;

  const value = useAnimatedValue(0);
  const [confirmed, setConfirmed] = useState(false);

  // The responder is created once; live inputs are read from closures that are
  // re-synced in effects rather than mutated during render.
  const [responder] = useState(() => {
    let locked = false;
    let disabledNow = false;
    let maxNow = 0;
    let confirmNow: () => void = () => {};

    const pan = PanResponder.create({
      onStartShouldSetPanResponder: () => !disabledNow && !locked,
      onMoveShouldSetPanResponder: () => !disabledNow && !locked,
      onPanResponderMove: Animated.event([null, { dx: value }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx > maxNow * 0.72) {
          locked = true;
          Animated.timing(value, {
            toValue: maxNow,
            duration: 160,
            useNativeDriver: false,
          }).start(() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            setConfirmed(true);
            confirmNow();
            setTimeout(() => {
              Animated.spring(value, {
                toValue: 0,
                useNativeDriver: false,
                damping: 18,
                stiffness: 180,
              }).start();
              locked = false;
              setConfirmed(false);
            }, 1400);
          });
        } else {
          Animated.spring(value, {
            toValue: 0,
            useNativeDriver: false,
            damping: 18,
            stiffness: 180,
          }).start();
        }
      },
    });

    return {
      panHandlers: pan.panHandlers,
      sync: (d: boolean, m: number, fn: () => void) => {
        disabledNow = d;
        maxNow = m;
        confirmNow = fn;
      },
    };
  });

  useEffect(() => {
    responder.sync(disabled, MAX, onConfirm);
  }, [responder, disabled, MAX, onConfirm]);

  const translateX = value.interpolate({
    inputRange: [0, Math.max(MAX, 1)],
    outputRange: [0, Math.max(MAX, 1)],
    extrapolate: "clamp",
  });

  return (
    <View
      style={{
        width: trackWidth,
        height: 56,
        borderRadius: 28,
        backgroundColor: palette.surface3,
        opacity: disabled ? 0.45 : 1,
        justifyContent: "center",
      }}
    >
      <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }}>
        <Text
          style={{
            fontSize: typeTokens.label.fontSize,
            fontWeight: "600",
            color: confirmed ? palette.healthy : palette.ink2,
            letterSpacing: -0.1,
          }}
        >
          {confirmed ? "Confirmed" : label}
        </Text>
      </View>

      <Animated.View
        {...responder.panHandlers}
        style={{
          position: "absolute",
          left: PAD,
          width: THUMB,
          height: THUMB,
          borderRadius: THUMB / 2,
          backgroundColor: confirmed ? palette.healthy : palette.accent,
          alignItems: "center",
          justifyContent: "center",
          transform: [{ translateX }],
        }}
      >
        {confirmed ? (
          <Check size={20} color={palette.accentInk} weight="bold" />
        ) : (
          <ArrowRight size={20} color={palette.accentInk} weight="bold" />
        )}
      </Animated.View>
    </View>
  );
}
