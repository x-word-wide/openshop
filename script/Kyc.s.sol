// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";

/// @notice Testnet KYC bootstrap: verifies a set of accounts in the KYCRegistry so
/// `EscrowVault.createAgreement` (which enforces `isVerifiedAccount(buyer/seller)`) can
/// run on Base Sepolia. In production the VERIFIER_ROLE is held by a ZK verifier, not the
/// deployer — this direct-write path is for testnet only.
///
/// Run: PRIVATE_KEY=0x<verifier> forge script script/Kyc.s.sol:Kyc --rpc-url https://sepolia.base.org --broadcast
contract Kyc is Script {
    address constant KYC = 0xFEA95aAacC1433aa01967DCD4aF7b1CEdB67dD7e;

    function run() external {
        uint256 verifierPk = vm.envUint("PRIVATE_KEY");
        address verifier = vm.addr(verifierPk);

        // Accounts to verify: the deployer (active buyer) + a passive test seller.
        address[] memory accounts = new address[](2);
        accounts[0] = verifier;
        accounts[1] = 0x000000000000000000000000000000000000dEaD;

        vm.startBroadcast(verifierPk);
        for (uint256 i = 0; i < accounts.length; i++) {
            bytes32 nullifier = keccak256(abi.encodePacked("kyc-nullifier", accounts[i]));
            KYCRegistry(KYC).setKyc(nullifier, 2, bytes2("NG"));
            KYCRegistry(KYC).linkAccount(accounts[i], nullifier);
            console.log("verified:", accounts[i]);
        }
        vm.stopBroadcast();
    }
}
