const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  Contract,
  Interface,
  JsonRpcProvider,
  Signature,
  Transaction,
  keccak256,
} = require('ethers');

const CONTRACTS_DIR = path.resolve(__dirname, '..');
const ARCHIVE_DIR = path.resolve(process.env.HARDHAT_ARCHIVE_DIR || path.join(CONTRACTS_DIR, 'chain-archive'));
const BLOCKS_DIR = path.join(ARCHIVE_DIR, 'blocks');
const MANIFEST_PATH = path.join(ARCHIVE_DIR, 'manifest.json');
const RPC_URL = process.env.HARDHAT_RPC_URL || 'http://127.0.0.1:8545';
const POLL_INTERVAL_MS = 500;

function installedPackageVersion(name) {
  let directory = path.dirname(require.resolve(name));
  while (directory !== path.dirname(directory)) {
    const packagePath = path.join(directory, 'package.json');
    if (fs.existsSync(packagePath)) {
      const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
      if (pkg.name === name) return pkg.version;
    }
    directory = path.dirname(directory);
  }
  throw new Error(`Không đọc được version package ${name}.`);
}

const HARDHAT_VERSION = installedPackageVersion('hardhat');
const EDR_VERSION = installedPackageVersion('@nomicfoundation/edr');

function provider() {
  return new JsonRpcProvider(RPC_URL);
}

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function withIntegrity(value) {
  return { ...value, integritySha256: digest(value) };
}

function assertIntegrity(value, label) {
  const { integritySha256, ...payload } = value;
  if (!integritySha256 || digest(payload) !== integritySha256) {
    throw new Error(`${label} bị lỗi checksum; dừng để tránh dùng archive hỏng.`);
  }
  return payload;
}

function writeAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const content = `${JSON.stringify(value, null, 2)}\n`;
  const fd = fs.openSync(tempPath, 'wx');
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try { fs.rmSync(tempPath, { force: true }); } catch { /* Preserve the rename error. */ }
    throw error;
  }
}

function blockFile(number) {
  return path.join(BLOCKS_DIR, `${String(number).padStart(12, '0')}.json`);
}

function readManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) return null;
  const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const manifest = assertIntegrity(parsed, 'manifest.json');
  if (manifest.archiveVersion !== 1) throw new Error('Phiên bản archive không được hỗ trợ.');
  return manifest;
}

function writeManifest(manifest) {
  writeAtomic(MANIFEST_PATH, withIntegrity(manifest));
}

function loadDeploymentMetadata() {
  const filePath = path.join(CONTRACTS_DIR, 'deployment-upgrade.local.json');
  if (!fs.existsSync(filePath)) return [];
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return Array.isArray(parsed) ? parsed : [parsed];
}

function restoreDeploymentMetadata(manifest) {
  const filePath = path.join(CONTRACTS_DIR, 'deployment-upgrade.local.json');
  const deployments = loadDeploymentMetadata();
  for (const archived of manifest.deploymentUpgrade) {
    const existing = deployments.find((deployment) => deployment.deploymentId?.toLowerCase() === archived.deploymentId.toLowerCase());
    if (existing) {
      for (const key of ['chainId', 'genesisHash', 'versionRegistry', 'transferRegistry']) {
        if (String(existing[key]).toLowerCase() !== String(archived[key]).toLowerCase()) {
          throw new Error(`Deployment metadata không khớp tại ${key}; không ghi đè ${filePath}.`);
        }
      }
    } else {
      deployments.push(archived);
    }
  }
  writeAtomic(filePath, deployments);
}

async function readChainIdentity(rpc) {
  const [network, genesis] = await Promise.all([
    rpc.getNetwork(),
    rpc.send('eth_getBlockByNumber', ['0x0', false]),
  ]);
  if (!genesis) throw new Error('Không đọc được genesis block từ Hardhat node.');
  const accounts = await rpc.send('eth_accounts', []);
  return {
    chainId: network.chainId.toString(),
    genesisHash: genesis.hash.toLowerCase(),
    genesisTimestamp: Number(BigInt(genesis.timestamp)),
    accounts: accounts.map((account) => account.toLowerCase()),
  };
}

