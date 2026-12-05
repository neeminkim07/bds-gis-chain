const { ethers } = require('hardhat');
const fs = require('fs');
const path = require('path');

async function main() {
  const target = process.env.WRITER_ADDRESS;
  if (!target || !ethers.isAddress(target)) throw new Error('Set WRITER_ADDRESS to the backend signer address.');
  const info = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'deployed-address.json'), 'utf8'));
  const [owner] = await ethers.getSigners();
  const registry = await ethers.getContractAt('PropertyRegistry', info.address, owner);
  const tx = await registry.setWriter(target, true);
  await tx.wait();
  console.log(`Writer permission granted to ${target} on ${info.address}.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
