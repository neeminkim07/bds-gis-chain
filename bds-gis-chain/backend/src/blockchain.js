const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
let ethers;
try { ({ ethers } = require('ethers')); }
catch { ({ ethers } = require('../../contracts/node_modules/ethers')); }

const ABI = [
  'function registerVersion(string code, bytes32 dataHash) returns (uint256)',
  'function getLatest(string code) view returns (bytes32 dataHash, uint256 version, uint64 timestamp, address registeredBy)',
  'function getHistoryCount(string code) view returns (uint256)',
  'function getVersion(string code, uint256 version) view returns (bytes32 dataHash, uint64 timestamp, address registeredBy)',
  'function writers(address account) view returns (bool)',
  'event VersionRegistered(string indexed code, bytes32 indexed dataHash, uint256 version, uint64 timestamp, address registeredBy)',
];

function getAddress() {
  if (process.env.CONTRACT_ADDRESS?.trim()) return process.env.CONTRACT_ADDRESS.trim();
  try {
    const file = path.resolve(__dirname, '..', '..', 'contracts', 'deployed-address.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).address || null;
  } catch { return null; }
}

function getClient() {
  const rpcUrl = process.env.BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545';
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const address = getAddress();
  const reader = address ? new ethers.Contract(address, ABI, provider) : null;
  const privateKey = process.env.BLOCKCHAIN_PRIVATE_KEY?.trim();
  const writer = reader && privateKey ? reader.connect(new ethers.Wallet(privateKey, provider)) : null;
  return { provider, address, reader, writer, rpcUrl, writerConfigured: Boolean(privateKey) };
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  return value;
}

function canonicalProperty(row, { includeListingStatus = true } = {}) {
  return stable({
    code: String(row.code || '').trim(), address: String(row.address || '').trim(),
    owner_name: row.owner_name ? String(row.owner_name).trim() : null,
    area: Number(row.area) || 0, type: row.type || '', price: row.price == null ? null : Number(row.price),
    boundary: row.boundary || null, location: row.location || null,
    description: row.description || null, document_status: row.document_status || 'Chưa cung cấp',
    ...(includeListingStatus ? { listing_status: row.listing_status || 'closed' } : {}),
  });
}

function hashProperty(row, options) {
  const canonical = canonicalProperty(row, options);
  const json = JSON.stringify(canonical);
  return { canonical, json, hash: crypto.createHash('sha256').update(json, 'utf8').digest('hex') };
}

async function status() {
  const { provider, address, reader, rpcUrl, writerConfigured } = getClient();
  try {
    const network = await provider.getNetwork();
    const code = address ? await provider.getCode(address) : '0x';
    const contractReady = Boolean(address && code !== '0x');
    let writerAuthorized = false;
    if (contractReady && writerConfigured) {
      const wallet = new ethers.Wallet(process.env.BLOCKCHAIN_PRIVATE_KEY.trim(), provider);
      writerAuthorized = await reader.writers(wallet.address);
    }
    return { connected: true, rpcUrl, chainId: Number(network.chainId), blockNumber: await provider.getBlockNumber(), contractAddress: address, contractReady, writerConfigured, writerAuthorized };
  } catch {
    return { connected: false, rpcUrl, chainId: null, blockNumber: null, contractAddress: address, contractReady: false, writerConfigured, writerAuthorized: false, message: 'Không kết nối được blockchain node.' };
  }
}

async function readHistory(code) {
  const { reader, provider } = getClient();
  if (!reader) return [];
  const count = Number(await reader.getHistoryCount(code));
  if (count > 500) throw new Error('Lịch sử vượt quá giới hạn truy vấn 500 phiên bản.');
  const items = [];
  let logs = [];
  try { logs = await reader.queryFilter(reader.filters.VersionRegistered(code), 0, 'latest'); } catch { /* Older providers may not support historic filters. */ }
  for (let version = 1; version <= count; version += 1) {
    const [dataHash, timestamp, registeredBy] = await reader.getVersion(code, version);
    const log = logs.find((item) => Number(item.args.version) === version);
    items.push({ version, dataHash: dataHash.slice(2).toLowerCase(), timestamp: Number(timestamp), registeredBy,
      source: 'legacy-v1', contractAddress: await reader.getAddress(), chainId: (await provider.getNetwork()).chainId.toString(),
      blockNumber: log?.blockNumber ?? null, logIndex: log?.index ?? log?.logIndex ?? null, txHash: log?.transactionHash ?? null });
  }
  return items;
}

async function writeVersion(code, hash) {
  const { writer } = getClient();
  if (!writer) throw new Error('Chưa cấu hình contract hoặc BLOCKCHAIN_PRIVATE_KEY.');
  const tx = await writer.registerVersion(code, `0x${hash}`);
  const receipt = await tx.wait();
  const event = receipt.logs.map((log) => {
    try { return writer.interface.parseLog(log); } catch { return null; }
  }).find((item) => item?.name === 'VersionRegistered');
  return { txHash: receipt.hash, blockNumber: receipt.blockNumber, chainVersion: event ? Number(event.args.version) : null };
}

module.exports = { canonicalProperty, hashProperty, status, readHistory, writeVersion };
