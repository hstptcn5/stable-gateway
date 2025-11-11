import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config();

const STABLE_RPC_URL = process.env.STABLE_RPC_URL || "https://rpc.testnet.stable.xyz";
const STABLE_PRIVATE_KEY = process.env.STABLE_PRIVATE_KEY || "";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  defaultNetwork: "hardhat",
  networks: {
    stableTestnet: {
      url: STABLE_RPC_URL,
      chainId: 2201,
      accounts: STABLE_PRIVATE_KEY ? [STABLE_PRIVATE_KEY] : [],
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};

export default config;

