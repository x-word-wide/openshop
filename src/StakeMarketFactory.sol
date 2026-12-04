// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {IConditionalTokens} from "./interfaces/IConditionalTokens.sol";
import {IKYCRegistry} from "./interfaces/IKYCRegistry.sol";

/// @notice OpenShop Stake markets (build plan §4.7, Phase 3) — the primary-market core.
///
/// A binary performance market over a `subject`'s aggregate metric. Outcome tokens are
/// minted via Gnosis CTF (we never hand-code outcome-token math), and resolution is
/// reported through the CTF `reportPayouts` (gated to RESOLVER_ROLE; the UMA-assertion
/// wiring is a later Phase-3 increment).
///
/// Locked rules enforced here (the subset that needs no AMM):
///  - binary (YES/NO), KYC-verified participants, per-nullifier position cap
///  - subject may take YES only (no self-bet)
///  - no positions after `periodEnd`
///
/// Position model (reference): a taker deposits `amount` of collateral, the factory
/// splits it into YES + NO, the taker keeps their direction token and the factory holds
/// the opposite as house reserve. Redemption is a direct CTF call by the winning holder
/// (`redeemPositions`). The even-money AMM / FPMM pricing + blind commit-reveal are the
/// next Phase-3 increments (build plan §4.7 "Secondary trading" + "Blind commitment").
contract StakeMarketFactory is AccessControl, ReentrancyGuard {
    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    enum Status {
        OPEN,
        RESOLVED
    }

    struct Market {
        address subject; // subject's account (subject-YES-only rule)
        bytes32 subjectHandle; // keccak256(name) — display/identity
        uint8 metric;
        uint256 threshold;
        bytes32 questionId;
        bytes32 conditionId;
        uint256 yesPositionId;
        uint256 noPositionId;
        uint256 periodEnd;
        uint256 resolveAfter;
        uint256 totalYes;
        uint256 totalNo;
        Status status;
        bool outcome; // true = YES won
    }

    IConditionalTokens public immutable ctf;
    IERC20 public immutable collateral;
    IKYCRegistry public immutable kyc;
    uint256 public positionCapPerNullifier;

    mapping(bytes32 => Market) public markets;
    mapping(bytes32 => mapping(address => mapping(bool => uint256))) public positions; // market -> user -> direction -> amount
    mapping(bytes32 => uint256) public nullifierStaked; // per-nullifier cap (§4.7)

    struct Commitment {
        uint256 amount; // collateral locked at commit
        bytes32 hash; // keccak256(marketId, direction, amount, salt, nullifier)
        bool revealed;
    }

    mapping(bytes32 => mapping(address => Commitment)) public commitments;
    mapping(bytes32 => uint256) public totalUnrevealed; // per-market locked-but-unrevealed collateral
    address public treasury; // receives forfeited unrevealed commitments

    uint256 private _nonce;

    event MarketCreated(bytes32 indexed marketId, address indexed subject, bytes32 subjectHandle, bytes32 conditionId);
    event PositionTaken(bytes32 indexed marketId, address indexed taker, bool direction, uint256 amount);
    event MarketResolved(bytes32 indexed marketId, bool outcome);
    event Committed(bytes32 indexed marketId, address indexed committer, bytes32 commitmentHash);
    event Revealed(bytes32 indexed marketId, address indexed committer, bool direction, uint256 amount);
    event Forfeited(bytes32 indexed marketId, uint256 amount);

    error NotOpen();
    error PeriodEnded();
    error ZeroAmount();
    error KycRequired();
    error SubjectYesOnly();
    error CapExceeded();
    error AlreadyResolved();

    constructor(IConditionalTokens ctf_, IERC20 collateral_, IKYCRegistry kyc_) {
        require(address(ctf_) != address(0) && address(collateral_) != address(0) && address(kyc_) != address(0), "zero");
        ctf = ctf_;
        collateral = collateral_;
        kyc = kyc_;
        treasury = msg.sender;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function setPositionCap(uint256 cap) external onlyRole(DEFAULT_ADMIN_ROLE) {
        positionCapPerNullifier = cap;
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(treasury_ != address(0), "zero");
        treasury = treasury_;
    }

    function createMarket(
        address subject,
        bytes32 subjectHandle,
        uint8 metric,
        uint256 threshold,
        uint256 periodEnd,
        uint256 resolveAfter
    ) external returns (bytes32 marketId) {
        require(subject != address(0) && subjectHandle != bytes32(0), "zero");
        require(periodEnd > block.timestamp, "period ended");
        require(resolveAfter >= periodEnd, "bad resolveAfter");

        bytes32 questionId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        ctf.prepareCondition(address(this), questionId, 2);
        bytes32 conditionId = ctf.getConditionId(address(this), questionId, 2);

        marketId = questionId;
        Market storage m = markets[marketId];
        m.subject = subject;
        m.subjectHandle = subjectHandle;
        m.metric = metric;
        m.threshold = threshold;
        m.questionId = questionId;
        m.conditionId = conditionId;
        m.yesPositionId = ctf.getPositionId(address(collateral), ctf.getCollectionId(bytes32(0), conditionId, 1));
        m.noPositionId = ctf.getPositionId(address(collateral), ctf.getCollectionId(bytes32(0), conditionId, 2));
        m.periodEnd = periodEnd;
        m.resolveAfter = resolveAfter;
        m.status = Status.OPEN;

        emit MarketCreated(marketId, subject, subjectHandle, conditionId);
    }

    function takePosition(bytes32 marketId, bool direction, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Market storage m = markets[marketId];
        if (m.status != Status.OPEN) revert NotOpen();
        if (block.timestamp >= m.periodEnd) revert PeriodEnded();
        if (!kyc.isVerifiedAccount(msg.sender)) revert KycRequired();
        if (msg.sender == m.subject && !direction) revert SubjectYesOnly();

        bytes32 nullifier = kyc.accountNullifier(msg.sender);
        if (positionCapPerNullifier > 0 && nullifierStaked[nullifier] + amount > positionCapPerNullifier) revert CapExceeded();

        // pull collateral + split into YES + NO (factory holds both)
        collateral.transferFrom(msg.sender, address(this), amount);
        collateral.approve(address(ctf), amount);
        uint256[] memory partition = new uint256[](2);
        partition[0] = 1;
        partition[1] = 2;
        ctf.splitPosition(address(collateral), bytes32(0), m.conditionId, partition, amount);

        // hand the taker their direction token; keep the opposite as house reserve
        uint256 directionId = direction ? m.yesPositionId : m.noPositionId;
        ctf.safeTransferFrom(address(this), msg.sender, directionId, amount, "");

        if (direction) m.totalYes += amount;
        else m.totalNo += amount;
        positions[marketId][msg.sender][direction] += amount;
        nullifierStaked[nullifier] += amount;

        emit PositionTaken(marketId, msg.sender, direction, amount);
    }

    // ---------------------------------------------------- blind commit-reveal (§4.7)

    /// @dev The commitment binds direction+amount+salt (and the nullifier) so "reveal
    /// only if winning" is impossible. Off-chain code computes this same hash.
    function commitmentHash(
        bytes32 marketId,
        bool direction,
        uint256 amount,
        bytes32 salt,
        bytes32 kycNullifier
    ) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(marketId, direction, amount, salt, kycNullifier));
    }

    /// @dev Blind commitment: lock collateral pre-period; the direction stays hidden.
    function commit(bytes32 marketId, uint256 amount, bytes32 commitmentHash_) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Market storage m = markets[marketId];
        if (m.status != Status.OPEN) revert NotOpen();
        if (block.timestamp >= m.periodEnd) revert PeriodEnded();
        if (!kyc.isVerifiedAccount(msg.sender)) revert KycRequired();
        if (commitments[marketId][msg.sender].amount != 0) revert("already committed");
        require(commitmentHash_ != bytes32(0), "zero hash");

        bytes32 nullifier = kyc.accountNullifier(msg.sender);
        if (positionCapPerNullifier > 0 && nullifierStaked[nullifier] + amount > positionCapPerNullifier) revert CapExceeded();

        collateral.transferFrom(msg.sender, address(this), amount);
        commitments[marketId][msg.sender] = Commitment(amount, commitmentHash_, false);
        totalUnrevealed[marketId] += amount;
        nullifierStaked[nullifier] += amount;

        emit Committed(marketId, msg.sender, commitmentHash_);
    }

    /// @dev Reveal during the reveal window [periodEnd, resolveAfter): verifies the
    /// commitment and splits the locked collateral into the committed direction.
    function reveal(bytes32 marketId, bool direction, bytes32 salt) external nonReentrant {
        Market storage m = markets[marketId];
        if (m.status != Status.OPEN) revert NotOpen();
        if (block.timestamp < m.periodEnd || block.timestamp >= m.resolveAfter) revert("reveal window");
        if (msg.sender == m.subject && !direction) revert SubjectYesOnly();

        Commitment storage c = commitments[marketId][msg.sender];
        if (c.amount == 0 || c.revealed) revert("no commitment");

        bytes32 nullifier = kyc.accountNullifier(msg.sender);
        if (commitmentHash(marketId, direction, c.amount, salt, nullifier) != c.hash) revert("bad reveal");

        c.revealed = true;
        totalUnrevealed[marketId] -= c.amount;

        collateral.approve(address(ctf), c.amount);
        uint256[] memory partition = new uint256[](2);
        partition[0] = 1;
        partition[1] = 2;
        ctf.splitPosition(address(collateral), bytes32(0), m.conditionId, partition, c.amount);

        uint256 directionId = direction ? m.yesPositionId : m.noPositionId;
        ctf.safeTransferFrom(address(this), msg.sender, directionId, c.amount, "");

        if (direction) m.totalYes += c.amount;
        else m.totalNo += c.amount;
        positions[marketId][msg.sender][direction] += c.amount;

        emit Revealed(marketId, msg.sender, direction, c.amount);
    }

    /// @dev RESOLVER_ROLE reports the outcome through the CTF. UMA-assertion wiring is a
    /// later increment; this is the reference resolution entry point.
    function resolveMarket(bytes32 marketId, bool outcome) external onlyRole(RESOLVER_ROLE) {
        Market storage m = markets[marketId];
        if (m.status != Status.OPEN) revert NotOpen();
        require(block.timestamp >= m.resolveAfter, "not yet");

        m.status = Status.RESOLVED;
        m.outcome = outcome;

        uint256[] memory payouts = new uint256[](2);
        payouts[outcome ? 0 : 1] = 1; // winning slot gets the full payout
        ctf.reportPayouts(m.questionId, payouts);

        // Forfeit unrevealed commitments to the treasury (§4.7 "unrevealed picks forfeit").
        uint256 unrevealed = totalUnrevealed[marketId];
        if (unrevealed > 0) {
            totalUnrevealed[marketId] = 0;
            collateral.transfer(treasury, unrevealed);
            emit Forfeited(marketId, unrevealed);
        }

        emit MarketResolved(marketId, outcome);
    }

    function statusOf(bytes32 marketId) external view returns (Status) {
        return markets[marketId].status;
    }

    function getMarket(bytes32 marketId) external view returns (Market memory) {
        return markets[marketId];
    }
}
