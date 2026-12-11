import { useColorScheme } from "react-native";
import { darkPalette, lightPalette, type Theme } from "./design-tokens";

/**
 * The active palette.
 *
 * Every component reads colour through this hook, so a system appearance change
 * re-renders the tree and repaints. There is deliberately no static `palette`
 * export: a module-level constant cannot react, and it is how apps end up with
 * one white card on a black screen.
 */
export function usePalette(): Theme {
  return useColorScheme() === "light" ? lightPalette : darkPalette;
}

export function useIsDark(): boolean {
  return useColorScheme() !== "light";
}
