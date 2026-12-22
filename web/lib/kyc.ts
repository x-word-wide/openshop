// OpenShop KYC client — initiates BVN verification via Anchor.
//
// Flow:
//   1. User submits BVN + date of birth + gender
//   2. Client calls /kyc/initiate on the KYC server
//   3. Server creates Anchor customer + calls verifyCustomer
//   4. Server registers mapping (customerId → account)
//   5. When Anchor approves, webhook fires and links the account on-chain
//
// Configure with NEXT_PUBLIC_KYC_URL (default http://localhost:3014).

export const KYC_URL =
  process.env.NEXT_PUBLIC_KYC_URL ?? "http://localhost:3014";

export type KycInitiateRequest = {
  bvn: string;
  dateOfBirth: string; // ISO date string (YYYY-MM-DD)
  gender: "Male" | "Female";
  account: string; // smart account address (0x...)
};

export type KycInitiateResponse = {
  ok: boolean;
  customerId?: string;
  account?: string;
  message?: string;
  error?: string;
};

/// Initiate KYC verification via Anchor. Returns customerId on success.
export async function initiateKyc(
  req: KycInitiateRequest
): Promise<KycInitiateResponse> {
  const res = await fetch(`${KYC_URL}/kyc/initiate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });

  const json = (await res.json().catch(() => null)) as KycInitiateResponse | null;
  if (!res.ok || !json?.ok) {
    throw new Error(json?.error ?? `KYC initiation failed (${res.status})`);
  }

  return json;
}

/// Check if an account is KYC verified (on-chain read).
export async function isKycVerified(
  account: string,
  publicClient: any,
  kycAddress: string,
  kycAbi: any
): Promise<boolean> {
  try {
    const verified = (await publicClient.readContract({
      address: kycAddress,
      abi: kycAbi,
      functionName: "isVerifiedAccount",
      args: [account],
    })) as boolean;
    return verified;
  } catch {
    return false;
  }
}