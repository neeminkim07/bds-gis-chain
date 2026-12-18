const { ethers, network } = require('hardhat');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

async function main() {
  const [deployer] = await ethers.getSigners();
  const deploymentId = `0x${crypto.randomBytes(32).toString('hex')}`;
  const versionRegistry = await (await ethers.getContractFactory('PropertyVersionRegistryV2')).deploy(deploymentId);
  await versionRegistry.waitForDeployment();
  const transferRegistry = await (await ethers.getContractFactory('PropertyTransferRegistry')).deploy(deploymentId);
  await transferRegistry.waitForDeployment();
  const provider = ethers.provider;
  const networkInfo = await provider.getNetwork();
  const genesis = await provider.getBlock(0);
  const file = path.resolve(__dirname, '..', 'deployment-upgrade.local.json');
  const info = {
    deploymentId,
    chainId: Number(networkInfo.chainId),
    genesisHash: genesis.hash,
    network: network.name,
    deployer: deployer.address,
    versionRegistry: await versionRegistry.getAddress(),
    transferRegistry: await transferRegistry.getAddress(),
    deployedAt: new Date().toISOString(),
  };
  let deployments = [];
  try {
    const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
    deployments = Array.isArray(existing) ? existing : [existing];
  } catch { /* No upgrade deployments have been recorded yet. */ }
  deployments.push(info);
  fs.writeFileSync(file, `${JSON.stringify(deployments, null, 2)}\n`);
  console.log(JSON.stringify(info, null, 2));
  console.log(`Saved new contract addresses to ${file}; the legacy deployed-address.json was not modified.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
