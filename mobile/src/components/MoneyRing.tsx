import { View, Text } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { type as typeTokens } from "../lib/design-tokens";
import { usePalette } from "../lib/theme";

type Segment = { value: bigint; color: string };

type MoneyRingProps = {
  segments: Segment[];
  centerLabel: string;
  centerValue: string;
  size?: number;
};

/// The hero object on Home: a quiet ring of where your money sits.
/// Segments are categories, not decoration. No colour unless there is value.
export function MoneyRing({
  segments,
  centerLabel,
  centerValue,
  size = 296,
}: MoneyRingProps) {
  const palette = usePalette();
  const stroke = 12;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, s) => sum + s.value, 0n);
  const visible = segments.filter((s) => s.value > 0n);
  const gap = visible.length > 1 ? 6 : 0;

  // Precompute arcs so nothing is mutated during render.
  const fractionOf = (value: bigint) =>
    total > 0n ? Number(value) / Number(total) : 0;
  const arcs = visible.map((segment, index) => {
    const fraction = fractionOf(segment.value);
    const offset =
      visible.slice(0, index).reduce((sum, s) => sum + fractionOf(s.value), 0) *
      circumference;
    return {
      color: segment.color,
      dash: Math.max(fraction * circumference - gap, 0),
      offset,
    };
  });

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          position: "absolute",
          width: size * 0.62,
          height: size * 0.62,
          borderRadius: size * 0.31,
          backgroundColor: palette.accent,
          opacity: 0.05,
        }}
      />
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="ringFade" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={palette.ink} stopOpacity={0.04} />
            <Stop offset="100%" stopColor={palette.ink} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={radius} fill="url(#ringFade)" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={palette.surface3}
          strokeWidth={stroke}
          fill="none"
        />
        {arcs.map((arc, index) => (
          <Circle
            key={index}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={arc.color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${arc.dash} ${circumference - arc.dash}`}
            strokeDashoffset={-arc.offset}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ))}
      </Svg>

      <View style={{ position: "absolute", alignItems: "center" }}>
        <Text
          style={{
            fontSize: typeTokens.display.fontSize,
            lineHeight: typeTokens.display.lineHeight,
            fontWeight: "700",
            letterSpacing: typeTokens.display.letterSpacing,
            color: palette.ink,
            fontVariant: ["tabular-nums"],
          }}
        >
          {centerValue}
        </Text>
        <Text
          style={{
            marginTop: 6,
            fontSize: typeTokens.caption.fontSize,
            color: palette.ink2,
            letterSpacing: 0.2,
          }}
        >
          {centerLabel}
        </Text>
      </View>
    </View>
  );
}