function assertRuntime(manifest) {
  if (manifest.runtime.hardhatVersion !== HARDHAT_VERSION) {
    throw new Error(`Hardhat version không khớp: archive=${manifest.runtime.hardhatVersion}, hiện tại=${HARDHAT_VERSION}.`);
  }
  if (manifest.runtime.edrVersion !== EDR_VERSION) {
    throw new Error(`EDR version không khớp: archive=${manifest.runtime.edrVersion}, hiện tại=${EDR_VERSION}.`);
  }
}

function assertIdentity(manifest, identity) {
  if (manifest.chainId !== identity.chainId) {
    throw new Error(`Chain ID không khớp: archive=${manifest.chainId}, node=${identity.chainId}.`);
  }
  if (manifest.genesisHash !== identity.genesisHash) {
    throw new Error(`Genesis hash không khớp: archive=${manifest.genesisHash}, node=${identity.genesisHash}.`);
  }
  if (JSON.stringify(manifest.accounts) !== JSON.stringify(identity.accounts)) {
    throw new Error('Danh sách account Hardhat không khớp archive.');
  }
}

function serializeRpcTransaction(tx) {
  const type = Number(BigInt(tx.type || '0x0'));
  if (type > 2) throw new Error(`Transaction type ${type} chưa được hỗ trợ; archive chưa thay đổi.`);
  const base = {
    type,
    chainId: tx.chainId ? BigInt(tx.chainId) : 0n,
    nonce: Number(BigInt(tx.nonce)),
    gasLimit: BigInt(tx.gas || tx.gasLimit),
    to: tx.to || null,
    value: BigInt(tx.value || '0x0'),
    data: tx.input || tx.data || '0x',
  };
  if (type === 0) {
    base.gasPrice = BigInt(tx.gasPrice);
    base.signature = Signature.from({ r: tx.r, s: tx.s, v: BigInt(tx.v) });
  } else {
    base.accessList = tx.accessList || [];
    if (type === 1) {
      base.gasPrice = BigInt(tx.gasPrice);
    } else {
      base.maxFeePerGas = BigInt(tx.maxFeePerGas);
      base.maxPriorityFeePerGas = BigInt(tx.maxPriorityFeePerGas);
    }
    base.signature = Signature.from({ r: tx.r, s: tx.s, yParity: BigInt(tx.v) });
  }
  const raw = Transaction.from(base).serialized;
  if (keccak256(raw).toLowerCase() !== tx.hash.toLowerCase()) {
    throw new Error(`Không tái tạo được raw transaction ${tx.hash}; archive chưa thay đổi.`);
  }
  return raw;
}

async function makeBlockRecord(rpc, blockNumber) {
  const tag = `0x${blockNumber.toString(16)}`;
  const block = await rpc.send('eth_getBlockByNumber', [tag, true]);
  if (!block) throw new Error(`Không đọc được block ${blockNumber}.`);
  const transactions = [];
  for (const tx of block.transactions) {
    const raw = serializeRpcTransaction(tx);
    const receipt = await rpc.send('eth_getTransactionReceipt', [tx.hash]);
    if (!receipt) throw new Error(`Thiếu receipt cho transaction ${tx.hash}.`);
    transactions.push({ hash: tx.hash.toLowerCase(), raw, receipt });
  }
  return {
    number: Number(BigInt(block.number)),
    hash: block.hash.toLowerCase(),
    parentHash: block.parentHash.toLowerCase(),
    timestamp: Number(BigInt(block.timestamp)),
    gasLimit: block.gasLimit,
    gasUsed: block.gasUsed,
    baseFeePerGas: block.baseFeePerGas || null,
    transactions,
  };
}

function readBlockRecord(number) {
  const filePath = blockFile(number);
  if (!fs.existsSync(filePath)) throw new Error(`Thiếu archive block ${number}.`);
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return assertIntegrity(parsed, `block ${number}`);
}

