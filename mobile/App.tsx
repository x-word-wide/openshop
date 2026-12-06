import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Share,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  WalletConnectModal,
  useWalletConnectModal,
} from "@walletconnect/modal-react-native";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  defineChain,
  decodeEventLog,
  type Address,
  type Hex,
} from "viem";
import {
  escrowAbi,
  foodbarnAbi,
  circleAbi,
  slotTradeAbi,
  CONTRACTS,
  CHAIN_ID,
  RPC_URL,
  WC_PROJECT_ID,
  INDEXER_URL,
  MCP_URL,
  WEB_URL,
  nairaToKobo,
  formatKobo,
  shortAddress,
  EMPTY_BYTES32,
} from "./src/contracts";
import {
  decodeSignPayload,
  partyRole,
  payloadFromLink,
  toCreateAgreementArgs,
  verifyPayload,
  type SignPayload,
  type VerifyResult,
} from "./src/agreement-link";
import { fetchWallet, type WalletSnapshot } from "./src/indexer";

const chain = defineChain({
  id: CHAIN_ID,
  name: "OpenShop",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

const statusNames = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED"];
const slotStatusNames = ["OPEN", "BID", "ACCEPTED", "DECLINED", "FROZEN"];

export default function App() {
  const { open, provider, isConnected, address } = useWalletConnectModal();
  const account = (address ?? "") as Address;

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seller, setSeller] = useState("0x000000000000000000000000000000000000dEaD");
  const [amountNaira, setAmountNaira] = useState("9900");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [agreement, setAgreement] = useState<{
    status: number;
    fundedAmount: bigint;
    fee: bigint;
    releasedAmount: bigint;
  } | null>(null);

  const [fb, setFb] = useState<{ available: bigint; foodPool: bigint; foodOnly: bigint; pendingFee: bigint } | null>(null);
  const [fbMark, setFbMark] = useState("5000");

  const [circleState, setCircleState] = useState<{
    cycle: bigint; collected: bigint; capacity: bigint; contribution: bigint; totalPaidOut: bigint; hasTaken: boolean;
  } | null>(null);

  const [potState, setPotState] = useState<{ unitTarget: bigint; currentPot: bigint; unlockedUnits: bigint } | null>(null);
  const [potAmount, setPotAmount] = useState("5000");

  const [slotBalance, setSlotBalance] = useState<bigint | null>(null);
  const [slotId, setSlotId] = useState("");
  const [slotAsk, setSlotAsk] = useState("");
  const [slot, setSlot] = useState<{ seller: Address; askPrice: bigint; bidder: Address; bid: bigint; bidFee: bigint; status: number } | null>(null);

  // BYO-AI sign link (what the user's assistant returns after they confirm).
  const [signInput, setSignInput] = useState("");
  const [signPayload, setSignPayload] = useState<SignPayload | null>(null);
  const [signCheck, setSignCheck] = useState<VerifyResult | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [signedTx, setSignedTx] = useState<string | null>(null);

  // OpenShop indexer view (wallet balance + activity feed).
  const [walletSnap, setWalletSnap] = useState<WalletSnapshot | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  function walletClient() {
    return createWalletClient({ chain, transport: custom(provider as any) });
  }

  function requireReady() {
    if (!isConnected || !provider) {
      setError("Connect a wallet first.");
      return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- BYO-AI sign link

  function inspectLink(raw: string) {
    setSignError(null);
    setSignedTx(null);
    setSignPayload(null);
    setSignCheck(null);
    const encoded = payloadFromLink(raw);
    if (!encoded) {
      if (raw.trim()) {
        setSignError("That is not an OpenShop sign link. It should contain #<payload>.");
      }
      return;
    }
    try {
      const payload = decodeSignPayload(encoded);
      const check = verifyPayload(payload, { escrow: CONTRACTS.escrow });
      setSignPayload(payload);
      setSignCheck(check);
      if (!check.ok) setSignError(check.reason ?? "This link could not be verified.");
    } catch (e: any) {
      setSignError(e?.message ?? "Could not read the sign link.");
    }
  }

  async function signPrepared() {
    if (!requireReady()) return;
    if (!signPayload || !signCheck?.ok) {
      setSignError("Verify the link before signing.");
      return;
    }
    if (!partyRole(signPayload, account)) {
      setSignError("This link is for a different wallet. Connect the buyer or seller wallet.");
      return;
    }
    setBusy(true);
    setSignError(null);
    setSignedTx(null);
    try {
      const hash = await walletClient().writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account,
        args: toCreateAgreementArgs(signPayload.request),
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (d.eventName === "Created") {
            created = (d.args as any).agreementId as Hex;
            break;
          }
        } catch {}
      }
      setSignedTx(hash);
      if (created) {
        setAgreementId(created);
        await loadAgreement(created);
      }
    } catch (e: any) {
      setSignError(e?.shortMessage ?? e?.message ?? "createAgreement failed");
    } finally {
      setBusy(false);
    }
  }

  async function shareAgent() {
    try {
      await Share.share({
        message:
          "Bring your own AI to OpenShop.\n" +
          `MCP endpoint: ${MCP_URL}\n` +
          `Web app: ${WEB_URL}\n\n` +
          "Ask your assistant to draft an agreement, approve it when it shows the preview, then " +
          "open the sign link it returns. Your wallet signs — no keys are shared.",
      });
    } catch {}
  }

  // ---------------------------------------------------------------- indexer wallet view

  async function loadWallet(who: string = account) {
    if (!who) return;
    setWalletBusy(true);
    setWalletError(null);
    try {
      setWalletSnap(await fetchWallet(who));
    } catch (e: any) {
      setWalletError(e?.message ?? "Could not reach the OpenShop indexer.");
    } finally {
      setWalletBusy(false);
    }
  }

  // Deep links: openshop://sign#<payload> or a pasted https sign link.
  useEffect(() => {
    let active = true;
    Linking.getInitialURL()
      .then((url) => {
        if (!active || !url) return;
        setSignInput(url);
        inspectLink(url);
      })
      .catch(() => {});
    const subscription = Linking.addEventListener("url", ({ url }) => {
      setSignInput(url);
      inspectLink(url);
    });
    return () => {
      active = false;
      subscription.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isConnected && account) {
      loadWallet(account);
    } else {
      setWalletSnap(null);
      setWalletError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, account]);

  const signRole = signPayload ? partyRole(signPayload, account) : null;

  async function createAgreement() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      const amount = nairaToKobo(amountNaira);
      const milestone = { amount, dueDateHash: EMPTY_BYTES32, proofHash: EMPTY_BYTES32, released: false };
      const hash = await walletClient().writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account,
        args: [account, seller as Address, [milestone], BigInt(feeBps), BigInt(Number(windowDays) * 86400), EMPTY_BYTES32],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (d.eventName === "Created") {
            const id = (d.args as any).agreementId as Hex;
            setAgreementId(id);
            await loadAgreement(id);
            break;
          }
        } catch {}
      }
    } catch (e: any) {
      setError(e?.message ?? "createAgreement failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadAgreement(id: Hex) {
    try {
      const [fundedAmount, fee, releasedAmount, status] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "fundedAmountOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "feeOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "releasedAmountOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "statusOf", args: [id] }),
      ]);
      setAgreement({ fundedAmount: fundedAmount as bigint, fee: fee as bigint, releasedAmount: releasedAmount as bigint, status: status as number });
    } catch (e: any) {
      setError(e?.message ?? "read failed");
    }
  }

  async function approveMilestone() {
    if (!requireReady() || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.escrow, abi: escrowAbi, functionName: "approveMilestone", account,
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
    if (!requireReady() || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.escrow, abi: escrowAbi, functionName: "raiseDispute", account,
        args: [agreementId],
      });
      await loadAgreement(agreementId);
    } catch (e: any) {
      setError(e?.message ?? "dispute failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadFoodBarn() {
    if (!isConnected) return;
    try {
      const bal = (await publicClient.readContract({
        address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "balanceOf", args: [account],
      })) as [bigint, bigint, bigint, bigint];
      setFb({ available: bal[0], foodPool: bal[1], foodOnly: bal[2], pendingFee: bal[3] });
    } catch (e: any) {
      setError(e?.message ?? "foodbarn read failed");
    }
  }

  async function markBoxes() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "markBoxes", account,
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
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "refund", account, args: [],
      });
      await loadFoodBarn();
    } catch (e: any) {
      setError(e?.message ?? "refund failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadCircle() {
    if (!isConnected) return;
    try {
      const [cycle, collected, capacity, contribution, totalPaidOut, hasTaken] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "cycle" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "collected" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "capacity" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "contribution" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "totalPaidOut" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "hasTaken", args: [account] }),
      ]);
      setCircleState({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, hasTaken: hasTaken as boolean });
    } catch (e: any) {
      setError(e?.message ?? "circle read failed");
    }
  }

  async function joinCircle() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.circle, abi: circleAbi, functionName: "join", account, args: [],
      });
      await loadCircle();
    } catch (e: any) {
      setError(e?.message ?? "join failed");
    } finally {
      setBusy(false);
    }
  }

  async function settleCircle() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.circle, abi: circleAbi, functionName: "settle", account, args: [],
      });
      await loadCircle();
    } catch (e: any) {
      setError(e?.message ?? "settle failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadPot() {
    try {
      const [unitTarget, currentPot, unlockedUnits] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unitTarget" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "currentPot" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unlockedUnits" }),
      ]);
      setPotState({ unitTarget: unitTarget as bigint, currentPot: currentPot as bigint, unlockedUnits: unlockedUnits as bigint });
    } catch (e: any) {
      setError(e?.message ?? "pot read failed");
    }
  }

  async function contributeToPot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "contributeToPot", account, args: [nairaToKobo(potAmount)],
      });
      await loadPot();
    } catch (e: any) {
      setError(e?.message ?? "contribute failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadSlotBalance() {
    if (!isConnected) return;
    try {
      const b = await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "balances", args: [account] });
      setSlotBalance(b as bigint);
    } catch (e: any) {
      setError(e?.message ?? "slot balance read failed");
    }
  }

  async function loadSlot() {
    try {
      const s = (await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "slots", args: [BigInt(slotId)] })) as [Address, bigint, Address, bigint, bigint, number];
      setSlot({ seller: s[0], askPrice: s[1], bidder: s[2], bid: s[3], bidFee: s[4], status: s[5] });
    } catch (e: any) {
      setError(e?.message ?? "slot read failed");
    }
  }

  async function listSlot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient().writeContract({
        address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "listSlot", account, args: [nairaToKobo(slotAsk)],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: slotTradeAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SlotListed") { setSlotId((d.args as any).slotId.toString()); break; }
        } catch {}
      }
      await loadSlotBalance();
    } catch (e: any) {
      setError(e?.message ?? "list failed");
    } finally {
      setBusy(false);
    }
  }

  async function bidSlot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "bidOnSlot", account, args: [BigInt(slotId)],
      });
      await loadSlot();
      await loadSlotBalance();
    } catch (e: any) {
      setError(e?.message ?? "bid failed");
    } finally {
      setBusy(false);
    }
  }

  async function acceptSlot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "acceptSlot", account, args: [BigInt(slotId)],
      });
      await loadSlot();
      await loadSlotBalance();
    } catch (e: any) {
      setError(e?.message ?? "accept failed");
    } finally {
      setBusy(false);
    }
  }

  async function declineSlot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "declineSlot", account, args: [BigInt(slotId)],
      });
      await loadSlot();
    } catch (e: any) {
      setError(e?.message ?? "decline failed");
    } finally {
      setBusy(false);
    }
  }

  async function freezeSlot() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient().writeContract({
        address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "freezeSlot", account, args: [BigInt(slotId)],
      });
      await loadSlot();
    } catch (e: any) {
      setError(e?.message ?? "freeze failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <WalletConnectModal
        projectId={WC_PROJECT_ID}
        providerMetadata={{ name: "OpenShop", description: "Programmable escrow on Base", url: "https://openshop.app", icons: [], redirect: { native: "", universal: "" } }}
      />
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>OpenShop</Text>
          {isConnected ? (
            <Text style={styles.address}>{account.slice(0, 6)}…{account.slice(-4)}</Text>
          ) : (
            <Pressable style={styles.primaryBtn} onPress={() => open()}>
              <Text style={styles.primaryBtnText}>Connect wallet</Text>
            </Pressable>
          )}
        </View>

        {!isConnected && (
          <Text style={styles.hint}>
            Connect via WalletConnect on chain {CHAIN_ID}. Set the contracts in src/contracts.ts.
          </Text>
        )}
        {error && <Text style={styles.error}>{error}</Text>}

        <Text style={styles.sectionTitle}>Your AI</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Bring your own assistant</Text>
          <Text style={styles.body}>
            OpenShop ships no model. Connect Claude, ChatGPT or any MCP client; it drafts and
            prepares the deal. You confirm, then sign with this wallet. The assistant never
            holds keys or moves money.
          </Text>
          <Text style={styles.label}>MCP endpoint</Text>
          <Text style={styles.mono} selectable>{MCP_URL}</Text>
          <View style={styles.row}>
            <Pressable style={styles.secondaryBtn} onPress={shareAgent}>
              <Text style={styles.secondaryBtnText}>Share setup</Text>
            </Pressable>
            <Pressable style={styles.secondaryBtn} onPress={() => Linking.openURL(WEB_URL).catch(() => {})}>
              <Text style={styles.secondaryBtnText}>Open web app</Text>
            </Pressable>
          </View>

          <Text style={styles.label}>Sign link from your AI</Text>
          <TextInput
            style={[styles.input, styles.linkInput]}
            value={signInput}
            onChangeText={setSignInput}
            placeholder={`${WEB_URL}/deal/new#…`}
            placeholderTextColor="#999"
            autoCapitalize="none"
            autoCorrect={false}
            multiline
          />
          <Pressable
            style={[styles.primaryBtn, busy && styles.disabled]}
            onPress={() => inspectLink(signInput)}
            disabled={busy}
          >
            <Text style={styles.primaryBtnText}>Verify link</Text>
          </Pressable>

          {signError && <Text style={styles.error}>{signError}</Text>}

          {signPayload && signCheck?.ok && (
            <View style={styles.verifyCard}>
              <View style={styles.verifyHead}>
                <Text style={styles.badge}>Verified</Text>
                <Text style={styles.mono}>{signPayload.draft.kind}</Text>
              </View>
              <Text style={styles.mono}>
                @{signPayload.draft.buyerHandle} → @{signPayload.draft.sellerHandle}
              </Text>
              <Text style={styles.mono}>Total: {formatKobo(signPayload.draft.amountKobo)}</Text>
              <Text style={styles.mono}>
                Fee: {formatKobo(signPayload.summary?.feeKobo ?? "0")} ({signPayload.draft.feeBps} bps)
              </Text>
              <Text style={styles.mono}>Dispute window: {signPayload.draft.disputeWindowDays} days</Text>
              {signPayload.draft.milestones.length > 1 && (
                <Text style={styles.mono}>
                  Milestones: {signPayload.draft.milestones.map((m) => formatKobo(m)).join(" · ")}
                </Text>
              )}
              <Text style={styles.mono}>Buyer: {shortAddress(signPayload.request.args.buyer)}</Text>
              <Text style={styles.mono}>Seller: {shortAddress(signPayload.request.args.seller)}</Text>
              <Text style={styles.terms}>{signPayload.draft.terms}</Text>
              {signRole && !signedTx ? (
                <Pressable
                  style={[styles.primaryBtn, busy && styles.disabled]}
                  onPress={signPrepared}
                  disabled={busy}
                >
                  <Text style={styles.primaryBtnText}>
                    {busy ? "Signing…" : `Sign as ${signRole}`}
                  </Text>
                </Pressable>
              ) : signedTx ? null : (
                <Text style={styles.warn}>
                  Connect the buyer or seller wallet to sign this agreement.
                </Text>
              )}
              <Text style={styles.note}>
                Signing records the terms on-chain. It does not move money; funding arrives
                through the receipt mirror when a payment lands.
              </Text>
            </View>
          )}

          {signedTx && (
            <Text style={styles.success}>
              Signed. {agreementId ? `Agreement ${shortAddress(agreementId)}.` : "Transaction submitted."}
            </Text>
          )}
        </View>

        <Text style={styles.sectionTitle}>Your account</Text>
        <View style={styles.card}>
          <View style={styles.verifyHead}>
            <Text style={styles.cardTitle}>OpenShop balance</Text>
            <Pressable onPress={() => loadWallet()} disabled={!isConnected || walletBusy}>
              <Text style={styles.linkText}>{walletBusy ? "Loading…" : "Refresh"}</Text>
            </Pressable>
          </View>
          {!isConnected && (
            <Text style={styles.note}>Connect a wallet to read its balance and activity.</Text>
          )}
          {walletError && <Text style={styles.error}>{walletError}</Text>}
          {walletBusy && !walletSnap && <ActivityIndicator style={styles.spinner} color="#2450C8" />}
          {walletSnap && (
            <View>
              <Text style={styles.balance}>{formatKobo(walletSnap.balance.available)}</Text>
              <Text style={styles.note}>Spendable NGN balance (indexer projection)</Text>
              <Text style={styles.mono}>Food pool: {formatKobo(walletSnap.balance.foodPool)}</Text>
              <Text style={styles.mono}>Food-only: {formatKobo(walletSnap.balance.foodOnly)}</Text>
              <Text style={styles.mono}>Locked in escrow: {formatKobo(walletSnap.balance.lockedKobo)}</Text>
              <Text style={[styles.label, styles.activityTitle]}>Recent activity</Text>
              {walletSnap.activity.length === 0 && (
                <Text style={styles.note}>Nothing indexed for this wallet yet.</Text>
              )}
              {walletSnap.activity.slice(0, 6).map((item) => (
                <View key={item.id} style={styles.activityRow}>
                  <Text style={styles.activityLabel}>{item.label}</Text>
                  <Text style={styles.activityAmount}>
                    {item.amountKobo ? formatKobo(item.amountKobo) : ""}
                  </Text>
                </View>
              ))}
              <Text style={styles.note}>Indexer: {INDEXER_URL}</Text>
            </View>
          )}
        </View>

        <Text style={styles.sectionTitle}>New deal</Text>
        <TextInput style={styles.input} value={seller} onChangeText={setSeller} placeholder="Seller address" placeholderTextColor="#999" />
        <TextInput style={styles.input} value={amountNaira} onChangeText={setAmountNaira} placeholder="Amount (NGN)" placeholderTextColor="#999" keyboardType="numeric" />
        <TextInput style={styles.input} value={feeBps} onChangeText={setFeeBps} placeholder="Fee bps (100 = 1%)" placeholderTextColor="#999" keyboardType="numeric" />
        <TextInput style={styles.input} value={windowDays} onChangeText={setWindowDays} placeholder="Dispute window (days)" placeholderTextColor="#999" keyboardType="numeric" />
        <Pressable style={[styles.primaryBtn, (!isConnected || busy) && styles.disabled]} onPress={createAgreement} disabled={!isConnected || busy}>
          <Text style={styles.primaryBtnText}>{busy ? "Signing…" : "Create agreement"}</Text>
        </Pressable>

        {agreementId && agreement && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Deal room</Text>
            <Text style={styles.mono}>{agreementId}</Text>
            <Text style={styles.mono}>Funded: {agreement.fundedAmount.toString()} kobo</Text>
            <Text style={styles.mono}>Fee: {agreement.fee.toString()} kobo</Text>
            <Text style={styles.mono}>Released: {agreement.releasedAmount.toString()} kobo</Text>
            <Text style={styles.mono}>Status: {statusNames[agreement.status] ?? agreement.status}</Text>
            <View style={styles.row}>
              <Pressable style={styles.secondaryBtn} onPress={approveMilestone} disabled={busy}>
                <Text style={styles.secondaryBtnText}>Approve</Text>
              </Pressable>
              <Pressable style={[styles.secondaryBtn, styles.danger]} onPress={raiseDispute} disabled={busy}>
                <Text style={styles.dangerText}>Dispute</Text>
              </Pressable>
            </View>
          </View>
        )}

        <Text style={styles.sectionTitle}>FoodBarn</Text>
        <TextInput style={styles.input} value={fbMark} onChangeText={setFbMark} placeholder="Mark amount (NGN)" placeholderTextColor="#999" keyboardType="numeric" />
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={markBoxes} disabled={!isConnected || busy}>
            <Text style={styles.primaryBtnText}>Mark boxes</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={loadFoodBarn}>
            <Text style={styles.secondaryBtnText}>Load balance</Text>
          </Pressable>
        </View>
        {fb && (
          <View style={styles.card}>
            <Text style={styles.mono}>Available: {fb.available.toString()}</Text>
            <Text style={styles.mono}>Food pool: {fb.foodPool.toString()}</Text>
            <Text style={styles.mono}>Food-only: {fb.foodOnly.toString()}</Text>
            <Text style={styles.mono}>Pending fee: {fb.pendingFee.toString()}</Text>
          </View>
        )}

        <Text style={styles.sectionTitle}>Group pot</Text>
        <TextInput style={styles.input} value={potAmount} onChangeText={setPotAmount} placeholder="Contribute (NGN)" placeholderTextColor="#999" keyboardType="numeric" />
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={contributeToPot} disabled={!isConnected || busy}>
            <Text style={styles.primaryBtnText}>Contribute</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={loadPot}>
            <Text style={styles.secondaryBtnText}>Load pot</Text>
          </Pressable>
        </View>
        {potState && (
          <View style={styles.card}>
            <Text style={styles.mono}>Unit target: {potState.unitTarget.toString()}</Text>
            <Text style={styles.mono}>Current pot: {potState.currentPot.toString()}</Text>
            <Text style={styles.mono}>Unlocked units: {potState.unlockedUnits.toString()}</Text>
          </View>
        )}

        <Text style={styles.sectionTitle}>Circle (Ajo)</Text>
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={joinCircle} disabled={!isConnected || busy}>
            <Text style={styles.primaryBtnText}>Join</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={settleCircle} disabled={!isConnected || busy}>
            <Text style={styles.secondaryBtnText}>Settle</Text>
          </Pressable>
        </View>
        <Pressable style={styles.secondaryBtn} onPress={loadCircle}>
          <Text style={styles.secondaryBtnText}>Load circle</Text>
        </Pressable>
        {circleState && (
          <View style={styles.card}>
            <Text style={styles.mono}>Cycle: {circleState.cycle.toString()}</Text>
            <Text style={styles.mono}>Collected / target: {circleState.collected.toString()} / {(circleState.capacity * circleState.contribution).toString()}</Text>
            <Text style={styles.mono}>Paid out: {circleState.totalPaidOut.toString()}</Text>
            <Text style={styles.mono}>You took the pot: {circleState.hasTaken ? "yes" : "no"}</Text>
          </View>
        )}

        <Text style={styles.sectionTitle}>Slot trading</Text>
        <TextInput style={styles.input} value={slotAsk} onChangeText={setSlotAsk} placeholder="Ask price (NGN)" placeholderTextColor="#999" keyboardType="numeric" />
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={listSlot} disabled={!isConnected || busy}>
            <Text style={styles.primaryBtnText}>List slot</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={loadSlotBalance}>
            <Text style={styles.secondaryBtnText}>Load balance</Text>
          </Pressable>
        </View>
        <TextInput style={styles.input} value={slotId} onChangeText={setSlotId} placeholder="Slot #" placeholderTextColor="#999" keyboardType="numeric" />
        <View style={styles.row}>
          <Pressable style={styles.primaryBtn} onPress={bidSlot} disabled={!isConnected || busy}>
            <Text style={styles.primaryBtnText}>Bid</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={loadSlot}>
            <Text style={styles.secondaryBtnText}>Load slot</Text>
          </Pressable>
        </View>
        <View style={styles.row}>
          <Pressable style={styles.secondaryBtn} onPress={acceptSlot} disabled={!isConnected || busy}>
            <Text style={styles.secondaryBtnText}>Accept</Text>
          </Pressable>
          <Pressable style={[styles.secondaryBtn, styles.danger]} onPress={declineSlot} disabled={!isConnected || busy}>
            <Text style={styles.dangerText}>Decline</Text>
          </Pressable>
          <Pressable style={styles.secondaryBtn} onPress={freezeSlot} disabled={!isConnected || busy}>
            <Text style={styles.secondaryBtnText}>Freeze</Text>
          </Pressable>
        </View>
        {slotBalance !== null && (
          <Text style={styles.mono}>Balance: {slotBalance.toString()} kobo</Text>
        )}
        {slot && (
          <View style={styles.card}>
            <Text style={styles.mono}>Seller: {slot.seller}</Text>
            <Text style={styles.mono}>Ask: {slot.askPrice.toString()} kobo</Text>
            <Text style={styles.mono}>Bidder: {slot.bidder === "0x0000000000000000000000000000000000000000" ? "—" : slot.bidder}</Text>
            <Text style={styles.mono}>Bid: {slot.bid.toString()} kobo</Text>
            <Text style={styles.mono}>Bid fee: {slot.bidFee.toString()} kobo</Text>
            <Text style={styles.mono}>Status: {slotStatusNames[slot.status] ?? slot.status}</Text>
          </View>
        )}
      </ScrollView>
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F6F7F9" },
  container: { padding: 20 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#D9DEE7" },
  title: { fontSize: 24, fontWeight: "600", color: "#14171C" },
  address: { fontSize: 13, color: "#4A5261", fontFamily: "monospace" },
  hint: { marginTop: 12, fontSize: 13, color: "#4A5261" },
  error: { marginTop: 12, color: "#B3402E", fontSize: 13 },
  sectionTitle: { marginTop: 20, fontSize: 13, fontWeight: "600", color: "#4A5261", textTransform: "uppercase" },
  input: { marginTop: 8, borderWidth: 1, borderColor: "#D9DEE7", borderRadius: 8, padding: 10, fontSize: 14, color: "#14171C" },
  primaryBtn: { marginTop: 12, backgroundColor: "#2450C8", borderRadius: 8, padding: 12, alignItems: "center" },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "500" },
  secondaryBtn: { marginTop: 12, borderWidth: 1, borderColor: "#0F7B5A", borderRadius: 8, padding: 12, alignItems: "center", flex: 1 },
  secondaryBtnText: { color: "#0F7B5A", fontSize: 14, fontWeight: "500" },
  danger: { borderColor: "#B3402E" },
  dangerText: { color: "#B3402E", fontSize: 14, fontWeight: "500" },
  card: { marginTop: 16, backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#D9DEE7", padding: 16 },
  mono: { fontSize: 13, color: "#14171C", fontFamily: "monospace", marginTop: 4 },
  row: { flexDirection: "row", gap: 12 },
  cardTitle: { fontSize: 15, fontWeight: "600", color: "#14171C" },
  body: { marginTop: 6, fontSize: 13, lineHeight: 19, color: "#4A5261" },
  label: { marginTop: 14, fontSize: 11, fontWeight: "600", color: "#4A5261", textTransform: "uppercase" },
  linkInput: { minHeight: 64, textAlignVertical: "top", fontSize: 12 },
  verifyCard: { marginTop: 12, borderTopWidth: 1, borderTopColor: "#D9DEE7", paddingTop: 12 },
  verifyHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { backgroundColor: "#E3F3ED", color: "#0F7B5A", fontSize: 11, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  terms: { marginTop: 8, fontSize: 13, lineHeight: 19, color: "#14171C" },
  warn: { marginTop: 12, fontSize: 13, color: "#8A5A00" },
  note: { marginTop: 10, fontSize: 12, lineHeight: 17, color: "#6B7280" },
  success: { marginTop: 12, fontSize: 13, color: "#0F7B5A" },
  linkText: { fontSize: 13, color: "#2450C8", fontWeight: "500" },
  balance: { marginTop: 8, fontSize: 26, fontWeight: "600", color: "#14171C" },
  activityTitle: { marginTop: 14 },
  activityRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#EEF1F5" },
  activityLabel: { fontSize: 13, color: "#14171C", flex: 1 },
  activityAmount: { fontSize: 13, color: "#4A5261", fontFamily: "monospace" },
  spinner: { marginTop: 12 },
  disabled: { opacity: 0.5 },
});
