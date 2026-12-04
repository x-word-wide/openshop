// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice OpenShop tasks/errands (build plan §4.25) — the general deal form. Ports
/// BuyChat's errand two-code proof to a book-entry kobo ledger (§4.32).
///
/// Lifecycle: POSTED → ACCEPTED → FUNDED → PICKED_UP (PICK- code) → AWAITING_CONFIRMATION
/// (DROP- code + proof) → COMPLETED (poster confirms / auto-release) | CANCELLED (before
/// pickup) | DISPUTED (after pickup).
///
/// Two-code proof closes the "collected but not delivered" gap: the handler can only
/// reach completion with the `DROP-` code, which is revealed at the dropoff. Codes are
/// hashed on-chain; plaintext is delivered off-chain (Chat layer).
///
/// Service-job proof variants (`ProofType`): PHOTO / GPS / RECIPIENT_CONFIRMATION; the
/// poster may pin a `requiredProofHash` (0 = any proof). Conservation:
/// `fee == handlerFeeReleased + posterRefund`.
contract TaskVault is AccessControl, ReentrancyGuard {
    bytes32 public constant CREDITOR_ROLE = keccak256("CREDITOR_ROLE");
    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    enum Status { NONE, POSTED, ACCEPTED, FUNDED, PICKED_UP, AWAITING_CONFIRMATION, COMPLETED, CANCELLED, DISPUTED }
    enum ProofType { PHOTO, GPS, RECIPIENT_CONFIRMATION, OTHER }

    struct Task {
        address poster;
        address handler;
        bytes32 titleHash;
        bytes32 descriptionHash;
        bytes32 locationHash; // geofence hash
        uint256 deadline;
        uint256 fee; // kobo
        bytes32 pickCodeHash;
        bytes32 dropCodeHash;
        ProofType proofType;
        bytes32 requiredProofHash; // 0 = any proof accepted
        uint256 autoReleaseWindow; // seconds
        uint256 completedAt; // when the handler submitted DROP- + proof
        uint256 handlerFeeReleased;
        uint256 posterRefund;
        Status status;
        uint8 version;
    }

    mapping(bytes32 => Task) public tasks;
    uint256 private _nonce;

    event TaskPosted(bytes32 indexed taskId, address indexed poster, uint256 fee);
    event TaskAccepted(bytes32 indexed taskId, address indexed handler);
    event TaskFunded(bytes32 indexed taskId, uint256 fee);
    event PickedUp(bytes32 indexed taskId);
    event Completed(bytes32 indexed taskId);
    event Confirmed(bytes32 indexed taskId);
    event AutoReleased(bytes32 indexed taskId);
    event TaskCancelled(bytes32 indexed taskId);
    event TaskDisputed(bytes32 indexed taskId, bytes32 assertionId);
    event TaskResolved(bytes32 indexed taskId, bool posterWins);

    error NotParty();
    error BadState();
    error ZeroHash();
    error BadCode();
    error BadProof();
    error Conservation();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(CREDITOR_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
    }

    // ------------------------------------------------------------- lifecycle

    function postTask(
        address poster,
        bytes32 titleHash,
        bytes32 descriptionHash,
        bytes32 locationHash,
        uint256 deadline,
        uint256 fee,
        bytes32 pickCodeHash,
        bytes32 dropCodeHash,
        ProofType proofType,
        bytes32 requiredProofHash,
        uint256 autoReleaseWindow
    ) external returns (bytes32 taskId) {
        if (poster == address(0)) revert ZeroHash();
        require(msg.sender == poster, "not poster");
        require(fee > 0, "zero fee");
        require(pickCodeHash != bytes32(0) && dropCodeHash != bytes32(0), "zero code");
        require(deadline > block.timestamp, "deadline passed");

        taskId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        Task storage t = tasks[taskId];
        t.poster = poster;
        t.titleHash = titleHash;
        t.descriptionHash = descriptionHash;
        t.locationHash = locationHash;
        t.deadline = deadline;
        t.fee = fee;
        t.pickCodeHash = pickCodeHash;
        t.dropCodeHash = dropCodeHash;
        t.proofType = proofType;
        t.requiredProofHash = requiredProofHash;
        t.autoReleaseWindow = autoReleaseWindow;
        t.status = Status.POSTED;
        emit TaskPosted(taskId, poster, fee);
    }

    function accept(bytes32 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        if (t.status != Status.POSTED) revert BadState();
        t.handler = msg.sender;
        t.status = Status.ACCEPTED;
        t.version += 1;
        emit TaskAccepted(taskId, msg.sender);
    }

    /// @dev Poster funds the fee (book-entry credit, gated to the creditor).
    function fund(bytes32 taskId) external nonReentrant {
        if (!hasRole(CREDITOR_ROLE, msg.sender)) revert NotParty();
        Task storage t = tasks[taskId];
        if (t.status != Status.ACCEPTED) revert BadState();
        t.status = Status.FUNDED;
        t.version += 1;
        emit TaskFunded(taskId, t.fee);
    }

    /// @dev Pickup: the handler proves the PICK- code (revealed only at pickup).
    function pickup(bytes32 taskId, bytes32 pickCode) external nonReentrant {
        Task storage t = tasks[taskId];
        if (msg.sender != t.handler) revert NotParty();
        if (t.status != Status.FUNDED) revert BadState();
        if (keccak256(abi.encodePacked(pickCode)) != t.pickCodeHash) revert BadCode();
        t.status = Status.PICKED_UP;
        t.version += 1;
        emit PickedUp(taskId);
    }

    /// @dev Complete: the handler submits the DROP- code (revealed only at dropoff) + proof.
    /// A handler who collected but never reached the dropoff cannot call this.
    function complete(bytes32 taskId, bytes32 dropCode, bytes32 proofHash) external nonReentrant {
        Task storage t = tasks[taskId];
        if (msg.sender != t.handler) revert NotParty();
        if (t.status != Status.PICKED_UP) revert BadState();
        if (keccak256(abi.encodePacked(dropCode)) != t.dropCodeHash) revert BadCode();
        if (proofHash == bytes32(0)) revert BadProof();
        if (t.requiredProofHash != bytes32(0) && proofHash != t.requiredProofHash) revert BadProof();

        t.completedAt = block.timestamp;
        t.status = Status.AWAITING_CONFIRMATION;
        t.version += 1;
        emit Completed(taskId);
    }

    /// @dev Poster confirms completion → fee releases to the handler.
    function confirm(bytes32 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        if (msg.sender != t.poster) revert NotParty();
        if (t.status != Status.AWAITING_CONFIRMATION) revert BadState();
        _releaseToHandler(t);
        t.status = Status.COMPLETED;
        t.version += 1;
        emit Confirmed(taskId);
    }

    /// @dev Auto-release: if the poster does not confirm within the window and no dispute
    /// is open, the fee releases to the handler automatically.
    function autoRelease(bytes32 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        if (t.status != Status.AWAITING_CONFIRMATION) revert BadState();
        if (block.timestamp < t.completedAt + t.autoReleaseWindow) revert BadState();
        _releaseToHandler(t);
        t.status = Status.COMPLETED;
        t.version += 1;
        emit AutoReleased(taskId);
    }

    /// @dev Cancel before pickup — full refund to the poster.
    function cancel(bytes32 taskId) external nonReentrant {
        Task storage t = tasks[taskId];
        if (msg.sender != t.poster && msg.sender != t.handler) revert NotParty();
        if (t.status != Status.POSTED && t.status != Status.ACCEPTED && t.status != Status.FUNDED) revert BadState();
        t.posterRefund = t.fee;
        t.status = Status.CANCELLED;
        t.version += 1;
        emit TaskCancelled(taskId);
    }

    // ------------------------------------------------------------- dispute

    function raiseDispute(bytes32 taskId) external nonReentrant returns (bytes32 assertionId) {
        Task storage t = tasks[taskId];
        if (msg.sender != t.poster && msg.sender != t.handler) revert NotParty();
        if (t.status != Status.PICKED_UP && t.status != Status.AWAITING_CONFIRMATION) revert BadState(); // after pickup only
        t.status = Status.DISPUTED;
        t.version += 1;
        assertionId = keccak256(abi.encodePacked("assertion", taskId, block.timestamp));
        emit TaskDisputed(taskId, assertionId);
    }

    /// @dev Reference resolution (RESOLVER_ROLE); production wires the UMA OOv3 callback.
    /// `posterWins` refunds the poster; otherwise the fee releases to the handler.
    function resolveDispute(bytes32 taskId, bool posterWins) external onlyRole(RESOLVER_ROLE) {
        Task storage t = tasks[taskId];
        if (t.status != Status.DISPUTED) revert BadState();
        if (posterWins) {
            t.posterRefund = t.fee;
        } else {
            _releaseToHandler(t);
        }
        t.status = Status.COMPLETED;
        t.version += 1;
        emit TaskResolved(taskId, posterWins);
    }

    // ------------------------------------------------------------- views

    function _releaseToHandler(Task storage t) internal {
        t.handlerFeeReleased = t.fee;
    }

    function statusOf(bytes32 taskId) external view returns (Status) {
        return tasks[taskId].status;
    }

    function getTask(bytes32 taskId) external view returns (Task memory) {
        return tasks[taskId];
    }

    function conservationHolds(bytes32 taskId) external view returns (bool) {
        Task storage t = tasks[taskId];
        return t.handlerFeeReleased + t.posterRefund <= t.fee;
    }
}