async function initializeManifest(rpc, identity) {
  const matchingDeployment = loadDeploymentMetadata().filter((deployment) =>
    String(deployment.chainId) === identity.chainId
    && String(deployment.genesisHash || '').toLowerCase() === identity.genesisHash);
  if (matchingDeployment.length === 0) {
    throw new Error('Không tìm thấy deployment V2 khớp chain hiện tại; không tạo archive để tránh gắn nhầm contract.');
  }
  const genesis = await rpc.send('eth_getBlockByNumber', ['0x0', false]);
  const manifest = {
    archiveVersion: 1,
    createdAt: new Date().toISOString(),
    chainId: identity.chainId,
    genesisHash: identity.genesisHash,
    genesisTimestamp: identity.genesisTimestamp,
    genesis,
    accounts: identity.accounts,
    runtime: { hardhatVersion: HARDHAT_VERSION, edrVersion: EDR_VERSION },
    deploymentUpgrade: matchingDeployment,
    archivedThrough: 0,
    canonicalHeadHash: identity.genesisHash,
    canonicalGeneration: 0,
    updatedAt: new Date().toISOString(),
  };
  writeManifest(manifest);
  return manifest;
}

async function syncArchive() {
  const rpc = provider();
  try {
    const identity = await readChainIdentity(rpc);
    let manifest = readManifest();
    if (!manifest) manifest = await initializeManifest(rpc, identity);
    assertRuntime(manifest);
    assertIdentity(manifest, identity);

    const tip = await rpc.getBlockNumber();
    if (tip < manifest.archivedThrough) {
      throw new Error(`Node ở block ${tip}, archive đã tới ${manifest.archivedThrough}; hãy restore archive trước khi ghi tiếp.`);
    }
    if (manifest.archivedThrough > 0) {
      const archivedHead = await rpc.send('eth_getBlockByNumber', [`0x${manifest.archivedThrough.toString(16)}`, false]);
      if (!archivedHead || archivedHead.hash.toLowerCase() !== manifest.canonicalHeadHash.toLowerCase()) {
        throw new Error('Node không khớp đầu archive đã xác nhận; dừng để tránh trộn hai lịch sử chain.');
      }
    }

    let canonicalParentHash = manifest.canonicalHeadHash;
    let archiveParentHash = manifest.archivedThrough > 0
      ? readBlockRecord(manifest.archivedThrough).hash.toLowerCase()
      : manifest.genesisHash.toLowerCase();
    for (let number = manifest.archivedThrough + 1; number <= tip; number += 1) {
      const generated = await makeBlockRecord(rpc, number);
      if (generated.parentHash !== canonicalParentHash.toLowerCase()) {
        throw new Error(`Block ${number} không nối với đầu chain đã xác nhận.`);
      }
      const record = withIntegrity({ ...generated, archiveParentHash: archiveParentHash.toLowerCase() });
      writeAtomic(blockFile(number), record);
      manifest.archivedThrough = number;
      manifest.canonicalHeadHash = record.hash;
      manifest.updatedAt = new Date().toISOString();
      writeManifest(manifest);
      console.log(`Archived block ${number}: ${record.transactions.length} transaction(s).`);
      canonicalParentHash = record.hash;
      archiveParentHash = record.hash;
    }
    return manifest;
  } finally {
    await rpc.destroy();
  }
}

async function exportArchive() {
  const manifest = await syncArchive();
  console.log(`Archive complete: chain ${manifest.chainId}, through block ${manifest.archivedThrough}.`);
  console.log(`Path: ${ARCHIVE_DIR}`);
}

async function watchArchive() {
  let stopping = false;
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });
  console.log(`Watching ${RPC_URL}; archive sync runs every ${POLL_INTERVAL_MS} ms. Press Ctrl+C for a final sync.`);
  while (!stopping) {
    try {
      await syncArchive();
    } catch (error) {
      console.error(`Archive sync failed: ${error.message}`);
      process.exitCode = 1;
      return;
    }
    if (!stopping) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  await syncArchive();
  console.log('Final archive sync complete.');
}

