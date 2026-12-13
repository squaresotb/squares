// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.37;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Board} from "../src/Board.sol";
import {FootballProofs} from "../src/FootballProofs.sol";
import {ReclaimCheck} from "../src/ReclaimCheck.sol";
import {SanctionsGate} from "../src/SanctionsGate.sol";

/// @notice Deploys the shared checks and one board on Base from a config in boards/.
///         BOARD=boards/xmas26.json forge script script/Deploy.s.sol --rpc-url base   (add --broadcast to send)
contract Deploy is Script {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant CHAINALYSIS = 0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B;
    // The hosted Reclaim attestor's key and key epoch; the saved proofs carry them.
    address constant WITNESS = 0x244897572368Eadf65bfBc5aec98D8e5443a9072;
    uint32 constant EPOCH = 1;

    function run() external returns (Board board) {
        string memory cfg = vm.readFile(vm.envString("BOARD"));
        bytes memory packed = vm.parseJsonBytes(vm.readFile("test/fixtures/templates.json"), ".packed");
        FootballProofs.Game[] memory games = readGames(cfg);
        uint64 open = uint64(vm.parseJsonUint(cfg, ".biddingOpens"));
        uint64 close = uint64(vm.parseJsonUint(cfg, ".biddingCloses"));
        uint64 wait = uint64(vm.parseJsonUint(cfg, ".resultWait"));

        uint8[100] memory mins = readMinimums(cfg);

        vm.startBroadcast();
        SanctionsGate gate = new SanctionsGate(USDC, CHAINALYSIS);
        FootballProofs proofs = new FootballProofs(new ReclaimCheck(WITNESS, EPOCH), packed);
        board = new Board(IERC20(USDC), gate, proofs, open, close, wait, games, mins);
        vm.stopBroadcast();
        console.log("board", address(board));
        console.log("proofs", address(proofs));
        console.log("gate", address(gate));
    }

    /// Each square's opening bid in whole dollars, from the config's "minimums" (100 numbers, square 0-0 first, then
    /// 0-1 ...); $1 everywhere when the config has none.
    function readMinimums(string memory cfg) public view returns (uint8[100] memory mins) {
        bool given = vm.keyExistsJson(cfg, ".minimums");
        uint256[] memory raw = given ? vm.parseJsonUintArray(cfg, ".minimums") : new uint256[](0);
        require(!given || raw.length == 100, "minimums: need 100");
        for (uint256 i; i < 100; ++i) {
            uint256 m = given ? raw[i] : 1;
            require(m >= 1 && m <= 255, "minimums: 1 to 255");
            mins[i] = uint8(m);
        }
    }

    function readGames(string memory cfg) public view returns (FootballProofs.Game[] memory games) {
        uint256 n;
        while (vm.keyExistsJson(cfg, string.concat(".games[", vm.toString(n), "]"))) {
            ++n;
        }
        games = new FootballProofs.Game[](n);
        for (uint256 i; i < n; ++i) {
            string memory p = string.concat(".games[", vm.toString(i), "]");
            games[i] = FootballProofs.Game({
                espnEvent: uint64(vm.parseJsonUint(cfg, string.concat(p, ".espnEvent"))),
                espnHome: uint64(vm.parseJsonUint(cfg, string.concat(p, ".espnHome"))),
                espnAway: uint64(vm.parseJsonUint(cfg, string.concat(p, ".espnAway"))),
                bdlGame: uint64(vm.parseJsonUint(cfg, string.concat(p, ".bdlGame"))),
                bdlHome: uint64(vm.parseJsonUint(cfg, string.concat(p, ".bdlHome"))),
                bdlAway: uint64(vm.parseJsonUint(cfg, string.concat(p, ".bdlAway"))),
                kickoff: uint64(vm.parseJsonUint(cfg, string.concat(p, ".kickoff")))
            });
        }
    }
}
