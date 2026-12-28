// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Optional standalone checkpoint. No invoice, wallet balance or customer data.
contract LedgerAnchor {
    address public immutable publisher = msg.sender;
    uint256 public height;
    bytes32 public root;
    event Published(uint256 indexed height, bytes32 indexed root);

    function publish(uint256 number, bytes32 digest) external {
        require(msg.sender == publisher, "publisher only");
        require(number > height && digest != bytes32(0), "invalid checkpoint");
        height = number;
        root = digest;
        emit Published(number, digest);
    }
}
