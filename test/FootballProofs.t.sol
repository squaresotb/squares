// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.37;

import {Base} from "./Base.sol";
import {ReclaimCheck} from "../src/ReclaimCheck.sol";
import {FootballProofs} from "../src/FootballProofs.sol";

/// @notice FootballProofs against real proofs of Christmas 2025's three games and an overtime game.
contract FootballProofsTest is Base {
    function _eq(uint16[4] memory got, uint16[4] memory want) internal pure {
        for (uint256 i; i < 4; ++i) {
            assertEq(got[i], want[i]);
        }
    }

    function test_regulation() public view {
        FootballProofs.Result memory r = proofs.result(_game("xmas25_dal_wsh"), _proof("xmas25_dal_wsh"));
        _eq(r.home, [uint16(3), 10, 20, 23]); // WSH
        _eq(r.away, [uint16(7), 24, 27, 30]); // DAL
        assertGt(r.provedAt, _game("xmas25_dal_wsh").kickoff);
    }

    function test_nullQuarters() public view {
        // BALLDONTLIE writes MIN's scoreless second quarter and three of DET's as null.
        FootballProofs.Result memory r = proofs.result(_game("xmas25_det_min"), _proof("xmas25_det_min"));
        _eq(r.home, [uint16(7), 7, 13, 23]);
        _eq(r.away, [uint16(0), 7, 7, 10]);
        r = proofs.result(_game("xmas25_den_kc"), _proof("xmas25_den_kc"));
        _eq(r.home, [uint16(0), 7, 10, 13]);
        _eq(r.away, [uint16(3), 6, 13, 20]);
    }

    function test_overtime() public view {
        // NYG @ DAL: 37-37 after four, DAL's field goal in OT. The final includes overtime.
        FootballProofs.Result memory r = proofs.result(_game("ot25_nyg_dal"), _proof("ot25_nyg_dal"));
        _eq(r.home, [uint16(0), 10, 17, 40]);
        _eq(r.away, [uint16(6), 13, 16, 37]);
    }

    function test_rejectsChangedPoints() public {
        FootballProofs.Game memory g = _game("xmas25_dal_wsh");
        for (uint256 i; i < 4; ++i) {
            FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
            p.homePts[i] += 1;
            vm.expectRevert(FootballProofs.BadContext.selector);
            proofs.result(g, p);
            p = _proof("xmas25_dal_wsh");
            p.awayPts[i] += 10;
            vm.expectRevert(FootballProofs.BadContext.selector);
            proofs.result(g, p);
        }
    }

    function test_rejectsMovedPoints() public {
        // The same total, moved between quarters: still a different context.
        FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
        p.homePts[0] -= 1;
        p.homePts[1] += 1;
        vm.expectRevert(FootballProofs.BadContext.selector);
        proofs.result(_game("xmas25_dal_wsh"), p);
    }

    function test_rejectsInventedOvertime() public {
        FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
        p.homePts[4] = 3;
        vm.expectRevert(FootballProofs.BadValue.selector);
        proofs.result(_game("xmas25_dal_wsh"), p);
        p = _proof("xmas25_dal_wsh");
        p.periods = 5;
        vm.expectRevert(FootballProofs.BadContext.selector);
        proofs.result(_game("xmas25_dal_wsh"), p);
    }

    function test_rejectsWrongNulls() public {
        FootballProofs.GameProof memory p = _proof("xmas25_det_min");
        p.bdlNulls ^= 1 << 1; // MIN's second quarter: null, claimed as "0"
        vm.expectRevert(FootballProofs.BadContext.selector);
        proofs.result(_game("xmas25_det_min"), p);
        p = _proof("xmas25_dal_wsh");
        p.bdlNulls |= 1; // a null where WSH scored 3
        vm.expectRevert(FootballProofs.BadValue.selector);
        proofs.result(_game("xmas25_dal_wsh"), p);
    }

    function test_rejectsOtherGame() public {
        // One game's proofs against another game's ids.
        vm.expectRevert(FootballProofs.BadParameters.selector);
        proofs.result(_game("xmas25_det_min"), _proof("xmas25_dal_wsh"));
    }

    function test_rejectsSwappedTeams() public {
        FootballProofs.Game memory g = _game("xmas25_dal_wsh");
        (g.espnHome, g.espnAway) = (g.espnAway, g.espnHome);
        FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
        (p.home, p.away) = (p.away, p.home);
        (p.homePts, p.awayPts) = (p.awayPts, p.homePts);
        // ESPN passes with the teams swapped, but BALLDONTLIE's proof says which team is home.
        vm.expectRevert(FootballProofs.BadContext.selector);
        proofs.result(g, p);
    }

    function test_rejectsBadSignature() public {
        FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
        p.bdl.signatures[0][10] ^= 0x01;
        vm.expectRevert();
        proofs.result(_game("xmas25_dal_wsh"), p);
    }

    function test_rejectsOtherWitness() public {
        FootballProofs other = new FootballProofs(
            new ReclaimCheck(address(0xBEEF), EPOCH),
            vm.parseJsonBytes(vm.readFile("test/fixtures/templates.json"), ".packed")
        );
        vm.expectRevert(ReclaimCheck.UnknownWitness.selector);
        other.result(_game("xmas25_dal_wsh"), _proof("xmas25_dal_wsh"));
    }

    function test_parametersMatchProof() public view {
        FootballProofs.Game memory g = _game("xmas25_dal_wsh");
        FootballProofs.GameProof memory p = _proof("xmas25_dal_wsh");
        assertEq(string(proofs.parameters(0, [g.espnEvent, 0, 0])), p.status.parameters);
        assertEq(string(proofs.parameters(1, [g.espnEvent, g.espnHome, 0])), p.home.parameters);
        assertEq(string(proofs.parameters(2, [g.bdlGame, g.bdlHome, g.bdlAway])), p.bdl.parameters);
    }
}
