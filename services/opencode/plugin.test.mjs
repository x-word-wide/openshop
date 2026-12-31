import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { OpenCode } from "@opencode/sdk";
import { openShopPlugin } from "./plugin.mjs";
import { createHost } from "./host.mjs";
import { TOOLS } from "../mcp/server.mjs";

test("host creates and plugin registers all tools", async () => {
  await mkdir("/tmp/openshop-opencode-test", { recursive: true });
  const host = await createHost();
  try {
    const session = await host.sessions.create({ location: { directory: "/tmp/openshop-opencode-test" } });
    assert.ok(session.id, "session id");
    // Plugins load lazily on first prompt.
    await host.sessions.prompt({ sessionID: session.id, text: "hi" }).catch(() => {});
    // Plugin list via the embedded host: registered plugin id.
    const listed = await host.plugin.list({ location: { directory: "/tmp/openshop-opencode-test" } }).catch(() => null);
    assert.ok(listed && listed.data.some((p) => p.id === "openshop"), `plugin list: ${JSON.stringify(listed)}`);
    console.log("plugins:", JSON.stringify(listed));
  } finally {
    await host.close();
  }
});

test("TOOLS retained as single source of truth", () => {
  assert.equal(TOOLS.length, 31);
});

test("plugin registers executable tools: parse runs, gate blocks unconfirmed confirm", async () => {
  const registered = [];
  const plugin = openShopPlugin();
  await plugin.setup({
    tool: { transform: (fn) => fn({ add: (t) => registered.push(t) }) },
  });
  const byName = new Map(registered.map((t) => [t.name, t]));
  assert.equal(registered.length, 31);
  const parsed = JSON.parse((await byName.get("openshop_parse_deal").execute(
    { text: "@kemi designs a logo for @tunde for ₦50,000, split 50/50" },
  )).content);
  assert.equal(parsed.amountKobo, "5000000");
  await assert.rejects(
    () => byName.get("openshop_confirm_agreement").execute({ confirmToken: "x" }),
    /confirmed/i,
  );
});
