// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";

/// @notice OpenShop jurisdiction-matched jurors escalation manager (build plan §4.8).
///
/// UMA OOv3's default arbiter is the global DVM. For localised markets, a dispute should
/// instead go to a **jurisdiction-matched jury** (KYC-verified humans in the same country).
/// This contract is that jury: it is passed as the `escalationManager` to `assertTruth`;
/// when the OOv3 disputes an assertion it calls `assertionDisputedCallback`, and this
/// contract collects thresholded votes and records the jury's majority outcome.
///
/// The manager is deployed per-jurisdiction (`jurisdiction`); jurors are granted
/// `JUROR_ROLE` off-chain (KYC one-person-one-vote). On reaching `jurorThreshold`, the
/// jury resolves — the caller then acts on `juryOutcome` (ignore the dispute → assertion
/// stands, or escalate to the DVM), mirroring UMA's `ignoreDispute`/`escalateAssertion`.
/// This reference holds/moves no funds and is a pure authorisation/consensus layer.
contract JurisdictionEscalationManager is AccessControl {
    bytes32 public constant JUROR_ROLE = keccak256("JUROR_ROLE");
    bytes32 public constant OOV3_ROLE = keccak256("OOV3_ROLE");

    bytes2 public immutable jurisdiction; // ISO 3166-1 alpha-2, e.g. "NG"
    uint256 public jurorThreshold;

    struct Dispute {
        bytes32 assertionId;
        bool resolved;
        uint256 yesVotes; // "assertion was truthful"
        uint256 noVotes;
        bool outcome; // majority: true = assertion truthful
    }

    mapping(bytes32 => Dispute) public disputes;
    mapping(bytes32 => mapping(address => bool)) public hasVoted;

    event DisputeRecorded(bytes32 indexed assertionId, bytes2 jurisdiction);
    event VoteCast(bytes32 indexed assertionId, address indexed juror, bool assertedTruthfully);
    event JuryResolved(bytes32 indexed assertionId, bool assertedTruthfully, uint256 yesVotes, uint256 noVotes);

    error BadState();
    error UnknownDispute();
    error AlreadyVoted();

    constructor(bytes2 jurisdiction_, uint256 jurorThreshold_) {
        require(jurisdiction_ != bytes2(0), "zero jurisdiction");
        require(jurorThreshold_ > 0, "zero threshold");
        jurisdiction = jurisdiction_;
        jurorThreshold = jurorThreshold_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function setJurorThreshold(uint256 threshold) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(threshold > 0, "zero threshold");
        jurorThreshold = threshold;
    }

    function addJuror(address juror) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _grantRole(JUROR_ROLE, juror);
    }

    /// @dev Called by the UMA OOv3 when an assertion is disputed.
    function assertionDisputedCallback(bytes32 assertionId) external onlyRole(OOV3_ROLE) {
        Dispute storage d = disputes[assertionId];
        if (d.assertionId != bytes32(0) && d.resolved) revert BadState();
        if (d.assertionId == bytes32(0)) {
            d.assertionId = assertionId;
        }
        emit DisputeRecorded(assertionId, jurisdiction);
    }

    /// @dev A jurisdiction-matched juror votes on whether the assertion was truthful.
    function vote(bytes32 assertionId, bool assertedTruthfully) external onlyRole(JUROR_ROLE) {
        Dispute storage d = disputes[assertionId];
        if (d.assertionId == bytes32(0)) revert UnknownDispute();
        if (d.resolved) revert BadState();
        if (hasVoted[assertionId][msg.sender]) revert AlreadyVoted();
        hasVoted[assertionId][msg.sender] = true;

        if (assertedTruthfully) d.yesVotes += 1;
        else d.noVotes += 1;
        emit VoteCast(assertionId, msg.sender, assertedTruthfully);

        if (d.yesVotes + d.noVotes >= jurorThreshold) {
            d.resolved = true;
            d.outcome = d.yesVotes > d.noVotes;
            emit JuryResolved(assertionId, d.outcome, d.yesVotes, d.noVotes);
        }
    }

    function juryOutcome(bytes32 assertionId) external view returns (bool) {
        return disputes[assertionId].outcome;
    }

    function isResolved(bytes32 assertionId) external view returns (bool) {
        return disputes[assertionId].resolved;
    }
}
