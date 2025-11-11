// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title IStableBank
 * @dev Minimal interface for the Stable Network bank precompile (0x000...1000).
 */
interface IStableBank {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);

    function transfer(address to, uint256 amount) external returns (bool);

    function approve(address spender, uint256 value) external returns (bool);

    function allowance(address owner, address spender) external view returns (uint256);

    function balanceOf(address account) external view returns (uint256);
}

