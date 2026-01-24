const { ethers } = require("hardhat");

async function main() {
  const [deployer, pauserMultisig, offchainAttester] = await ethers.getSigners();

  console.log("Deployer:", deployer.address);
  console.log("Pauser(multisig simulated):", pauserMultisig.address);
  console.log("Offchain attester:", offchainAttester.address);

  // -------------------- Deploy GOVToken --------------------
  const GOVToken = await ethers.getContractFactory("GOVToken");
  const initialSupply = ethers.parseEther("1000000"); // 1,000,000 GOV
  const token = await GOVToken.deploy("GOVToken", "GOV", initialSupply);
  await token.waitForDeployment();
  console.log("GOVToken:", await token.getAddress());

  // -------------------- Deploy Timelock --------------------
  const minDelay = 60; // seconds (for local testing)
  const proposers = []; // we will grant proposer role to Governor after deployment
  const executors = [ethers.ZeroAddress]; // anyone can execute queued proposals
  const admin = deployer.address;

  const DAOTimelock = await ethers.getContractFactory("DAOTimelock");
  const timelock = await DAOTimelock.deploy(minDelay, proposers, executors, admin);
  await timelock.waitForDeployment();
  console.log("Timelock:", await timelock.getAddress());

  // -------------------- Deploy Governor --------------------
  const DAOGovernor = await ethers.getContractFactory("DAOGovernor");
  const governor = await DAOGovernor.deploy(
    "MyDAO",
    await token.getAddress(),
    await timelock.getAddress(),
    pauserMultisig.address,
    offchainAttester.address
  );
  await governor.waitForDeployment();
  console.log("Governor:", await governor.getAddress());

  // -------------------- Deploy Treasury (owned by timelock) --------------------
  const Treasury = await ethers.getContractFactory("Treasury");
  const treasury = await Treasury.deploy(await timelock.getAddress());
  await treasury.waitForDeployment();
  console.log("Treasury:", await treasury.getAddress());

  // -------------------- Configure Timelock Roles --------------------
  const proposerRole = await timelock.PROPOSER_ROLE();
  const executorRole = await timelock.EXECUTOR_ROLE();
  const adminRole = await timelock.DEFAULT_ADMIN_ROLE();

  // Governor can propose to timelock
  const grantProposerTx = await timelock.grantRole(proposerRole, await governor.getAddress());
  await grantProposerTx.wait();

  // Governor can execute via timelock (optional, but good practice)
  const grantExecutorTx = await timelock.grantRole(executorRole, await governor.getAddress());
  await grantExecutorTx.wait();

  // Revoke deployer admin role for security (Timelock becomes self-governed)
  const revokeAdminTx = await timelock.revokeRole(adminRole, deployer.address);
  await revokeAdminTx.wait();

  console.log("Timelock roles configured:");
  console.log("- Governor is PROPOSER");
  console.log("- Governor is EXECUTOR");
  console.log("- Deployer admin revoked");

  console.log("\nDONE ✅");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
