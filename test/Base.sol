// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity 0.8.37;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Claim, ReclaimCheck} from "../src/ReclaimCheck.sol";
import {FootballProofs} from "../src/FootballProofs.sol";
import {SanctionsGate} from "../src/SanctionsGate.sol";

/// @dev A USDC stand-in with 6 decimals and a freeze list (a frozen address can't send or receive).
contract MockUSDC is ERC20 {
    mapping(address => bool) public frozen;

    constructor() ERC20("USD Coin", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function freeze(address a, bool on) external {
        frozen[a] = on;
    }

    function _update(address from, address to, uint256 value) internal override {
        require(!frozen[from] && !frozen[to], "frozen");
        super._update(from, to, value);
    }
}

/// @dev A Chainalysis oracle stand-in.
contract MockOracle {
    mapping(address => bool) public isSanctioned;

    function set(address a, bool v) external {
        isSanctioned[a] = v;
    }
}

abstract contract Base is Test {
    address constant WITNESS = 0x244897572368Eadf65bfBc5aec98D8e5443a9072;
    uint32 constant EPOCH = 1;

    MockUSDC usdc;
    MockOracle oracle;
    SanctionsGate gate;
    ReclaimCheck check;
    FootballProofs proofs;
    string fixtures;

    function setUp() public virtual {
        usdc = new MockUSDC();
        oracle = new MockOracle();
        gate = new SanctionsGate(address(usdc), address(oracle));
        check = new ReclaimCheck(WITNESS, EPOCH);
        string memory t = vm.readFile("test/fixtures/templates.json");
        proofs = new FootballProofs(check, vm.parseJsonBytes(t, ".packed"));
        fixtures = vm.readFile("test/fixtures/proofs.json");
    }

    function _claim(string memory path) internal view returns (Claim memory c) {
        c.provider = vm.parseJsonString(fixtures, string.concat(path, ".provider"));
        c.parameters = vm.parseJsonString(fixtures, string.concat(path, ".parameters"));
        c.context = vm.parseJsonString(fixtures, string.concat(path, ".context"));
        c.identifier = vm.parseJsonBytes32(fixtures, string.concat(path, ".identifier"));
        c.owner = vm.parseJsonAddress(fixtures, string.concat(path, ".owner"));
        c.timestampS = uint32(vm.parseJsonUint(fixtures, string.concat(path, ".timestampS")));
        c.epoch = uint32(vm.parseJsonUint(fixtures, string.concat(path, ".epoch")));
        c.signatures = new bytes[](1);
        c.signatures[0] = vm.parseJsonBytes(fixtures, string.concat(path, ".signature"));
    }

    function _game(string memory name) internal view returns (FootballProofs.Game memory g) {
        string memory p = string.concat(".", name, ".game");
        g.espnEvent = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".espnEvent")));
        g.espnHome = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".espnHome")));
        g.espnAway = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".espnAway")));
        g.bdlGame = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".bdlGame")));
        g.bdlHome = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".bdlHome")));
        g.bdlAway = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".bdlAway")));
        g.kickoff = uint64(vm.parseJsonUint(fixtures, string.concat(p, ".kickoff")));
    }

    function _proof(string memory name) internal view returns (FootballProofs.GameProof memory p) {
        string memory n = string.concat(".", name);
        p.status = _claim(string.concat(n, ".status"));
        p.home = _claim(string.concat(n, ".home"));
        p.away = _claim(string.concat(n, ".away"));
        p.bdl = _claim(string.concat(n, ".bdl"));
        p.periods = uint8(vm.parseJsonUint(fixtures, string.concat(n, ".periods")));
        uint256[] memory h = vm.parseJsonUintArray(fixtures, string.concat(n, ".homePts"));
        uint256[] memory a = vm.parseJsonUintArray(fixtures, string.concat(n, ".awayPts"));
        for (uint256 i; i < 5; ++i) {
            p.homePts[i] = uint8(h[i]);
            p.awayPts[i] = uint8(a[i]);
        }
        p.bdlNulls = uint16(vm.parseJsonUint(fixtures, string.concat(n, ".bdlNulls")));
    }
}
