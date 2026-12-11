import { Tabs } from "expo-router";
import { TabBar } from "../../components/TabBar";
import { usePalette } from "../../lib/theme";

export default function TabLayout() {
  const palette = usePalette();

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: palette.canvas },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Deals" }} />
      <Tabs.Screen name="browse" options={{ title: "Browse" }} />
      <Tabs.Screen name="foodbarn" options={{ title: "FoodBarn" }} />
      <Tabs.Screen name="stake" options={{ title: "Stake" }} />
      <Tabs.Screen name="account" options={{ title: "Account" }} />
    </Tabs>
  );
}
