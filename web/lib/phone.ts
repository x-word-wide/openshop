// Client-side phone normalization. Mirrors services/restore/store.mjs so what the
// user sees typed ("0803 123 4567", "234-803-123-4567", "tel:+234…") matches what
// the auth server canonicalizes to (`+234…`). The server still validates and
// normalizes every request as the source of truth.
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
  // Nigerian forms -> +234XXXXXXXXXX
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^2340\d{10}$/.test(digits)) return `+234${digits.slice(4)}`;
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  if (!international && /^[789]\d{9}$/.test(digits)) return `+234${digits}`;
  if (/^\d{7,15}$/.test(digits)) return `+${digits}`;
  return null;
}
