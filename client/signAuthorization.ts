import { createWalletClient, http, Hex, encodePacked, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import dotenv from "dotenv";

dotenv.config();

type CLIOptions = {
  merchant: Hex;
  amount: bigint;
  nonce: bigint;
  deadline: bigint;
  metadata?: string;
  paymaster: Hex;
};

function parseArgs(): CLIOptions {
  const args = process.argv.slice(2);
  const get = (flag: string) => {
    const index = args.indexOf(flag);
    if (index === -1 || index + 1 >= args.length) {
      return undefined;
    }
    return args[index + 1];
  };

  const merchant = get("--merchant");
  const amount = get("--amount");
  const nonce = get("--nonce") ?? "1";
  const deadline = get("--deadline");
  const metadata = get("--metadata");
  const paymaster = get("--paymaster");

  if (!merchant || !amount || !deadline || !paymaster) {
    throw new Error(
      "Usage: ts-node client/signAuthorization.ts --merchant 0x... --amount 1000000 --deadline <unix_timestamp> --paymaster 0x... [--nonce 1] [--metadata order-123]"
    );
  }

  return {
    merchant: merchant as Hex,
    amount: BigInt(amount),
    nonce: BigInt(nonce),
    deadline: BigInt(deadline),
    metadata,
    paymaster: paymaster as Hex,
  };
}

async function main() {
  const opts = parseArgs();
  const payerPrivateKey = process.env.PAYER_PRIVATE_KEY as Hex | undefined;
  if (!payerPrivateKey) {
    throw new Error("PAYER_PRIVATE_KEY must be provided in the environment to sign the authorization.");
  }

  const rpcUrl = process.env.STABLE_RPC_URL || "https://rpc.testnet.stable.xyz";
  const account = privateKeyToAccount(payerPrivateKey);
  const client = createWalletClient({
    account,
    transport: http(rpcUrl),
  });

  const network = await client.getChainId();

  const metadataHash = opts.metadata
    ? (keccak256(encodePacked(["string"], [opts.metadata])) as Hex)
    : ("0x" + "0".repeat(64)) as Hex;

  const authorization = {
    payer: account.address,
    merchant: opts.merchant,
    amount: opts.amount,
    nonce: opts.nonce,
    deadline: opts.deadline,
    metadataHash,
  };

  const signature = await client.signTypedData({
    domain: {
      name: "StableGaslessPaymaster",
      version: "1",
      chainId: network,
      verifyingContract: opts.paymaster,
    },
    types: {
      PaymentAuthorization: [
        { name: "payer", type: "address" },
        { name: "merchant", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "metadataHash", type: "bytes32" },
      ],
    },
    primaryType: "PaymentAuthorization",
    message: authorization,
  });

  const payload = {
    authorization: {
      ...authorization,
      amount: authorization.amount.toString(),
      nonce: authorization.nonce.toString(),
      deadline: authorization.deadline.toString(),
    },
    signature,
  };

  console.log(JSON.stringify(payload, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

