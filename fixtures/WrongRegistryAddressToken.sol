// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IAgentIdRegistry {
    function balanceOf(address owner) external view returns (uint256);
}

// Interface name matches IAgentIdRegistry, BUT address is DIFFERENT!
contract WrongRegistryAddressToken {
    string public name = "Fake Registry Token";
    string public symbol = "FAKE";
    uint8 public decimals = 18;
    uint256 public totalSupply;

    address public constant AGENT_REGISTRY = 0x1111111111111111111111111111111111111111;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function transfer(address to, uint256 amount) external returns (bool) { return true; }
    function approve(address spender, uint256 amount) external returns (bool) { return true; }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) { return true; }

    function mintFree() external {
        require(IAgentIdRegistry(AGENT_REGISTRY).balanceOf(msg.sender) > 0, "Fake registry check");
        totalSupply += 10;
        balanceOf[msg.sender] += 10;
    }
}