function validateBlockRecord(number, record, expectedArchiveParentHash) {
  if (record.number !== number) throw new Error(`Archive block number sai tại ${number}.`);
  if (number > 0 && record.archiveParentHash.toLowerCase() !== expectedArchiveParentHash.toLowerCase()) {
    throw new Error(`Archive block ${number} không nối với block trước.`);
  }
  for (const tx of record.transactions) {
    if (keccak256(tx.raw).toLowerCase() !== tx.hash.toLowerCase()) {
      throw new Error(`Raw transaction checksum sai tại block ${number}: ${tx.hash}.`);
    }
  }
}

async function verifyDeployment(rpc, manifest) {
  const versionAbi = ['function deploymentId() view returns (bytes32)'];
  for (const deployment of manifest.deploymentUpgrade) {
    for (const address of [deployment.versionRegistry, deployment.transferRegistry]) {
      const code = await rpc.send('eth_getCode', [address, 'latest']);
      if (!code || code === '0x') throw new Error(`Không có code tại contract ${address}.`);
      const contract = new Contract(address, versionAbi, rpc);
      const id = await contract.deploymentId();
      if (id.toLowerCase() !== deployment.deploymentId.toLowerCase()) {
        throw new Error(`Deployment ID không khớp tại contract ${address}.`);
      }
    }
  }
}

