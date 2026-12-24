// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {IEscrowVault} from "./interfaces/IEscrowVault.sol";
import {IPolicyAdapter} from "./interfaces/IPolicyAdapter.sol";
import {IKYCRegistry} from "./interfaces/IKYCRegistry.sol";
import {IOptimisticOracleV3} from "./interfaces/IOptimisticOracleV3.sol";
import {IReputationStake} from "./interfaces/IReputationStake.sol";

/// @notice OpenShop EscrowVault — L3 custody, the money core of SHOP.
/// @dev Reference implementation against the v1 build spec (§4.32) and IEscrowVault.
///
/// Funding is a book-entry credit (no ETH/ERC-20): ReceiptMirrorAdapter (holding
/// RECEIPT_MIRROR_ROLE) credits an agreement after Anchor's re-queried attestation.
/// Balances are integer kobo counters backed 1:1 by Anchor receipts.
///
/// Fee model (exact, no rounding loss):
///   fee          = totalMilestone * feeBps / (BPS - feeBps)
///   fundedAmount = totalMilestone + fee
///   Conservation: totalMilestone + fee == fundedAmount  (always, by construction)
///
/// Dispute resolution is role-gated (UMA_ROLE) as a stub — production wires the UMA OOv3
/// `assertionResolvedCallback`, with the OOv3 contract granted UMA_ROLE. v1 arbiter = UMA DVM.
contract EscrowVault is IEscrowVault, AccessControl, ReentrancyGuard {
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_MILESTONES = 10;

    bytes32 public constant RECEIPT_MIRROR_ROLE = keccak256("RECEIPT_MIRROR_ROLE");

    mapping(bytes32 => Agreement) private _agreements;
    mapping(bytes32 => bool) public consumedReceipts;

    address public policyAdapter; // set by admin; agent session-key gate (§4.9)
    address public kycRegistry; // set by admin; verified-identity gate (§4.3)
    address public umaOracle; // the UMA OOv3 — sole dispute resolver (no admin discretion)
    address public reputation; // reputation vouch pools (§4.6) — slashed on a lost dispute

    // Reputation slashing (§4.6): the seller's handle per agreement + the fixed stake-token
    // penalty slashed to the buyer when the seller loses a dispute. 0 = slashing disabled.
    mapping(bytes32 => bytes32) public sellerHandle;
    uint256 public reputationSlashAmount;

    // Post-completion disputes + holdback (§4.30): after SETTLED, a configurable portion
    // of the payout stays in escrow for the post-completion window; either party may raise
    // a dispute within that window. `sanctioned` records malicious raisers (7-day appeal).
    uint256 public holdbackBps = 500; // default 5%
    uint256 public postCompletionWindow = 7 days;
    mapping(bytes32 => uint256) public holdbackOf;
    mapping(bytes32 => uint256) public settledAtOf;
    mapping(bytes32 => bool) public holdbackReleased;
    mapping(bytes32 => bool) public holdbackForfeited; // uphold → clawed back, not to seller
    mapping(bytes32 => bool) public postDisputed;
    mapping(bytes32 => address) public postDisputeRaiser;
    mapping(address => bool) public sanctioned;

    // User dispute bond (§4.30): flat fee locked on raising a post-completion dispute;
    // refunded on uphold/inconclusive, forfeited to `feeTreasury` on malicious.
    IERC20 public disputeFeeToken;
    uint256 public postDisputeFee; // in the fee token's units; 0 = disabled
    address public feeTreasury;
    mapping(bytes32 => uint256) public paidDisputeFee; // agreementId -> fee paid by the raiser

    // UMA dispute config (settled via timelocked config in production).
    mapping(bytes32 => bytes32) public assertionToAgreement; // assertionId -> agreementId
    uint256 public disputeLiveness = 24 hours;
    bytes32 public disputeIdentifier = keccak256("OPENSHOP_DISPUTE");
    uint256 public disputeBond; // 0 in v1 — the treasury posts the real UMA bond
    address public disputeCurrency; // 0 in v1 — USDC once live

    uint256 private _nonce;

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        // RECEIPT_MIRROR_ROLE is re-scoped at deployment to the ReceiptMirrorAdapter;
        // the admin holds it only for the reference.
        _grantRole(RECEIPT_MIRROR_ROLE, admin);
        // Dispute resolution is gated to the UMA OOv3. No resolver until setUmaOracle
        // points at the live OOv3 — no admin discretion.
    }

    /// @notice wire the agent policy gate (onlyRole admin).
    function setPolicyAdapter(address policyAdapter_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(policyAdapter_ != address(0), "zero adapter");
        policyAdapter = policyAdapter_;
    }

    /// @notice wire the KYC registry that gates deal creation (onlyRole admin).
    function setKycRegistry(address kycRegistry_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(kycRegistry_ != address(0), "zero registry");
        kycRegistry = kycRegistry_;
    }

    /// @notice point dispute resolution at the UMA OOv3 (onlyRole admin).
    function setUmaOracle(address umaOracle_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(umaOracle_ != address(0), "zero oracle");
        umaOracle = umaOracle_;
    }

    /// @notice wire the reputation vouch pools (§4.6) for lost-dispute slashing (admin).
    function setReputation(address reputation_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(reputation_ != address(0), "zero reputation");
        reputation = reputation_;
    }

    /// @notice configure the fixed stake-token penalty slashed on a lost dispute (admin).
    /// Set to 0 to disable slashing.
    function setReputationSlashAmount(uint256 amount_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        reputationSlashAmount = amount_;
    }

    /// @notice configure the post-completion holdback + window (§4.30) (admin).
    function setHoldbackConfig(uint256 holdbackBps_, uint256 postCompletionWindow_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(holdbackBps_ < BPS, "holdback >= 100%");
        holdbackBps = holdbackBps_;
        postCompletionWindow = postCompletionWindow_;
    }

    /// @notice configure the user dispute bond (§4.30) (admin). A non-zero `postDisputeFee`
    /// enables a flat fee (in `disputeFeeToken`) locked on raising a post-completion dispute.
    function setDisputeFeeConfig(IERC20 token, uint256 fee, address treasury) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require((fee == 0) || (address(token) != address(0) && treasury != address(0)), "bad fee config");
        disputeFeeToken = token;
        postDisputeFee = fee;
        feeTreasury = treasury;
    }

    /// @notice record the seller's @handle (vouch-pool key) for an agreement, pre-funding.
    /// Only the seller may set it; once set it is immutable for the agreement.
    function setSellerHandle(bytes32 agreementId, bytes32 handle) external {
        Agreement storage a = _agreements[agreementId];
        require(msg.sender == a.seller, "not seller");
        require(a.status == Status.NONE, "already funded");
        require(handle != bytes32(0), "zero handle");
        require(sellerHandle[agreementId] == bytes32(0), "already set");
        sellerHandle[agreementId] = handle;
    }

    /// @notice configure live UMA dispute params (onlyRole admin): liveness, identifier,
    /// bond (in disputeCurrency), and the bond currency (USDC once live).
    function setDisputeConfig(uint256 liveness, bytes32 identifier, uint256 bond, address currency)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        disputeLiveness = liveness;
        disputeIdentifier = identifier;
        disputeBond = bond;
        disputeCurrency = currency;
    }

    /// @notice Treasury deposits the UMA assertion bond currency (USDC) into the vault.
    /// The vault is the `assertTruth` asserter, so it must hold the bond itself.
    function depositDisputeBond(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(disputeCurrency != address(0), "no currency");
        IERC20(disputeCurrency).transferFrom(msg.sender, address(this), amount);
    }

    /// @notice Approve the UMA OOv3 to pull the assertion bond from the vault.
    function approveDisputeBond(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(umaOracle != address(0) && disputeCurrency != address(0), "not configured");
        IERC20(disputeCurrency).approve(umaOracle, amount);
    }

    // ---------------------------------------------------------------- create

    function createAgreement(
        address buyer,
        address seller,
        Milestone[] calldata milestones,
        uint256 feeBps,
        uint256 disputeWindowSeconds,
        bytes32 termsHash
    ) external nonReentrant returns (bytes32 agreementId) {
        require(msg.sender == buyer || msg.sender == seller, "not party");
        require(buyer != address(0) && seller != address(0), "zero addr");
        require(buyer != seller, "same party");
        require(!sanctioned[buyer] && !sanctioned[seller], "sanctioned");
        require(milestones.length > 0 && milestones.length <= MAX_MILESTONES, "milestone count");
        require(feeBps < BPS, "feeBps >= BPS");
        require(disputeWindowSeconds > 0, "zero window");
        // Verified-identity gate: both parties must be KYC-verified (when wired).
        if (kycRegistry != address(0)) {
            require(IKYCRegistry(kycRegistry).isVerifiedAccount(buyer), "buyer not KYC");
            require(IKYCRegistry(kycRegistry).isVerifiedAccount(seller), "seller not KYC");
        }
        // NOTE (deferred): @handle check via Resolver, and agent session-key delegation
        // via PolicyAdapter for createAgreement, are added when those flows are wired.

        uint256 totalMilestone;
        for (uint256 i; i < milestones.length; i++) {
            require(milestones[i].amount > 0, "zero milestone");
            totalMilestone += milestones[i].amount;
        }
        uint256 fee = (totalMilestone * feeBps) / (BPS - feeBps);
        uint256 fundedAmount = totalMilestone + fee;

        agreementId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        Agreement storage a = _agreements[agreementId];
        a.buyer = buyer;
        a.seller = seller;
        a.feeBps = feeBps;
        a.fundedAmount = fundedAmount;
        a.totalMilestone = totalMilestone;
        a.fee = fee;
        a.disputeWindowSeconds = disputeWindowSeconds;
        a.termsHash = termsHash;
        a.createdAt = block.timestamp; // unfunded-TTL clock starts at creation (gap fix #1)
        a.status = Status.NONE;
        for (uint256 i; i < milestones.length; i++) {
            a.milestones.push(milestones[i]);
        }
        emit Created(agreementId, fundedAmount, fee);
    }

    // ---------------------------------------------------------------- fund

    function credit(bytes32 agreementId, bytes32 receiptNonce) external nonReentrant {
        Agreement storage a = _agreements[agreementId];
        require(hasRole(RECEIPT_MIRROR_ROLE, msg.sender), "not mirror");
        require(receiptNonce != bytes32(0), "zero nonce");
        require(!consumedReceipts[receiptNonce], "receipt replayed");
        require(a.status == Status.NONE, "not none");
        consumedReceipts[receiptNonce] = true;
        a.status = Status.FUNDED;
        a.autoReleaseAt = block.timestamp + a.disputeWindowSeconds;
        a.version += 1;
        emit Funded(agreementId, receiptNonce, a.fundedAmount);
    }

    // ---------------------------------------------------------------- release

    function approveMilestone(bytes32 agreementId, uint256 seq, bytes calldata proof)
        external
        nonReentrant
    {
        Agreement storage a = _agreements[agreementId];
        require(a.status == Status.FUNDED, "not funded");
        require(seq < a.milestones.length, "seq oob");
        uint256 amount = a.milestones[seq].amount;
        _checkBuyerOrAgent(a, amount);
        if (a.milestones[seq].proofHash != bytes32(0)) {
            require(keccak256(proof) == a.milestones[seq].proofHash, "proof mismatch");
        }
        _releaseMilestone(a, agreementId, seq);
        if (msg.sender != a.buyer) {
            // Agent acted within policy — record the spend against its daily cap (CEI: after effect).
            IPolicyAdapter(policyAdapter).recordSpend(msg.sender, amount);
        }
    }

    /// @dev allows the buyer, or a session key bound to the buyer that passes policy.
    function _checkBuyerOrAgent(Agreement storage a, uint256 amount) internal view {
        if (msg.sender == a.buyer) return;
        require(policyAdapter != address(0), "not buyer");
        IPolicyAdapter pa = IPolicyAdapter(policyAdapter);
        require(pa.principalOf(msg.sender) == a.buyer, "not buyer");
        require(pa.assertAllowed(msg.sender, address(this), amount), "policy denied");
    }

    function autoReleaseAfterWindow(bytes32 agreementId, uint256 seq) external nonReentrant {
        Agreement storage a = _agreements[agreementId];
        require(a.status == Status.FUNDED, "not funded");
        require(block.timestamp >= a.autoReleaseAt, "window not passed");
        // Auto-release has no proof — it fires only because the buyer let the window lapse.
        _releaseMilestone(a, agreementId, seq);
    }

    function _releaseMilestone(Agreement storage a, bytes32 agreementId, uint256 seq) private {
        require(seq < a.milestones.length, "seq oob");
        Milestone storage m = a.milestones[seq];
        require(!m.released, "already released");
        m.released = true;
        a.releasedAmount += m.amount;
        a.version += 1;
        emit MilestoneReleased(agreementId, seq, m.amount);
        if (a.releasedAmount == a.totalMilestone) {
            a.status = Status.SETTLED;
            // Post-completion holdback (§4.30): lock a portion of the payout until the window closes.
            holdbackOf[agreementId] = (a.totalMilestone * holdbackBps) / BPS;
            settledAtOf[agreementId] = block.timestamp;
        }
    }

    // ---------------------------------------------------------------- dispute

    function raiseDispute(bytes32 agreementId) external nonReentrant returns (bytes32 assertionId) {
        Agreement storage a = _agreements[agreementId];
        require(msg.sender == a.buyer || msg.sender == a.seller, "not party");
        require(a.status == Status.FUNDED, "not funded");
        a.status = Status.DISPUTED;
        a.version += 1;

        // Mint a UMA OOv3 assertion ("the buyer should win this dispute"). With a live
        // OOv3 wired, `assertTruth` posts the bond; the hash is a reference fallback.
        bytes memory claim = abi.encode(agreementId);
        if (umaOracle.code.length > 0) {
            assertionId = IOptimisticOracleV3(umaOracle).assertTruth(
                claim, address(this), address(this), address(0),
                uint64(disputeLiveness), disputeCurrency, disputeBond, disputeIdentifier, bytes32(0)
            );
        } else {
            assertionId = keccak256(abi.encodePacked("assertion", agreementId, block.timestamp));
        }
        assertionToAgreement[assertionId] = agreementId;
        emit Disputed(agreementId, assertionId);
    }

    /// @dev UMA OOv3 callback — the sole dispute resolver (no admin discretion).
    /// `assertedTruthfully` true means the "buyer wins" claim held → REFUNDED; else SETTLED.
    function assertionResolvedCallback(bytes32 assertionId, bool assertedTruthfully)
        external
        nonReentrant
    {
        require(msg.sender == umaOracle, "not oracle");
        bytes32 agreementId = assertionToAgreement[assertionId];
        require(agreementId != bytes32(0), "unknown assertion");
        _resolveDispute(agreementId, assertedTruthfully);
        delete assertionToAgreement[assertionId];
    }

    /// @dev direct resolution entry (reference/mock oracle path), gated to the oracle address.
    function resolveDispute(bytes32 agreementId, bool buyerWins) external nonReentrant {
        require(msg.sender == umaOracle, "not oracle");
        _resolveDispute(agreementId, buyerWins);
    }

    function _resolveDispute(bytes32 agreementId, bool buyerWins) private {
        Agreement storage a = _agreements[agreementId];
        require(a.status == Status.DISPUTED, "not disputed");

        if (buyerWins) {
            // Gap fix #3: REFUNDED becomes pull-based bookkeeping — the unreleased remainder is owed to the buyer and claimable via `claimRefund`, instead of relying on an off-chain actor to move it back. Conservation holds: refundableOf tracks exactly what left the seller side; released milestones already paid out. 
            uint256 due = a.fundedAmount - a.releasedAmount;
            refundableOf[agreementId] += due;
            emit RefundDue(agreementId, due);
        }

        a.status = buyerWins ? Status.REFUNDED : Status.SETTLED;
        a.version += 1;
        // Reputation slashing on a lost dispute (§4.6): `buyerWins` means the seller lost,
        // so slash their vouch pool to compensate the buyer. Best-effort — it must never
        // block the dispute resolution itself.
        if (buyerWins && reputation != address(0) && sellerHandle[agreementId] != bytes32(0) && reputationSlashAmount > 0) {
            _slashReputation(agreementId, a.buyer);
        }

        emit Resolved(agreementId, buyerWins);
    }

    /// @dev Slash up to `reputationSlashAmount` from the seller's vouch pool to the buyer.
    /// Wrapped in try/catch so a broken/unfunded reputation pool can't brick resolution.
    function _slashReputation(bytes32 agreementId, address beneficiary) private {
        bytes32 handle = sellerHandle[agreementId];
        uint256 total = IReputationStake(reputation).totalAssetsOf(handle);
        if (total == 0) return;
        uint256 amount = reputationSlashAmount < total ? reputationSlashAmount : total;
        try IReputationStake(reputation).slash(handle, amount, beneficiary) {
            // slashed
        } catch {
            // ignore — dispute resolution proceeds regardless
        }
    }

    // ------------------------------------------ post-completion disputes + holdback (§4.30)

    event HoldbackReleased(bytes32 indexed agreementId, uint256 amount);
    event PostDisputeRaised(bytes32 indexed agreementId, address indexed raiser);
    event PostDisputeResolved(bytes32 indexed agreementId, uint8 ruling, address indexed raiser);

    // ---------------------------------------------------------------- anti-stuck paths (gap fixes)

    /// @notice Unfunded agreements expire if nobody funds them within `unfundedTtl` of creation —
    /// otherwise a created-but-never-funded deal litters storage forever (gap fix #1). Admin-tunable;
    /// 0 disables expiry. Either party may sweep an expired NONE-state slot. No money moved: the fee
    /// carve-out only exists once credited (`fundedAmount == 0` while unfunded), so conservation holds.
    uint256 public unfundedTtl = 30 days;

    /// @notice Refund bookkeeping (§4.32): when a funded agreement ends REFUNDED — buyer wins a live
    /// dispute or an oracle-forced cancel — the full funded amount becomes claimable by the buyer here.
    /// Pull-based like everything else in this vault: no off-chain actor has to show up to move it.
    mapping(bytes32 => uint256) public refundableOf; // agreementId -> kobo claimable by buyer

    event Cancelled(bytes32 indexed agreementId, address indexed by); // unfunded sweep (no funds at stake)
    event RefundDue(bytes32 indexed agreementId, uint256 amount); // buyer-wins dispute: kobo now claimable via claimRefund (§ gap fix #3)
    event RefundClaimed(bytes32 indexed agreementId, address indexed buyer, uint256 amount); // pull-based refund leg (§ gap fix #3)

    /// @notice Set how long an unfunded (NONE-state) agreement may linger before either party can sweep it (admin). 0 disables.
    function setUnfundedTtl(uint256 ttl) external onlyRole(DEFAULT_ADMIN_ROLE) {
        unfundedTtl = ttl;
    }

    /// @notice Sweep a created-but-never-funded agreement that outlived `unfundedTtl`. Either party.
    /// Emits `Cancelled`. Zero-value transition: nothing was ever credited, so conservation holds.
    /// Also releases any pre-funding sellerHandle reservation bound to the slot.
    function cancelUnfunded(bytes32 agreementId) external nonReentrant {
        Agreement storage a = _agreements[agreementId];
        require(a.status == Status.NONE, "not none"); // funded / settled / refunded — not ours to sweep
        require(msg.sender == a.buyer || msg.sender == a.seller, "not party");
        require(unfundedTtl > 0 && block.timestamp >= a.createdAt + unfundedTtl, "ttl not passed");
        delete sellerHandle[agreementId]; // release the pre-funding handle reservation (§ setSellerHandle)
        emit Cancelled(agreementId, msg.sender);
    }

    /// @notice Pull-based refund claim for agreements that ended REFUNDED with money still owed.
    /// Buyer-only (the credit came from their receipt-backed balance). Claim-gated like every other
    /// payout path here: second claim reverts ("nothing due"), so no double-pay even if the
    /// off-chain mirror leg never shows up again. Exact kobo — no rounding loss.
    function claimRefund(bytes32 agreementId) external nonReentrant {
        uint256 amount = refundableOf[agreementId];
        require(amount > 0, "nothing due"); // also guards double-claim: zeroed before any external call shape matters (book-entry only) 
        refundableOf[agreementId] = 0;
        emit RefundClaimed(agreementId, _agreements[agreementId].buyer, amount);
    }

    /// @dev keeper/anyone releases the holdback to the seller after the post-completion
    /// window, unless a dispute is open or the holdback was forfeited on uphold.
    function releaseHoldback(bytes32 agreementId) external nonReentrant {
        Agreement storage a = _agreements[agreementId];
        require(a.status == Status.SETTLED, "not settled");
        require(!holdbackReleased[agreementId], "already released");
        require(!postDisputed[agreementId], "disputed");
        require(block.timestamp >= settledAtOf[agreementId] + postCompletionWindow, "window not passed");
        holdbackReleased[agreementId] = true;
        emit HoldbackReleased(agreementId, holdbackOf[agreementId]);
    }

    /// @dev either party raises a post-completion dispute within the window (§4.30).
    function raisePostCompletionDispute(bytes32 agreementId) external nonReentrant {
        Agreement storage a = _agreements[agreementId];
        require(msg.sender == a.buyer || msg.sender == a.seller, "not party");
        require(a.status == Status.SETTLED, "not settled");
        require(!postDisputed[agreementId], "already disputed");
        require(block.timestamp < settledAtOf[agreementId] + postCompletionWindow, "window closed");
        postDisputed[agreementId] = true;
        postDisputeRaiser[agreementId] = msg.sender;

        // Lock the flat dispute bond (§4.30); refunded on uphold/inconclusive, forfeited on malicious.
        if (postDisputeFee > 0) {
            disputeFeeToken.transferFrom(msg.sender, address(this), postDisputeFee);
            paidDisputeFee[agreementId] = postDisputeFee;
        }

        emit PostDisputeRaised(agreementId, msg.sender);
    }

    /// @dev oracle resolves a post-completion dispute (§4.30): 0 = uphold (holdback clawed
    /// back to the raiser), 1 = malicious (raiser sanctioned, holdback to seller),
    /// 2 = inconclusive (holdback to seller, no sanction).
    function resolvePostCompletionDispute(bytes32 agreementId, uint8 ruling) external nonReentrant {
        require(msg.sender == umaOracle, "not oracle");
        require(postDisputed[agreementId], "not disputed");
        address raiser = postDisputeRaiser[agreementId];

        if (ruling == 0) {
            holdbackForfeited[agreementId] = true; // clawed back, not paid to the seller
        } else if (ruling == 1) {
            sanctioned[raiser] = true; // malicious raiser (§4.30)
        }
        // ruling == 2 (inconclusive): no sanction, holdback releases normally

        // Settle the dispute bond: malicious forfeits to the treasury; uphold/inconclusive
        // refund the raiser.
        uint256 fee = paidDisputeFee[agreementId];
        if (fee > 0) {
            paidDisputeFee[agreementId] = 0;
            if (ruling == 1) {
                disputeFeeToken.transfer(feeTreasury, fee);
            } else {
                disputeFeeToken.transfer(raiser, fee);
            }
        }

        holdbackReleased[agreementId] = true;
        postDisputed[agreementId] = false;
        emit PostDisputeResolved(agreementId, ruling, raiser);
    }

    // ---------------------------------------------------------------- views

    function getAgreement(bytes32 agreementId) external view returns (Agreement memory) {
        return _agreements[agreementId];
    }

    function fundedAmountOf(bytes32 id) external view returns (uint256) {
        return _agreements[id].fundedAmount;
    }

    function feeOf(bytes32 id) external view returns (uint256) {
        return _agreements[id].fee;
    }

    function totalMilestoneOf(bytes32 id) external view returns (uint256) {
        return _agreements[id].totalMilestone;
    }

    function releasedAmountOf(bytes32 id) external view returns (uint256) {
        return _agreements[id].releasedAmount;
    }

    function autoReleaseAtOf(bytes32 id) external view returns (uint256) {
        return _agreements[id].autoReleaseAt;
    }

    function statusOf(bytes32 id) external view returns (Status) {
        return _agreements[id].status;
    }

    function versionOf(bytes32 id) external view returns (uint8) {
        return _agreements[id].version;
    }
}
