import { ethers } from "hardhat";

function parseRelayers(): string[] {
  const envRelayers = process.env.RELAYER_ADDRESSES;
  if (!envRelayers || envRelayers.trim().length === 0) {
    return [];
  }
  const { isAddress, getAddress } = ethers;
  return envRelayers
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => {
      if (!isAddress(value)) {
        console.warn(`[deploy] Skipping invalid relayer entry: ${value}`);
        return undefined;
      }
      return getAddress(value);
    })
    .filter((value): value is string => Boolean(value));
}

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error("No deployer account available. Provide STABLE_PRIVATE_KEY in your environment.");
  }

  const ownerAddress = process.env.SPONSOR_ADDRESS || deployer.address;
  const relayers = parseRelayers();
  if (relayers.length === 0) {
    relayers.push(deployer.address);
  }

  console.log("Deploying StableGaslessPaymaster with parameters:");
  console.log(`  Owner: ${ownerAddress}`);
  console.log(`  Relayers: ${relayers.join(", ")}`);

  const factory = await ethers.getContractFactory("StableGaslessPaymaster");
  const contract = await factory.deploy(ownerAddress, relayers);
  await contract.waitForDeployment();

  console.log(`StableGaslessPaymaster deployed at: ${await contract.getAddress()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

