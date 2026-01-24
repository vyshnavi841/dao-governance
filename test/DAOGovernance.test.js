const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DAO Governance Full Flow", function () {
  async function deployAll() {
    const [deployer, voter1, voter2, pauserMultisig, offchainAttester, recipient] =
      await ethers.getSigners();

    // Deploy GOVToken
    const GOVToken = await ethers.getContractFactory("GOVToken");
    const token = await GOVToken.deploy(
      "GOVToken",
      "GOV",
      ethers.parseEther("1000000")
    );
    await token.waitForDeployment();

    // Deploy Timelock
    const DAOTimelock = await ethers.getContractFactory("DAOTimelock");
    const minDelay = 60; // seconds
    const timelock = await DAOTimelock.deploy(minDelay, [], [ethers.ZeroAddress], deployer.address);
    await timelock.waitForDeployment();

    // Deploy Governor
    const DAOGovernor = await ethers.getContractFactory("DAOGovernor");
    const governor = await DAOGovernor.deploy(
      "MyDAO",
      await token.getAddress(),
      await timelock.getAddress(),
      pauserMultisig.address,
      offchainAttester.address
    );
    await governor.waitForDeployment();

    // Deploy Treasury (owned by timelock)
    const Treasury = await ethers.getContractFactory("Treasury");
    const treasury = await Treasury.deploy(await timelock.getAddress());
    await treasury.waitForDeployment();

    // Configure timelock roles
    const proposerRole = await timelock.PROPOSER_ROLE();
    const executorRole = await timelock.EXECUTOR_ROLE();
    const adminRole = await timelock.DEFAULT_ADMIN_ROLE();

    await (await timelock.grantRole(proposerRole, await governor.getAddress())).wait();
    await (await timelock.grantRole(executorRole, await governor.getAddress())).wait();
    await (await timelock.revokeRole(adminRole, deployer.address)).wait();

    return {
      deployer,
      voter1,
      voter2,
      pauserMultisig,
      offchainAttester,
      recipient,
      token,
      timelock,
      governor,
      treasury,
      minDelay,
    };
  }

  async function mineBlocks(n) {
    for (let i = 0; i < n; i++) {
      await ethers.provider.send("evm_mine", []);
    }
  }

  it("should run full proposal lifecycle: propose -> vote -> queue -> execute", async function () {
    const { deployer, voter1, voter2, recipient, token, governor, treasury, minDelay } =
      await deployAll();

    // Send GOV tokens to voters
await (await token.transfer(voter1.address, ethers.parseEther("30000"))).wait();
await (await token.transfer(voter2.address, ethers.parseEther("20000"))).wait();


    // Delegation is required for voting power
    await (await token.connect(voter1).delegate(voter1.address)).wait();
    await (await token.connect(voter2).delegate(voter2.address)).wait();

    // Fund treasury with ETH
    await deployer.sendTransaction({
      to: await treasury.getAddress(),
      value: ethers.parseEther("1"),
    });

    // Create proposal to withdraw 0.2 ETH to recipient
    const withdrawAmount = ethers.parseEther("0.2");
    const iface = treasury.interface;
    const calldata = iface.encodeFunctionData("withdrawFunds", [
      recipient.address,
      withdrawAmount,
    ]);

    const targets = [await treasury.getAddress()];
    const values = [0];
    const calldatas = [calldata];
    const description = "Proposal #1: Withdraw 0.2 ETH from treasury";

    const proposeTx = await governor
      .connect(voter1)
      .propose(targets, values, calldatas, description);

    const proposeReceipt = await proposeTx.wait();
    const proposalId = proposeReceipt.logs.find((l) => l.fragment?.name === "ProposalCreated")
      .args.proposalId;

    // Voting delay = 1 block, so mine 1 block
    await mineBlocks(1);

    // Vote FOR (1 = For, 0 = Against, 2 = Abstain)
    await (await governor.connect(voter1).castVote(proposalId, 1)).wait();
    await (await governor.connect(voter2).castVote(proposalId, 1)).wait();

    // Wait voting period (50 blocks)
    await mineBlocks(55);

    // Proposal should succeed
    expect(await governor.state(proposalId)).to.equal(4); // Succeeded

    // Queue proposal
    const descriptionHash = ethers.id(description);
    await (await governor.queue(targets, values, calldatas, descriptionHash)).wait();

    expect(await governor.state(proposalId)).to.equal(5); // Queued

    // Increase time for timelock delay
    await ethers.provider.send("evm_increaseTime", [minDelay + 1]);
    await ethers.provider.send("evm_mine", []);

    // Execute proposal
    const beforeBal = await ethers.provider.getBalance(recipient.address);

    await (await governor.execute(targets, values, calldatas, descriptionHash)).wait();

    const afterBal = await ethers.provider.getBalance(recipient.address);

    expect(afterBal).to.be.greaterThan(beforeBal);
    expect(await governor.state(proposalId)).to.equal(7); // Executed
  });

  it("should block propose when paused by multisig", async function () {
    const { voter1, pauserMultisig, token, governor } = await deployAll();

    await (await token.transfer(voter1.address, ethers.parseEther("10"))).wait();
    await (await token.connect(voter1).delegate(voter1.address)).wait();

    await (await governor.connect(pauserMultisig).pause()).wait();

    await expect(
      governor.connect(voter1).propose([], [], [], "test")
    ).to.be.revertedWithCustomError(governor, "EnforcedPause");
  });

  it("should allow offchain attester to submit offchain vote result event", async function () {
  const { voter1, offchainAttester, token, governor, treasury } = await deployAll();

  await (await token.transfer(voter1.address, ethers.parseEther("50000"))).wait();
  await (await token.connect(voter1).delegate(voter1.address)).wait();

  const iface = treasury.interface;
  const calldata = iface.encodeFunctionData("getBalance", []);

  const targets = [await treasury.getAddress()];
  const values = [0];
  const calldatas = [calldata];
  const description = "Offchain dummy proposal";

  const tx = await governor.connect(voter1).propose(targets, values, calldatas, description);
  const receipt = await tx.wait();

  const proposalId = receipt.logs.find((l) => l.fragment?.name === "ProposalCreated")
    .args.proposalId;

  await expect(
    governor.connect(offchainAttester).submitOffchainVoteResult(proposalId, true)
  ).to.emit(governor, "OffchainVoteResultSubmitted");
});

});
