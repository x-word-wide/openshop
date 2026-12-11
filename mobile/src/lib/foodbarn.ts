// FoodBarn + Circle contract reads/writes.
//
// FoodBarn is the group food layaway: members contribute kobo into a
// shared pot; the pot unlocks in units. Circle is the rotating-savings
// variant (join → contribute → settle, one payout per member).

import { decodeEventLog, type Address, type Hex } from "viem";
import { CONTRACTS, circleAbi, foodbarnAbi, slotTradeAbi } from "../contracts";
import { publicClient, type walletClientFor } from "./chain";

export type WalletClient = ReturnType<typeof walletClientFor>;

export interface FoodBarnBalance {
  available: bigint;
  foodPool: bigint;
  foodOnly: bigint;
  pendingFee: bigint;
}

export interface FoodBarnPot {
  unitTarget: bigint;
  currentPot: bigint;
  unlockedUnits: bigint;
}

export interface CircleState {
  cycle: bigint;
  collected: bigint;
  capacity: bigint;
  contribution: bigint;
  totalPaidOut: bigint;
  hasTaken: boolean;
}

export async function loadFoodBarnBalance(
  account: Address,
): Promise<FoodBarnBalance | null> {
  try {
    const bal = (await publicClient.readContract({
      address: CONTRACTS.foodbarn,
      abi: foodbarnAbi,
      functionName: "balanceOf",
      args: [account],
    })) as [bigint, bigint, bigint, bigint];
    return {
      available: bal[0],
      foodPool: bal[1],
      foodOnly: bal[2],
      pendingFee: bal[3],
    };
  } catch {
    return null;
  }
}

export async function loadFoodBarnPot(): Promise<FoodBarnPot | null> {
  try {
    const [unitTarget, currentPot, unlockedUnits] = await Promise.all([
      publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "unitTarget",
      }),
      publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "currentPot",
      }),
      publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "unlockedUnits",
      }),
    ]);
    return {
      unitTarget: unitTarget as bigint,
      currentPot: currentPot as bigint,
      unlockedUnits: unlockedUnits as bigint,
    };
  } catch {
    return null;
  }
}

export async function markBoxes(
  client: WalletClient,
  account: Address,
  kobo: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.foodbarn,
    abi: foodbarnAbi,
    functionName: "markBoxes",
    account,
    args: [kobo],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function refundFoodBarn(
  client: WalletClient,
  account: Address,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.foodbarn,
    abi: foodbarnAbi,
    functionName: "refund",
    account,
    args: [],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function loadCircle(account: Address): Promise<CircleState | null> {
  try {
    const [cycle, collected, capacity, contribution, totalPaidOut, hasTaken] =
      await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "cycle",
        }),
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "collected",
        }),
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "capacity",
        }),
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "contribution",
        }),
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "totalPaidOut",
        }),
        publicClient.readContract({
          address: CONTRACTS.circle,
          abi: circleAbi,
          functionName: "hasTaken",
          args: [account],
        }),
      ]);
    return {
      cycle: cycle as bigint,
      collected: collected as bigint,
      capacity: capacity as bigint,
      contribution: contribution as bigint,
      totalPaidOut: totalPaidOut as bigint,
      hasTaken: hasTaken as boolean,
    };
  } catch {
    return null;
  }
}

export async function joinCircle(
  client: WalletClient,
  account: Address,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.circle,
    abi: circleAbi,
    functionName: "join",
    account,
    args: [],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function settleCircle(
  client: WalletClient,
  account: Address,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.circle,
    abi: circleAbi,
    functionName: "settle",
    account,
    args: [],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function contributeToPot(
  client: WalletClient,
  account: Address,
  kobo: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.foodbarn,
    abi: foodbarnAbi,
    functionName: "contributeToPot",
    account,
    args: [kobo],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

// ---------------------------------------------------------------- Slot trade

export const SLOT_STATUS_NAMES = [
  "OPEN",
  "BID",
  "ACCEPTED",
  "DECLINED",
  "FROZEN",
] as const;

export type SlotStatus = (typeof SLOT_STATUS_NAMES)[number];

export interface SlotState {
  seller: Address;
  askPrice: bigint;
  bidder: Address;
  bid: bigint;
  bidFee: bigint;
  status: SlotStatus;
}

export async function loadSlotBalance(account: Address): Promise<bigint | null> {
  try {
    const b = await publicClient.readContract({
      address: CONTRACTS.slotTrade,
      abi: slotTradeAbi,
      functionName: "balances",
      args: [account],
    });
    return b as bigint;
  } catch {
    return null;
  }
}

export async function loadSlot(slotId: bigint): Promise<SlotState | null> {
  try {
    const s = (await publicClient.readContract({
      address: CONTRACTS.slotTrade,
      abi: slotTradeAbi,
      functionName: "slots",
      args: [slotId],
    })) as [Address, bigint, Address, bigint, bigint, number];
    return {
      seller: s[0],
      askPrice: s[1],
      bidder: s[2],
      bid: s[3],
      bidFee: s[4],
      status: SLOT_STATUS_NAMES[s[5]] ?? "OPEN",
    };
  } catch {
    return null;
  }
}

export async function listSlot(
  client: WalletClient,
  account: Address,
  askKobo: bigint,
): Promise<bigint | null> {
  const hash = await client.writeContract({
    address: CONTRACTS.slotTrade,
    abi: slotTradeAbi,
    functionName: "listSlot",
    account,
    args: [askKobo],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({
        abi: slotTradeAbi,
        data: log.data,
        topics: log.topics,
      });
      if (d.eventName === "SlotListed") {
        return (d.args as any).slotId as bigint;
      }
    } catch {}
  }
  return null;
}

export async function bidSlot(
  client: WalletClient,
  account: Address,
  slotId: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.slotTrade,
    abi: slotTradeAbi,
    functionName: "bidOnSlot",
    account,
    args: [slotId],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function acceptSlot(
  client: WalletClient,
  account: Address,
  slotId: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.slotTrade,
    abi: slotTradeAbi,
    functionName: "acceptSlot",
    account,
    args: [slotId],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function declineSlot(
  client: WalletClient,
  account: Address,
  slotId: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.slotTrade,
    abi: slotTradeAbi,
    functionName: "declineSlot",
    account,
    args: [slotId],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function freezeSlot(
  client: WalletClient,
  account: Address,
  slotId: bigint,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.slotTrade,
    abi: slotTradeAbi,
    functionName: "freezeSlot",
    account,
    args: [slotId],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
