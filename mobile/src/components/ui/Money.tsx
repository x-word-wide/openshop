import { Text, type TextProps } from "react-native";
import { formatKobo, formatKoboCompact } from "../../contracts";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";

type MoneySize = keyof typeof typeTokens;

type MoneyProps = TextProps & {
  value: bigint | string;
  size?: MoneySize;
  compact?: boolean;
  color?: string;
  weight?: "400" | "500" | "600" | "700";
};

/// Tabular money. Never proportional numerals — amounts must line up.
export function Money({
  value,
  size = "body",
  compact = false,
  color,
  weight,
  style,
  ...rest
}: MoneyProps) {
  const palette = usePalette();
  const token = typeTokens[size];
  const text = compact ? formatKoboCompact(value) : formatKobo(value);

  return (
    <Text
      {...rest}
      style={[
        {
          fontSize: token.fontSize,
          lineHeight: token.lineHeight,
          letterSpacing: token.letterSpacing,
          fontWeight: (weight ?? token.fontWeight) as any,
          color: color ?? palette.ink,
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    >
      {text}
    </Text>
  );
}
