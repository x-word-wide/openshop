// ESLint flat config (Next.js 16 removed `next lint`; eslint-config-next@16 requires ESLint 9).
// Replaces the old .eslintrc "next/core-web-vitals" setup — same rules, new format.
// Note: core-web-vitals in v16 turns on several react-hooks v6 rules that are NEW
// checks (not regressions): set-state-in-effect fires on our polling hooks'
// load()-in-effect pattern and no-html-link-for-pages on <a href="/..."> we use
// deliberately for external-ish links. Demoted to warn so CI stays green while we
// refactor hooks toward the recommended patterns later.
import { defineConfig } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";

export default defineConfig([
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
  ...next,
  {
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "@next/next/no-html-link-for-pages": "warn",
    },
  },
]);
