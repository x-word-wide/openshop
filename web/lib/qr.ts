// Minimal QR encoder — byte mode, ECC level L, versions 1–9 (single RS block each;
// enough for handover codes and short URLs). Deterministic, dependency-free.
//
// Extracted from components/deal/HandoverCode.tsx so it can be tested with plain
// node (type-stripping) — the component stays a thin renderer.

/// Data codeword capacity (ECC level L) per version, v1..v9.
export const DATA_CAPACITY_L = [0, 19, 34, 55, 80, 108, 136, 156, 194, 232];
/// EC codewords per version (ECC level L), v1..v9 — single block for all of these.
export const EC_CODEWORDS_L = [0, 7, 10, 15, 20, 26, 18, 20, 24];

/// Alignment-pattern centre coordinates per version (v1 has none).
export const ALIGNMENT: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
};

/// Pick the smallest version (1–9) that fits `byteLen` bytes in byte mode, ECC L.
export function versionFor(byteLen: number): number {
  for (let v = 1; v <= 9; v += 1) {
    if (byteLen <= DATA_CAPACITY_L[v]) return v;
  }
  throw new Error(`payload too large for QR v1–9 L (${byteLen} bytes)`);
}

// --- GF(256) arithmetic (primitive polynomial 0x11d) ---
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/// Reed–Solomon remainder: data·x^ecLen mod g(x), g = (x−α^0)…(x−α^(ecLen−1)).
export function reedSolomon(data: number[], ecLen: number): number[] {
  let gen = [1]; // highest-degree-first
  for (let i = 0; i < ecLen; i += 1) {
    const next = Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] ^= gfMul(gen[j], EXP[i]); // × α^i
      next[j + 1] ^= gen[j]; // × x
    }
    gen = next;
  }
  const remainder = Array(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let j = 0; j < ecLen; j += 1) remainder[j] ^= gfMul(gen[j + 1], factor);
  }
  return remainder;
}

// --- mask patterns ---
export function maskFn(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

/// Format-info bits for ECC level L (01) + mask: BCH(15,5), generator 0x537, XOR 0x5412.
export function formatBits(eccLevel: number, mask: number): number {
  const data = (eccLevel << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = ((rem << 1) ^ ((rem >>> 9) * 0x537)) & 0x3ff;
  return ((data << 10) | rem) ^ 0x5412;
}

/// Encode `text` (UTF-8 bytes) into a QR matrix. Returns { size, modules }.
export function qrMatrix(text: string): { size: number; modules: boolean[][] } {
  const data = Array.from(new TextEncoder().encode(text));
  const version = versionFor(data.length);
  const size = version * 4 + 17;

  // --- bitstream: mode + count + data + terminator + pad ---
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(data.length, 8); // v1–9 byte-mode count indicator is 8 bits
  for (const b of data) push(b, 8);
  const capacityBits = DATA_CAPACITY_L[version] * 8;
  push(0, Math.min(4, capacityBits - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    dataBytes.push(byte);
  }
  const pad = [0xec, 0x11];
  let p = 0;
  while (dataBytes.length < DATA_CAPACITY_L[version]) dataBytes.push(pad[p++ % 2]);

  // --- ECC ---
  const ec = reedSolomon(dataBytes, EC_CODEWORDS_L[version]);

  // --- function patterns ---
  const modules: (boolean | null)[][] = Array.from({ length: size }, () => Array(size).fill(null));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const setFn = (r: number, c: number, on: boolean) => {
    modules[r][c] = on;
    reserved[r][c] = true;
  };

  // finder patterns + separators
  const finder = (r: number, c: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inRing =
          dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(rr, cc, inRing);
      }
    }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);

  // timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // alignment patterns (v2+)
  for (const r of ALIGNMENT[version]) {
    for (const c of ALIGNMENT[version]) {
      if (reserved[r][c]) continue; // overlaps a finder
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // format-info areas (reserved now; real bits written after masking)
  for (let i = 0; i < 9; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  setFn(size - 8, 8, true); // dark module

  // --- data placement (zigzag, two-column strips, bottom-right → top-left) ---
  const allBytes = [...dataBytes, ...ec];
  const dataBits: number[] = [];
  for (const b of allBytes) {
    for (let i = 7; i >= 0; i -= 1) dataBits.push((b >>> i) & 1);
  }
  let bitIndex = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1; // skip the timing column
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (reserved[row][c]) continue;
        const bit = bitIndex < dataBits.length ? dataBits[bitIndex] : 0;
        bitIndex += 1;
        modules[row][c] = bit === 1;
      }
    }
    upward = !upward;
  }

  // --- masking: try all 8, keep the lowest-penalty candidate ---
  let best: boolean[][] | null = null;
  let bestPenalty = Infinity;
  let bestMask = 0;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row, r) =>
      row.map((on, c) =>
        reserved[r][c] ? Boolean(on) : Boolean(on) !== maskFn(mask, r, c),
      ),
    );
    const penalty = penaltyScore(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = candidate;
      bestMask = mask;
    }
  }

  const final = best as boolean[][];
  writeFormatInfo(final, size, bestMask);
  return { size, modules: final };
}

function penaltyScore(m: boolean[][], size: number): number {
  let penalty = 0;
  const checkLine = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i < size; i += 1) {
      if (get(i) === get(i - 1)) {
        run += 1;
      } else {
        if (run >= 5) penalty += run - 2;
        run = 1;
      }
    }
    if (run >= 5) penalty += run - 2;
  };
  for (let r = 0; r < size; r += 1) checkLine((i) => m[r][i]);
  for (let c = 0; c < size; c += 1) checkLine((i) => m[i][c]);
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) penalty += 3;
    }
  }
  return penalty;
}

function writeFormatInfo(m: boolean[][], size: number, mask: number) {
  const format = formatBits(0b01, mask); // ECC level L
  const bit = (i: number) => ((format >>> (14 - i)) & 1) === 1;

  // copy 1: around the top-left finder
  const positions: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  positions.forEach(([r, c], i) => {
    m[r][c] = bit(i);
  });
  // copy 2: split between the top-right and bottom-left finders
  for (let i = 0; i < 8; i += 1) m[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i += 1) m[size - 15 + i][8] = bit(i);
}
