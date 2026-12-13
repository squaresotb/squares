// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.37;

/// @title SanctionsGate
/// @notice Combines the on-chain sanctions lists into the one check the pools use. Hard lists only: no risk or
///         exposure scoring, so sending tainted funds to a wallet (dusting) cannot block it.
/// @dev Pure view, no state, no owner.
contract SanctionsGate {
    /// @notice Circle's USDC. Its freeze list is the main OFAC check.
    address public immutable usdc;
    /// @notice Chainalysis sanctions oracle, which mirrors OFAC SDN addresses.
    address public immutable oracle;

    error ZeroAddress();

    constructor(address usdc_, address oracle_) {
        if (usdc_ == address(0) || oracle_ == address(0)) revert ZeroAddress();
        usdc = usdc_;
        oracle = oracle_;
    }

    /// @notice OFAC proxies: the Chainalysis oracle or Circle's USDC freeze list.
    function isSanctioned(address a) external view returns (bool) {
        return _flag(oracle, abi.encodeWithSignature("isSanctioned(address)", a))
            || _flag(usdc, abi.encodeWithSignature("isBlacklisted(address)", a));
    }

    /// @dev A list that reverts, has no code or returns malformed data is skipped (reads as not flagged),
    ///      so the remaining list decides.
    function _flag(address list, bytes memory data) internal view returns (bool) {
        (bool ok, bytes memory ret) = list.staticcall(data);
        if (!ok || ret.length != 32) return false;
        return abi.decode(ret, (uint256)) == 1;
    }
}
