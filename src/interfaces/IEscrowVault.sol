// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice OpenShop EscrowVault — the money core of SHOP (build plan §4.4).
/// @dev INTERFACE ONLY. The production implementation is written after Phase 0 exits.
/// L3 custody: funds live here; they are released only on claim-gated state transitions.
interface IEscrowVault {
    enum Status {
        NONE,
        FUNDED,
        MILESTONE_RELEASED,
        DISPUTED,
        SETTLED,
        REFUNDED
    }

    struct Agreement {
        address buyer;
        address seller;
        uint256 amount; // total funded == sum(milestones) + fee
        uint256 fee; // protocol fee (carve-out, seller-paid)
        uint8 version; // optimistic lock
        Status status;
    }

    event Funded(bytes32 indexed agreementId, uint256 amount, uint256 fee);
    event Released(bytes32 indexed agreementId, uint256 payout);
    event Disputed(bytes32 indexed agreementId);

    function createAgreement(
        address buyer,
        address seller,
        uint256 amount,
        uint256 fee
    ) external returns (bytes32 agreementId);

    /// @notice fund exactly `amount` (the Receipt Mirror attests NGN before this is callable).
    function fund(bytes32 agreementId) external payable;

    /// @notice claim-gated release: requires FUNDED, bumps version, pays `amount - fee`.
    function release(bytes32 agreementId) external;

    function raiseDispute(bytes32 agreementId) external;
}
