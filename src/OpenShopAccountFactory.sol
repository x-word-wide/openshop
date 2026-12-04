// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {ISenderCreator} from "account-abstraction/interfaces/ISenderCreator.sol";
import {OpenShopAccount} from "./OpenShopAccount.sol";

/// @notice CREATE2 factory for OpenShopAccount (mirrors eth-infinitism
/// `SimpleAccountFactory`). A UserOperation's `initCode` calls `createAccount`, which
/// returns the account address whether or not it is already deployed, so the EntryPoint's
/// `getSenderAddress` works before and after creation.
contract OpenShopAccountFactory {
    OpenShopAccount public immutable accountImplementation;
    ISenderCreator public immutable senderCreator;
    uint256 public immutable recoveryTimelock;

    error NotSenderCreator(address msgSender, address entity, address senderCreator);

    constructor(IEntryPoint entryPoint_, uint256 recoveryTimelock_) {
        accountImplementation = new OpenShopAccount(entryPoint_);
        senderCreator = entryPoint_.senderCreator();
        recoveryTimelock = recoveryTimelock_;
    }

    function createAccount(address owner, address policy, uint256 salt) public returns (OpenShopAccount ret) {
        if (msg.sender != address(senderCreator)) {
            revert NotSenderCreator(msg.sender, address(this), address(senderCreator));
        }
        address addr = getAddress(owner, policy, salt);
        if (addr.code.length > 0) {
            return OpenShopAccount(payable(addr));
        }
        ret = OpenShopAccount(
            payable(
                new ERC1967Proxy{salt: bytes32(salt)}(
                    address(accountImplementation),
                    abi.encodeCall(OpenShopAccount.initializeAccount, (owner, policy, recoveryTimelock))
                )
            )
        );
    }

    function getAddress(address owner, address policy, uint256 salt) public view returns (address) {
        return Create2.computeAddress(
            bytes32(salt),
            keccak256(
                abi.encodePacked(
                    type(ERC1967Proxy).creationCode,
                    abi.encode(
                        address(accountImplementation),
                        abi.encodeCall(OpenShopAccount.initializeAccount, (owner, policy, recoveryTimelock))
                    )
                )
            )
        );
    }
}
