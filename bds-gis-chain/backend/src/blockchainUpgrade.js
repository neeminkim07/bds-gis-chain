const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
let ethers;
try { ({ ethers } = require('ethers')); }
catch { ({ ethers } = require('../../contracts/node_modules/ethers')); }

const VERSION_ABI = [
  'function deploymentId() view returns (bytes32)',
  'function writers(address) view returns (bool)',
  'function getHistoryCount(bytes32) view returns (uint256)',
  'function getVersion(bytes32,uint256) view returns (bytes32,uint64,address)',
  'function registerVersion(bytes32,bytes32,bytes32) returns (uint256)',
  'event VersionCommitted(bytes32 indexed operationId,bytes32 indexed propertyKey,bytes32 commitment,uint256 version,uint64 timestamp,address registeredBy)',
];
const TRANSFER_ABI = [
  'function deploymentId() view returns (bytes32)',
  'function owner() view returns (address)',
  'function registrars(address) view returns (bool)',
  'function managerOf(bytes32) view returns (address)',
  'function transfers(bytes32) view returns (bytes32 propertyKey,address seller,address buyer,uint64 expiresAt,uint8 status)',
  'function initializeProperty(bytes32,address)',
  'function propose(bytes32,bytes32,bytes32,address)',
  'function accept(bytes32,bytes32)',
  'function reject(bytes32,bytes32)',
  'function cancel(bytes32,bytes32)',
  'function expire(bytes32,bytes32)',
  'event PropertyManagerInitialized(bytes32 indexed propertyKey,address manager)',
  'event TransferProposed(bytes32 indexed operationId,bytes32 indexed transferKey,bytes32 indexed propertyKey,address seller,address buyer,uint64 expiresAt)',
  'event TransferResolved(bytes32 indexed operationId,bytes32 indexed transferKey,bytes32 indexed propertyKey,uint8 status,address actor)',
];

function configuredDeployments() {
  const file = path.resolve(__dirname, '../../contracts/deployment-upgrade.local.json');
  let deployment = null;
  let savedDeployments = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    savedDeployments = Array.isArray(parsed) ? parsed : [parsed];
    deployment = savedDeployments.at(-1) || null;
  } catch { /* environment overrides can be configured without a local registry file */ }
  const overrides = process.env.VERSION_V2_CONTRACT_ADDRESS || process.env.TRANSFER_CONTRACT_ADDRESS;
  const deploymentList = overrides ? [] : savedDeployments;
  const latest = {
    deploymentId: process.env.BLOCKCHAIN_DEPLOYMENT_ID || deployment?.deploymentId || null,
    genesisHash: deployment?.genesisHash || null,
    chainId: process.env.BLOCKCHAIN_CHAIN_ID || deployment?.chainId || null,
    versionAddress: process.env.VERSION_V2_CONTRACT_ADDRESS || deployment?.versionRegistry || null,
    transferAddress: process.env.TRANSFER_CONTRACT_ADDRESS || deployment?.transferRegistry || null,
  };
  const historyDeployments = deploymentList.map((item) => ({
    deploymentId: item.deploymentId || null,
    chainId: item.chainId == null ? null : String(item.chainId),
    genesisHash: item.genesisHash || null,
    versionAddress: item.versionRegistry || null,
    transferAddress: item.transferRegistry || null,
  }));
  if (!historyDeployments.length && (latest.versionAddress || latest.transferAddress)) historyDeployments.push(latest);
  return { ...latest, historyDeployments };
}

function client() {
  const rpcUrl = process.env.BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545';
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const deployment = configuredDeployments();
  const privateKey = process.env.BLOCKCHAIN_PRIVATE_KEY?.trim();
  const signer = privateKey ? new ethers.Wallet(privateKey, provider) : null;
  const versionReader = deployment.versionAddress ? new ethers.Contract(deployment.versionAddress, VERSION_ABI, provider) : null;
  const transferReader = deployment.transferAddress ? new ethers.Contract(deployment.transferAddress, TRANSFER_ABI, provider) : null;
  return {
    provider, signer, deployment,
    versionReader, transferReader,
    versionWriter: versionReader && signer ? versionReader.connect(signer) : null,
    transferRegistrar: transferReader && signer ? transferReader.connect(signer) : null,
  };
}

