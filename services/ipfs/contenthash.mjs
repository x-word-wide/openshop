// OpenShop IPFS storefront pinning (build plan §4.2/§4.28) — the off-chain half of the
// `contenthash` written to the Resolver. EIP-1577 contenthash encoding + a thin pin
// client. `pin` is injected (Pinata / IPFS HTTP API / a local daemon); the deterministic
// fallback makes the module testable offline.
import crypto from 'node:crypto';

/// EIP-1577 IPFS contenthash: 0xe3 (IPFS proto) || single-byte length || CID bytes.
export function ipfsContenthash(cidBytes) {
  const buf = Buffer.isBuffer(cidBytes) ? cidBytes : Buffer.from(cidBytes);
  const out = Buffer.alloc(2 + buf.length);
  out[0] = 0xe3; // IPFS
  out[1] = buf.length; // single-byte length (< 128 bytes)
  buf.copy(out, 2);
  return '0x' + out.toString('hex');
}

/// Pin a storefront (object or string) and return the on-chain `contenthash`. `pin` is an
/// optional async `(json) => Buffer` returning the raw CID bytes (CIDv1).
export async function pinStorefront(content, pin) {
  const data = typeof content === 'string' ? content : JSON.stringify(content);
  const cidBytes = pin ? await pin(data) : crypto.createHash('sha256').update(data).digest();
  return { contenthash: ipfsContenthash(cidBytes), cidBytes };
}

export default { ipfsContenthash, pinStorefront };
