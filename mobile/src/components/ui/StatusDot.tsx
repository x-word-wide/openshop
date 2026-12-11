import { View, Text } from "react-native";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";

type StatusDotProps = {
  color?: string;
  label: string;
  size?: number;
  subtle?: boolean;
};

/// 8px state dot + 13px label. State colour never fills a card.
export function StatusDot({ color, label, size = 8, subtle = false }: StatusDotProps) {
  const palette = usePalette();

  return (
    <View className="flex-row items-center">
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color ?? palette.healthy,
          opacity: subtle ? 0.8 : 1,
        }}
      />
      <Text
        style={{
          marginLeft: 8,
          fontSize: typeTokens.caption.fontSize,
          lineHeight: typeTokens.caption.lineHeight,
          color: subtle ? palette.ink2 : palette.ink,
        }}
      >
        {label}
      </Text>
    </View>
  );
}
