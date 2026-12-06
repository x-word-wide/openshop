import {
  keccak256,
  toHex,
  stringToBytes,
  pad,
  bytesToHex,
  concat,
  numberToHex,
  type Hex,
} from "viem";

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

/// Stake blind-commitment hash — matches StakeMarketFactory.commitmentHash's
/// keccak256(abi.encodePacked(marketId, direction, amount, salt, kycNullifier)).
export function commitmentHash(
  marketId: Hex,
  direction: boolean,
  amount: bigint,
  salt: Hex,
  nullifier: Hex,
): Hex {
  return keccak256(
    concat([
      marketId,
      direction ? "0x01" : "0x00",
      numberToHex(amount, { size: 32 }),
      salt,
      nullifier,
    ]),
  );
}

/** A random 32-byte salt for blind commitments. */
export function randomBytes32(): Hex {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return bytesToHex(b);
}

/// BidCircle sealed-bid commitment: keccak256(abi.encodePacked(discount, salt)).
export function discountCommitment(discount: bigint, salt: Hex): Hex {
  return keccak256(concat([numberToHex(discount, { size: 32 }), salt]));
}
