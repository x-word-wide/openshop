import { keccak256, toHex, stringToBytes, pad, bytesToHex, type Hex } from "viem";

// Privacy/commitment helpers for the deal-kind surfaces. Titles, item descriptions and
// pickup/return codes are stored on-chain as hashes (blind before, transparent after).

/** keccak256 of a UTF-8 string — item/terms/title/description hashes. */
export function hashText(text: string): Hex {
  return keccak256(toHex(text));
}

/** A human code ("PICK-4821") as a 32-byte value (left-aligned, right-padded). */
export function codeToBytes32(code: string): Hex {
  return bytesToHex(pad(stringToBytes(code), { size: 32 }));
}

/** On-chain code hash: keccak256(bytes32(code)) == keccak256(abi.encodePacked(code)). */
export function hashCode(code: string): Hex {
  return keccak256(codeToBytes32(code));
}
