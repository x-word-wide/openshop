/**
 * OpenShop design tokens — "the instrument".
 *
 * Two themes, one shape. Dark is near-black with surfaces that lift by
 * lightness; light is near-white with surfaces that lift by whiteness.
 * Colour appears only when state changes. One accent, for actions.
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
};

export const darkPalette: Theme = {
  // Canvas — near-black, slightly cool
  canvas: "#08090A",
  surface: "#111214", // +9
  surface2: "#17181B", // +6
  surface3: "#1E2024", // +7
  overlay: "rgba(0,0,0,0.66)",

  // Text
  ink: "#FFFFFF",
  ink2: "#8E9196",
  ink3: "#5A5D63",

  // One accent — actions only
  accent: "#4C8DFF",
  accentPress: "#3B78E0",
  accentInk: "#04070D",

  // State — dots, glyphs, thin segments only
  healthy: "#2BD576",
  action: "#FFB020",
  danger: "#FF5C57",
  info: "#A5C7EC",

  // Hairline — list separators only, never card borders
  hairline: "rgba(255,255,255,0.07)",

  tintHealthy: "#08090A",
  tintAction: "#0C0A07",
  tintDanger: "#0D0808",
  tintDone: "#070C0A",
};

/**
 * Light is designed, not inverted.
 *
 * Surfaces lift towards white (a card is brighter than the page), the accent
 * and state colours are darkened so they clear 4.5:1 on a near-white canvas,
 * and the scrim is light so a sheet reads as coming forward instead of
 * punching a hole in the page.
 */
export const lightPalette: Theme = {
  canvas: "#F6F7F8",
  surface: "#FFFFFF", // +9
  surface2: "#ECEEF1", // -7
  surface3: "#DEE1E5", // -6
  overlay: "rgba(12,14,17,0.34)",

  ink: "#0A0B0C",
  ink2: "#5E6266",
  ink3: "#8B9095",

  accent: "#2F6FE4",
  accentPress: "#2459BD",
  accentInk: "#FFFFFF",

  healthy: "#0F8A4C",
  action: "#B06A00",
  danger: "#C43B34",
  info: "#3C6FA8",

  hairline: "rgba(10,11,12,0.10)",

  tintHealthy: "#F6F7F8",
  tintAction: "#FBF6EC",
  tintDanger: "#FCF1F0",
  tintDone: "#F2F8F4",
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
