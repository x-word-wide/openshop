"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  decodeEventLog,
  defineChain,
  type Address,
  type Hex,
} from "viem";
import {
  escrowAbi,
  foodbarnAbi,
  CONTRACTS,
  RPC_URL,
  CHAIN_ID,
  nairaToKobo,
  koboToNaira,
  EMPTY_BYTES32,
} from "@/lib/contracts";

type StatusName = "NONE" | "FUNDED" | "DISPUTED" | "SETTLED" | "REFUNDED";

export default function Page() {
  const [account, setAccount] = useState<Address | null>(null);
  const [chainOk, setChainOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [agreement, setAgreement] = useState<{
    status: number;
    fundedAmount: bigint;
    fee: bigint;
    releasedAmount: bigint;
  } | null>(null);

  // form
  const [seller, setSeller] = useState<Address>("0x0000000000000000000000000000000000000000");
  const [amountNaira, setAmountNaira] = useState("9900");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const chain = defineChain({
    id: CHAIN_ID,
    name: "OpenShop",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [RPC_URL] } },
  });

  const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

  const connect = useCallback(async () => {
    if (!window.ethereum) {
      setError("No wallet found. Install MetaMask.");
      return;
    }
    try {
      const accounts: string[] = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      setAccount(accounts[0] as Address);
      setChainOk(true);
      setError(null);
    } catch {
      setError("Wallet connection rejected.");
    }
  }, []);

  const walletClient = useCallback(() => {
    return createWalletClient({
      chain,
      transport: custom(window.ethereum),
    });
  }, []);

  async function createAgreement() {
    if (!account) return connect();
    setBusy(true);
    setError(null);
    try {
      const amount = nairaToKobo(amountNaira);
      const milestone = {
        amount,
        dueDateHash: EMPTY_BYTES32,
        proofHash: EMPTY_BYTES32,
        released: false,
      };
      const hash = await walletClient().writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account,
        args: [
          account,
          seller,
          [milestone],
          BigInt(feeBps),
          BigInt(Number(windowDays) * 86400),
          EMPTY_BYTES32,
        ],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      // decode the Created event to surface the agreementId
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (decoded.eventName === "Created") {
            const args = decoded.args as unknown as { agreementId: Hex };
            setAgreementId(args.agreementId);
            break;
          }
        } catch {
          /* not the Created log */
        }
      }
    } catch (e: any) {
      setError(e?.message ?? "createAgreement failed");
    } finally {
      setBusy(false);
    }
  }

  const loadAgreement = useCallback(async (id: Hex) => {
    try {
      const [fundedAmount, fee, releasedAmount, status] = await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "fundedAmountOf",
          args: [id],
        }),
        publicClient.readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "feeOf",
          args: [id],
        }),
        publicClient.readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "releasedAmountOf",
          args: [id],
        }),
        publicClient.readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "statusOf",
          args: [id],
        }),
      ]);
      setAgreement({
        fundedAmount: fundedAmount as bigint,
        fee: fee as bigint,
        releasedAmount: releasedAmount as bigint,
        status: status as number,
      });
    } catch (e: any) {
      setError(e?.message ?? "read failed");
    }
  }, [publicClient]);

  useEffect(() => {
    if (agreementId) loadAgreement(agreementId);
  }, [agreementId, loadAgreement]);

  async function approveMilestone() {
    if (!account || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "approveMilestone",
        account,
        args: [agreementId, 0n, "0x"],
      });
      await loadAgreement(agreementId);
    } catch (e: any) {
      setError(e?.message ?? "approve failed");
    } finally {
      setBusy(false);
    }
  }

  async function raiseDispute() {
    if (!account || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "raiseDispute",
        account,
        args: [agreementId],
      });
      await loadAgreement(agreementId);
    } catch (e: any) {
      setError(e?.message ?? "dispute failed");
    } finally {
      setBusy(false);
    }
  }

  const statusNames: StatusName[] = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED"];

  // ---- FoodBarn ----
  const [fb, setFb] = useState<{
    available: bigint;
    foodPool: bigint;
    foodOnly: bigint;
    pendingFee: bigint;
  } | null>(null);
  const [fbMark, setFbMark] = useState("5000");

  async function loadFoodBarn() {
    if (!account) return;
    try {
      const bal = (await publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "balanceOf",
        args: [account],
      })) as [bigint, bigint, bigint, bigint];
      setFb({ available: bal[0], foodPool: bal[1], foodOnly: bal[2], pendingFee: bal[3] });
    } catch (e: any) {
      setError(e?.message ?? "foodbarn read failed");
    }
  }

  async function markBoxes() {
    if (!account) return;
    setBusy(true);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "markBoxes",
        account,
        args: [nairaToKobo(fbMark)],
      });
      await loadFoodBarn();
    } catch (e: any) {
      setError(e?.message ?? "mark failed");
    } finally {
      setBusy(false);
    }
  }

  async function refundFoodBarn() {
    if (!account) return;
    setBusy(true);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "refund",
        account,
        args: [],
      });
      await loadFoodBarn();
    } catch (e: any) {
      setError(e?.message ?? "refund failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl p-6 font-sans">
      <header className="flex items-center justify-between border-b border-line pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">OpenShop</h1>
        {account ? (
          <button
            onClick={() => setAccount(null)}
            className="rounded-lg border border-line px-3 py-1.5 font-mono text-sm text-ink-2"
          >
            {account.slice(0, 6)}…{account.slice(-4)}
          </button>
        ) : (
          <button
            onClick={connect}
            className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white"
          >
            Connect wallet
          </button>
        )}
      </header>

      {!chainOk && (
        <p className="mt-4 text-sm text-ink-2">
          Connect a wallet on chain {CHAIN_ID} (point <code>NEXT_PUBLIC_RPC_URL</code> at
          an Anvil node, or set <code>NEXT_PUBLIC_CHAIN_ID=84532</code> for Base Sepolia).
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}

      {true && (
        <section className="mt-6 rounded-xl border border-line bg-white p-5">
          <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">
            New deal
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-4">
            <label className="text-sm">
              <span className="block text-ink-2">Seller address</span>
              <input
                value={seller}
                onChange={(e) => setSeller(e.target.value as Address)}
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-ink-2">Amount (NGN)</span>
              <input
                value={amountNaira}
                onChange={(e) => setAmountNaira(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-ink-2">Fee (bps, 100 = 1%)</span>
              <input
                value={feeBps}
                onChange={(e) => setFeeBps(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
              />
            </label>
            <label className="text-sm">
              <span className="block text-ink-2">Dispute window (days)</span>
              <input
                value={windowDays}
                onChange={(e) => setWindowDays(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
              />
            </label>
          </div>
          <button
            onClick={createAgreement}
            disabled={busy || !account}
            className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy ? "Signing…" : "Create agreement"}
          </button>
        </section>
      )}

      {agreementId && agreement && (
        <section className="mt-6 rounded-xl border border-line bg-white p-5">
          <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">Deal room</h2>
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{agreementId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-2">Funded (kobo)</dt>
              <dd className="font-mono">{agreement.fundedAmount.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Fee (kobo)</dt>
              <dd className="font-mono">{agreement.fee.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Released (kobo)</dt>
              <dd className="font-mono">{agreement.releasedAmount.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Status</dt>
              <dd className="font-mono">{statusNames[agreement.status] ?? agreement.status}</dd>
            </div>
          </dl>
          <div className="mt-4 flex gap-3">
            <button
              onClick={approveMilestone}
              disabled={busy || !account}
              className="rounded-lg border border-positive px-4 py-2 text-sm font-medium text-positive disabled:opacity-50"
            >
              Approve milestone
            </button>
            <button
              onClick={raiseDispute}
              disabled={busy || !account}
              className="rounded-lg border border-negative px-4 py-2 text-sm font-medium text-negative disabled:opacity-50"
            >
              Raise dispute
            </button>
          </div>
        </section>
      )}

      {true && (
        <section className="mt-6 rounded-xl border border-line bg-white p-5">
          <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">
            FoodBarn
          </h2>
          <div className="mt-4 flex items-center gap-3">
            <input
              value={fbMark}
              onChange={(e) => setFbMark(e.target.value)}
              placeholder="Mark amount (NGN)"
              className="w-48 rounded-lg border border-line px-3 py-2 font-mono text-sm"
            />
            <button
              onClick={markBoxes}
              disabled={busy || !account}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Mark boxes
            </button>
            <button
              onClick={loadFoodBarn}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2"
            >
              Load balance
            </button>
            <button
              onClick={refundFoodBarn}
              disabled={busy || !account}
              className="rounded-lg border border-negative px-4 py-2 text-sm font-medium text-negative disabled:opacity-50"
            >
              Refund unused
            </button>
          </div>
          {fb && (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-ink-2">Available (kobo)</dt>
                <dd className="font-mono">{fb.available.toString()}</dd>
              </div>
              <div>
                <dt className="text-ink-2">Food pool (kobo)</dt>
                <dd className="font-mono">{fb.foodPool.toString()}</dd>
              </div>
              <div>
                <dt className="text-ink-2">Food-only (kobo)</dt>
                <dd className="font-mono">{fb.foodOnly.toString()}</dd>
              </div>
              <div>
                <dt className="text-ink-2">Pending fee (kobo)</dt>
                <dd className="font-mono">{fb.pendingFee.toString()}</dd>
              </div>
            </dl>
          )}
        </section>
      )}

      <footer className="mt-10 border-t border-line pt-4 text-xs text-ink-2">
        <p>
          {koboToNaira(9900n)} reference. Money moves only after Anchor attestation +
          2-of-N signatures; the chain is the single source of truth.
        </p>
      </footer>
    </main>
  );
}
