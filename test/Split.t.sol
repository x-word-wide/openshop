// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Split} from "../src/lib/Split.sol";

contract SplitTest is Test {
    function test_fullSplit_conserves() public pure {
        uint256[] memory bps = new uint256[](3);
        bps[0] = 5000;
        bps[1] = 3000;
        bps[2] = 2000;

        Split.SplitResult memory r = Split.compute(10000, bps);
        assertEq(r.amounts[0], 5000);
        assertEq(r.amounts[1], 3000);
        assertEq(r.amounts[2], 2000);
        assertEq(r.remainder, 0);
    }

    function test_partialSplit_remainder() public pure {
        uint256[] memory bps = new uint256[](1);
        bps[0] = 5000; // 50%

        Split.SplitResult memory r = Split.compute(10000, bps);
        assertEq(r.amounts[0], 5000);
        assertEq(r.remainder, 5000);
    }

    function test_roundingDust_inRemainder() public pure {
        uint256[] memory bps = new uint256[](3);
        bps[0] = 3333;
        bps[1] = 3333;
        bps[2] = 3334;

        Split.SplitResult memory r = Split.compute(100, bps); // 33, 33, 33 + dust 1
        assertEq(r.amounts[0] + r.amounts[1] + r.amounts[2], 99);
        assertEq(r.remainder, 1); // truncation dust, exact conservation
    }
}