function opaqueId() { return ethers.hexlify(crypto.randomBytes(32)); }

function saltedCommitment(canonicalJson, salt = opaqueId()) {
  const commitment = ethers.keccak256(ethers.concat([salt, ethers.toUtf8Bytes(canonicalJson)]));
  return { salt, commitment };
}

async function status() {
  const state = client();
  try {
    const network = await state.provider.getNetwork();
    const genesis = await state.provider.getBlock(0);
    const [versionCode, transferCode] = await Promise.all([
      state.deployment.versionAddress ? state.provider.getCode(state.deployment.versionAddress) : '0x',
      state.deployment.transferAddress ? state.provider.getCode(state.deployment.transferAddress) : '0x',
    ]);
    const [versionDeploymentId, transferDeploymentId] = await Promise.all([
      state.versionReader && versionCode !== '0x' ? state.versionReader.deploymentId().catch(() => null) : null,
      state.transferReader && transferCode !== '0x' ? state.transferReader.deploymentId().catch(() => null) : null,
    ]);
    const chainMatches = !state.deployment.chainId || BigInt(state.deployment.chainId) === network.chainId;
    const genesisMatches = !state.deployment.genesisHash || state.deployment.genesisHash.toLowerCase() === genesis?.hash?.toLowerCase();
    const versionDeploymentMatches = !state.deployment.deploymentId || versionDeploymentId?.toLowerCase() === state.deployment.deploymentId.toLowerCase();
    const transferDeploymentMatches = !state.deployment.deploymentId || transferDeploymentId?.toLowerCase() === state.deployment.deploymentId.toLowerCase();
    let writerAuthorized = false;
    if (state.versionReader && state.signer && versionCode !== '0x') {
      writerAuthorized = await state.versionReader.writers(state.signer.address).catch(() => false);
    }
    let registrarAuthorized = false;
    if (state.transferReader && state.signer && transferCode !== '0x') {
      registrarAuthorized = await state.transferReader.registrars(state.signer.address).catch(() => false);
    }
    return {
      connected: true, chainId: network.chainId.toString(), genesisHash: genesis?.hash || null,
      blockNumber: await state.provider.getBlockNumber(), deploymentId: state.deployment.deploymentId,
      versionAddress: state.deployment.versionAddress, transferAddress: state.deployment.transferAddress,
      versionReady: Boolean(state.versionReader && versionCode !== '0x' && chainMatches && genesisMatches && versionDeploymentMatches),
      transferReady: Boolean(state.transferReader && transferCode !== '0x' && chainMatches && genesisMatches && transferDeploymentMatches),
      chainMatches, genesisMatches, versionDeploymentMatches, transferDeploymentMatches, writerConfigured: Boolean(state.signer), writerAuthorized, registrarAuthorized,
    };
  } catch {
    return { connected: false, chainId: null, genesisHash: null, versionAddress: state.deployment.versionAddress, transferAddress: state.deployment.transferAddress, versionReady: false, transferReady: false, chainMatches: false, genesisMatches: false, writerConfigured: Boolean(state.signer), writerAuthorized: false, registrarAuthorized:false };
  }
}

async function propertyKey(pool, propertyId) {
  const existing = await pool.query('SELECT property_key FROM property_chain_keys WHERE property_id=$1', [propertyId]);
  if (existing.rows[0]) return existing.rows[0].property_key.trim();
  const candidate = opaqueId();
  const inserted = await pool.query(`INSERT INTO property_chain_keys(property_id,property_key) VALUES($1,$2)
    ON CONFLICT(property_id) DO UPDATE SET property_id=EXCLUDED.property_id RETURNING property_key`, [propertyId, candidate]);
  return inserted.rows[0].property_key.trim();
}

