import { useWindowDimensions } from "react-native";

/// One responsive contract for the whole app.
///
/// Everything that used to be a magic number (gutter 20, ring 296, hero 220,
/// 48% grid cells) derives from here, so a 320pt iPhone SE, a 430pt Pro Max
/// and a 1024pt iPad lay out correctly instead of merely not crashing.
/// Height of the custom tab bar above the safe-area inset. Keep TabBar and the
/// tab screens' scroll padding in sync so bottom buttons are never covered.
export const TAB_BAR_HEIGHT = 54;

export type Layout = {
  width: number;
  height: number;
  /** Type scale multiplier: 0.94 on narrow phones, 1 on standard, 1.06 on tablets. */
  scale: number;
  /** Horizontal page margin. */
  gutter: number;
  /** Max readable column width; content is centred inside it on tablets. */
  contentWidth: number;
  isSmall: boolean;
  isTablet: boolean;
  /** Deals money ring / FoodBarn pot ring. */
  ringSize: number;
  /** Product / deal hero height. */
  heroHeight: number;
  /** Browse grid. */
  columns: number;
  cardWidth: number;
  /** Slide-to-confirm track never exceeds a comfortable thumb arc. */
  actionWidth: number;
};

export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();

  const isTablet = width >= 700;
  const isSmall = width < 375;

  const gutter = isTablet ? 32 : isSmall ? 16 : 20;
  const contentWidth = Math.min(width - gutter * 2, isTablet ? 760 : width);

  return {
    width,
    height,
    scale: isTablet ? 1.06 : isSmall ? 0.94 : 1,
    gutter,
    contentWidth,
    isSmall,
    isTablet,
    ringSize: Math.min(contentWidth * 0.8, isTablet ? 360 : 296, height * 0.34),
    heroHeight: Math.min(contentWidth * 0.58, isTablet ? 360 : 240),
    columns: isTablet ? 3 : 2,
    cardWidth: 0, // filled by consumers via gridCell()
    actionWidth: Math.min(width - gutter * 2, 520),
  };
}

/// Width of one grid cell given the layout, with an even gap between cells.
export function gridCell(layout: Layout, gap = 14): number {
  const usable = layout.contentWidth - gap * (layout.columns - 1);
  return Math.floor(usable / layout.columns);
}