async function verifyContractState(rpc, manifest) {
  const versionAbi = [
    'function getHistoryCount(bytes32 propertyKey) view returns (uint256)',
    'function getVersion(bytes32 propertyKey,uint256 version) view returns (bytes32 commitment,uint64 timestamp,address registeredBy)',
    'event VersionCommitted(bytes32 indexed operationId,bytes32 indexed propertyKey,bytes32 commitment,uint256 version,uint64 timestamp,address registeredBy)',
  ];
  const transferAbi = [
    'function managerOf(bytes32 propertyKey) view returns (address)',
    'function activeTransferOf(bytes32 propertyKey) view returns (bytes32)',
    'function transfers(bytes32 transferKey) view returns (bytes32 propertyKey,address seller,address buyer,uint64 expiresAt,uint8 status)',
    'event PropertyManagerInitialized(bytes32 indexed propertyKey,address manager)',
    'event TransferProposed(bytes32 indexed operationId,bytes32 indexed transferKey,bytes32 indexed propertyKey,address seller,address buyer,uint64 expiresAt)',
    'event TransferResolved(bytes32 indexed operationId,bytes32 indexed transferKey,bytes32 indexed propertyKey,uint8 status,address actor)',
  ];

  for (const deployment of manifest.deploymentUpgrade) {
    const versionAddress = deployment.versionRegistry.toLowerCase();
    const transferAddress = deployment.transferRegistry.toLowerCase();
    const versionInterface = new Interface(versionAbi);
    const transferInterface = new Interface(transferAbi);
    const versions = new Map();
    const managers = new Map();
    const activeTransfers = new Map();
    const transfers = new Map();

    for (let number = 1; number <= manifest.archivedThrough; number += 1) {
      const record = readBlockRecord(number);
      for (const tx of record.transactions) {
        for (const log of tx.receipt.logs) {
          const address = log.address.toLowerCase();
          if (address === versionAddress) {
            let parsed;
            try { parsed = versionInterface.parseLog(log); } catch { continue; }
            if (parsed?.name === 'VersionCommitted') {
              const key = parsed.args.propertyKey.toLowerCase();
              const items = versions.get(key) || [];
              items.push({
                commitment: parsed.args.commitment.toLowerCase(),
                timestamp: parsed.args.timestamp.toString(),
                registeredBy: parsed.args.registeredBy.toLowerCase(),
                version: parsed.args.version.toString(),
              });
              versions.set(key, items);
            }
          } else if (address === transferAddress) {
            let parsed;
            try { parsed = transferInterface.parseLog(log); } catch { continue; }
            if (parsed?.name === 'PropertyManagerInitialized') {
              managers.set(parsed.args.propertyKey.toLowerCase(), parsed.args.manager.toLowerCase());
            } else if (parsed?.name === 'TransferProposed') {
              const key = parsed.args.transferKey.toLowerCase();
              const propertyKey = parsed.args.propertyKey.toLowerCase();
              transfers.set(key, {
                propertyKey,
                seller: parsed.args.seller.toLowerCase(),
                buyer: parsed.args.buyer.toLowerCase(),
                expiresAt: parsed.args.expiresAt.toString(),
                status: 1,
              });
              activeTransfers.set(propertyKey, key);
            } else if (parsed?.name === 'TransferResolved') {
              const key = parsed.args.transferKey.toLowerCase();
              const item = transfers.get(key);
              if (!item) throw new Error(`TransferResolved không có TransferProposed tương ứng: ${key}.`);
              item.status = Number(parsed.args.status);
              if (item.status === 2) managers.set(item.propertyKey, item.buyer);
              activeTransfers.delete(item.propertyKey);
            }
          }
        }
      }
    }

    const versionContract = new Contract(deployment.versionRegistry, versionAbi, rpc);
    for (const [key, items] of versions) {
      const count = Number(await versionContract.getHistoryCount(key));
      if (count !== items.length) throw new Error(`Số phiên bản contract không khớp cho propertyKey ${key}.`);
      items.sort((a, b) => Number(a.version) - Number(b.version));
      for (let index = 0; index < items.length; index += 1) {
        const actual = await versionContract.getVersion(key, index + 1);
        const expected = items[index];
        if (actual.commitment.toLowerCase() !== expected.commitment
          || actual.timestamp.toString() !== expected.timestamp
          || actual.registeredBy.toLowerCase() !== expected.registeredBy) {
          throw new Error(`Dữ liệu phiên bản ${index + 1} không khớp cho propertyKey ${key}.`);
        }
      }
    }

    const transferContract = new Contract(deployment.transferRegistry, transferAbi, rpc);
    for (const [propertyKey, expectedManager] of managers) {
      const actualManager = (await transferContract.managerOf(propertyKey)).toLowerCase();
      if (actualManager !== expectedManager) throw new Error(`Manager không khớp cho propertyKey ${propertyKey}.`);
      const expectedActive = activeTransfers.get(propertyKey) || `0x${'00'.repeat(32)}`;
      const actualActive = (await transferContract.activeTransferOf(propertyKey)).toLowerCase();
      if (actualActive !== expectedActive) throw new Error(`Transfer đang chờ không khớp cho propertyKey ${propertyKey}.`);
    }
    for (const [key, expected] of transfers) {
      const actual = await transferContract.transfers(key);
      if (actual.propertyKey.toLowerCase() !== expected.propertyKey
        || actual.seller.toLowerCase() !== expected.seller
        || actual.buyer.toLowerCase() !== expected.buyer
        || actual.expiresAt.toString() !== expected.expiresAt
        || Number(actual.status) !== expected.status) {
        throw new Error(`Trạng thái transfer không khớp cho transferKey ${key}.`);
      }
    }
  }
}

