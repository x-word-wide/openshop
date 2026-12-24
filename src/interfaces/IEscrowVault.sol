// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice OpenShop EscrowVault — the money core of SHOP (build plan §4.4, §4.32).
/// @dev L3 custody. Funds live here; they are released only on claim-gated state
/// transitions. INTERFACE ONLY — the production implementation is `EscrowVault.sol`.
///
/// Funding model (§4.32): book-entry credit, not ETH. The sole credit authority is
/// ReceiptMirrorAdapter, which calls `credit` after Anchor's re-queried attestation +
/// 2 signatures. Balances are integer kobo counters backed 1:1 by Anchor receipts —
/// there is NO NGN token.
interface IEscrowVault {
    enum Status {
        NONE,
        FUNDED,
        DISPUTED,
        SETTLED,
        REFUNDED,
        CANCELLED // unfunded agreement swept after `unfundedTtl` (terminal)
    }

    struct Milestone {
        uint256 amount; // kobo
        bytes32 dueDateHash; // hashed due date — blindness (§4.4); never compared on-chain
        bytes32 proofHash; // hashed proof payload; if non-zero, approveMilestone must match
        bool released;
    }

    struct Agreement {
        address buyer;
        address seller;
        Milestone[] milestones;
        uint256 feeBps; // configured carve-out rate (disclosure)
        uint256 fundedAmount; // total buyer payment, kobo == totalMilestone + fee
        uint256 totalMilestone; // sum of milestone amounts (seller take)
        uint256 fee; // protocol revenue, kobo == fundedAmount - totalMilestone
        uint256 releasedAmount; // cumulative released milestone amount
        uint256 autoReleaseAt; // public release timer (decoupled from dueDateHash)
        uint256 disputeWindowSeconds;
        uint256 createdAt; // creation timestamp — starts the unfunded-TTL clock (gap fix #1)
        bytes32 termsHash; // IPFS contenthash of terms
        uint8 version; // optimistic lock
        Status status;
    }

    event Created(bytes32 indexed agreementId, uint256 fundedAmount, uint256 fee);
    event Funded(bytes32 indexed agreementId, bytes32 receiptNonce, uint256 amount);
    event MilestoneReleased(bytes32 indexed agreementId, uint256 seq, uint256 amount);
    event Disputed(bytes32 indexed agreementId, bytes32 assertionId);
    event Resolved(bytes32 indexed agreementId, bool buyerWins);

    /// @notice authority: buyer (or agent via session key) after both parties accepted.
    function createAgreement(
        address buyer,
        address seller,
        Milestone[] calldata milestones,
        uint256 feeBps,
        uint256 disputeWindowSeconds,
        bytes32 termsHash
    ) external returns (bytes32 agreementId);

    /// @notice authority: ReceiptMirrorAdapter ONLY. Single-use receiptNonce; replay reverts.
    function credit(bytes32 agreementId, bytes32 receiptNonce) external;

    /// @notice authority: buyer (or agent within caps).
    function approveMilestone(bytes32 agreementId, uint256 seq, bytes calldata proof) external;

    /// @notice authority: anyone (keeper) — claim-gated, releases after autoReleaseAt.
    function autoReleaseAfterWindow(bytes32 agreementId, uint256 seq) external;

    /// @notice authority: buyer or seller. Mints a UMA OOv3 assertion (bond posted by platform).
    function raiseDispute(bytes32 agreementId) external returns (bytes32 assertionId);

    /// @notice authority: UMA OOv3 assertion callback ONLY. Single winner (I6).
    function resolveDispute(bytes32 agreementId, bool buyerWins) external;

    // ---- anti-stuck paths (gap fixes; see EscrowVault.sol §anti-stuck) ----

    /// @notice Sweep a created-but-never-funded agreement past `unfundedTtl`. Either party.
    /// Terminal: status becomes CANCELLED, so a late credit cannot revive the slot. No funds move.
    function cancelUnfunded(bytes32 agreementId) external;

    /// @notice Permissionless relay: emits the refund owed to the buyer after a buyer-wins
    /// dispute; the event pins the buyer as recipient. Second call reverts ("nothing due").
    function claimRefund(bytes32 agreementId) external;

    /// @notice the funded amount (kobo) an agreement must be credited with.
    function fundedAmountOf(bytes32 agreementId) external view returns (uint256);
}
