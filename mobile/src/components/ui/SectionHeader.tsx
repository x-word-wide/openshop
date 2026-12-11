import { View, Text, Pressable } from "react-native";
import { CaretRight } from "phosphor-react-native";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";

type SectionHeaderProps = {
  title: string;
  action?: string;
  onAction?: () => void;
};

/// 17px title, optional quiet action. No uppercase.
export function SectionHeader({ title, action, onAction }: SectionHeaderProps) {
  const palette = usePalette();

  return (
    <View className="flex-row items-center justify-between mb-3">
      <Text
        style={{
          fontSize: 17,
          lineHeight: 22,
          fontWeight: "600",
          letterSpacing: -0.2,
          color: palette.ink,
        }}
      >
        {title}
      </Text>
      {action && (
        <Pressable onPress={onAction} hitSlop={10} className="flex-row items-center">
          <Text
            style={{
              fontSize: typeTokens.caption.fontSize,
              color: palette.ink2,
            }}
          >
            {action}
          </Text>
          <CaretRight size={12} color={palette.ink3} style={{ marginLeft: 2 }} />
        </Pressable>
      )}
    </View>
  );
}
