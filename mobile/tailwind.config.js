/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // Colour deliberately lives in src/lib/design-tokens.ts, not here:
      // these classes cannot react to a light/dark change.
      borderRadius: {
        row: "14px",
        card: "20px",
        sheet: "28px",
      },
      spacing: {
        18: "4.5rem",
      },
    },
  },
  plugins: [],
};
