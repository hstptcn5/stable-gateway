// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

import {IStableBank} from "./interfaces/IStableBank.sol";

/**
 * @title StableGaslessPaymaster
 * @notice Paymaster contract that sponsors gas and executes merchant payments against the Stable
 *         Network bank precompile (0x000...1000). It validates customer authorizations signed off-chain
 *         using the EIP-712 schema aligned with EIP-7702 transaction flow.
 */
contract StableGaslessPaymaster is Ownable, ReentrancyGuard, EIP712 {
    using ECDSA for bytes32;

    /// @notice Address of the Stable bank precompile responsible for USDT transfers.
    address public constant STABLE_BANK_PRECOMPILE = 0x0000000000000000000000000000000000001000;

    /// @dev Interface instance bound to the precompile.
    IStableBank public constant STABLE_BANK = IStableBank(STABLE_BANK_PRECOMPILE);

    /// @dev Typehash for the EIP-712 payment authorization struct.
    bytes32 public constant PAYMENT_AUTHORIZATION_TYPEHASH =
        keccak256(
            "PaymentAuthorization(address payer,address merchant,uint256 amount,uint256 nonce,uint256 deadline,bytes32 metadataHash)"
        );

    /// @notice Tracks whether an authorization identified by (payer, nonce) has been consumed.
    mapping(address => mapping(uint256 => bool)) private _authorizationConsumed;

    /// @notice Addresses that are permitted to submit sponsored payments (relayers / service nodes).
    mapping(address => bool) public trustedRelayers;

    /// @notice Emitted when a payment succeeds.
    event PaymentExecuted(
        address indexed payer,
        address indexed merchant,
        uint256 indexed nonce,
        uint256 amount,
        bytes32 metadataHash
    );

    /// @notice Emitted when the relayer whitelist is updated.
    event RelayerUpdated(address indexed relayer, bool allowed);

    /// @notice Structure encapsulating an off-chain signed payment intent.
    struct PaymentAuthorization {
        address payer;
        address merchant;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
        bytes32 metadataHash;
    }

    constructor(address initialOwner, address[] memory initialRelayers)
        Ownable(initialOwner)
        EIP712("StableGaslessPaymaster", "1")
    {
        uint256 len = initialRelayers.length;
        for (uint256 i = 0; i < len; i++) {
            trustedRelayers[initialRelayers[i]] = true;
            emit RelayerUpdated(initialRelayers[i], true);
        }
    }

    /**
     * @notice Enables or disables a relayer.
     * @dev Callable only by the contract owner (Paymaster operator).
     */
    function setRelayer(address relayer, bool allowed) external onlyOwner {
        trustedRelayers[relayer] = allowed;
        emit RelayerUpdated(relayer, allowed);
    }

    /**
     * @notice Returns whether the authorization identified by `(payer, nonce)` was already executed.
     */
    function isAuthorizationConsumed(address payer, uint256 nonce) external view returns (bool) {
        return _authorizationConsumed[payer][nonce];
    }

    /**
     * @notice Executes a single payment authorization on behalf of a payer.
     * @param authorization The customer-signed payment payload.
     * @param signature EIP-712 signature from `authorization.payer`.
     */
    function executePayment(PaymentAuthorization calldata authorization, bytes calldata signature)
        external
        nonReentrant
    {
        _requireTrustedRelayer();
        _consumeAuthorization(authorization, signature);

        bool success = STABLE_BANK.transferFrom(
            authorization.payer,
            authorization.merchant,
            authorization.amount
        );
        require(success, "TRANSFER_FAILED");

        emit PaymentExecuted(
            authorization.payer,
            authorization.merchant,
            authorization.nonce,
            authorization.amount,
            authorization.metadataHash
        );
    }

    /**
     * @notice Executes multiple payment authorizations atomically.
     * @dev Reverts entirely if any authorization fails.
     */
    function executeBatch(
        PaymentAuthorization[] calldata authorizations,
        bytes[] calldata signatures
    ) external nonReentrant {
        _requireTrustedRelayer();
        uint256 length = authorizations.length;
        require(length == signatures.length, "LENGTH_MISMATCH");

        for (uint256 i = 0; i < length; i++) {
            PaymentAuthorization calldata authorization = authorizations[i];
            _consumeAuthorization(authorization, signatures[i]);

            bool success = STABLE_BANK.transferFrom(
                authorization.payer,
                authorization.merchant,
                authorization.amount
            );
            require(success, "TRANSFER_FAILED");

            emit PaymentExecuted(
                authorization.payer,
                authorization.merchant,
                authorization.nonce,
                authorization.amount,
                authorization.metadataHash
            );
        }
    }

    /**
     * @notice Builds the EIP-712 digest that a payer needs to sign.
     * @dev Helps client SDKs avoid recreating the hashing logic.
     */
    function previewAuthorizationDigest(PaymentAuthorization calldata authorization)
        external
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(_hashAuthorization(authorization));
    }

    /**
     * @dev Internal helper to mark an authorization as consumed and validate signature/data.
     */
    function _consumeAuthorization(
        PaymentAuthorization calldata authorization,
        bytes calldata signature
    ) internal {
        require(authorization.payer != address(0), "INVALID_PAYER");
        require(authorization.merchant != address(0), "INVALID_MERCHANT");
        require(authorization.amount > 0, "INVALID_AMOUNT");
        require(block.timestamp <= authorization.deadline, "AUTH_EXPIRED");
        require(!_authorizationConsumed[authorization.payer][authorization.nonce], "AUTH_USED");

        bytes32 digest = _hashTypedDataV4(_hashAuthorization(authorization));
        address signer = digest.recover(signature);
        require(signer == authorization.payer, "INVALID_SIGNATURE");

        _authorizationConsumed[authorization.payer][authorization.nonce] = true;
    }

    /**
     * @dev Hashes the authorization struct per EIP-712.
     */
    function _hashAuthorization(PaymentAuthorization calldata authorization)
        internal
        pure
        returns (bytes32)
    {
        return
            keccak256(
                abi.encode(
                    PAYMENT_AUTHORIZATION_TYPEHASH,
                    authorization.payer,
                    authorization.merchant,
                    authorization.amount,
                    authorization.nonce,
                    authorization.deadline,
                    authorization.metadataHash
                )
            );
    }

    function _requireTrustedRelayer() internal view {
        require(trustedRelayers[msg.sender], "RELAYER_RESTRICTED");
    }
}

