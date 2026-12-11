import { type ReactNode } from "react";
import { Text, View } from "react-native";
import { PressableScale } from "./PressableScale";
import { usePalette } from "../../lib/theme";
import { useLayout } from "../../lib/layout";

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  body: string;
  action?: { label: string; onPress: () => void };
  /** Vertical breathing room. Screens with a hero above want less. */
  compact?: boolean;
};

/// One empty state for the whole app: 48pt glyph at half opacity, a two-line
/// message, and at most one quiet action. Never a filled button — an empty
/// screen is not a place to shout.
export function EmptyState({ icon, title, body, action, compact }: EmptyStateProps) {
  const palette = usePalette();
  const layout = useLayout();
  const scale = layout.isTablet ? 1.15 : 1;

  return (
    <View
      style={{
        alignItems: "center",
        paddingVertical: compact ? 32 : 56,
        paddingHorizontal: layout.gutter,
      }}
    >
      <View style={{ opacity: 0.45 }}>{icon}</View>
      <Text
        style={{
          marginTop: 14,
          fontSize: 15 * scale,
          fontWeight: "500",
          letterSpacing: -0.1,
          color: palette.ink,
          textAlign: "center",
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          marginTop: 5,
          maxWidth: 320,
          fontSize: 13 * scale,
          lineHeight: 19 * scale,
          color: palette.ink2,
          textAlign: "center",
        }}
      >
        {body}
      </Text>
      {action ? (
        <PressableScale onPress={action.onPress} haptic>
          <View
            style={{
              marginTop: 18,
              paddingHorizontal: 18,
              paddingVertical: 9,
              borderRadius: 999,
              backgroundColor: palette.surface2,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>
              {action.label}
            </Text>
          </View>
        </PressableScale>
      ) : null}
    </View>
  );
}
