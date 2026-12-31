// Test-only: phone normalization parity across services, mobile and web.
import assert from "node:assert";
import { normalizePhone as mobilePhone } from "../src/lib/phone.ts";
import { normalizePhone as webPhone } from "../../web/lib/phone.ts";
import { normalizePhone as serverPhone } from "../../services/restore/store.mjs";

const cases = [
  ["0803 123 4567", "+2348031234567"],
  ["0803-123-4567", "+2348031234567"],
  ["(0803) 123.4567", "+2348031234567"],
  ["+234 803 123 4567", "+2348031234567"],
  ["(+234) 803-123-4567", "+2348031234567"],
  ["+2348031234567", "+2348031234567"],
  ["2348031234567", "+2348031234567"],
  ["23408031234567", "+2348031234567"],
  ["tel:+2348031234567", "+2348031234567"],
  ["002348031234567", "+2348031234567"],
  ["8031234567", "+2348031234567"],
  ["+1 (555) 010-2030", "+15550102030"],
  ["123", null],
  ["not-a-phone", null],
  ["", null],
  [null, null],
  [undefined, null],
];

for (const [input, expected] of cases) {
  assert.strictEqual(mobilePhone(input), expected, `mobile: ${String(input)}`);
  assert.strictEqual(webPhone(input), expected, `web: ${String(input)}`);
  assert.strictEqual(serverPhone(input), expected, `server: ${String(input)}`);
}

console.log("phone normalization: OK (server/mobile/web parity)");
