"use client";

import { encodeAbiParameters } from "viem";
import {
  createCredential,
  parseCredentialPublicKey,
  sign as webauthnSign,
  parseSignature,
} from "webauthn-p256";

/// Passkey (WebAuthn / P-256) client for `OpenShopAccount`'s Daimo-style signer.
///
/// The account stores a P-256 public key as `(passkeyX, passkeyY)` — full 32-byte
/// coordinates (see `OpenShopAccount.setPasskey` + `test/OpenShopAccount.t.sol`). A
/// passkey-signed UserOperation carries `0x01 || abi.encode(PasskeySignature)` where
/// `PasskeySignature = { authenticatorData, clientDataJSON, challengeLocation,
/// responseTypeLocation, r, s }`.
///
/// This module only does client-side WebAuthn crypto (create credential + produce the
/// signature bytes). Submitting the UserOperation (bundler/factory/paymaster) is the
/// account SDK's job, not this file's.

export type PasskeyCredential = {
  id: string; // base64url credential id (what `webauthn-p256` signs with)
  x: bigint; // full P-256 x coordinate → passkeyX
  y: bigint; // full P-256 y coordinate → passkeyY
};

function isBrowser() {
  return typeof window !== "undefined" && !!window.navigator?.credentials;
}

/// Create a P-256 WebAuthn credential. Returns its id + full `(x, y)` public key, ready to
/// pass to `OpenShopAccount.setPasskey(x, y)` (owner-only).
export async function createPasskey(name = "OpenShop"): Promise<PasskeyCredential> {
  if (!isBrowser()) throw new Error("WebAuthn is unavailable in this context");
  const credential = await createCredential({ name });
  // `webauthn-p256` types `response` as the base AuthenticatorResponse; the concrete
  // creation response is AuthenticatorAttestationResponse, which carries getPublicKey().
  // TS lib.dom now types getPublicKey() as Uint8Array<ArrayBuffer>; webauthn-p256 wants
  // ArrayBuffer (same bytes) — go through unknown to dodge the narrowed-never intersection.
  const pubKey = (credential.raw.response as AuthenticatorAttestationResponse).getPublicKey() as unknown;
  const buf = pubKey instanceof Uint8Array
    ? pubKey.slice().buffer
    : (pubKey as ArrayBuffer);
  const { x, y } = await parseCredentialPublicKey(buf);
  return { id: credential.id, x, y };
}

/// Produce the on-chain passkey signature for a userOpHash: `0x01 || abi.encode(…)`.
/// `webauthn-p256` normalises `s` to the low-S form, which the contract requires
/// (`s > n/2` is rejected as malleable).
export async function signPasskeyUserOp(
  credentialId: string,
  userOpHash: `0x${string}`,
): Promise<`0x${string}`> {
  if (!isBrowser()) throw new Error("WebAuthn is unavailable in this context");
  const { signature, webauthn } = await webauthnSign({ credentialId, hash: userOpHash });
  const { r, s } = parseSignature(signature);

  const encoded = encodeAbiParameters(
    [
      { type: "bytes" }, // authenticatorData
      { type: "string" }, // clientDataJSON
      { type: "uint256" }, // challengeLocation  (byte offset of `"challenge"`)
      { type: "uint256" }, // responseTypeLocation (byte offset of `"type"`)
      { type: "uint256" }, // r
      { type: "uint256" }, // s
    ],
    [
      webauthn.authenticatorData,
      webauthn.clientDataJSON,
      BigInt(webauthn.challengeIndex),
      BigInt(webauthn.typeIndex),
      r,
      s,
    ],
  );

  return `0x01${encoded.slice(2)}` as `0x${string}`;
}
