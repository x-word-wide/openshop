import { View, Text, ScrollView } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { TrendUp, Users } from "phosphor-react-native";
import { Money } from "../../components/ui/Money";
import { StatusDot } from "../../components/ui/StatusDot";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { AuroraBackground } from "../../components/AuroraBackground";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../../lib/layout";

type Market = {
  id: string;
  name: string;
  type: string;
  apy: string;
  min: number;
  participants: number;
  trend: number[];
};

const MARKETS: Market[] = [
  {
    id: "1",
    name: "TechStore Lagos",
    type: "Revenue share · monthly",
    apy: "12.5%",
    min: 10000,
    participants: 45,
    trend: [3, 4, 3.6, 4.4, 4.1, 5, 5.4, 6.2],
  },
  {
    id: "2",
    name: "FashionHub Abuja",
    type: "Profit share · quarterly",
    apy: "8.3%",
    min: 5000,
    participants: 23,
    trend: [2, 2.4, 2.1, 2.8, 3.1, 2.9, 3.4, 3.2],
  },
  {
    id: "3",
    name: "GreenMart Grocers",
    type: "Revenue share · monthly",
    apy: "10.1%",
    min: 20000,
    participants: 67,
    trend: [4, 3.8, 4.2, 4.0, 4.6, 4.9, 4.7, 5.1],
  },
];

export default function StakeScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const layout = useLayout();

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <AuroraBackground />
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 0) + 24,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <View style={{ paddingHorizontal: layout.gutter, paddingTop: 12 }}>
          <Text
            style={{
              fontSize: typeTokens.title.fontSize,
              lineHeight: typeTokens.title.lineHeight,
              fontWeight: "700",
              letterSpacing: typeTokens.title.letterSpacing,
              color: palette.ink,
            }}
          >
            Stake
          </Text>
          <Text style={{ marginTop: 4, fontSize: 13, color: palette.ink2 }}>
            Business performance you can check on-chain
          </Text>
        </View>

        {/* Portfolio hero */}
        <View style={{ paddingHorizontal: layout.gutter, paddingTop: 36, paddingBottom: 32 }}>
          <Text style={{ fontSize: 11, letterSpacing: 0.3, color: palette.ink3 }}>
            YOUR POSITIONS
          </Text>
          <View style={{ marginTop: 6 }}>
            <Money value={0n} size="display" />
          </View>
          <View style={{ marginTop: 10 }}>
            <StatusDot color={palette.ink3} label="Nothing staked yet" subtle />
          </View>
        </View>

        {/* Markets */}
        <View style={{ paddingHorizontal: layout.gutter }}>
          <SectionHeader title="Markets" />
          <View
            style={{
              borderRadius: 20,
              backgroundColor: palette.surface,
              overflow: "hidden",
            }}
          >
            {MARKETS.map((market, index) => (
              <View
                key={market.id}
                style={{
                  padding: 16,
                  borderBottomWidth: index < MARKETS.length - 1 ? 0.5 : 0,
                  borderBottomColor: palette.hairline,
                }}
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-3">
                    <Text style={{ fontSize: 16, fontWeight: "600", color: palette.ink }}>
                      {market.name}
                    </Text>
                    <Text style={{ marginTop: 2, fontSize: 12, color: palette.ink3 }}>
                      {market.type}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text
                      style={{
                        fontSize: 22,
                        fontWeight: "700",
                        letterSpacing: -0.5,
                        color: palette.healthy,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {market.apy}
                    </Text>
                    <Text style={{ fontSize: 10, color: palette.ink3 }}>APY</Text>
                  </View>
                </View>

                <View className="flex-row items-center justify-between mt-4">
                  <View className="flex-row items-center">
                    <TrendUp size={13} color={palette.ink3} />
                    <Text style={{ marginLeft: 5, fontSize: 12, color: palette.ink2 }}>
                      Min {formatNaira(market.min)}
                    </Text>
                    <View style={{ width: 12 }} />
                    <Users size={13} color={palette.ink3} />
                    <Text style={{ marginLeft: 5, fontSize: 12, color: palette.ink2 }}>
                      {market.participants}
                    </Text>
                  </View>
                  <Sparkline points={market.trend} />
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={{ paddingHorizontal: layout.gutter, marginTop: 32 }}>
          <Text
            style={{
              fontSize: 12,
              lineHeight: 18,
              color: palette.ink3,
            }}
          >
            Your stake is held in escrow. Payouts follow the business&apos;s on-chain revenue, not a
            promised return. Read each market before you stake.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function formatNaira(naira: number) {
  return `₦${naira.toLocaleString("en-NG")}`;
}

function Sparkline({ points }: { points: number[] }) {
  const palette = usePalette();
  const width = 58;
  const height = 22;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = width / (points.length - 1);
  const d = points
    .map((p, i) => {
      const x = i * step;
      const y = height - ((p - min) / span) * (height - 4) - 2;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={palette.healthy} strokeWidth={1.5} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
