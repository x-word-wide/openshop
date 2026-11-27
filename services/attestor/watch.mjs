// Watcher: poll for an inbound credit, then attest + credit the escrow. This is the
// "re-query Anchor, never trust the webhook" loop from the plan (§4.5). The inbound
// source is injectable so the loop is testable without a live funded transfer.
import { anchor } from '../anchor/anchor-client.mjs';
import { attestAndCredit } from './attestor.mjs';

function isCredit(tx, amountKobo) {
  const a = tx?.attributes ?? {};
  // Anchor credits are positive amounts on a DepositAccount; match on amount.
  const amt = a.amount ?? a.value;
  return amt !== undefined && BigInt(amt) >= BigInt(amountKobo) && /credit/i.test(a.type ?? '');
}

export async function watchForFunding({
  accountId,
  agreementId,
  amountKobo,
  receiptNonce,
  expiry,
  mirror,
  chainId,
  attestorPks,
  senderPk,
  rpcUrl,
  inboundSource, // async () => ({ reference } | null), injectable for tests
  pollMs = 2000,
  maxPolls = 30,
}) {
  const source =
    inboundSource ??
    (async () => {
      const txs = await anchor.listTransactions(accountId);
      const credit = (txs?.data ?? []).find((t) => isCredit(t, amountKobo));
      return credit ? { reference: credit.id } : null;
    });

  for (let i = 0; i < maxPolls; i++) {
    const credit = await source();
    if (credit) {
      const { hash } = await attestAndCredit({
        rpcUrl, mirror, agreementId, amountKobo, receiptNonce, expiry,
        attestorPks, senderPk, chainId,
      });
      return { detected: credit, hash, polls: i + 1 };
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return null;
}
