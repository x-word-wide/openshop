// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal mock of the OpenShop EscrowVault money core.
/// @dev TEST-ONLY HARNESS. Not production code — the real EscrowVault is written after
/// Phase 0 exits. This exists to encode and verify the ported BuyChat invariants
/// (Phase-0 plan workstream C, build plan §4.4).
///
/// Faithful to BuyChat's semantics:
///  - claim-gated release (`updateMany where status='held'` + `count===0` abort) → `require`
///    + `version++`
///  - fee is a carve-out: seller receives `amount - fee`, fee is protocol revenue
///  - conservation: `totalFunded == sellerPaid + fee + refunded + held`
contract EscrowVaultHarness {
    enum Status {
        NONE,
        FUNDED,
        DISPUTED,
        RELEASED,
        REFUNDED
    }

    struct Agreement {
        address buyer;
        address seller;
        uint256 amount;
        uint256 fee;
        uint8 version;
        Status status;
    }

    mapping(bytes32 => Agreement) public agreements;

    // Conservation trackers.
    uint256 public totalFunded;
    uint256 public totalSellerPaid; // accumulated (amount - fee) on release
    uint256 public totalFee; // accumulated fee on release
    uint256 public totalRefunded; // accumulated amount on refund
    uint256 public held; // funds locked in the contract (funded or disputed), not yet disbursed

    event Funded(bytes32 indexed id, uint256 amount, uint256 fee);
    event Released(bytes32 indexed id, uint256 payout);
    event Disputed(bytes32 indexed id);
    event Refunded(bytes32 indexed id, uint256 amount);

    function createAgreement(address buyer, address seller, uint256 amount, uint256 fee)
        external
        returns (bytes32 id)
    {
        require(amount > fee, "fee >= amount");
        id = keccak256(abi.encodePacked(buyer, seller, amount, fee, block.timestamp));
        agreements[id] = Agreement(buyer, seller, amount, fee, 0, Status.NONE);
    }

    function fund(bytes32 id) external payable {
        Agreement storage a = agreements[id];
        require(a.status == Status.NONE, "fund: not none");
        require(msg.value == a.amount, "fund: wrong amount");
        a.status = Status.FUNDED;
        totalFunded += msg.value;
        held += msg.value;
        emit Funded(id, a.amount, a.fee);
    }

    /// @dev claim-gated: requires FUNDED, bumps version. A second release reverts.
    function release(bytes32 id) external {
        Agreement storage a = agreements[id];
        require(a.status == Status.FUNDED, "release: not funded");
        a.status = Status.RELEASED;
        a.version += 1;
        uint256 payout = a.amount - a.fee;
        totalSellerPaid += payout;
        totalFee += a.fee;
        held -= a.amount;
        emit Released(id, payout);
    }

    function raiseDispute(bytes32 id) external {
        Agreement storage a = agreements[id];
        require(a.status == Status.FUNDED, "dispute: not funded");
        a.status = Status.DISPUTED;
        // Funds remain locked (`held` unchanged) — disputed funds are frozen, not moved.
        emit Disputed(id);
    }

    function refund(bytes32 id) external {
        Agreement storage a = agreements[id];
        require(a.status == Status.FUNDED || a.status == Status.DISPUTED, "refund: bad status");
        a.status = Status.REFUNDED;
        a.version += 1;
        totalRefunded += a.amount;
        held -= a.amount;
        emit Refunded(id, a.amount);
    }

    function statusOf(bytes32 id) external view returns (Status) {
        return agreements[id].status;
    }

    function versionOf(bytes32 id) external view returns (uint8) {
        return agreements[id].version;
    }

    /// @dev conservation check helper.
    function conserved() external view returns (bool) {
        return totalFunded == totalSellerPaid + totalFee + totalRefunded + held;
    }
}
