import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import { CaretLeft } from "phosphor-react-native";
import { PressableScale } from "./ui/PressableScale";
import { usePalette } from "../lib/theme";
import { useLayout } from "../lib/layout";

export function ScreenHeader({ title }: { title: string }) {
  const palette = usePalette();
  const layout = useLayout();
  const router = useRouter();

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: layout.gutter,
        paddingTop: 8,
        paddingBottom: 16,
      }}
    >
      <PressableScale onPress={() => router.back()} haptic hitSlop={10}>
        <CaretLeft size={24} color={palette.ink} />
      </PressableScale>
      <Text style={{ marginLeft: 14, fontSize: 17, fontWeight: "600", color: palette.ink }}>
        {title}
      </Text>
    </View>
  );
}
