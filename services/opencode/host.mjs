// In-process OpenCode host: assembles the server + HTTP router in memory.
// No `opencode serve` child process, no listener, no network hop. Requires
// Node >= 24 (the SDK uses `await using`).
import { OpenCode } from "@opencode/sdk";
import { openShopPlugin } from "./plugin.mjs";

export async function createHost({ directory, config, pluginDeps, instructions } = {}) {
  const cfg = { ...(config ?? {}) };
  if (instructions) cfg.instructions = instructions;
  return OpenCode.create({
    plugins: [openShopPlugin(pluginDeps)],
    ...(Object.keys(cfg).length ? { config: { content: JSON.stringify(cfg) } } : {}),
    log: {
      level: process.env.OPENCODE_LOG_LEVEL ?? "warn",
      emit: (entry) => console.error(entry.message, entry.attributes, entry.cause),
    },
  });
}

export async function createSession(host, { directory, model, title } = {}) {
  return host.sessions.create({
    ...(directory ? { location: { directory } } : {}),
    ...(model ? { model } : {}),
    ...(title ? { title } : {}),
  });
}
