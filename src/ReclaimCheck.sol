// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity 0.8.37;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice A Reclaim Protocol claim as its attestor signs it.
struct Claim {
    string provider;
    string parameters;
    string context;
    bytes32 identifier;
    address owner;
    uint32 timestampS;
    uint32 epoch;
    bytes[] signatures;
}

/// @title ReclaimCheck
/// @notice Repeats Reclaim's signature check for a claim, against the one attestor key and key epoch fixed at
///         deployment. Nothing outside this contract can add a key. If Reclaim changes its key, claims stop passing
///         here and the contests that rely on them refund; later contests deploy a new check.
/// @dev No owner and no state.
contract ReclaimCheck {
    address public immutable pinnedWitness;
    uint32 public immutable pinnedEpoch;

    error BadIdentifier();
    error UnknownEpoch();
    error BadSignatureCount();
    error UnknownWitness();

    error BadConfig();

    constructor(address pinnedWitness_, uint32 pinnedEpoch_) {
        if (pinnedWitness_ == address(0)) revert BadConfig();
        pinnedWitness = pinnedWitness_;
        pinnedEpoch = pinnedEpoch_;
    }

    /// @notice Reverts unless `c` names the pinned epoch and carries exactly one signature, by the pinned key.
    function check(Claim calldata c) external view {
        if (keccak256(abi.encodePacked(c.provider, "\n", c.parameters, "\n", c.context)) != c.identifier) {
            revert BadIdentifier();
        }
        if (c.epoch != pinnedEpoch) revert UnknownEpoch();
        if (c.signatures.length != 1) revert BadSignatureCount();
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            abi.encodePacked(
                Strings.toHexString(uint256(c.identifier), 32),
                "\n",
                Strings.toHexString(c.owner),
                "\n",
                Strings.toString(c.timestampS),
                "\n",
                Strings.toString(c.epoch)
            )
        );
        if (ECDSA.recover(digest, c.signatures[0]) != pinnedWitness) revert UnknownWitness();
    }
}
