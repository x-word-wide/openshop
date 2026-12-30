import { Text, View } from "react-native";
import { usePalette } from "../lib/theme";

/// One quiet row explains the whole flow. No extra boxes or jargon.
/// Pick → Check → Sign. Matches the web StepsStrip 1:1.
export function StepsStrip({ current = 1, style }: { current?: 1 | 2 | 3; style?: object }) {
  const palette = usePalette();
  const steps = ["Pick an item", "Check the details", "Sign to confirm"];
  return (
    <View style={[{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, ...style }]}>
      {steps.map((label, i) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: i + 1 === current ? palette.accent : palette.surface3,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: "600", color: i + 1 === current ? palette.accentInk : palette.ink }}>
              {i + 1}
            </Text>
          </View>
          <Text style={{ fontSize: 12, color: i + 1 === current ? palette.ink : palette.ink2, fontWeight: i + 1 === current ? "600" : "400" }}>
            {label}
          </Text>
          {i < steps.length - 1 ? <Text style={{ fontSize: 12, color: palette.ink3 }}>→</Text> : null}
        </View>
      ))}
    </View>
  );
}
