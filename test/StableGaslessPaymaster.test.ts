import { expect } from "chai";
import { ethers, network, artifacts } from "hardhat";
import { Contract } from "ethers";

const BANK_PRECOMPILE = "0x0000000000000000000000000000000000001000";

async function deployLocalBank(): Promise<Contract> {
  const bankArtifact = await artifacts.readArtifact("contracts/test/LocalBank.sol:LocalBank");
  await network.provider.send("hardhat_setCode", [BANK_PRECOMPILE, bankArtifact.deployedBytecode]);
  return ethers.getContractAt("LocalBank", BANK_PRECOMPILE);
}

describe("StableGaslessPaymaster", function () {
  let bank: Contract;
  let paymaster: Contract;
  let owner: any;
  let relayer: any;
  let payer: any;
  let merchant: any;

  beforeEach(async () => {
    [owner, relayer, payer, merchant] = await ethers.getSigners();
    bank = await deployLocalBank();

    const paymasterFactory = await ethers.getContractFactory("StableGaslessPaymaster");
    paymaster = await paymasterFactory.deploy(owner.address, [relayer.address]);
    await paymaster.waitForDeployment();

    await bank.mint(payer.address, ethers.parseUnits("1000", 6));
  });

  const buildAuthorization = async (overrides: Partial<Record<string, any>> = {}) => {
    const now = await ethers.provider.getBlock("latest");
    const defaults = {
      payer: payer.address,
      merchant: merchant.address,
      amount: ethers.parseUnits("25", 6),
      nonce: 1,
      deadline: BigInt(now!.timestamp + 3600),
      metadataHash: ethers.id("order-123"),
    };

    const authorization = { ...defaults, ...overrides };
    const domain = {
      name: "StableGaslessPaymaster",
      version: "1",
      chainId: (await ethers.provider.getNetwork()).chainId,
      verifyingContract: await paymaster.getAddress(),
    };

    const types = {
      PaymentAuthorization: [
        { name: "payer", type: "address" },
        { name: "merchant", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "metadataHash", type: "bytes32" },
      ],
    };

    const signature = await payer.signTypedData(domain, types, authorization);
    return { authorization, signature };
  };

  it("executes a payment when authorized by the payer", async () => {
    const { authorization, signature } = await buildAuthorization();
    await bank.connect(payer).approve(await paymaster.getAddress(), authorization.amount);

    const merchantBalanceBefore = await bank.balanceOf(merchant.address);

    const tx = await paymaster.connect(relayer).executePayment(authorization, signature);
    await expect(tx)
      .to.emit(paymaster, "PaymentExecuted")
      .withArgs(
        authorization.payer,
        authorization.merchant,
        authorization.nonce,
        authorization.amount,
        authorization.metadataHash
      );

    const merchantBalanceAfter = await bank.balanceOf(merchant.address);
    expect(merchantBalanceAfter - merchantBalanceBefore).to.equal(authorization.amount);
    expect(await bank.allowance(payer.address, await paymaster.getAddress())).to.equal(0n);
    expect(await paymaster.isAuthorizationConsumed(payer.address, authorization.nonce)).to.equal(true);
  });

  it("rejects replayed authorizations", async () => {
    const { authorization, signature } = await buildAuthorization();
    await bank.connect(payer).approve(await paymaster.getAddress(), authorization.amount * 2n);

    await paymaster.connect(relayer).executePayment(authorization, signature);
    await expect(paymaster.connect(relayer).executePayment(authorization, signature)).to.be.revertedWith(
      "AUTH_USED"
    );
  });

  it("blocks execution from untrusted relayers", async () => {
    const { authorization, signature } = await buildAuthorization();
    await bank.connect(payer).approve(await paymaster.getAddress(), authorization.amount);

    await paymaster.connect(owner).setRelayer(relayer.address, false);
    await expect(paymaster.connect(relayer).executePayment(authorization, signature)).to.be.revertedWith(
      "RELAYER_RESTRICTED"
    );
  });
});

