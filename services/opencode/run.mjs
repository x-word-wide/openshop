#!/usr/bin/env node
// Embedded OpenCode host: the agent brain, in-process. No server, no port.
// Usage: OPENCODE_MODEL_ID=… OPENCODE_PROVIDER_ID=… node services/opencode/run.mjs "<prompt>"
//   PROMPT via argv or stdin. Prints the session id, then waits for the session to
//   go idle (prompt → tools → final answer) and prints the assistant's transcript:
//   final text plus every OpenShop tool call it made. Exit 0 = completed, 1 = error.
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

// Model selection: the hoster's config (OPENCODE_CONFIG) defines providers;
// the env vars pick one. Defaults to OpenCode's free hosted model
// (`opencode/deepseek-v4.1-flash-free`) so the SDK works with no API key —
// set OPENCODE_MODEL_ID / OPENCODE_PROVIDER_ID for a paid or local model.
const model = {
  id: process.env.OPENCODE_MODEL_ID ?? "deepseek-v4.1-flash-free",
  providerID: process.env.OPENCODE_PROVIDER_ID ?? "opencode",
};

const host = await createHost({
  config: process.env.OPENCODE_CONFIG ? JSON.parse(process.env.OPENCODE_CONFIG) : undefined,
  instructions: [new URL("./instructions.md", import.meta.url).pathname],
});
try {
  const session = await createSession(host, { directory: process.env.OPENCODE_DIRECTORY ?? process.cwd(), model });
  console.log("session:", session.id);
  const receipt = await host.sessions.prompt({ sessionID: session.id, text: prompt });
  console.log("prompt receipt:", JSON.stringify(receipt));

  // Wait for the session to finish: prompt → tool calls → final answer.
  await host.sessions.wait({ sessionID: session.id });

  const messages = await host.sessions.context({ sessionID: session.id });
  const assistant = messages.filter((m) => m.type === "assistant");
  // The last assistant message is the final answer; earlier ones are tool
  // round-trips. Print tool calls across the whole run, then the final text.
  const toolCalls = [];
  for (const m of assistant) {
    for (const part of m.content ?? []) {
      if (part.type === "tool") toolCalls.push(part);
    }
  }
  for (const call of toolCalls) {
    const state = call.state;
    const marker = state?.status === "error" ? "✗" : "✓";
    console.log(`${marker} tool: ${call.name}  (${state?.status ?? "?"})`);
    if (state?.input && typeof state.input === "object") console.log(`    input: ${JSON.stringify(state.input)}`);
    if (state?.status === "error") console.log(`    error: ${JSON.stringify(state.error)}`);
    if (state?.status === "completed" && state.content) {
      for (const c of state.content) {
        console.log(`    → ${c.type}: ${typeof c.text === "string" ? c.text.slice(0, 300) : JSON.stringify(c).slice(0, 300)}`);
      }
    }
  }
  const last = assistant.at(-1);
  const finalText = (last?.content ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
  console.log("--- final answer ---");
  console.log(finalText || "(no final text)");
  console.log("--- end ---");
  process.exit(finalText ? 0 : 1);
} finally {
  await host.close();
}
