// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FoodBarnVault} from "../../src/FoodBarnVault.sol";

/// @notice Handler-based invariant: randomly drives FoodBarnVault and checks conservation.
/// Graceful try/catch keeps the handler revert-free.
contract FoodBarnHandler {
    FoodBarnVault public vault;
    uint256 private nonce;

    constructor(FoodBarnVault v) {
        vault = v;
    }

    function fund(uint256 amount) external {
        amount = (amount % 1_000_000 ether) + 1;
        vault.fundWallet(address(this), amount, keccak256(abi.encode(++nonce)));
    }

    function mintFoodOnly(uint256 amount) external {
        amount = (amount % 1_000_000 ether) + 1;
        vault.mintFoodOnly(address(this), amount, keccak256(abi.encode(++nonce)));
    }

    function mark(uint256 amount) external {
        amount = (amount % 1_000_000 ether) + 1;
        try vault.markBoxes(amount) {} catch {}
    }

    function dispatch(uint256 amount) external {
        amount = (amount % 1_000_000 ether) + 1;
        try vault.dispatch(address(this), amount) {} catch {}
    }

    function contributeToPot(uint256 amount) external {
        amount = (amount % 1_000_000 ether) + 1;
        try vault.contributeToPot(amount) {} catch {}
    }

    function dispatchUnit() external {
        try vault.dispatchUnit() {} catch {}
    }

    function refund() external {
        vault.refund();
    }
}

contract FoodBarnInvariantHarness is Test {
    FoodBarnVault internal vault;
    FoodBarnHandler internal handler;

    function setUp() public {
        vault = new FoodBarnVault(address(this));
        vault.setUnitTarget(9_000);
        handler = new FoodBarnHandler(vault);
        vault.grantRole(vault.RECEIPT_MIRROR_ROLE(), address(handler));
        vault.grantRole(vault.DISPATCHER_ROLE(), address(handler));
        targetContract(address(handler));
    }

    function invariant_conservation() public view {
        assertTrue(vault.conserved(), "conservation broken");
    }
}