async function readVersionHistory(propertyKey) {
  const items = [];
  const config = configuredDeployments();
  for (const deployment of config.historyDeployments) {
    if (!deployment.versionAddress) continue;
    const provider = new ethers.JsonRpcProvider(process.env.BLOCKCHAIN_RPC_URL || 'http://127.0.0.1:8545');
    const [network, genesis, code] = await Promise.all([provider.getNetwork(), provider.getBlock(0), provider.getCode(deployment.versionAddress)]);
    if (code === '0x' || (deployment.chainId && BigInt(deployment.chainId) !== network.chainId) ||
      (deployment.genesisHash && deployment.genesisHash.toLowerCase() !== genesis?.hash?.toLowerCase())) continue;
    const reader = new ethers.Contract(deployment.versionAddress, VERSION_ABI, provider);
    const id = await reader.deploymentId().catch(() => null);
    if (!id || (deployment.deploymentId && id.toLowerCase() !== deployment.deploymentId.toLowerCase())) continue;
    const count = Number(await reader.getHistoryCount(propertyKey));
    if (count > 1000) throw new Error('Lịch sử contract mới vượt quá giới hạn truy vấn 1000 phiên bản.');
    let logs = [];
    try { logs = await reader.queryFilter(reader.filters.VersionCommitted(null, propertyKey), 0, 'latest'); } catch { /* Historic log filters may be unavailable on some RPCs. */ }
    for (let version = 1; version <= count; version += 1) {
      const [commitment, timestamp, registeredBy] = await reader.getVersion(propertyKey, version);
      const log = logs.find((item) => Number(item.args.version) === version);
      items.push({ version, commitment, timestamp: Number(timestamp), registeredBy, source: 'v2',
        contractAddress: await reader.getAddress(), chainId: network.chainId.toString(), deploymentId: id,
        blockNumber: log?.blockNumber ?? null, logIndex: log?.index ?? log?.logIndex ?? null,
        txHash: log?.transactionHash ?? null, operationId: log?.args.operationId ?? null });
    }
  }
  return items;
}

async function registerVersion({ operationId, propertyKey, commitment, onSubmitted }) {
  const { versionWriter, provider, deployment } = client();
  if (!versionWriter) throw new Error('Contract phiên bản mới hoặc BLOCKCHAIN_PRIVATE_KEY chưa được cấu hình.');
  const tx = await versionWriter.registerVersion(operationId, propertyKey, commitment);
  // Persist the hash before waiting on the receipt. A failed DB write must be
  // surfaced so callers can retain the hash locally and retry synchronization.
  if (onSubmitted) await onSubmitted(tx.hash);
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new Error('Giao dịch phiên bản không thành công trên chain.');
  const logMatch = receipt.logs.map((log) => { try { return { log, parsed: versionWriter.interface.parseLog(log) }; } catch { return null; } }).find((item) => item?.parsed?.name === 'VersionCommitted');
  const parsed=logMatch?.parsed;
  if (!parsed || parsed.args.operationId.toLowerCase() !== operationId.toLowerCase()) throw new Error('Receipt không có event phiên bản mong đợi.');
  return {
    txHash: receipt.hash, blockNumber: receipt.blockNumber, logIndex: logMatch.log.index,
    chainVersion: Number(parsed.args.version), chainId: (await provider.getNetwork()).chainId.toString(),
    contractAddress: deployment.versionAddress, deploymentId: deployment.deploymentId,
  };
}

async function verifyVersionReceipt({ txHash, operationId, propertyKey, commitment }) {
  const { provider, versionReader, deployment, signer } = client();
  if(!versionReader)throw new Error('Contract phiên bản V2 chưa sẵn sàng.');
  const receipt=await provider.getTransactionReceipt(txHash);
  if(!receipt)return {pending:true,confirmed:false};
  if(receipt.status!==1||receipt.to?.toLowerCase()!==deployment.versionAddress.toLowerCase())throw new Error('Receipt không thuộc contract phiên bản hoặc giao dịch thất bại.');
  const logMatch=receipt.logs.map((log)=>{try{return{log,parsed:versionReader.interface.parseLog(log)}}catch{return null}})
    .find((item)=>item?.parsed?.name==='VersionCommitted'&&item.parsed.args.operationId.toLowerCase()===operationId.toLowerCase());
  const event=logMatch?.parsed;
  if(!event||event.args.propertyKey.toLowerCase()!==propertyKey.toLowerCase()||event.args.commitment.toLowerCase()!==commitment.toLowerCase())throw new Error('Event không khớp commitment của phiên bản.');
  if(signer&&event.args.registeredBy.toLowerCase()!==signer.address.toLowerCase())throw new Error('Signer ghi phiên bản không khớp backend writer hiện tại.');
  const block=await provider.getBlock(receipt.blockNumber);
  return {confirmed:true,txHash:receipt.hash,chainId:(await provider.getNetwork()).chainId.toString(),contractAddress:deployment.versionAddress,
    deploymentId:deployment.deploymentId,blockNumber:receipt.blockNumber,blockHash:block?.hash||null,logIndex:logMatch.log.index,
    chainVersion:Number(event.args.version),timestamp:Number(block?.timestamp||0)};
}

