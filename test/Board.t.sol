// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.37;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "./Base.sol";
import {Board} from "../src/Board.sol";
import {FootballProofs} from "../src/FootballProofs.sol";

/// @notice A board of Christmas 2025's three games, settled with real proofs. Winning squares (home * 10 + away):
///         DAL @ WSH  37, 04, 07, 30
///         DET @ MIN  70, 77, 37, 30
///         DEN @ KC   03, 76, 03, 30
contract BoardTest is Base {
    Board board;
    uint64 close;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address dave = makeAddr("dave");
    string[3] names = ["xmas25_dal_wsh", "xmas25_det_min", "xmas25_den_kc"];

    function setUp() public override {
        super.setUp();
        FootballProofs.Game[] memory gs = new FootballProofs.Game[](3);
        for (uint256 i; i < 3; ++i) {
            gs[i] = _game(names[i]);
        }
        close = gs[0].kickoff - 5 minutes;
        board = new Board(IERC20(address(usdc)), gate, proofs, close - 7 days, close, 5 days, gs, mins());
        vm.warp(close - 1 days);
        address[4] memory people = [alice, bob, carol, dave];
        for (uint256 i; i < 4; ++i) {
            usdc.mint(people[i], 1000e6);
            vm.prank(people[i]);
            usdc.approve(address(board), type(uint256).max);
        }
    }

    /// @dev Every square opens at $1.
    function mins() internal pure returns (uint8[100] memory m) {
        for (uint256 i; i < 100; ++i) {
            m[i] = 1;
        }
    }

    function _bid(address who, uint8 sq, uint256 dollars) internal {
        vm.prank(who);
        board.bid(sq, dollars * 1e6);
    }

    function _settle(uint256 i) internal {
        board.settle(_proof(names[i]));
    }

    function _settleAll() internal {
        vm.warp(_game(names[2]).kickoff + 4 hours);
        for (uint256 i; i < 3; ++i) {
            _settle(i);
        }
    }

    /// @dev The board holds exactly the pot not yet paid out, plus anything credited because it couldn't be sent.
    function _solvent() internal view {
        uint256 owed =
            board.balanceOf(alice) + board.balanceOf(bob) + board.balanceOf(carol) + board.balanceOf(dave);
        if (board.nextGame() < 3) {
            for (uint256 i = board.nextGame(); i < 3; ++i) {
                owed += board.pot() * (i + 1) / 3 - board.pot() * i / 3;
            }
            owed += board.carry();
        }
        assertEq(usdc.balanceOf(address(board)), owed);
    }

    // ---------------------------------------------------------------------
    // Bidding
    // ---------------------------------------------------------------------

    function test_bidRules() public {
        vm.startPrank(alice);
        vm.expectRevert(Board.BadAmount.selector);
        board.bid(5, 0); // under $1
        vm.expectRevert(Board.BadAmount.selector);
        board.bid(5, 2.5e6); // not whole dollars
        vm.expectRevert(Board.BadSquare.selector);
        board.bid(100, 2e6);
        board.bid(5, 1e6);
        vm.expectRevert(Board.BadAmount.selector);
        board.bid(5, 1e6); // a holder's raise is still a raise
        board.bid(5, 4e6); // raising your own bid: charged the difference
        vm.stopPrank();
        assertEq(usdc.balanceOf(alice), 996e6);
        assertEq(board.balanceOf(alice), 0);
        assertEq(board.pot(), 4e6);
        vm.prank(bob);
        vm.expectRevert(Board.BadAmount.selector);
        board.bid(5, 4e6); // not a raise
        _bid(bob, 5, 5);
        assertEq(board.squares()[5].holder, bob);
        assertEq(usdc.balanceOf(alice), 1000e6); // her $4 came straight back
        assertEq(board.balanceOf(alice), 0);
        assertEq(board.pot(), 5e6);
    }

    function test_openingBidIsPerSquare() public {
        FootballProofs.Game[] memory gs = new FootballProofs.Game[](1);
        gs[0] = _game(names[0]);
        uint8[100] memory m = mins();
        m[70] = 16;
        Board b = new Board(IERC20(address(usdc)), gate, proofs, close - 7 days, close, 5 days, gs, m);
        vm.prank(alice);
        usdc.approve(address(b), type(uint256).max);
        vm.prank(bob);
        usdc.approve(address(b), type(uint256).max);
        assertEq(b.minimum(0), 1e6);
        assertEq(b.minimum(70), 16e6);
        vm.expectRevert(Board.BadSquare.selector);
        b.minimum(100);
        vm.prank(alice);
        vm.expectRevert(Board.BadAmount.selector);
        b.bid(70, 15e6);
        vm.prank(alice);
        b.bid(70, 16e6);
        // once it has a holder, the next bid is $1 more as on any square
        vm.prank(bob);
        b.bid(70, 17e6);
        assertEq(b.pot(), 17e6);
        assertEq(usdc.balanceOf(alice), 1000e6);
    }

    function test_noSquareOpensAtZero() public {
        FootballProofs.Game[] memory gs = new FootballProofs.Game[](1);
        gs[0] = _game(names[0]);
        uint8[100] memory m = mins();
        m[7] = 0;
        vm.expectRevert(Board.BadConfig.selector);
        new Board(IERC20(address(usdc)), gate, proofs, close - 7 days, close, 5 days, gs, m);
    }

    function test_outbidMoneyGoesBackToTheWallet() public {
        _bid(alice, 5, 10);
        assertEq(usdc.balanceOf(alice), 990e6);
        vm.expectEmit(true, true, false, true);
        emit Board.Returned(5, alice, 10e6, false);
        _bid(bob, 5, 12);
        assertEq(usdc.balanceOf(alice), 1000e6);
        assertEq(board.balanceOf(alice), 0);
        assertEq(usdc.balanceOf(address(board)), 12e6);
        // Nothing is kept for her here, so her next bid is paid from her wallet in full.
        _bid(alice, 6, 4);
        assertEq(usdc.balanceOf(alice), 996e6);
        assertEq(board.pot(), 16e6);
        vm.prank(alice);
        vm.expectRevert(Board.Insufficient.selector);
        board.withdraw(1);
        _solvent();
    }

    function test_frozenHolderCanStillBeOutbid() public {
        _bid(alice, 5, 10);
        usdc.freeze(alice, true);
        vm.expectEmit(true, true, false, true);
        emit Board.Returned(5, alice, 10e6, true);
        _bid(bob, 5, 12); // her money can't be sent, so it is credited and the bid stands
        assertEq(board.squares()[5].holder, bob);
        assertEq(board.balanceOf(alice), 10e6);
        assertEq(usdc.balanceOf(alice), 990e6);
        _solvent();
        usdc.freeze(alice, false);
        vm.prank(alice);
        board.withdraw(10e6);
        assertEq(usdc.balanceOf(alice), 1000e6);
        assertEq(board.balanceOf(alice), 0);
        _solvent();
    }

    function test_sanctionedHolderIsOutbidAndHeld() public {
        _bid(alice, 5, 10);
        oracle.set(alice, true);
        _bid(bob, 5, 12);
        assertEq(board.balanceOf(alice), 10e6);
        vm.prank(alice);
        vm.expectRevert(Board.Sanctioned.selector);
        board.withdraw(10e6);
        _solvent();
    }

    function test_noBidsBeforeOpen() public {
        vm.warp(close - 7 days - 1);
        vm.prank(alice);
        vm.expectRevert(Board.BiddingNotOpen.selector);
        board.bid(70, 1e6);
        vm.warp(close - 7 days);
        vm.prank(alice);
        board.bid(70, 1e6);
    }

    function test_noBidsAfterClose() public {
        vm.warp(close);
        vm.prank(alice);
        vm.expectRevert(Board.BiddingClosed.selector);
        board.bid(1, 2e6);
    }

    function test_sanctionedCannotBid() public {
        oracle.set(alice, true);
        vm.prank(alice);
        vm.expectRevert(Board.Sanctioned.selector);
        board.bid(1, 2e6);
    }

    // ---------------------------------------------------------------------
    // Settlement
    // ---------------------------------------------------------------------

    function test_noSettleBeforeClose() public {
        vm.expectRevert(Board.BiddingOpen.selector);
        _settle(0);
    }

    function test_settleInOrderOnly() public {
        vm.warp(_game(names[2]).kickoff + 4 hours);
        vm.expectRevert(FootballProofs.BadParameters.selector);
        _settle(1);
        _settle(0);
        _settle(1);
        _settle(2);
        vm.expectRevert(Board.NoGame.selector);
        _settle(2);
    }

    /// @dev pot $100, shares 33.333333 / 33.333333 / 33.333334; per game Q1 3.333333, half and Q3 6.666666 each,
    ///      final the rest (16.666668, 16.666668, 16.666669).
    function test_payoutsWithRollover() public {
        _bid(alice, 37, 50);
        _bid(bob, 30, 30);
        _bid(carol, 76, 20);
        _settleAll();
        // Game 1: Q1 37 alice 3.333333; Q2, Q3 roll; final 30 bob 16.666668 + 13.333332.
        // Game 2: Q1, Q2 roll; Q3 37 alice 6.666666 + 9.999999; final 30 bob 16.666668.
        // Game 3: Q1 rolls; Q2 76 carol 6.666666 + 3.333333; Q3 rolls; final 30 bob 16.666669 + 6.666666.
        assertEq(usdc.balanceOf(alice), 950e6 + 19_999_998);
        assertEq(usdc.balanceOf(bob), 970e6 + 70_000_003);
        assertEq(usdc.balanceOf(carol), 980e6 + 9_999_999);
        assertEq(usdc.balanceOf(address(board)), 0);
        uint8[4] memory w = board.winners(1);
        assertEq(w[0], 70);
        assertEq(w[3], 30);
    }

    function test_unsoldLastFinalIsRefunded_oneSquare() public {
        // Only square 3 sold: it wins KC's Q1 and Q3 with everything rolled so far; the unsold final (30) is
        // refunded, all of it to the only sold square.
        _bid(dave, 3, 10);
        _settleAll();
        assertEq(usdc.balanceOf(dave), 1000e6);
        assertEq(usdc.balanceOf(address(board)), 0);
    }

    function test_unsoldLastFinalIsRefundedByPrice() public {
        // Pot $10. 76 wins KC's Q2 with everything rolled so far (7.666665). KC's Q3 (0.666666) rolls into the
        // unsold final (1.666669): 2.333335 is refunded 7:3, the rounding remainder to the last sold square.
        _bid(carol, 76, 7);
        _bid(alice, 99, 3);
        _settleAll();
        assertEq(usdc.balanceOf(carol), 993e6 + 7_666_665 + 1_633_334);
        assertEq(usdc.balanceOf(alice), 997e6 + 700_001);
        assertEq(usdc.balanceOf(address(board)), 0);
    }

    function test_proRataWhenNothingWins() public {
        _bid(alice, 55, 6);
        _bid(bob, 99, 4);
        _bid(carol, 98, 2);
        _settleAll();
        // $12 split 6:4:2.
        assertEq(usdc.balanceOf(alice), 1000e6);
        assertEq(usdc.balanceOf(bob), 1000e6);
        assertEq(usdc.balanceOf(carol), 1000e6);
        assertEq(usdc.balanceOf(address(board)), 0);
    }

    function test_proRataRemainderGoesToLastSquare() public {
        _bid(alice, 55, 2);
        _bid(bob, 98, 2);
        _bid(carol, 99, 3);
        _settleAll();
        uint256 a = usdc.balanceOf(alice) - 998e6;
        uint256 b = usdc.balanceOf(bob) - 998e6;
        uint256 c = usdc.balanceOf(carol) - 997e6;
        assertEq(a + b + c, 7e6);
        assertEq(a, 2e6);
        assertEq(usdc.balanceOf(address(board)), 0);
    }

    function test_frozenWinnerIsCredited() public {
        _bid(alice, 37, 10);
        _bid(bob, 30, 10);
        usdc.freeze(bob, true);
        _settleAll();
        assertGt(board.balanceOf(bob), 0);
        assertEq(usdc.balanceOf(alice) + board.balanceOf(bob), 990e6 + 20e6);
        _solvent();
    }

    function test_sanctionedWinnerIsHeld() public {
        _bid(alice, 37, 10);
        _bid(bob, 30, 10);
        oracle.set(bob, true);
        _settleAll();
        uint256 held = board.balanceOf(bob);
        assertGt(held, 0);
        vm.prank(bob);
        vm.expectRevert(Board.Sanctioned.selector);
        board.withdraw(held);
        _solvent();
    }

    // ---------------------------------------------------------------------
    // Void
    // ---------------------------------------------------------------------

    function test_voidRefundsShareAndCarryMovesOn() public {
        _bid(alice, 37, 30);
        _bid(bob, 30, 60);
        uint64 k0 = _game(names[0]).kickoff;
        vm.warp(k0 + 5 days - 1);
        vm.expectRevert(Board.TooEarly.selector);
        board.voidGame();
        vm.warp(k0 + 5 days);
        board.voidGame();
        // Game 1's $30 share refunded 1:2, to the wallets.
        assertEq(usdc.balanceOf(alice), 970e6 + 10e6);
        assertEq(usdc.balanceOf(bob), 940e6 + 20e6);
        assertEq(board.balanceOf(alice) + board.balanceOf(bob), 0);
        assertEq(uint8(board.state(0)), uint8(Board.State.Voided));
        _solvent();
        _settle(1);
        _settle(2);
        _solvent();
        assertEq(usdc.balanceOf(address(board)), 0);
        assertEq(usdc.balanceOf(alice) + usdc.balanceOf(bob), 2000e6);
    }

    function test_voidLastGameRefundsCarry() public {
        _bid(alice, 37, 30);
        _bid(bob, 11, 60);
        vm.warp(_game(names[2]).kickoff + 1 hours);
        _settle(0);
        _settle(1);
        assertGt(board.carry(), 0);
        vm.warp(_game(names[2]).kickoff + 5 days);
        board.voidGame();
        assertEq(board.carry(), 0);
        _solvent();
        assertEq(usdc.balanceOf(address(board)), 0);
        assertEq(usdc.balanceOf(alice) + usdc.balanceOf(bob), 2000e6);
    }

    function test_cannotSettleAfterVoid() public {
        vm.warp(_game(names[0]).kickoff + 5 days);
        board.voidGame();
        vm.expectRevert(FootballProofs.BadParameters.selector);
        _settle(0);
    }

    // ---------------------------------------------------------------------
    // Fuzz: money is conserved whatever the bids
    // ---------------------------------------------------------------------

    /// forge-config: default.fuzz.runs = 64
    function testFuzz_conserved(uint8[12] memory sq, uint8[12] memory who, uint8[12] memory raise) public {
        address[4] memory people = [alice, bob, carol, dave];
        for (uint256 i; i < 12; ++i) {
            uint8 s = sq[i] % 100;
            address p = people[who[i] % 4];
            Board.Square memory cur = board.squares()[s];
            uint256 price = cur.price + 1e6;
            price += uint256(raise[i] % 20) * 1e6;
            vm.prank(p);
            board.bid(s, price);
        }
        _solvent();
        _settleAll();
        uint256 total;
        for (uint256 i; i < 4; ++i) {
            total += usdc.balanceOf(people[i]);
            assertEq(board.balanceOf(people[i]), 0);
        }
        assertEq(total, 4000e6);
        assertEq(usdc.balanceOf(address(board)), 0);
    }
}
