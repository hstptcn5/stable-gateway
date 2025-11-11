# Gasless Merchant Payment Gateway

Implementation of the gasless merchant payment gateway proposed in `idea.txt`. The project targets Stable Network testnet (chain ID `2201`) and leverages the bank precompile at `0x0000000000000000000000000000000000001000` together with EIP-7702–style authorization flow.

## Project Layout

- `contracts/` – `StableGaslessPaymaster` smart contract plus local bank harness for testing.
- `test/` – Hardhat test suite exercising the authorization and replay protection logic.
- `scripts/` – Deployment helper for Stable testnet.
- `backend/` – Express-based relayer that accepts signed authorizations and submits sponsored transactions.
- `client/` – Utility for generating EIP-712 payment payloads with Viem.
- `config/env.example` – Template with all required environment variables.

## Prerequisites

- Node.js 18+
- npm 9+
- Access to Stable testnet RPC (`https://rpc.testnet.stable.xyz`)
- Accounts funded with gUSDT (obtain from [Stable faucet](https://faucet.stable.xyz))

## Installation

```bash
npm install
```

Compile contracts and generate artifacts:

```bash
npm run build
```

Run the test suite (uses a local in-memory bank implementation, no mocks):

```bash
npx hardhat test
```

## Environment Configuration

Copy the sample environment file and fill in the values:

```bash
cp config/env.example .env
```

Required entries:

- `STABLE_RPC_URL` – Stable testnet RPC endpoint.
- `STABLE_PRIVATE_KEY` – Private key for the sponsor/relayer account (gas payer).
- `SPONSOR_ADDRESS` – Owner of the paymaster contract (defaults to deployer if omitted).
- `RELAYER_ADDRESSES` – (Optional) Comma-separated list of addresses to whitelist during deployment.
- `PAYMASTER_ADDRESS` – Address of the deployed `StableGaslessPaymaster`.
- `PAYER_PRIVATE_KEY` – (Optional) Used by the CLI signer to craft sample authorizations.

> ℹ️ `.env` files are ignored by version control; use secrets management for production deployments.

## Deploying the Paymaster

1. Ensure `.env` contains `STABLE_RPC_URL` and `STABLE_PRIVATE_KEY`.
2. Optionally set `SPONSOR_ADDRESS` and `RELAYER_ADDRESSES`.
3. Run:

```bash
npm run deploy:stable
```

The script prints the deployed address—store it in `PAYMASTER_ADDRESS` for the relayer and client tools.

## Running the Relayer Backend

The backend exposes a simple REST API:

- `GET /healthz` – Health probe.
- `POST /payments` – Accepts signed payment authorizations and submits them on-chain.

Start the service:

```bash
npm run relayer
```

The service performs the following safeguards before submitting a transaction:

1. Validates payload schema with Zod.
2. Recovers the signer via `ethers.verifyTypedData` and ensures it matches `authorization.payer`.
3. Cross-checks the EIP-712 digest against `StableGaslessPaymaster.previewAuthorizationDigest`.

On success it responds with the transaction hash and status.

## Client Utility: Signing Authorizations

The CLI in `client/signAuthorization.ts` produces ready-to-submit payloads.

Example:

```bash
ts-node client/signAuthorization.ts \
  --merchant 0xMerchantAddress \
  --amount 25000000 \
  --deadline 1731302400 \
  --paymaster 0xPaymasterAddress \
  --metadata invoice-123
```

The script outputs JSON:

```json
{
  "authorization": {
    "payer": "0xPayer...",
    "merchant": "0xMerchant...",
    "amount": "25000000",
    "nonce": "1",
    "deadline": "1731302400",
    "metadataHash": "0x..."
  },
  "signature": "0x..."
}
```

Send this payload to `POST /payments` on the relayer service.

## Payment Flow Recap

1. Customer wallet grants allowance to the paymaster via the Stable bank precompile (`approve`).
2. Wallet (or integrator SDK) invokes the signing utility (or equivalent) to produce an EIP-712 authorization.
3. Authorization and signature are forwarded to the relayer backend (gas sponsor).
4. Backend verifies the signature, checks replay protection via `previewAuthorizationDigest`, and submits `executePayment`.
5. `StableGaslessPaymaster` validates nonce/deadline/signature, calls the bank precompile’s `transferFrom`, and emits `PaymentExecuted`.
6. Merchant backend watches for `PrecompiledBankTransfer`/`PaymentExecuted` events to confirm settlement (single-slot finality).

## Next Steps

- Integrate wallet UX for seamless allowance + authorization signing.
- Persist authorization status in a database to provide merchant dashboards.
- Extend the backend with on-chain balance monitoring for the sponsor account.

## License

MIT – see SPDX headers within the Solidity sources.

