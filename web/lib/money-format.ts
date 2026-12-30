// Integer kobo formatter (build plan UI §4.1 / §2.1).
//
// Money is stored on-chain as an integer number of kobo and is rendered from that integer
// - never rounded, never paraphrased, never converted through floating point. Display
// divides by 100; the unit is always shown.

export type Kobo = bigint | number | string;

function toBigInt(v: Kobo): bigint {
  if (typeof v === "bigint") return v;
  // Indexer/API payloads sometimes carry JSON numbers; BigInt(1.5) throws and
  // would crash the render. Truncate toward zero - display only, never settlement.
  if (typeof v === "number") return Number.isFinite(v) ? BigInt(Math.trunc(v)) : 0n;
  const s = String(v).trim().replace(/,/g, "");
  if (/^-?\d+$/.test(s)) return BigInt(s);
  if (/^-?\d+\.\d+$/.test(s)) {
    const negative = s.startsWith("-");
    const whole = BigInt(s.replace("-", "").split(".")[0]);
    return negative ? -whole : whole;
  }
  return 0n;
}

/** Crash-proof kobo coercion for indexer/API payloads (garbage/null -> 0n). */
export function safeKobo(v: Kobo | null | undefined): bigint {
  return v == null ? 0n : toBigInt(v);
}

/** "184200" (kobo) -> "1,842" ; "184250" -> "1,842.50". Exact, no float. */
export function koboToNaira(v: Kobo): string {
  const k = toBigInt(v);
  const sign = k < 0n ? "-" : "";
  const abs = k < 0n ? -k : k;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const wholeStr = whole.toLocaleString("en-NG");
  if (frac === 0n) return `${sign}${wholeStr}`;
  return `${sign}${wholeStr}.${frac.toString().padStart(2, "0")}`;
}

/** "184200" (kobo) -> "1,842 NGN". */
export function formatNaira(v: Kobo): string {
  return `${koboToNaira(v)} NGN`;
}

/** Parse a human-typed naira amount into integer kobo ("1842.5" -> 184250n).
 *  Pure string arithmetic - no floating point. Returns 0n when malformed. */
export function nairaToKobo(naira: string): bigint {
  const s = naira.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 0n;
  const [whole, frac = ""] = s.split(".");
  const kobo = BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
  return kobo > 0n ? kobo : 0n;
}

export function truncateAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 2) return addr;
  return `${addr.slice(0, chars + 2)}…${addr.slice(-chars)}`;
}

export function truncateHash(hash: string, chars = 8): string {
  if (hash.length <= chars * 2 + 2) return hash;
  return `${hash.slice(0, chars + 2)}…${hash.slice(-chars)}`;
}