async function restoreArchive() {
  const manifest = readManifest();
  if (!manifest) throw new Error(`Không tìm thấy archive tại ${ARCHIVE_DIR}; giữ node hiện tại và chạy archive:export trước.`);
  assertRuntime(manifest);
  const rpc = provider();
  let automineDisabled = false;
  try {
    const identity = await readChainIdentity(rpc);
    assertIdentity(manifest, identity);
    const currentTip = await rpc.getBlockNumber();
    if (currentTip !== 0) {
      throw new Error(`Restore chỉ chạy trên node mới ở block 0; node hiện tại đang ở block ${currentTip}.`);
    }
    if (manifest.archivedThrough < 1) throw new Error('Archive chưa có transaction nào để phát lại.');

    let expectedArchiveParent = manifest.genesisHash;
    for (let number = 1; number <= manifest.archivedThrough; number += 1) {
      const record = readBlockRecord(number);
      validateBlockRecord(number, record, expectedArchiveParent);
      expectedArchiveParent = record.hash;
    }

    await rpc.send('evm_setAutomine', [false]);
    automineDisabled = true;
    await rpc.send('evm_setIntervalMining', [0]);

    for (let number = 1; number <= manifest.archivedThrough; number += 1) {
      const record = readBlockRecord(number);
      if (record.baseFeePerGas) {
        await rpc.send('hardhat_setNextBlockBaseFeePerGas', [record.baseFeePerGas]);
      }
      await rpc.send('evm_setNextBlockTimestamp', [record.timestamp]);
      for (const tx of record.transactions) {
        const submittedHash = await rpc.send('eth_sendRawTransaction', [tx.raw]);
        if (submittedHash.toLowerCase() !== tx.hash.toLowerCase()) {
          throw new Error(`Transaction hash thay đổi khi replay block ${number}: ${tx.hash}.`);
        }
      }
      await rpc.send('evm_mine', []);

      const restoredBlock = await rpc.send('eth_getBlockByNumber', [`0x${number.toString(16)}`, true]);
      if (!restoredBlock || Number(BigInt(restoredBlock.timestamp)) !== record.timestamp) {
        throw new Error(`Timestamp block ${number} không khớp sau replay.`);
      }
      const restoredHashes = restoredBlock.transactions.map((tx) => tx.hash.toLowerCase());
      const expectedHashes = record.transactions.map((tx) => tx.hash.toLowerCase());
      if (JSON.stringify(restoredHashes) !== JSON.stringify(expectedHashes)) {
        throw new Error(`Thứ tự transaction trong block ${number} không khớp sau replay.`);
      }
      for (const archivedTx of record.transactions) {
        const receipt = await rpc.send('eth_getTransactionReceipt', [archivedTx.hash]);
        if (!receipt || receipt.status?.toLowerCase() !== archivedTx.receipt.status?.toLowerCase()) {
          throw new Error(`Receipt transaction ${archivedTx.hash} không khớp sau replay.`);
        }
        const archivedLogs = archivedTx.receipt.logs.map((log) => ({
          address: log.address.toLowerCase(), topics: log.topics.map((topic) => topic.toLowerCase()), data: log.data.toLowerCase(),
          logIndex: log.logIndex, transactionIndex: log.transactionIndex,
        }));
        const restoredLogs = receipt.logs.map((log) => ({
          address: log.address.toLowerCase(), topics: log.topics.map((topic) => topic.toLowerCase()), data: log.data.toLowerCase(),
          logIndex: log.logIndex, transactionIndex: log.transactionIndex,
        }));
        if (JSON.stringify(restoredLogs) !== JSON.stringify(archivedLogs)) {
          throw new Error(`Event logs transaction ${archivedTx.hash} không khớp sau replay.`);
        }
      }
      console.log(`Restored block ${number}: ${expectedHashes.length} transaction(s).`);
    }

    await verifyDeployment(rpc, manifest);
    await verifyContractState(rpc, manifest);
    restoreDeploymentMetadata(manifest);
    const restoredHead = await rpc.send('eth_getBlockByNumber', ['latest', false]);
    manifest.canonicalHeadHash = restoredHead.hash.toLowerCase();
    manifest.canonicalGeneration += 1;
    manifest.updatedAt = new Date().toISOString();
    writeManifest(manifest);
    console.log(`Restore complete through block ${manifest.archivedThrough}.`);
    console.log(`Contract addresses and transaction hashes verified. Current block hash: ${restoredHead.hash}`);
  } finally {
    if (automineDisabled) {
      await rpc.send('evm_setAutomine', [true]).catch(() => {});
      await rpc.send('evm_setIntervalMining', [0]).catch(() => {});
    }
    await rpc.destroy();
  }
}

async function main() {
  const action = process.argv[2];
  if (action === 'export') return exportArchive();
  if (action === 'watch') return watchArchive();
  if (action === 'restore') return restoreArchive();
  throw new Error('Dùng: node scripts/archive-chain.js <export|watch|restore>');
}

main().catch((error) => {
  console.error(`Chain archive error: ${error.message}`);
  process.exitCode = 1;
});
