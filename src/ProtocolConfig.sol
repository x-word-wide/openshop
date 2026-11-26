// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";

/// @notice OpenShop protocol parameters (build plan §3/§4, "config-first upgradeability").
/// Parameters change through a timelocked config. For the reference, OPERATOR_ROLE is
/// granted to the deployer; production grants it to a TimelockController + Safe multisig.
contract ProtocolConfig is AccessControl {
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    uint256 public protocolFeeBps = 100; // 1.0% carve-out from seller payout (§4.4)
    uint256 public disputeWindowSeconds = 7 days;
    uint256 public maxMilestones = 10;
    uint256 public disputeBondKobo = 0; // deferred in v1 (§4.32)

    event ParamSet(string indexed param, uint256 value);

    constructor(address operator) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(OPERATOR_ROLE, operator);
    }

    function setProtocolFeeBps(uint256 v) external onlyRole(OPERATOR_ROLE) {
        require(v < 10_000, "fee >= 100%");
        protocolFeeBps = v;
        emit ParamSet("protocolFeeBps", v);
    }

    function setDisputeWindowSeconds(uint256 v) external onlyRole(OPERATOR_ROLE) {
        require(v > 0, "zero window");
        disputeWindowSeconds = v;
        emit ParamSet("disputeWindowSeconds", v);
    }

    function setMaxMilestones(uint256 v) external onlyRole(OPERATOR_ROLE) {
        require(v > 0 && v <= 50, "range");
        maxMilestones = v;
        emit ParamSet("maxMilestones", v);
    }
}
