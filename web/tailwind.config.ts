import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F6F7F9",
        ink: "#14171C",
        "ink-2": "#4A5261",
        line: "#D9DEE7",
        accent: "#2450C8",
        positive: "#0F7B5A",
        warning: "#A8701A",
        negative: "#B3402E",
      },
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
