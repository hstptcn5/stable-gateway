import express from "express";
import { ethers } from "ethers";
import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const RPC_URL = process.env.STABLE_RPC_URL || "https://rpc.testnet.stable.xyz";
const PAYMASTER_ADDRESS = process.env.PAYMASTER_ADDRESS;
const PRIVATE_KEY = process.env.STABLE_PRIVATE_KEY;

if (!PAYMASTER_ADDRESS) {
  throw new Error("PAYMASTER_ADDRESS is required. Populate it in your environment configuration.");
}

if (!PRIVATE_KEY) {
  throw new Error("STABLE_PRIVATE_KEY is required for the relayer backend.");
}

const app = express();
app.use(express.json());

const provider = new ethers.JsonRpcProvider(RPC_URL);
const signer = new ethers.Wallet(PRIVATE_KEY, provider);

const paymasterAbi = [
  "function executePayment((address payer,address merchant,uint256 amount,uint256 nonce,uint256 deadline,bytes32 metadataHash) authorization, bytes signature) external",
  "function previewAuthorizationDigest((address payer,address merchant,uint256 amount,uint256 nonce,uint256 deadline,bytes32 metadataHash) authorization) external view returns (bytes32)",
];

const paymaster = new ethers.Contract(PAYMASTER_ADDRESS, paymasterAbi, signer);

const authorizationSchema = z.object({
  payer: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "payer must be a valid address").transform((value) => ethers.getAddress(value)),
  merchant: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, "merchant must be a valid address")
    .transform((value) => ethers.getAddress(value)),
  amount: z
    .union([z.string(), z.number(), z.bigint()])
    .transform((value) => BigInt(value))
    .refine((value) => value > 0n, "amount must be positive"),
  nonce: z.union([z.string(), z.number(), z.bigint()]).transform((value) => BigInt(value)),
  deadline: z.union([z.string(), z.number(), z.bigint()]).transform((value) => BigInt(value)),
  metadataHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/, "metadataHash must be a 32-byte hex string"),
});

const paymentRequestSchema = z.object({
  authorization: authorizationSchema,
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/, "signature must be hex-prefixed"),
});

async function buildDomain() {
  const network = await provider.getNetwork();
  return {
    name: "StableGaslessPaymaster",
    version: "1",
    chainId: Number(network.chainId),
    verifyingContract: PAYMASTER_ADDRESS,
  };
}

const authorizationTypes = {
  PaymentAuthorization: [
    { name: "payer", type: "address" },
    { name: "merchant", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
    { name: "metadataHash", type: "bytes32" },
  ],
};

app.get("/healthz", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/payments", async (req, res) => {
  try {
    const { authorization, signature } = paymentRequestSchema.parse(req.body);
    const domain = await buildDomain();

    const recovered = ethers.verifyTypedData(domain, authorizationTypes, authorization, signature);
    if (recovered.toLowerCase() !== authorization.payer.toLowerCase()) {
      return res.status(400).json({ error: "signature does not match payer" });
    }

    const digest = await paymaster.previewAuthorizationDigest(authorization);
    const expectedDigest = ethers.TypedDataEncoder.hash(domain, authorizationTypes, authorization);
    if (typeof digest !== "string" || digest.toLowerCase() !== expectedDigest.toLowerCase()) {
      return res.status(400).json({ error: "authorization digest mismatch" });
    }

    const tx = await paymaster.executePayment(authorization, signature);
    const receipt = await tx.wait();

    res.json({
      txHash: receipt?.hash ?? tx.hash,
      status: receipt?.status,
      payer: authorization.payer,
      merchant: authorization.merchant,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: "validation_failed", details: error.flatten() });
    }

    const err = error as Error & { data?: unknown };
    console.error("[/payments] error", err);
    res.status(500).json({
      error: err.message,
      data: err.data,
    });
  }
});

void (async () => {
  const network = await provider.getNetwork();
  app.listen(PORT, () => {
    console.log(
      `🚀 Paymaster relayer listening on port ${PORT} (chainId: ${network.chainId}, rpc: ${RPC_URL})`
    );
  });
})();

