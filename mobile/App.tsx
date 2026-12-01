import { useState } from "react";
import {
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
  nairaToKobo,
  koboToNaira,
  EMPTY_BYTES32,
} from "./src/contracts";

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
  disabled: { opacity: 0.5 },
});
