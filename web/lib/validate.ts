import { isAddress, type Address } from "viem";

/// Shared form validation for money and chain inputs. Money is parsed to integer kobo
/// with string arithmetic - never floating point.

/// "1842.5" -> 184250n. Returns null when invalid or zero/negative.
export function parseNairaKobo(raw: string): bigint | null {
  const s = raw.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const kobo = BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
  return kobo > 0n ? kobo : null;
}

/// Strict positive integer from a text field. Returns null on garbage or out-of-range.
export function parseWholeNumber(
  raw: string,
  opts: { min?: number | bigint; max?: number | bigint } = {},
): bigint | null {
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return null;
  const n = BigInt(s);
  if (opts.min != null && n < BigInt(opts.min)) return null;
  if (opts.max != null && n > BigInt(opts.max)) return null;
  return n;
}

/// Parse an EVM address; returns the trimmed address or null when malformed / zero.
export function parseAddress(raw: string, opts: { allowZero?: boolean } = {}): Address | null {
  const s = raw.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) return null;
  if (!opts.allowZero && /^0x0{40}$/.test(s)) return null;
  return isAddress(s, { strict: false }) ? (s as Address) : null;
}

/// Parse a bytes32 hex id.
export function parseBytes32(raw: string): `0x${string}` | null {
  const s = raw.trim();
  return /^0x[0-9a-fA-F]{64}$/.test(s) ? (s as `0x${string}`) : null;
}

/// Parse a positive decimal token amount to the given decimals without floats.
export function parseDecimalUnits(raw: string, decimals: number): bigint | null {
  const s = raw.trim();
  const re = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  if (!re.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const v = BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals));
  return v > 0n ? v : null;
}

/// Human-readable error message from unknown thrown values (viem shortMessage first).
export function errorText(e: unknown, fallback: string): string {
  if (e && typeof e === "object") {
    const anyE = e as { shortMessage?: string; message?: string; reason?: string };
    if (anyE.shortMessage) return anyE.shortMessage;
    if (anyE.reason) return anyE.reason;
    if (anyE.message) return anyE.message.split("\n")[0];
  }
  return fallback;
}
