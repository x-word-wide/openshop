// OpenShop Chat deal parser — natural language → structured agreement (TypeScript port of
// `services/chat/agent.mjs`, build plan §4.28). Extracts buyer/seller handles, the amount
// (₦/NGN/naira, "k" suffix), a milestone split ("50/50" or percentages), and a fee bps.
// Kobo integers throughout (§4.32).

export interface ParsedDeal {
  buyerHandle: string | null;
  sellerHandle: string | null;
  amountKobo: number | null;
  milestones: number[];
  feeBps: number;
}

function extractNairaKobo(text: string): number | null {
  const currency =
    text.match(/[₦N]\s*([0-9][0-9,]*(?:\.\d+)?)\s*(k)?/i) ??
    text.match(/([0-9][0-9,]*(?:\.\d+)?)\s*(?:naira|ngn)/i);
  if (!currency) return null;
  let n = Number(currency[1].replace(/,/g, ""));
  if (currency[2]?.toLowerCase() === "k") n *= 1000;
  return Math.round(n * 100); // naira → kobo
}

function extractFeeBps(text: string): number | null {
  const m = text.match(/([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:fee|cut|protection)/i);
  return m ? Math.round(Number(m[1]) * 100) : null;
}

function extractMilestones(text: string, totalKobo: number | null): number[] {
  if (!totalKobo) return [];
  // strip the fee clause so its percentage isn't mistaken for a milestone split
  const cleaned = text.replace(/([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:fee|cut|protection)/gi, "");

  const slash = cleaned.match(/([0-9]{1,3})\s*\/\s*([0-9]{1,3})/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    if (a + b === 100) {
      const first = Math.floor((totalKobo * a) / 100);
      return [first, totalKobo - first];
    }
  }

  const pcts = [...cleaned.matchAll(/([0-9]{1,3})%/g)].map((m) => Number(m[1]));
  if (pcts.length >= 2 && pcts.reduce((x, y) => x + y, 0) === 100) {
    const amounts = pcts.map((p) => Math.floor((totalKobo * p) / 100));
    amounts[amounts.length - 1] = totalKobo - amounts.slice(0, -1).reduce((x, y) => x + y, 0);
    return amounts;
  }

  return [totalKobo]; // single milestone
}

export function parseDeal(text: string, opts: { defaultFeeBps?: number } = {}): ParsedDeal {
  const handles = [...text.matchAll(/@([a-z0-9_]+)/gi)].map((m) => m[1].toLowerCase());
  const amountKobo = extractNairaKobo(text);
  const feeBps = extractFeeBps(text) ?? opts.defaultFeeBps ?? 100;
  return {
    buyerHandle: handles[0] ?? null,
    sellerHandle: handles[1] ?? null,
    amountKobo,
    milestones: extractMilestones(text, amountKobo),
    feeBps,
  };
}
