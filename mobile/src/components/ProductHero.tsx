import { View, Text } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { DeviceMobile, Laptop, Headphones, Package } from "phosphor-react-native";
import { useIsDark, usePalette } from "../lib/theme";

const GRADIENTS_DARK: [string, string][] = [
  ["#1B2430", "#0E1116"],
  ["#24202E", "#101016"],
  ["#1E2A25", "#0D1210"],
  ["#2A2220", "#141010"],
];

/// Light tiles are paper, not paint: a faint tint that keeps the product glyph
/// readable without turning the grid into a swatch book.
const GRADIENTS_LIGHT: [string, string][] = [
  ["#E7EDF6", "#F1F5FA"],
  ["#EDEAF4", "#F4F2F9"],
  ["#E6EFEA", "#F0F6F2"],
  ["#F3ECE7", "#F8F4F1"],
];

function hash(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

type GlyphKind = "phone" | "laptop" | "audio" | "box";

function kindFor(title: string): GlyphKind {
  const t = title.toLowerCase();
  if (t.includes("iphone") || t.includes("phone") || t.includes("samsung")) return "phone";
  if (t.includes("mac") || t.includes("laptop") || t.includes("book")) return "laptop";
  if (t.includes("sony") || t.includes("audio") || t.includes("head")) return "audio";
  return "box";
}

/// Module-level glyph switch — never construct a component inside render.
function HeroGlyph({ kind, size, tint }: { kind: GlyphKind; size: number; tint: string }) {
  const props = { size, color: tint, weight: "duotone" as const };
  switch (kind) {
    case "phone":
      return <DeviceMobile {...props} />;
    case "laptop":
      return <Laptop {...props} />;
    case "audio":
      return <Headphones {...props} />;
    default:
      return <Package {...props} />;
  }
}

type ProductHeroProps = {
  title: string;
  height?: number;
  radius?: number;
  iconSize?: number;
  label?: string;
};

/// Product imagery stand-in until the catalogue has photos: a deterministic
/// gradient + a large, low-contrast object silhouette. Never a grey box that
/// says "Product Image".
export function ProductHero({
  title,
  height = 220,
  radius = 20,
  iconSize = 88,
  label,
}: ProductHeroProps) {
  const palette = usePalette();
  const isDark = useIsDark();
  const set = isDark ? GRADIENTS_DARK : GRADIENTS_LIGHT;
  const colors = set[hash(title) % set.length];
  const glyphTint = isDark ? "rgba(255,255,255,0.16)" : "rgba(10,11,12,0.14)";

  return (
    <View style={{ height, borderRadius: radius, overflow: "hidden" }}>
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <View style={{ opacity: 0.5 }}>
          <HeroGlyph kind={kindFor(title)} size={iconSize} tint={glyphTint} />
        </View>
        {label ? (
          <Text
            style={{
              position: "absolute",
              bottom: 14,
              left: 16,
              fontSize: 11,
              letterSpacing: 0.4,
              color: palette.ink3,
            }}
          >
            {label}
          </Text>
        ) : null}
      </LinearGradient>
    </View>
  );
}
