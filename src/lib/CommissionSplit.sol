// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice OpenShop commission split (build plan §4.26) — ported from BuyChat's
/// `split-earnings.ts` as a pure on-chain function. Two commission types:
///
///  - REVENUE_SHARE: deducted from the seller/provider's gross payout; the seller keeps
///    the remainder. Total seller + commission is unchanged.
///  - REFERRAL: paid from the protocol share, never reduces the seller; expires at
///    `expiresAt` (0 = never). An expired referral pays nothing.
///
/// Conservation is exact: `sellerGross + protocolGross == toSeller + toProtocol +
/// totalCommission` (kobo integers, no rounding loss beyond per-commission bps truncation).
library CommissionSplit {
    uint256 internal constant BPS = 10_000;

    enum CommissionType {
        REFERRAL,
        REVENUE_SHARE
    }

    struct Commission {
        address recipient;
        CommissionType commissionType;
        uint16 rateBps; // capped in ProtocolConfig, e.g. <= 2000 (20%)
        uint64 expiresAt; // referral expiry; 0 = never
        bytes32 attributionCode; // link/code that brought the buyer
        bytes32 partnershipId; // auditable source record
    }

    struct Payout {
        uint256 toSeller; // seller after REVENUE_SHARE commissions
        uint256 toProtocol; // protocol after REFERRAL commissions
        uint256 totalCommission; // sum of all commissions (pending-escrow, §4.26)
        uint256[] commissionAmounts; // aligned with `commissions`
    }

    function compute(
        uint256 sellerGross,
        uint256 protocolGross,
        Commission[] memory commissions,
        uint256 now_
    ) internal pure returns (Payout memory p) {
        p.toSeller = sellerGross;
        p.toProtocol = protocolGross;
        p.commissionAmounts = new uint256[](commissions.length);

        for (uint256 i = 0; i < commissions.length; i++) {
            Commission memory c = commissions[i];
            uint256 amount;
            if (c.commissionType == CommissionType.REVENUE_SHARE) {
                amount = (sellerGross * c.rateBps) / BPS;
                p.toSeller -= amount;
            } else {
                // REFERRAL — from protocol share, only if not expired.
                if (c.expiresAt == 0 || now_ <= c.expiresAt) {
                    amount = (protocolGross * c.rateBps) / BPS;
                    p.toProtocol -= amount;
                }
            }
            p.commissionAmounts[i] = amount;
            p.totalCommission += amount;
        }
    }
}