async function initializeManager(propertyKey, walletAddress, onSubmitted) {
  const { transferReader, transferRegistrar, provider, deployment } = client();
  if (!transferReader || !transferRegistrar) throw new Error('Contract chuyển nhượng hoặc backend registrar chưa sẵn sàng.');
  const manager = await transferReader.managerOf(propertyKey);
  if (manager !== ethers.ZeroAddress) {
    if (manager.toLowerCase() !== walletAddress.toLowerCase()) throw new Error('Ví quản lý hiện tại trên contract không khớp tài khoản người bán.');
    return { initialized: false };
  }
  const tx = await transferRegistrar.initializeProperty(propertyKey, walletAddress);
  if (onSubmitted) await onSubmitted(tx.hash);
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new Error('Không khởi tạo được người quản lý hồ sơ trên contract.');
  const event = receipt.logs.map((log) => { try { return transferRegistrar.interface.parseLog(log); } catch { return null; } }).find((item) => item?.name === 'PropertyManagerInitialized');
  if (!event || event.args.manager.toLowerCase() !== walletAddress.toLowerCase()) throw new Error('Event khởi tạo quản lý contract không hợp lệ.');
  return { initialized: true, txHash: receipt.hash, blockNumber: receipt.blockNumber, chainId: (await provider.getNetwork()).chainId.toString(), contractAddress: deployment.transferAddress, deploymentId: deployment.deploymentId };
}

async function readTransferState(transferKey) {
  const { transferReader, provider } = client();
  if (!transferReader) throw new Error('Contract chuyển nhượng chưa sẵn sàng.');
  const item = await transferReader.transfers(transferKey);
  const block = await provider.getBlock('latest');
  return { propertyKey: item.propertyKey, seller: item.seller, buyer: item.buyer,
    expiresAt: Number(item.expiresAt), status: Number(item.status), blockTimestamp: Number(block?.timestamp || 0) };
}

