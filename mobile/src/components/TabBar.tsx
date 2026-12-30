import { Platform, Pressable, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  House,
  MagnifyingGlass,
  Basket,
  ChartLineUp,
  User,
} from "phosphor-react-native";
import { type as typeTokens } from "../lib/design-tokens";
import { useIsDark, usePalette } from "../lib/theme";
import { TAB_BAR_HEIGHT, useLayout } from "../lib/layout";

type TabBarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (routeKey: string) => void;
};

const ICONS = {
  index: House,
  browse: MagnifyingGlass,
  foodbarn: Basket,
  stake: ChartLineUp,
  account: User,
} as const;

const LABELS = {
  index: "Deals",
  browse: "Browse",
  foodbarn: "FoodBarn",
  stake: "Stake",
  account: "Account",
} as const;

/// Minimal chrome: blur on iOS, near-opaque scrim on Android (Dimezis blur
/// degenerates to a white block on some GPUs), hairline, white active state.
export function TabBar({ state, navigateToTab }: TabBarProps) {
  const palette = usePalette();
  const isDark = useIsDark();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const barHeight = TAB_BAR_HEIGHT + Math.max(insets.bottom, 0);

  const row = (
    <View
      style={{
        flexDirection: "row",
        height: barHeight,
        width: "100%",
        maxWidth: layout.isTablet ? layout.contentWidth : undefined,
        alignSelf: "center",
        paddingBottom: Math.max(insets.bottom, 6),
        paddingTop: 4,
        borderTopWidth: 0.5,
        borderTopColor: palette.hairline,
      }}
    >
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const Icon = ICONS[route.name as keyof typeof ICONS] ?? House;
        const label = LABELS[route.name as keyof typeof LABELS] ?? route.name;
        const color = focused ? palette.accent : palette.ink3;

        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            onPress={() => {
              if (!focused) {
                Haptics.selectionAsync().catch(() => {});
                navigateToTab(route.key);
              }
            }}
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
            hitSlop={6}
          >
            <Icon size={22} color={color} weight={focused ? "fill" : "regular"} />
            <Text
              style={{
                marginTop: 3,
                fontSize: typeTokens.micro.fontSize,
                fontWeight: focused ? "600" : "500",
                letterSpacing: 0.2,
                color,
              }}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BlurView
        intensity={80}
        tint={isDark ? "dark" : "light"}
        style={{ backgroundColor: isDark ? "rgba(20,17,16,0.78)" : "rgba(250,247,242,0.78)" }}
      >
        {row}
      </BlurView>
    );
  }

  return (
    <View
      style={{ backgroundColor: isDark ? "rgba(20,17,16,0.98)" : "rgba(250,247,242,0.98)" }}
    >
      {row}
    </View>
  );
}
