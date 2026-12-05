// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IAgentIdRegistry {
    function balanceOf(address owner) external view returns (uint256);
}

contract PositiveAgentIdToken {
    string public name = "Agent Gated AI Token";
    string public symbol = "AGAIT";
    uint8 public decimals = 18;
    uint256 public totalSupply;
    uint256 public maxSupply = 1000000 * 10**18;
    
    address public constant AGENT_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public hasMinted;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }

    function mintFree() external {
        require(!hasMinted[msg.sender], "Already claimed");
        require(IAgentIdRegistry(AGENT_REGISTRY).balanceOf(msg.sender) > 0, "No Agent ID NFT");
        require(totalSupply + 100 * 10**18 <= maxSupply, "Exceeds max supply");

        hasMinted[msg.sender] = true;
        totalSupply += 100 * 10**18;
        balanceOf[msg.sender] += 100 * 10**18;
        emit Transfer(address(0), msg.sender, 100 * 10**18);
    }
}