async function readTransferHistory(propertyKey) {
  const config=configuredDeployments();
  const items=[];
  const statusLabels={2:'ACCEPTED',3:'REJECTED',4:'CANCELLED',5:'EXPIRED'};
  for(const deployment of config.historyDeployments){
    if(!deployment.transferAddress)continue;
    const provider=new ethers.JsonRpcProvider(process.env.BLOCKCHAIN_RPC_URL||'http://127.0.0.1:8545');
    const [network,genesis,code]=await Promise.all([provider.getNetwork(),provider.getBlock(0),provider.getCode(deployment.transferAddress)]);
    if(code==='0x'||(deployment.chainId&&BigInt(deployment.chainId)!==network.chainId)||(deployment.genesisHash&&deployment.genesisHash.toLowerCase()!==genesis?.hash?.toLowerCase()))continue;
    const reader=new ethers.Contract(deployment.transferAddress,TRANSFER_ABI,provider);
    const id=await reader.deploymentId().catch(()=>null);
    if(!id||(deployment.deploymentId&&id.toLowerCase()!==deployment.deploymentId.toLowerCase()))continue;
    const [proposals,resolutions]=await Promise.all([
      reader.queryFilter(reader.filters.TransferProposed(null,null,propertyKey),0,'latest'),
      reader.queryFilter(reader.filters.TransferResolved(null,null,propertyKey),0,'latest'),
    ]);
    for(const log of proposals){
      const block=await log.getBlock();
      items.push({operationId:log.args.operationId,transferKey:log.args.transferKey,propertyKey:log.args.propertyKey,
        status:'PROPOSED',seller:log.args.seller,buyer:log.args.buyer,expiresAt:Number(log.args.expiresAt),actor:log.args.seller,
        timestamp:Number(block.timestamp),blockNumber:log.blockNumber,logIndex:log.index,txHash:log.transactionHash,source:'transfer-v2',
        chainId:network.chainId.toString(),contractAddress:await reader.getAddress(),deploymentId:id});
    }
    for(const log of resolutions){
      const block=await log.getBlock();
      items.push({operationId:log.args.operationId,transferKey:log.args.transferKey,propertyKey:log.args.propertyKey,
        status:statusLabels[Number(log.args.status)]||'UNKNOWN',actor:log.args.actor,timestamp:Number(block.timestamp),
        blockNumber:log.blockNumber,logIndex:log.index,txHash:log.transactionHash,source:'transfer-v2',
        chainId:network.chainId.toString(),contractAddress:await reader.getAddress(),deploymentId:id});
    }
  }
  const groups=new Map();
  for(const item of items){
    const key=`${item.chainId}:${item.deploymentId}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  return [...groups.values()].flatMap((group)=>group.sort((a,b)=>a.blockNumber-b.blockNumber||a.logIndex-b.logIndex));
}

async function verifyTransferReceipt({ txHash, action, operationId, transferKey, propertyKey, actorAddress, buyerAddress }) {
  const { provider, transferReader, deployment } = client();
  if (!transferReader) throw new Error('Contract chuyển nhượng chưa sẵn sàng.');
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt) return { confirmed: false, pending: true };
  if (receipt.status !== 1 || receipt.to?.toLowerCase() !== deployment.transferAddress.toLowerCase()) throw new Error('Receipt không thuộc contract chuyển nhượng hoặc giao dịch thất bại.');
  const expectedEvent = action === 'propose' ? 'TransferProposed' : 'TransferResolved';
  const logMatch = receipt.logs.map((log) => { try { return { log, parsed: transferReader.interface.parseLog(log) }; } catch { return null; } }).find((item) => item?.parsed?.name === expectedEvent && item.parsed.args.operationId.toLowerCase() === operationId.toLowerCase());
  const parsed=logMatch?.parsed;
  if (!parsed) throw new Error('Không tìm thấy event mong đợi cho thao tác này.');
  if (parsed.args.transferKey.toLowerCase() !== transferKey.toLowerCase() || parsed.args.propertyKey.toLowerCase() !== propertyKey.toLowerCase()) throw new Error('Event không khớp mã thao tác/hồ sơ.');
  const actor = parsed.args[action === 'propose' ? 'seller' : 'actor'];
  if (actorAddress && actor.toLowerCase() !== actorAddress.toLowerCase()) throw new Error('Người ký trong event không khớp ví đã liên kết.');
  if (receipt.from && actor.toLowerCase() !== receipt.from.toLowerCase()) throw new Error('Địa chỉ ký transaction không khớp event trong receipt.');
  if (action === 'propose' && buyerAddress && parsed.args.buyer.toLowerCase() !== buyerAddress.toLowerCase()) throw new Error('Ví người mua trong event không khớp tài khoản đã chọn.');
  if (action !== 'propose') {
    const expectedStatus = { accept: 2, reject: 3, cancel: 4, expire: 5 }[action];
    if (Number(parsed.args.status) !== expectedStatus) throw new Error('Trạng thái event không khớp thao tác đã yêu cầu.');
  }
  const block = await provider.getBlock(receipt.blockNumber);
  return { confirmed: true, txHash: receipt.hash, blockNumber: receipt.blockNumber, blockHash: block?.hash || null, logIndex: logMatch.log.index,
    chainId: (await provider.getNetwork()).chainId.toString(), contractAddress: deployment.transferAddress, deploymentId: deployment.deploymentId,
    timestamp: Number(block?.timestamp || 0), event: parsed.name, expiresAt: action === 'propose' ? Number(parsed.args.expiresAt) : null };
}

module.exports = { VERSION_ABI, TRANSFER_ABI, opaqueId, saltedCommitment, status, propertyKey, readVersionHistory, readTransferHistory, registerVersion, verifyVersionReceipt, initializeManager, readTransferState, verifyTransferReceipt, client };
