// Export the Foundry build ABIs into the web + mobile clients.
//
//   node scripts/export-abis.mjs
//
// For every `src/*.sol` contract, copies `out/<Name>.sol/<Name>.json`'s `abi` array to
// `web/abi/<Name>.json` and `mobile/abi/<Name>.json`. Run after `forge build` so the
// clients always match the current source (the clients import these as raw ABI arrays).

import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const targets = ["web", "mobile"];

const srcDir = join(root, "src");
const names = readdirSync(srcDir)
  .filter((f) => f.endsWith(".sol"))
  .map((f) => f.replace(/\.sol$/, ""))
  .sort();

let exported = 0;
for (const name of names) {
  const artifactPath = join(root, "out", `${name}.sol`, `${name}.json`);
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
  if (!artifact.abi) throw new Error(`no abi in ${artifactPath}`);
  for (const t of targets) {
    const outDir = join(root, t, "abi");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, `${name}.json`), JSON.stringify(artifact.abi, null, 2));
  }
  exported += 1;
}

console.log(`exported ${exported} ABIs to ${targets.join(" + ")}/abi`);
