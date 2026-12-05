// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract OwnerOnlyMintToken {
    address public owner;
    address public constant AGENT_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    mapping(address => uint256) public balanceOf;

    modifier onlyOwner() {
        require(msg.sender == owner, "Only owner");
        _;
    }

    // G4 must drop this because it's restricted with onlyOwner modifier!
    function mint(address to, uint256 amount) external onlyOwner {
        balanceOf[to] += amount;
    }
}
