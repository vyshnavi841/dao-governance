# DAO Governance System (Governor + Timelock + ERC20Votes)

## Overview
This project implements a DAO governance system using OpenZeppelin:
- ERC20 governance token with delegation + snapshots (ERC20Votes)
- Governor contract with proposal, voting, quorum, queue, and execution
- TimelockController for delayed execution
- Treasury contract controlled by timelock
- Emergency pause controlled by a multisig-like role
- Conceptual off-chain vote attestation via event emission

## Tech Stack
- Solidity 0.8.24
- Hardhat
- OpenZeppelin Contracts
- Chai + Ethers
- solidity-coverage
- Docker

## Setup
```bash
npm install
Compile
npx hardhat compile

Run Tests
npx hardhat test

Coverage
npx hardhat coverage

Local Deployment

Terminal 1:

npx hardhat node


Terminal 2:

npx hardhat run scripts/deploy.js --network localhost

Contracts

GOVToken.sol (ERC20Votes + delegation + snapshots)

DAOTimelock.sol (TimelockController)

DAOGovernor.sol (Governor + quorum + timelock + pause + offchain attestation)

Treasury.sol (withdraw controlled by timelock)

Governance Flow (High Level)

Token holders delegate voting power

Create proposal (targets, values, calldatas, description)

Vote For/Against/Abstain

If quorum + majority -> proposal succeeds

Queue proposal in Timelock

After delay -> execute proposal

Docker
docker compose up --build