// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "../interfaces/IStableBank.sol";

/**
 * @dev Lightweight in-memory implementation of the Stable Bank precompile behavior for local testing.
 *      It exposes the same interface and allows seeding balances and allowances.
 */
contract LocalBank is IStableBank {
    string public constant name = "Local gUSDT";
    string public constant symbol = "gUSDT";
    uint8 public constant decimals = 6;

    mapping(address => uint256) private _balances;
    mapping(address => mapping(address => uint256)) private _allowances;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function transferFrom(address from, address to, uint256 amount) external override returns (bool) {
        uint256 allowance_ = _allowances[from][msg.sender];
        require(allowance_ >= amount, "INSUFFICIENT_ALLOWANCE");
        _allowances[from][msg.sender] = allowance_ - amount;
        _transfer(from, to, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external override returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 value) external override returns (bool) {
        _allowances[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function allowance(address owner, address spender) external view override returns (uint256) {
        return _allowances[owner][spender];
    }

    function balanceOf(address account) external view override returns (uint256) {
        return _balances[account];
    }

    function mint(address account, uint256 amount) external returns (bool) {
        _balances[account] += amount;
        emit Transfer(address(0), account, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "INVALID_TO");
        uint256 balance = _balances[from];
        require(balance >= amount, "INSUFFICIENT_BALANCE");
        unchecked {
            _balances[from] = balance - amount;
            _balances[to] += amount;
        }
        emit Transfer(from, to, amount);
    }
}

