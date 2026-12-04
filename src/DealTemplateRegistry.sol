// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ConditionGate} from "./lib/ConditionGate.sol";

/// @notice OpenShop Deal Engine template registry (build plan §4.27 — the Phase-3+ target
/// shape). Each deal kind is a registered template composed from audited modules; adding a
/// kind means registering a template, never writing a new money path.
///
/// New-template rule (§4.27): (a) reuse only the shared modules, (b) declare its condition
/// set, (c) pass guardian review (`audited`), (d) be timelock-activated, (e) audited before
/// activation. No template may move funds outside EscrowVault — this registry only declares
/// templates and their conditions; it holds/moves no funds.
contract DealTemplateRegistry is AccessControl {
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    uint256 public activationDelay = 2 days; // timelock before activation (§4.27 d)

    struct Template {
        bytes32 id;
        ConditionGate.Condition[] conditions; // condition set (§4.27 b)
        bool audited; // guardian-reviewed + audited (§4.27 c/e)
        bool active;
        uint256 proposedAt; // timelock start
    }

    mapping(bytes32 => Template) public templates;

    event TemplateRegistered(bytes32 indexed id);
    event TemplateProposed(bytes32 indexed id, uint256 activateAt);
    event TemplateActivated(bytes32 indexed id);
    event TemplateDeactivated(bytes32 indexed id);

    error NotAudited();
    error TimelockNotElapsed();

    constructor(address guardian) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(GUARDIAN_ROLE, guardian);
    }

    function setActivationDelay(uint256 delay) external onlyRole(DEFAULT_ADMIN_ROLE) {
        activationDelay = delay;
    }

    /// @dev Register (or replace) a template with its condition set. Only audited templates
    /// may later be activated.
    function registerTemplate(bytes32 id, ConditionGate.Condition[] calldata conditions, bool audited)
        external
        onlyRole(GUARDIAN_ROLE)
    {
        Template storage t = templates[id];
        t.id = id;
        delete t.conditions;
        for (uint256 i = 0; i < conditions.length; i++) {
            t.conditions.push(conditions[i]);
        }
        t.audited = audited;
        t.active = false;
        t.proposedAt = 0;
        emit TemplateRegistered(id);
    }

    /// @dev Start the activation timelock.
    function proposeActivation(bytes32 id) external onlyRole(GUARDIAN_ROLE) {
        Template storage t = templates[id];
        if (!t.audited) revert NotAudited();
        t.proposedAt = block.timestamp;
        emit TemplateProposed(id, block.timestamp + activationDelay);
    }

    /// @dev Activate after the timelock.
    function activate(bytes32 id) external onlyRole(GUARDIAN_ROLE) {
        Template storage t = templates[id];
        if (!t.audited) revert NotAudited();
        if (t.proposedAt == 0 || block.timestamp < t.proposedAt + activationDelay) revert TimelockNotElapsed();
        t.active = true;
        emit TemplateActivated(id);
    }

    function deactivate(bytes32 id) external onlyRole(GUARDIAN_ROLE) {
        templates[id].active = false;
        emit TemplateDeactivated(id);
    }

    function isActive(bytes32 id) external view returns (bool) {
        return templates[id].active;
    }

    function conditionCount(bytes32 id) external view returns (uint256) {
        return templates[id].conditions.length;
    }
}
