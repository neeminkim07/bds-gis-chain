const { ethers } = require('hardhat');
const fs = require('fs');
const path = require('path');
require('../../backend/node_modules/dotenv').config({ path: path.resolve(__dirname, '../../backend/.env') });

async function main() {
  const file = path.resolve(__dirname, '..', 'deployment-upgrade.local.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const deployment = (Array.isArray(saved) ? saved : [saved]).at(-1);
  const writer = process.env.WRITER_ADDRESS || (process.env.BLOCKCHAIN_PRIVATE_KEY ? new ethers.Wallet(process.env.BLOCKCHAIN_PRIVATE_KEY).address : '');
  if (!ethers.isAddress(writer)) throw new Error('Set WRITER_ADDRESS or BLOCKCHAIN_PRIVATE_KEY to the backend signer address.');
  const version = await ethers.getContractAt('PropertyVersionRegistryV2', deployment.versionRegistry);
  const transfer = await ethers.getContractAt('PropertyTransferRegistry', deployment.transferRegistry);
  await (await version.setWriter(writer, true)).wait();
  await (await transfer.setRegistrar(writer, true)).wait();
  console.log(`Granted version writer and transfer registrar to ${writer}.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
