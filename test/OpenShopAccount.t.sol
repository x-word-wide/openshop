// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EntryPoint} from "account-abstraction/core/EntryPoint.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {ISenderCreator} from "account-abstraction/interfaces/ISenderCreator.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {OpenShopAccount} from "../src/OpenShopAccount.sol";
import {OpenShopAccountFactory} from "../src/OpenShopAccountFactory.sol";
import {PolicyAdapter} from "../src/PolicyAdapter.sol";
import {P256Verifier} from "p256-verifier/src/P256Verifier.sol";
import {P256} from "p256-verifier/src/P256.sol";

contract OpenShopAccountTest is Test {
    EntryPoint internal entryPoint;
    OpenShopAccount internal implementation;
    PolicyAdapter internal policy;
    OpenShopAccount internal account;

    uint256 internal ownerPk = 0xA11CE;
    address internal owner = vm.addr(ownerPk);
    uint256 internal sessionPk = 0xB0B;
    address internal sessionKey = vm.addr(sessionPk);

    uint256 internal constant TIMELOCK = 24 hours;
    address internal constant TARGET = address(0xCAFE);
    address internal constant OTHER = address(0xBEEF);

    // P256 WebAuthn test vector (generated with a deterministic P256 key, signed over
    // sha256(authenticatorData || sha256(clientDataJSON))). requireUserVerification = true.
    bytes32 internal constant PASSKEY_USER_OP_HASH = 0xef3000fd05be7443919cf8327599b2349e9f3cf432a1f0b728566a964e41509f;
    uint256 internal constant PASSKEY_X = 0x7268876e19db7d7a651d55d5f3cd08b0f14f0f2d99ac383d56e705cc58b2de09;
    uint256 internal constant PASSKEY_Y = 0x272f3460d10844d9d8a77c0f6f5754c8e1c7fa3a58c6671f9199d8710af43878;
    uint256 internal constant PASSKEY_R = 0xe45601a2b9e547f4dd586a589026ba4116e5930aee7f39b0935f08ce22bb3b96;
    uint256 internal constant PASSKEY_S = 0x38805cff7bd580b9c40f2a996276c5ea13efbf4baa37f0a3f4e7bb821e77e890;

    function setUp() public {
        entryPoint = new EntryPoint();
        implementation = new OpenShopAccount(entryPoint);
        policy = new PolicyAdapter(address(this));
        account = _deployAccount(owner, address(policy));
        // deploy the audited P256 verifier at its deterministic CREATE2 address
        vm.etch(P256.VERIFIER, type(P256Verifier).runtimeCode);
    }

    function _deployAccount(address anOwner, address policy_) internal returns (OpenShopAccount) {
        return OpenShopAccount(
            payable(
                address(
                    new ERC1967Proxy(
                        address(implementation),
                        abi.encodeCall(OpenShopAccount.initializeAccount, (anOwner, policy_, TIMELOCK))
                    )
                )
            )
        );
    }

    function _userOp(bytes memory callData, bytes memory signature) internal view returns (PackedUserOperation memory) {
        return PackedUserOperation({
            sender: address(account),
            nonce: 0,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32(0),
            preVerificationGas: 0,
            gasFees: bytes32(0),
            paymasterAndData: "",
            signature: signature
        });
    }

    function _ecdsa(bytes32 digest, uint256 pk) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _sessionSig(bytes32 digest) internal returns (bytes memory) {
        return abi.encodePacked(_ecdsa(digest, sessionPk), sessionKey);
    }

    function _validateAsEntryPoint(bytes memory callData, bytes memory signature, bytes32 digest)
        internal
        returns (uint256)
    {
        PackedUserOperation memory op = _userOp(callData, signature);
        vm.prank(address(entryPoint));
        return account.validateUserOp(op, digest, 0);
    }

    // ------------------------------------------------------------- initialization

    function test_initialization_setsOwnerPolicyTimelock() public view {
        assertEq(account.owner(), owner);
        assertEq(address(account.policy()), address(policy));
        assertEq(account.recoveryTimelock(), TIMELOCK);
        assertEq(address(account.entryPoint()), address(entryPoint));
    }

    function test_singleArgInitializer_reverts() public {
        vm.expectRevert(bytes("use full initializer"));
        account.initialize(owner);
    }

    // ------------------------------------------------------------- owner signature

    function test_ownerSignature_valid() public {
        bytes32 digest = keccak256("owner op");
        bytes memory sig = _ecdsa(digest, ownerPk);
        assertEq(_validateAsEntryPoint("", sig, digest), 0);
    }

    function test_ownerSignature_wrongSigner() public {
        bytes32 digest = keccak256("owner op");
        bytes memory sig = _ecdsa(digest, sessionPk); // signed by session key, not owner
        assertEq(_validateAsEntryPoint("", sig, digest), 1); // SIG_VALIDATION_FAILED
    }

    // ------------------------------------------------------------- session keys

    function _grantSessionKey(address[] memory allowed) internal {
        policy.grant(sessionKey, address(account), type(uint256).max, type(uint256).max, block.timestamp + 7 days);
        if (allowed.length > 0) {
            policy.setAllowedContracts(sessionKey, allowed);
        }
    }

    function _executeCallData(address target) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(keccak256("execute(address,uint256,bytes)")), target, uint256(0), bytes(""));
    }

    function test_sessionKey_valid() public {
        _grantSessionKey(new address[](0));
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 0);
    }

    function test_sessionKey_notBoundToAccount() public {
        // grant the key to a DIFFERENT principal, not the account
        policy.grant(sessionKey, address(0x9999), type(uint256).max, type(uint256).max, block.timestamp + 7 days);
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 1);
    }

    function test_sessionKey_wrongSigner() public {
        _grantSessionKey(new address[](0));
        bytes32 digest = keccak256("session op");
        // signature by owner key, but encoded as a session-key sig bound to sessionKey
        bytes memory badSig = abi.encodePacked(_ecdsa(digest, ownerPk), sessionKey);
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), badSig, digest), 1);
    }

    function test_sessionKey_targetNotAllowed() public {
        address[] memory allowed = new address[](1);
        allowed[0] = TARGET;
        _grantSessionKey(allowed);
        bytes32 digest = keccak256("session op");
        // call to OTHER, which is not on the allow-list
        assertEq(_validateAsEntryPoint(_executeCallData(OTHER), _sessionSig(digest), digest), 1);
    }

    function test_sessionKey_targetAllowed() public {
        address[] memory allowed = new address[](1);
        allowed[0] = TARGET;
        _grantSessionKey(allowed);
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 0);
    }

    function test_sessionKey_revoked() public {
        _grantSessionKey(new address[](0));
        policy.revoke(sessionKey);
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 1);
    }

    function test_sessionKey_expired() public {
        policy.grant(sessionKey, address(account), type(uint256).max, type(uint256).max, block.timestamp + 1);
        vm.warp(block.timestamp + 2);
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 1);
    }

    // ------------------------------------------------------------- recovery (§4.1)

    function test_initiateRecovery_freezesAndPauses() public {
        _grantSessionKey(new address[](0));

        address newSigner = address(0x1111);
        vm.prank(owner);
        account.initiateRecovery(newSigner);

        assertEq(account.pendingSigner(), newSigner);
        assertTrue(account.paused());
        assertEq(account.recoveryEpoch(), 1);
        assertTrue(policy.principalFrozen(address(account)));

        // session keys now frozen -> validation fails
        bytes32 digest = keccak256("session op");
        assertEq(_validateAsEntryPoint(_executeCallData(TARGET), _sessionSig(digest), digest), 1);
    }

    function test_paused_blocksOwnerValidation() public {
        vm.prank(owner);
        account.initiateRecovery(address(0x1111));

        bytes32 digest = keccak256("owner op");
        assertEq(_validateAsEntryPoint("", _ecdsa(digest, ownerPk), digest), 1);
    }

    function test_cancelRecovery_unpauses() public {
        vm.prank(owner);
        account.initiateRecovery(address(0x1111));

        vm.prank(owner);
        account.cancelRecovery();

        assertFalse(account.paused());
        assertEq(account.pendingSigner(), address(0));
    }

    function test_finalizeRecovery_beforeTimelock_reverts() public {
        vm.prank(owner);
        account.initiateRecovery(address(0x1111));

        vm.expectRevert(OpenShopAccount.TimelockNotElapsed.selector);
        account.finalizeRecovery();
    }

    function test_finalizeRecovery_rotatesOwner() public {
        address newSigner = address(0x1111);
        vm.prank(owner);
        account.initiateRecovery(newSigner);

        vm.warp(block.timestamp + TIMELOCK + 1);
        account.finalizeRecovery();

        assertEq(account.owner(), newSigner);
        assertFalse(account.paused());
        assertEq(account.pendingSigner(), address(0));
    }

    function test_initiateRecovery_unauthorized_reverts() public {
        vm.expectRevert(OpenShopAccount.NotAuthorized.selector);
        vm.prank(address(0xDEAD));
        account.initiateRecovery(address(0x1111));
    }

    // ------------------------------------------------------------- guardians

    function test_guardian_canInitiateRecovery() public {
        address guardian = address(0x2222);
        address[] memory g = new address[](1);
        g[0] = guardian;
        vm.prank(owner);
        account.setGuardians(g);
        assertTrue(account.isGuardian(guardian));

        vm.prank(guardian);
        account.initiateRecovery(address(0x1111));
        assertEq(account.pendingSigner(), address(0x1111));
    }

    function test_guardian_canCancelRecovery() public {
        address guardian = address(0x2222);
        address[] memory g = new address[](1);
        g[0] = guardian;
        vm.prank(owner);
        account.setGuardians(g);

        vm.prank(owner);
        account.initiateRecovery(address(0x1111));

        vm.prank(guardian);
        account.cancelRecovery();
        assertFalse(account.paused());
    }

    // ------------------------------------------------------------- factory

    function test_factory_createAccount_matchesDirectDeploy() public {
        OpenShopAccountFactory factory = new OpenShopAccountFactory(entryPoint, TIMELOCK);

        uint256 salt = 7;
        address expected = factory.getAddress(owner, address(policy), salt);

        // create through the factory as the EntryPoint's SenderCreator
        ISenderCreator senderCreator = entryPoint.senderCreator();
        vm.prank(address(senderCreator));
        OpenShopAccount created = factory.createAccount(owner, address(policy), salt);

        assertEq(address(created), expected);
        assertEq(created.owner(), owner);
        assertEq(address(created.policy()), address(policy));
    }

    // ------------------------------------------------------------- passkey (WebAuthn)

    function _passkeySig() internal pure returns (bytes memory) {
        OpenShopAccount.PasskeySignature memory ps = OpenShopAccount.PasskeySignature({
            authenticatorData: hex"6264aebdc1ec94d5300a32bb3e1dd311cb05d95ffb5890e8211f055eeb2988d10500000000",
            clientDataJSON: '{"type":"webauthn.get","challenge":"7zAA_QW-dEORnPgydZmyNJ6fPPQyofC3KFZqlk5BUJ8","origin":"https://openshop.app"}',
            challengeLocation: 23,
            responseTypeLocation: 1,
            r: PASSKEY_R,
            s: PASSKEY_S
        });
        return abi.encodePacked(bytes1(0x01), abi.encode(ps));
    }

    function test_passkey_valid() public {
        vm.prank(owner);
        account.setPasskey(PASSKEY_X, PASSKEY_Y);
        assertEq(_validateAsEntryPoint("", _passkeySig(), PASSKEY_USER_OP_HASH), 0);
    }

    function test_passkey_wrongChallenge_rejected() public {
        vm.prank(owner);
        account.setPasskey(PASSKEY_X, PASSKEY_Y);
        // same assertion, but a different userOpHash -> challenge mismatch -> rejected
        assertEq(_validateAsEntryPoint("", _passkeySig(), keccak256("different-op")), 1);
    }

    function test_passkey_noPasskeySet_rejected() public {
        // WebAuthn signature with no passkey configured -> rejected
        assertEq(_validateAsEntryPoint("", _passkeySig(), PASSKEY_USER_OP_HASH), 1);
    }

    function test_setAndClearPasskey() public {
        vm.prank(owner);
        account.setPasskey(PASSKEY_X, PASSKEY_Y);
        assertEq(account.passkeyX(), PASSKEY_X);
        assertEq(account.passkeyY(), PASSKEY_Y);

        vm.prank(owner);
        account.clearPasskey();
        assertEq(account.passkeyX(), 0);
        assertEq(account.passkeyY(), 0);
    }
}
