// Integer kobo formatter (build plan UI §4.1 / §2.1).
//
// Money is stored on-chain as an integer number of kobo and is rendered from that integer
// — never rounded, never paraphrased, never converted through floating point. Display
// divides by 100; the unit is always shown.

export type Kobo = bigint | number | string;

function toBigInt(v: Kobo): bigint {
  return typeof v === "bigint" ? v : BigInt(v);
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

/** Parse a human-typed naira amount into integer kobo ("1842.5" -> 184250n). */
export function nairaToKobo(naira: string): bigint {
  const n = Number(naira);
  if (!Number.isFinite(n) || n <= 0) return 0n;
  return BigInt(Math.round(n * 100));
}

export function truncateAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 2) return addr;
  return `${addr.slice(0, chars + 2)}…${addr.slice(-chars)}`;
}

export function truncateHash(hash: string, chars = 8): string {
  if (hash.length <= chars * 2 + 2) return hash;
  return `${hash.slice(0, chars + 2)}…${hash.slice(-chars)}`;
}
