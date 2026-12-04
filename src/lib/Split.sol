// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice OpenShop multi-payee split (build plan §4.27 "Splits" / §4.4 `payees` +
/// `basisPoints`) — a consortium/team splits a payout by basis points. Pure and
/// conservation-exact: `sum(amounts) + remainder == amount`. The `remainder` is whatever
/// `sum(basisPoints) < BPS` leaves unallocated plus truncation dust.
library Split {
    uint256 internal constant BPS = 10_000;

    struct SplitResult {
        uint256[] amounts; // aligned with basisPoints
        uint256 remainder; // amount not allocated (sum(basisPoints) < BPS) + rounding dust
    }

    function compute(uint256 amount, uint256[] memory basisPoints) internal pure returns (SplitResult memory r) {
        uint256 total = 0;
        for (uint256 i = 0; i < basisPoints.length; i++) {
            total += basisPoints[i];
        }
        require(total <= BPS, "over 100%");

        r.amounts = new uint256[](basisPoints.length);
        uint256 allocated = 0;
        for (uint256 i = 0; i < basisPoints.length; i++) {
            r.amounts[i] = (amount * basisPoints[i]) / BPS;
            allocated += r.amounts[i];
        }
        r.remainder = amount - allocated;
    }
}
