// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.37;

import {Claim, ReclaimCheck} from "./ReclaimCheck.sol";

/// @title FootballProofs
/// @notice Checks Reclaim proofs that an NFL game is final and of its points in each period, from ESPN (the game's
///         status and each team's linescores) and from BALLDONTLIE (the game). For each proof it rebuilds the exact
///         request from fixed pieces and the ids, and the exact extracted values from the points the caller claims,
///         so the four proofs pass only if both sources agree on every period. It never parses a response.
/// @dev No owner and no state beyond the templates fixed at deployment,
///      which proofs/gen-templates.mjs generates from the request builders in proofs/sources.mjs.
contract FootballProofs {
    uint256 internal constant ESPN_STATUS = 0;
    uint256 internal constant ESPN_LINES = 1;
    uint256 internal constant BDL_GAME = 2;

    /// @notice A request with ids left out: pieces with a slot after each but the last. A slot holds the number of
    ///         the id that fills it (ESPN: 0 event, 1 team; BALLDONTLIE: 0 game, 1 home team, 2 away team).
    struct Template {
        bytes[] pieces;
        uint8[] slots;
    }

    /// @notice One game and its ids at both sources. Kickoff is a unix time.
    struct Game {
        uint64 espnEvent;
        uint64 espnHome;
        uint64 espnAway;
        uint64 bdlGame;
        uint64 bdlHome;
        uint64 bdlAway;
        uint64 kickoff;
    }

    /// @notice Proofs from both sources of a final game, and the points they show.
    struct GameProof {
        Claim status;
        Claim home;
        Claim away;
        Claim bdl;
        /// 4, or 5 with overtime.
        uint8 periods;
        /// Points in periods 1 to 5 (the fifth is overtime, 0 without it).
        uint8[5] homePts;
        uint8[5] awayPts;
        /// Which BALLDONTLIE period values were null (a scoreless period): bits 0-4 home q1-q4 and OT, bits 5-9 away.
        uint16 bdlNulls;
    }

    /// @notice Cumulative points at the end of the first, second and third quarters and at the final (with OT).
    struct Result {
        uint16[4] home;
        uint16[4] away;
        /// The earliest of the four proofs' times.
        uint64 provedAt;
    }

    ReclaimCheck public immutable check;
    Template[3] internal _templates;

    error BadConfig();
    error BadValue();
    error BadProvider();
    error BadParameters();
    error BadContext();

    /// @param packed The three requests, in the order ESPN status, ESPN linescores, BALLDONTLIE game. Each is a count
    ///        of pieces (1 byte), then every piece as a 2-byte length and the bytes, with a slot (1 byte) after each
    ///        piece but the last.
    constructor(ReclaimCheck check_, bytes memory packed) {
        if (address(check_) == address(0)) revert BadConfig();
        check = check_;
        uint256 idCounts = 0x030201; // ids per request, lowest byte first
        uint256 at;
        for (uint256 k; k < 3; ++k) {
            Template storage t = _templates[k];
            uint256 n = _byte(packed, at++);
            if (n == 0) revert BadConfig();
            for (uint256 i; i < n; ++i) {
                uint256 len = (_byte(packed, at) << 8) | _byte(packed, at + 1);
                at += 2;
                if (at + len > packed.length) revert BadConfig();
                bytes memory piece = new bytes(len);
                for (uint256 b; b < len; ++b) {
                    piece[b] = packed[at + b];
                }
                at += len;
                t.pieces.push(piece);
                if (i + 1 < n) {
                    uint256 slot = _byte(packed, at++);
                    if (slot >= uint8(idCounts >> (8 * k))) revert BadConfig();
                    t.slots.push(uint8(slot));
                }
            }
        }
        if (at != packed.length) revert BadConfig();
    }

    /// @notice Reverts unless the four proofs show the game final with these points in every period at both sources.
    function result(Game calldata g, GameProof calldata p) external view returns (Result memory r) {
        uint256 n = p.periods;
        if (n != 4 && n != 5) revert BadValue();
        bytes memory per = _dec(n);
        _verify(
            ESPN_STATUS,
            _ids(g.espnEvent, 0, 0),
            p.status,
            bytes.concat('{"extractedParameters":{"per":"', per, '","st":"STATUS_FINAL"}')
        );
        _verify(ESPN_LINES, _ids(g.espnEvent, g.espnHome, 0), p.home, _lines(p.homePts, n));
        _verify(ESPN_LINES, _ids(g.espnEvent, g.espnAway, 0), p.away, _lines(p.awayPts, n));
        _verify(BDL_GAME, _ids(g.bdlGame, g.bdlHome, g.bdlAway), p.bdl, _bdl(p));

        uint256 h;
        uint256 a;
        for (uint256 i; i < 5; ++i) {
            h += p.homePts[i];
            a += p.awayPts[i];
            if (i < 3) {
                r.home[i] = uint16(h);
                r.away[i] = uint16(a);
            }
        }
        r.home[3] = uint16(h);
        r.away[3] = uint16(a);
        r.provedAt = p.status.timestampS;
        if (p.home.timestampS < r.provedAt) r.provedAt = p.home.timestampS;
        if (p.away.timestampS < r.provedAt) r.provedAt = p.away.timestampS;
        if (p.bdl.timestampS < r.provedAt) r.provedAt = p.bdl.timestampS;
    }

    /// @notice The exact request string a proof of `kind` (0 ESPN status, 1 ESPN linescores, 2 BALLDONTLIE game) must
    ///         carry for these ids, given in slot order.
    function parameters(uint256 kind, uint64[3] calldata ids) external view returns (bytes memory) {
        if (kind > 2) revert BadValue();
        return _render(kind, _ids(ids[0], ids[1], ids[2]));
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    /// @dev ESPN linescores: the count, then each period's points twice (displayValue d<n>, value p<n>).
    function _lines(uint8[5] calldata pts, uint256 n) internal pure returns (bytes memory out) {
        if (n == 4 && pts[4] != 0) revert BadValue();
        out = bytes.concat('{"extractedParameters":{"c":"', _dec(n), '"');
        for (uint256 i; i < n; ++i) {
            out = bytes.concat(out, ',"d', bytes1(uint8(49 + i)), '":"', _pts(pts[i]), '"');
        }
        for (uint256 i; i < n; ++i) {
            out = bytes.concat(out, ',"p', bytes1(uint8(49 + i)), '":"', _pts(pts[i]), '"');
        }
        out = bytes.concat(out, "}");
    }

    /// @dev BALLDONTLIE: h1-h4, ho, hs, st, v1-v4, vo, vs, the keys sorted as the attestor writes them.
    ///      Each total (hs, vs) is written as the sum of the periods, so BALLDONTLIE's total must agree too. Without
    ///      overtime the OT points are 0 (pinned by ESPN's count in _lines) and BALLDONTLIE's OT value null or 0.
    function _bdl(GameProof calldata p) internal pure returns (bytes memory out) {
        if (p.bdlNulls >> 10 != 0) revert BadValue();
        out = bytes.concat('{"extractedParameters":{', _side("h", p.homePts, p.bdlNulls));
        out = bytes.concat(out, ',"st":"final",', _side("v", p.awayPts, p.bdlNulls >> 5), "}");
    }

    function _side(bytes1 k, uint8[5] calldata pts, uint16 nulls) internal pure returns (bytes memory out) {
        uint256 sum;
        for (uint256 i; i < 5; ++i) {
            sum += pts[i];
            bytes memory v;
            if ((nulls >> i) & 1 == 1) {
                if (pts[i] != 0) revert BadValue();
                v = "null";
            } else {
                v = _pts(pts[i]);
            }
            bytes1 name = i < 4 ? bytes1(uint8(49 + i)) : bytes1("o");
            out = bytes.concat(out, i == 0 ? bytes("") : bytes(","), '"', k, name, '":"', v, '"');
        }
        out = bytes.concat(out, ',"', k, 's":"', _dec(sum), '"');
    }

    /// @dev Points in one period: 0 to 99, as the patterns allow.
    function _pts(uint8 x) internal pure returns (bytes memory) {
        if (x > 99) revert BadValue();
        return _dec(x);
    }

    /// @dev Reverts unless `c` is a signed proof of the request `kind` for `ids` whose context starts with `pre`.
    function _verify(uint256 kind, bytes[3] memory ids, Claim calldata c, bytes memory pre) internal view {
        if (keccak256(bytes(c.provider)) != keccak256("http")) revert BadProvider();
        if (keccak256(_render(kind, ids)) != keccak256(bytes(c.parameters))) revert BadParameters();
        _context(bytes(c.context), pre);
        check.check(c);
    }

    /// @dev The context is `pre` and then exactly ,"providerHash":"0x<64 lowercase hex>"}
    function _context(bytes memory ctx, bytes memory pre) internal pure {
        bytes memory mid = ',"providerHash":"0x';
        if (ctx.length != pre.length + 85) revert BadContext();
        if (_hash(ctx, 0, pre.length) != keccak256(pre) || _hash(ctx, pre.length, 19) != keccak256(mid)) {
            revert BadContext();
        }
        uint256 end = ctx.length;
        for (uint256 i = pre.length + 19; i < end - 2; ++i) {
            bytes1 ch = ctx[i];
            if (!((ch >= "0" && ch <= "9") || (ch >= "a" && ch <= "f"))) revert BadContext();
        }
        if (ctx[end - 2] != '"' || ctx[end - 1] != "}") revert BadContext();
    }

    function _byte(bytes memory b, uint256 i) internal pure returns (uint256) {
        if (i >= b.length) revert BadConfig();
        return uint8(b[i]);
    }

    function _render(uint256 kind, bytes[3] memory ids) internal view returns (bytes memory out) {
        Template storage t = _templates[kind];
        out = t.pieces[0];
        uint256 n = t.slots.length;
        for (uint256 k; k < n; ++k) {
            out = bytes.concat(out, ids[t.slots[k]], t.pieces[k + 1]);
        }
    }

    function _ids(uint64 a, uint64 b, uint64 c) internal pure returns (bytes[3] memory out) {
        out[0] = _dec(a);
        out[1] = _dec(b);
        out[2] = _dec(c);
    }

    function _hash(bytes memory b, uint256 start, uint256 len) internal pure returns (bytes32 h) {
        assembly ("memory-safe") {
            h := keccak256(add(add(b, 0x20), start), len)
        }
    }

    function _dec(uint256 v) internal pure returns (bytes memory b) {
        if (v == 0) return "0";
        uint256 n;
        for (uint256 t = v; t != 0; t /= 10) {
            ++n;
        }
        b = new bytes(n);
        for (; v != 0; v /= 10) {
            b[--n] = bytes1(uint8(48 + (v % 10)));
        }
    }
}
