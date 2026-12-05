const { ethers, network } = require('hardhat');
const fs = require('fs');
const path = require('path');

async function main() {
  const [deployer] = await ethers.getSigners();
  const Factory = await ethers.getContractFactory('PropertyRegistry');
  const registry = await Factory.deploy();
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  const info = { address, deployer: deployer.address, network: network.name, chainId: Number((await ethers.provider.getNetwork()).chainId), deployedAt: new Date().toISOString() };
  fs.writeFileSync(path.resolve(__dirname, '..', 'deployed-address.json'), `${JSON.stringify(info, null, 2)}\n`);
  console.log(`PropertyRegistry deployed at ${address} on ${network.name}.`);
  console.log(`Owner: ${deployer.address}. Configure backend BLOCKCHAIN_RPC_URL, CONTRACT_ADDRESS, and BLOCKCHAIN_PRIVATE_KEY; grant that signer writer access with setWriter.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
