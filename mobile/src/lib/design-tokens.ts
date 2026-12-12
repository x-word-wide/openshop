/**
 * OpenShop design tokens — BuyChat brand, warm instrument.
 *
 * Two themes, one shape. The palette is BuyChat's: warm cream and terracotta
 * in light, warm ember-black in dark, with the sunset gradient and Naija
 * accents for colour and life. Surfaces still lift by lightness; colour still
 * appears when state changes — but the canvas is no longer grey.
 */

export type Theme = {
  canvas: string;
  surface: string;
  surface2: string;
  surface3: string;
  overlay: string;

  ink: string;
  ink2: string;
  ink3: string;

  accent: string;
  accentPress: string;
  accentInk: string;

  healthy: string;
  action: string;
  danger: string;
  info: string;

  hairline: string;

  /** Canvas tints — where a state should be felt rather than read. */
  tintHealthy: string;
  tintAction: string;
  tintDanger: string;
  tintDone: string;

  /** Brand gradient stops — sunset, for CTAs and hero moments. */
  gradientFrom: string;
  gradientTo: string;
  /** Gold accent — Naija gold, for highlights and rewards. */
  gold: string;
  /** Aurora blob colours — ambient background wash. */
  blob1: string;
  blob2: string;
  blob3: string;
};

export const darkPalette: Theme = {
  // Canvas — warm ember-black (BuyChat dark)
  canvas: "#141110",
  surface: "#1B1815", // +7
  surface2: "#211D19", // +6
  surface3: "#282320", // +7
  overlay: "rgba(10,8,7,0.72)",

  // Text — warm whites
  ink: "#EFE9E2",
  ink2: "#A79E93",
  ink3: "#948B80",

  // Accent — BuyChat terracotta, lifted for dark backgrounds
  accent: "#D4785C",
  accentPress: "#B04A2F",
  accentInk: "#1A0E0A",

  // State — BuyChat dark state colours
  healthy: "#3FA36C",
  action: "#D89B3D",
  danger: "#D86A5A",
  info: "#6C93E8",

  // Hairline — list separators only, never card borders
  hairline: "rgba(239,233,226,0.08)",

  tintHealthy: "#12150F",
  tintAction: "#171208",
  tintDanger: "#180F0D",
  tintDone: "#0F1512",

  // Brand — sunset gradient + Naija gold
  gradientFrom: "#D4785C",
  gradientTo: "#E8A83E",
  gold: "#F0B454",

  // Aurora blobs — terracotta, gold, deep ember
  blob1: "rgba(212,120,92,0.16)",
  blob2: "rgba(232,168,62,0.10)",
  blob3: "rgba(176,74,47,0.12)",
};

/**
 * Light is designed, not inverted.
 *
 * BuyChat's warm cream canvas (#FAF7F2), terracotta accent (#B04A2F) that
 * clears 4.5:1 on cream, and the sunset gradient for hero moments.
 */
export const lightPalette: Theme = {
  canvas: "#FAF7F2",
  surface: "#FFFFFF", // +9
  surface2: "#F3EEE6", // -7
  surface3: "#E8E1D7", // -6
  overlay: "rgba(34,30,26,0.34)",

  ink: "#221E1A",
  ink2: "#6B645C",
  ink3: "#726B62",

  accent: "#B04A2F",
  accentPress: "#8E3B25",
  accentInk: "#FFFFFF",

  healthy: "#187A48",
  action: "#B07818",
  danger: "#BC3A2B",
  info: "#2B5FC7",

  hairline: "rgba(34,30,26,0.10)",

  tintHealthy: "#F2F6F1",
  tintAction: "#FBF3E7",
  tintDanger: "#FBF0EE",
  tintDone: "#F0F6F2",

  // Brand — sunset gradient + Naija gold
  gradientFrom: "#B04A2F",
  gradientTo: "#E8A83E",
  gold: "#F2A900",

  // Aurora blobs — terracotta, gold, coral (slightly stronger for light canvas)
  blob1: "rgba(176,74,47,0.14)",
  blob2: "rgba(242,169,0,0.12)",
  blob3: "rgba(255,107,107,0.10)",
};

export const type = {
  display: { fontSize: 40, lineHeight: 42, fontWeight: "700", letterSpacing: -1.2 },
  title: { fontSize: 28, lineHeight: 32, fontWeight: "700", letterSpacing: -0.6 },
  headline: { fontSize: 20, lineHeight: 26, fontWeight: "600", letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: "400", letterSpacing: 0 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "500", letterSpacing: 0 },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400", letterSpacing: 0 },
  micro: { fontSize: 11, lineHeight: 14, fontWeight: "500", letterSpacing: 0.3 },
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 40,
  "5xl": 56,
} as const;

export const radius = {
  row: 14,
  card: 20,
  sheet: 28,
  pill: 999,
} as const;

export const motion = {
  press: { scale: 0.98, duration: 120 },
  sheet: { damping: 22, stiffness: 220 },
  screen: { duration: 180 },
  slide: { damping: 18, stiffness: 180 },
} as const;

/** Canvas tint for a deal state, in the active theme. */
export function tintFor(state: string, theme: Theme): string {
  switch (state) {
    case "healthy":
    case "funded":
    case "settled":
      return theme.tintHealthy;
    case "action-needed":
    case "awaiting-approval":
      return theme.tintAction;
    case "disputed":
    case "failing":
      return theme.tintDanger;
    default:
      return theme.canvas;
  }
}

/**
 * Brand gradient stops for expo-linear-gradient.
 *
 * BuyChat's sunset: terracotta into gold. Use for hero CTAs and moments that
 * should feel alive — never for body text or state.
 */
export function brandGradient(theme: Theme) {
  return { colors: [theme.gradientFrom, theme.gradientTo] as const, angle: 135 };
}

/** Naija gold gradient — for rewards, stakes, and FoodBarn moments. */
export function goldGradient(theme: Theme) {
  return { colors: [theme.gold, theme.gradientTo] as const, angle: 135 };
}

/** State colour for a deal state, in the active theme. */
export function stateColorFor(state: string, theme: Theme): string {
  switch (state) {
    case "healthy":
    case "funded":
    case "settled":
      return theme.healthy;
    case "action-needed":
    case "awaiting-approval":
      return theme.action;
    case "disputed":
    case "failing":
      return theme.danger;
    default:
      return theme.ink2;
  }
}
