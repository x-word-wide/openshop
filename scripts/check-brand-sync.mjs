#!/usr/bin/env node
/**
 * Verify that mobile and web design tokens match brand-tokens.json (single source of truth).
 * Run before committing any brand change: `node scripts/check-brand-sync.mjs`
 *
 * Exits 0 if in sync, 1 with a diff report if drifted.
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(join(root, "brand-tokens.json"), "utf8"));

let errors = 0;

function check(label, actual, expected) {
  if (actual !== expected) {
    console.error(`  ✗ ${label}: expected ${expected}, got ${actual}`);
    errors++;
  }
}

// --- Mobile: design-tokens.ts ---
const mobileTokens = readFileSync(join(root, "mobile/src/lib/design-tokens.ts"), "utf8");

// Extract hex colors from the mobile file (simple regex — good enough for drift detection)
function extractHex(source, varName) {
  const re = new RegExp(`${varName}\\s*:\\s*"(#[0-9A-Fa-f]{6})"`);
  const m = source.match(re);
  return m ? m[1].toUpperCase() : null;
}

console.log("Checking mobile design-tokens.ts…");
for (const theme of ["light", "dark"]) {
  const block = mobileTokens.includes(`${theme}Palette`) ? theme : theme;
  // Find the palette block
  const paletteName = theme === "light" ? "lightPalette" : "darkPalette";
  const start = mobileTokens.indexOf(`export const ${paletteName}`);
  if (start === -1) { console.error(`  ✗ Cannot find ${paletteName}`); errors++; continue; }
  const end = mobileTokens.indexOf("};", start);
  const blockSrc = mobileTokens.slice(start, end);

  check(`${paletteName}.canvas`, extractHex(blockSrc, "canvas"), tokens[theme].canvas.toUpperCase());
  check(`${paletteName}.accent`, extractHex(blockSrc, "accent"), tokens[theme].accent.toUpperCase());
  check(`${paletteName}.gold`, extractHex(blockSrc, "gold"), tokens[theme].gold.toUpperCase());
  check(`${paletteName}.gradientFrom`, extractHex(blockSrc, "gradientFrom"), tokens[theme].gradientFrom.toUpperCase());
  check(`${paletteName}.gradientTo`, extractHex(blockSrc, "gradientTo"), tokens[theme].gradientTo.toUpperCase());
}

// --- Web: globals.css ---
const webCss = readFileSync(join(root, "web/app/globals.css"), "utf8");

function extractRgbTriplet(source, varName) {
  const re = new RegExp(`--${varName}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)`);
  const m = source.match(re);
  if (!m) return null;
  return `#${[m[1], m[2], m[3]].map(n => parseInt(n).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

console.log("Checking web globals.css…");
// Light theme is in :root
const rootStart = webCss.indexOf(":root {");
const rootBraceStart = webCss.indexOf("{", rootStart);
const rootEnd = webCss.indexOf("}", rootBraceStart);
const rootBlock = webCss.slice(rootBraceStart, rootEnd);

check("--canvas (light)", extractRgbTriplet(rootBlock, "canvas"), tokens.light.canvas.toUpperCase());
check("--accent (light)", extractRgbTriplet(rootBlock, "accent"), tokens.light.accent.toUpperCase());
check("--gold (light)", extractRgbTriplet(rootBlock, "gold"), tokens.light.gold.toUpperCase());

// Dark theme is in [data-theme="dark"] { ... }
const darkStart = webCss.indexOf('[data-theme="dark"] {');
const darkBraceStart = webCss.indexOf("{", darkStart);
const darkEnd = webCss.indexOf("}", darkBraceStart);
const darkBlock = webCss.slice(darkBraceStart, darkEnd);

check("--canvas (dark)", extractRgbTriplet(darkBlock, "canvas"), tokens.dark.canvas.toUpperCase());
check("--accent (dark)", extractRgbTriplet(darkBlock, "accent"), tokens.dark.accent.toUpperCase());
check("--gold (dark)", extractRgbTriplet(darkBlock, "gold"), tokens.dark.gold.toUpperCase());

// --- Report ---
if (errors === 0) {
  console.log("✓ All brand tokens in sync.");
} else {
  console.error(`\n✗ ${errors} drift(s) detected. Update brand-tokens.json or the platform files.`);
  process.exit(1);
}