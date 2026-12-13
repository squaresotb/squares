// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.37;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {FootballProofs} from "./FootballProofs.sol";
import {SanctionsGate} from "./SanctionsGate.sol";

/// @title Board
/// @notice One squares board, sold by open auction. The 100 squares are the digit pairs home 0-9 by away 0-9, all
///         known before bidding. Anyone bids on any square from when bidding opens until it closes: the first bid is at least
///         the square's opening bid (set per square when the board is made, $1 or more), each
///         later bid at least $1 more, in whole dollars. A holder may raise their own bid. A bid is paid at once
///         from the bidder's wallet, and an outbid bidder's money is sent back to their wallet in the same
///         transaction. The board keeps no balances for its players.
///
///         The pot is what the winning bids paid. It is split equally between the board's games, and each game pays
///         10% at the end of the first quarter, 20% at the half and the third quarter, and 50% at the final score
///         (with overtime), to the
///         square matching the last digits of the home and away scores. A payout whose square was not sold rolls
///         into the next payout, through the games in order, so the prize grows until a sold square wins. If the
///         last payout (the last game's final score) lands on an unsold square, it is refunded to all sold squares
///         in proportion to what each paid.
///
///         Games are settled in order, by anyone, with proofs from ESPN and BALLDONTLIE that agree. A game not
///         settled within `resultWait` of its kickoff can be voided by anyone: its share of the pot is refunded
///         to the squares in proportion to what each paid, and any rollover moves on.
/// @dev No owner, no fee, nothing upgradeable. Everything owed is sent when it falls due. Only an amount that cannot
///      be sent, or is due to a sanctioned address, is credited instead, for that address to withdraw.
contract Board {
    using SafeERC20 for IERC20;

    uint256 public constant STEP = 1e6;
    uint256 public constant SQUARES = 100;

    struct Square {
        address holder;
        uint96 price;
    }

    enum State {
        Pending,
        Settled,
        Voided
    }

    IERC20 public immutable usdc;
    SanctionsGate public immutable gate;
    FootballProofs public immutable proofs;
    uint64 public immutable biddingOpens;
    uint64 public immutable biddingCloses;
    uint64 public immutable resultWait;

    FootballProofs.Game[] internal _games;
    Square[100] internal _squares;
    /// Each square's opening bid, in whole dollars.
    uint8[100] internal _minimums;
    /// @notice Money that could not be sent to its wallet (a sanctioned address or a USDC freeze), held for that
    ///         address to withdraw. Nothing else is ever credited here: the board sends everything it can.
    mapping(address => uint256) public balanceOf;
    /// @notice What the current (after close: winning) bids paid.
    uint256 public pot;
    /// @notice The next game to settle or void.
    uint256 public nextGame;
    /// @notice Unsold payouts waiting for the next payout.
    uint256 public carry;
    mapping(uint256 => State) public state;
    /// @notice Each settled game's four winning squares (home digit * 10 + away digit).
    mapping(uint256 => uint8[4]) internal _winners;

    event Withdrawn(address indexed who, uint256 amount);
    event Bid(uint8 indexed square, address indexed bidder, uint256 price, address outbid);
    /// @notice An outbid holder's money going back: sent to their wallet, or credited if it could not be sent.
    event Returned(uint8 indexed square, address indexed to, uint256 amount, bool credited);
    event Settled(uint256 indexed game, uint16[4] home, uint16[4] away, uint8[4] squares);
    /// @param payout 0-3 for the quarters, 5 for a share of the last payout's refund
    event Paid(
        uint256 indexed game, uint8 payout, uint8 square, address indexed to, uint256 amount, bool credited
    );
    event RolledOver(uint256 indexed game, uint8 payout, uint8 square, uint256 carry);
    event Voided(uint256 indexed game, uint256 refunded);

    error BadConfig();
    error BiddingNotOpen();
    error BiddingClosed();
    error BiddingOpen();
    error BadSquare();
    error BadAmount();
    error Sanctioned();
    error Insufficient();
    error NoGame();
    error TooEarly();
    error StaleProof();

    constructor(
        IERC20 usdc_,
        SanctionsGate gate_,
        FootballProofs proofs_,
        uint64 biddingOpens_,
        uint64 biddingCloses_,
        uint64 resultWait_,
        FootballProofs.Game[] memory games_,
        uint8[100] memory minimums_
    ) {
        if (address(usdc_) == address(0) || address(gate_) == address(0) || address(proofs_) == address(0)) {
            revert BadConfig();
        }
        uint256 n = games_.length;
        if (
            n == 0 || n > 16 || resultWait_ == 0 || biddingOpens_ >= biddingCloses_
                || biddingCloses_ > games_[0].kickoff
        ) revert BadConfig();
        for (uint256 i; i < n; ++i) {
            if (i > 0 && games_[i].kickoff < games_[i - 1].kickoff) revert BadConfig();
            _games.push(games_[i]);
        }
        for (uint256 i; i < SQUARES; ++i) {
            if (minimums_[i] == 0) revert BadConfig();
        }
        _minimums = minimums_;
        usdc = usdc_;
        gate = gate_;
        proofs = proofs_;
        biddingOpens = biddingOpens_;
        biddingCloses = biddingCloses_;
        resultWait = resultWait_;
    }

    // ---------------------------------------------------------------------
    // Bidding
    // ---------------------------------------------------------------------

    /// @notice Takes out money credited here because it could not be sent (see `balanceOf`).
    function withdraw(uint256 amount) external {
        _notSanctioned(msg.sender);
        uint256 b = balanceOf[msg.sender];
        if (amount > b) revert Insufficient();
        balanceOf[msg.sender] = b - amount;
        usdc.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice The least a first bid on `square` may be (USDC, 6 decimals). Set per square when the board is made,
    ///         so that squares that win more often open higher.
    function minimum(uint8 square) public view returns (uint256) {
        if (square >= SQUARES) revert BadSquare();
        return uint256(_minimums[square]) * STEP;
    }

    /// @notice Bid `price` (USDC, 6 decimals, whole dollars) on `square`. The price is taken from the wallet, which
    ///         must have approved this contract for it, and the outbid holder's money is sent back to their wallet
    ///         in the same transaction. A holder raising their own bid pays the difference.
    function bid(uint8 square, uint256 price) external {
        if (block.timestamp < biddingOpens) revert BiddingNotOpen();
        if (block.timestamp >= biddingCloses) revert BiddingClosed();
        if (square >= SQUARES) revert BadSquare();
        _notSanctioned(msg.sender);
        Square memory s = _squares[square];
        if (
            price % STEP != 0 || price < minimum(square) || price < uint256(s.price) + STEP
                || price > type(uint96).max
        ) {
            revert BadAmount();
        }
        _squares[square] = Square(msg.sender, uint96(price));
        pot = pot + price - s.price;
        emit Bid(square, msg.sender, price, s.holder);

        if (s.holder == msg.sender) {
            usdc.safeTransferFrom(msg.sender, address(this), price - s.price);
        } else {
            usdc.safeTransferFrom(msg.sender, address(this), price);
            if (s.holder != address(0)) emit Returned(square, s.holder, s.price, !_pay(s.holder, s.price));
        }
    }

    // ---------------------------------------------------------------------
    // Settlement
    // ---------------------------------------------------------------------

    /// @notice Settles the next game from proofs that both sources show it final with the same score in every
    ///         period, and pays its four payouts.
    function settle(FootballProofs.GameProof calldata p) external {
        uint256 i = nextGame;
        if (i >= _games.length) revert NoGame();
        if (block.timestamp < biddingCloses) revert BiddingOpen();
        FootballProofs.Game memory g = _games[i];
        FootballProofs.Result memory r = proofs.result(g, p);
        if (r.provedAt < g.kickoff) revert StaleProof();

        nextGame = i + 1;
        state[i] = State.Settled;
        uint8[4] memory w;
        for (uint256 k; k < 4; ++k) {
            w[k] = uint8((r.home[k] % 10) * 10 + (r.away[k] % 10));
        }
        _winners[i] = w;
        emit Settled(i, r.home, r.away, w);

        uint256 share = _share(i);
        uint256 first = share / 10;
        uint256 mid = share / 5;
        bool last = i + 1 == _games.length;
        for (uint256 k; k < 4; ++k) {
            uint256 amount = (k == 0 ? first : k < 3 ? mid : share - first - 2 * mid) + carry;
            carry = 0;
            address h = _squares[w[k]].holder;
            if (h != address(0)) {
                _send(i, uint8(k), w[k], h, amount);
            } else if (!(last && k == 3)) {
                carry = amount;
                emit RolledOver(i, uint8(k), w[k], amount);
            } else {
                _proRata(i, amount);
            }
        }
    }

    /// @notice Voids the next game once `resultWait` has passed since its kickoff without a settlement: its share
    ///         of the pot (and, for the last game, the rollover) is refunded to the squares by what each paid.
    function voidGame() external {
        uint256 i = nextGame;
        if (i >= _games.length) revert NoGame();
        if (block.timestamp < uint256(_games[i].kickoff) + resultWait) revert TooEarly();
        nextGame = i + 1;
        state[i] = State.Voided;
        uint256 amount = _share(i);
        if (i + 1 == _games.length) {
            amount += carry;
            carry = 0;
        }
        _proRata(i, amount);
        emit Voided(i, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function games() external view returns (FootballProofs.Game[] memory) {
        return _games;
    }

    function squares() external view returns (Square[100] memory) {
        return _squares;
    }

    function winners(uint256 game) external view returns (uint8[4] memory) {
        return _winners[game];
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    /// @dev Game i's share of the pot; the shares add up to the pot exactly.
    function _share(uint256 i) internal view returns (uint256) {
        uint256 n = _games.length;
        return pot * (i + 1) / n - pot * i / n;
    }

    /// @dev Splits `amount` among the sold squares by what each paid and sends it. The rounding remainder (under 100
    ///      units, a hundredth of a cent) goes to the last sold square.
    function _proRata(uint256 i, uint256 amount) internal {
        uint256 total = pot;
        if (amount == 0 || total == 0) return;
        uint256 given;
        uint256 lastSold = SQUARES;
        for (uint256 s; s < SQUARES; ++s) {
            if (_squares[s].holder != address(0)) lastSold = s;
        }
        for (uint256 s; s <= lastSold; ++s) {
            Square memory q = _squares[s];
            if (q.holder == address(0)) continue;
            uint256 part = s == lastSold ? amount - given : amount * q.price / total;
            given += part;
            _send(i, 5, uint8(s), q.holder, part);
        }
    }

    /// @dev Sends a payout or refund share to its wallet.
    function _send(uint256 i, uint8 payout, uint8 square, address to, uint256 amount) internal {
        if (amount == 0) return;
        emit Paid(i, payout, square, to, amount, !_pay(to, amount));
    }

    /// @dev Sends `amount` to `to`. If the address is sanctioned or the transfer fails (a USDC freeze), the amount
    ///      is credited to `balanceOf` instead, for that address to withdraw when it can. Returns whether it was sent.
    function _pay(address to, uint256 amount) internal returns (bool sent) {
        if (!gate.isSanctioned(to)) {
            (bool ok, bytes memory ret) =
                address(usdc).call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
            sent = ok && (ret.length == 0 || abi.decode(ret, (bool)));
        }
        if (!sent) balanceOf[to] += amount;
    }

    function _notSanctioned(address a) internal view {
        if (gate.isSanctioned(a)) revert Sanctioned();
    }
}
