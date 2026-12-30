#!/usr/bin/env node
// Embedded OpenCode host: the agent brain, in-process. No server, no port.
// Usage: OPENCODE_MODEL_ID=… OPENCODE_PROVIDER_ID=… node services/opencode/run.mjs "prompt"
//   PROMPT via argv or stdin. Prints the session id + prompt receipt; the
//   model does the work and calls OpenShop tools through the plugin.
import { createHost, createSession } from "./host.mjs";

const prompt = process.argv[2] ?? (await new Promise((resolve) => {
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => (buf += c));
  process.stdin.on("end", () => resolve(buf.trim()));
}));

if (!prompt) {
  console.error('Usage: node services/opencode/run.mjs "<prompt>"');
  process.exit(2);
}

const model = process.env.OPENCODE_MODEL_ID
  ? { id: process.env.OPENCODE_MODEL_ID, providerID: process.env.OPENCODE_PROVIDER_ID ?? "opencode" }
  : undefined;

const host = await createHost({
  config: process.env.OPENCODE_CONFIG ? JSON.parse(process.env.OPENCODE_CONFIG) : undefined,
  instructions: [new URL("./instructions.md", import.meta.url).pathname],
});
try {
  const session = await createSession(host, { directory: process.env.OPENCODE_DIRECTORY ?? process.cwd(), model });
  console.log("session:", session.id);
  const receipt = await host.sessions.prompt({ sessionID: session.id, text: prompt });
  console.log("prompt receipt:", JSON.stringify(receipt));
} finally {
  await host.close();
}
