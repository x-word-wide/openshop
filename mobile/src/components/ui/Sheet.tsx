import { useEffect } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { spring, useAnimatedValue } from "../../lib/animation";
import { useLayout } from "../../lib/layout";

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  /** Disable tap-to-close while a connect is in flight. */
  dismissable?: boolean;
};

/// Bottom sheet: 28px radius, grabber, scrim, safe-area footer.
export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  dismissable = true,
}: SheetProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const layout = useLayout();
  const translateY = useAnimatedValue(420);
  const scrim = useAnimatedValue(0);

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(translateY, { toValue: 0, ...spring.sheet }),
        Animated.timing(scrim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 420,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(scrim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, translateY, scrim]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (dismissable) onClose();
      }}
    >
      <Animated.View
        style={{
          flex: 1,
          backgroundColor: palette.overlay,
          opacity: scrim,
        }}
      >
        <Pressable
          style={{ flex: 1 }}
          onPress={() => {
            if (dismissable) onClose();
          }}
        />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Animated.View
            style={{
              transform: [{ translateY }],
              backgroundColor: palette.surface,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingBottom: Math.max(insets.bottom, 20),
              borderTopWidth: 0.5,
              borderTopColor: palette.hairline,
              width: "100%",
              maxWidth: layout.isTablet ? 560 : undefined,
              alignSelf: "center",
            }}
          >
            <View className="items-center pt-3 pb-2">
              <View
                style={{
                  width: 36,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: palette.surface3,
                }}
              />
            </View>
            {title ? (
              <View style={{ paddingHorizontal: layout.gutter, paddingTop: 8, paddingBottom: 16 }}>
                <Text
                  style={{
                    fontSize: typeTokens.headline.fontSize,
                    lineHeight: typeTokens.headline.lineHeight,
                    fontWeight: "600",
                    letterSpacing: -0.2,
                    color: palette.ink,
                  }}
                >
                  {title}
                </Text>
                {subtitle ? (
                  <Text
                    style={{
                      marginTop: 4,
                      fontSize: typeTokens.caption.fontSize,
                      lineHeight: typeTokens.caption.lineHeight,
                      color: palette.ink2,
                    }}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            ) : null}
            <ScrollView
              bounces={false}
              showsVerticalScrollIndicator={false}
              style={{ maxHeight: windowHeight * 0.76 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: layout.gutter, paddingBottom: 8 }}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}
