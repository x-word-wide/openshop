// Client-side phone normalization, mirroring services/restore/store.mjs.
// Accepts local Nigerian forms (0803…, 803…), international `+…`, `00…`,
// `tel:` links and punctuation; returns canonical `+234…` / `+<digits>` or null.
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/^tel:/i, "").trim();
  if (!s) return null;
  const startsPlus = s.startsWith("+");
  let digits = s.replace(/\D/g, "");
  if (!digits) return null;
  let international = startsPlus;
  if (s.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }
  if (!digits) return null;
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^2340\d{10}$/.test(digits)) return `+234${digits.slice(4)}`;
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  if (!international && /^[789]\d{9}$/.test(digits)) return `+234${digits}`;
  if (/^\d{7,15}$/.test(digits)) return `+${digits}`;
  return null;
}
