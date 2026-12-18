const pool = require('./db');
const { hashProperty } = require('./blockchain');
const upgradeChain = require('./blockchainUpgrade');

async function registerPropertyVersion(property, dependencies = {}) {
  const db = dependencies.pool || pool;
  const { hash, canonical, json } = hashProperty(property);
  let v2Status = dependencies.upgradeStatus;
  if (!v2Status) {
    try { v2Status = await (dependencies.getUpgradeStatus || dependencies.getStatus || upgradeChain.status)(); }
    catch { v2Status = { connected: false, versionReady: false, writerConfigured: false, writerAuthorized: false }; }
  }
  // Keep property writes independent from PostgreSQL history reads when the chain is unavailable.
  if (!v2Status.connected || !(v2Status.versionReady ?? v2Status.contractReady) || !v2Status.writerConfigured || !v2Status.writerAuthorized) {
    return { status: 'failed', dataHash: hash, message: !v2Status.connected ? 'Node blockchain chưa kết nối. Hồ sơ đã lưu trong PostgreSQL.' : !(v2Status.versionReady ?? v2Status.contractReady) ? 'Contract phiên bản V2 chưa được deploy hoặc chain/deployment không khớp. Hồ sơ đã lưu trong PostgreSQL.' : !v2Status.writerConfigured ? 'Backend chưa cấu hình khóa ghi phiên bản. Hồ sơ đã lưu trong PostgreSQL.' : 'Signer backend chưa có quyền writer trong contract phiên bản V2. Hồ sơ đã lưu trong PostgreSQL.' };
  }
  // Reuse an operation already sent for this exact snapshot. This is critical
  // when the chain receipt succeeded but PostgreSQL metadata sync failed.
  const pendingOperation = await db.query(`SELECT operation_id,status,tx_hash,data_salt,chain_commitment FROM blockchain_operations
    WHERE property_id=$1 AND operation_type='version' AND data_hash=$2 AND snapshot_json=$3::jsonb
      AND status IN ('awaiting_wallet','submitted','sync_required') ORDER BY created_at DESC LIMIT 1`,
  [property.id, hash, JSON.stringify(canonical)]);
  if (pendingOperation.rows[0]) {
    try {
      const synced = await syncPropertyVersionOperation(pendingOperation.rows[0].operation_id.trim(), { pool: db });
      if (synced.status === 'confirmed') return { status: 'confirmed', dataHash: hash, txHash: synced.txHash, version: synced.version, duplicate: true };
      if (synced.status === 'pending') return { status: 'sync_required', dataHash: hash, txHash: synced.txHash, operationId: pendingOperation.rows[0].operation_id.trim(), message: 'Giao dịch đã gửi và đang chờ xác nhận trên chain.' };
    } catch (error) {
      if (!pendingOperation.rows[0].tx_hash && error.code === 'CHAIN_TRANSACTION_NOT_FOUND') {
        // Reuse this operation id; the contract rejects a replay if an earlier
        // ambiguous submission was already mined.
      } else {
      return { status: 'sync_required', dataHash: hash, txHash: pendingOperation.rows[0].tx_hash.trim(), operationId: pendingOperation.rows[0].operation_id.trim(), message: error.message || 'Cần đồng bộ lại giao dịch đã gửi.' };
      }
    }
  }
  const alreadySaved = await db.query(`SELECT v.id,v.property_id,v.version,v.chain_version,v.data_hash,v.tx_hash,v.created_at,
      m.chain_id,m.contract_address,m.contract_version,m.deployment_id,m.block_number,m.log_index,m.operation_id,m.chain_commitment
    FROM property_versions v JOIN property_version_chain_metadata m ON m.version_id=v.id
    WHERE v.property_id=$1 AND v.data_hash=$2 AND v.data_json=$3::jsonb AND m.contract_version='v2' ORDER BY v.version DESC LIMIT 1`,
  [property.id,hash,JSON.stringify(canonical)]);
  if (alreadySaved.rows[0]) return { status: 'confirmed', dataHash: hash, txHash: alreadySaved.rows[0].tx_hash,
    version: alreadySaved.rows[0], duplicate: true };
  const propertyKey = dependencies.propertyKey ? await dependencies.propertyKey(db, property.id) : await upgradeChain.propertyKey(db, property.id);
  const existingOperation=pendingOperation.rows[0];
  const operationId = existingOperation?.operation_id?.trim() || (dependencies.opaqueId ? dependencies.opaqueId() : upgradeChain.opaqueId());
  const { salt, commitment } = existingOperation?.data_salt
    ? { salt: existingOperation.data_salt.trim(), commitment: existingOperation.chain_commitment.trim() }
    : dependencies.saltedCommitment ? dependencies.saltedCommitment(json) : upgradeChain.saltedCommitment(json);
  if (!existingOperation) {
    try {
      await db.query(`INSERT INTO blockchain_operations(operation_id,operation_type,property_id,chain_id,contract_address,deployment_id,status,snapshot_json,data_hash,data_salt,chain_commitment)
        VALUES($1,'version',$2,$3,$4,$5,'awaiting_wallet',$6::jsonb,$7,$8,$9)`,
      [operationId, property.id, v2Status.chainId, v2Status.versionAddress, v2Status.deploymentId, JSON.stringify(canonical), hash, salt, commitment]);
    } catch (error) { return { status: 'failed', dataHash: hash, operationId, message: `Hồ sơ đã lưu trong PostgreSQL, nhưng chưa thể tạo thao tác blockchain: ${error.message}` }; }
  }
  let txHash = null;
  let tx;
  try {
    const writeVersion = dependencies.writeVersion || upgradeChain.registerVersion;
    tx = await writeVersion({
      operationId, propertyKey, commitment,
      onSubmitted: async (hashValue) => {
        txHash = hashValue;
        await db.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1`, [operationId, hashValue]);
      },
    });
  } catch (error) {
    if (txHash) {
      await db.query(`UPDATE blockchain_operations SET status='sync_required',error_message=$2,updated_at=now() WHERE operation_id=$1`, [operationId, 'Receipt cần được kiểm tra lại theo transaction hash.']).catch(() => {});
      return { status: 'sync_required', dataHash: hash, txHash, operationId, message: 'Giao dịch đã được gửi; cần đồng bộ trạng thái theo transaction hash.' };
    }
    await db.query(`UPDATE blockchain_operations SET status='failed',error_message=$2,updated_at=now() WHERE operation_id=$1`, [operationId, error.message || 'Blockchain transaction failed']).catch(() => {});
    return { status: 'failed', dataHash: hash, operationId, message: 'Giao dịch blockchain thất bại. Hồ sơ đã lưu; hãy thử ghi lại.' };
  }

  try {
    const saved = await db.query(`INSERT INTO property_versions(property_id,version,chain_version,data_json,data_hash,tx_hash,created_at)
      SELECT $1,COALESCE(MAX(version),0)+1,$2,$3::jsonb,$4,$5,now()
      FROM property_versions WHERE property_id=$1
      RETURNING id,property_id,version,chain_version,data_hash,tx_hash,created_at`,
    [property.id, tx.chainVersion, JSON.stringify(canonical), hash, tx.txHash]);
    await db.query(`INSERT INTO property_version_chain_metadata(version_id,property_id,chain_id,contract_address,contract_version,deployment_id,block_number,log_index,operation_id,data_salt,chain_commitment)
      VALUES($1,$2,$3,$4,'v2',$5,$6,$7,$8,$9,$10)`,[saved.rows[0].id,property.id,tx.chainId,tx.contractAddress,tx.deploymentId,tx.blockNumber,tx.logIndex,operationId,salt,commitment]);
    await db.query(`UPDATE blockchain_operations SET status='confirmed',block_number=$2,log_index=$3,updated_at=now() WHERE operation_id=$1`, [operationId, tx.blockNumber, tx.logIndex]);
    return { status: 'confirmed', dataHash: hash, commitment, txHash: tx.txHash, version: saved.rows[0] };
  } catch {
    await db.query(`UPDATE blockchain_operations SET status='sync_required',tx_hash=COALESCE(tx_hash,$2),block_number=$3,log_index=$4,
      error_message='Chain đã xác nhận; metadata PostgreSQL cần đồng bộ.',updated_at=now() WHERE operation_id=$1`, [operationId, tx.txHash, tx.blockNumber, tx.logIndex]).catch(() => {});
    return { status: 'sync_required', dataHash: hash, commitment, txHash: tx.txHash, operationId, message: 'Chain đã ghi phiên bản; metadata PostgreSQL cần đồng bộ.' };
  }
}

async function registerPropertyVersions(properties, dependencies = {}) {
  let upgradeStatus;
  try { upgradeStatus = dependencies.upgradeStatus || await (dependencies.getUpgradeStatus || dependencies.getStatus || upgradeChain.status)(); }
  catch { upgradeStatus = null; }

  const results = [];
  for (const property of properties) {
    const result = await registerPropertyVersion(property, { ...dependencies, upgradeStatus });
    results.push({ code: property.code, ...result });
  }
  return results;
}

async function syncPropertyVersionOperation(operationId, dependencies = {}) {
  const db=dependencies.pool||pool;
  const found=await db.query(`SELECT o.*,k.property_key FROM blockchain_operations o
    JOIN property_chain_keys k ON k.property_id=o.property_id WHERE o.operation_id=$1 AND o.operation_type='version'`,[operationId]);
  const operation=found.rows[0];
  if(!operation)throw Object.assign(new Error('Không tìm thấy thao tác ghi phiên bản.'),{status:404,code:'OPERATION_NOT_FOUND'});
  const existing=await db.query(`SELECT v.* FROM property_versions v JOIN property_version_chain_metadata m ON m.version_id=v.id WHERE m.operation_id=$1`,[operationId]);
  if(existing.rows[0])return {status:'confirmed',version:existing.rows[0],alreadySynced:true};
  const chain=upgradeChain.client();
  let txHash=operation.tx_hash?.trim()||null;
  if(!txHash){
    const logs=await chain.versionReader.queryFilter(chain.versionReader.filters.VersionCommitted(operationId,operation.property_key.trim()),0,'latest');
    txHash=logs.find((log)=>log.args.operationId.toLowerCase()===operationId.toLowerCase())?.transactionHash||null;
    if(!txHash)throw Object.assign(new Error('Chưa tìm thấy giao dịch phiên bản trên chain.'),{status:404,code:'CHAIN_TRANSACTION_NOT_FOUND'});
    await db.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1`,[operationId,txHash]);
  }
  let receipt;
  try {
    receipt=await upgradeChain.verifyVersionReceipt({txHash,operationId,propertyKey:operation.property_key.trim(),commitment:operation.chain_commitment.trim()});
  } catch (error) {
    // A retry transaction can revert because the original, ambiguously
    // submitted operation already landed. Resolve by operation id, never by
    // resubmitting a fresh id or treating the failed replacement as canonical.
    const logs=await chain.versionReader.queryFilter(chain.versionReader.filters.VersionCommitted(operationId,operation.property_key.trim()),0,'latest');
    const committed=logs.find((log)=>log.args.operationId.toLowerCase()===operationId.toLowerCase()&&log.args.commitment.toLowerCase()===operation.chain_commitment.trim().toLowerCase());
    if(!committed)throw error;
    txHash=committed.transactionHash;
    await db.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1`,[operationId,txHash]);
    receipt=await upgradeChain.verifyVersionReceipt({txHash,operationId,propertyKey:operation.property_key.trim(),commitment:operation.chain_commitment.trim()});
  }
  if(receipt.pending)return {status:'pending',txHash};
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1,$2)',[74128,Number(operation.property_id)]);
    const duplicate=await client.query(`SELECT v.* FROM property_versions v JOIN property_version_chain_metadata m ON m.version_id=v.id WHERE m.operation_id=$1`,[operationId]);
    if(duplicate.rows[0]){await client.query('COMMIT');return{status:'confirmed',version:duplicate.rows[0],alreadySynced:true};}
    const base=await client.query(`SELECT id,version,chain_version,data_hash,tx_hash,created_at FROM property_versions
      WHERE property_id=$1 AND data_hash=$2 AND data_json=$3::jsonb ORDER BY version DESC LIMIT 1`,[operation.property_id,operation.data_hash.trim(),JSON.stringify(operation.snapshot_json)]);
    const saved=base.rows[0]?{rows:base.rows}:await client.query(`INSERT INTO property_versions(property_id,version,chain_version,data_json,data_hash,tx_hash,created_at)
      SELECT $1,COALESCE(MAX(version),0)+1,$2,$3::jsonb,$4,$5,to_timestamp($6)
      FROM property_versions WHERE property_id=$1 RETURNING id,version,chain_version,data_hash,tx_hash,created_at`,[operation.property_id,receipt.chainVersion,JSON.stringify(operation.snapshot_json),operation.data_hash.trim(),txHash,receipt.timestamp]);
    await client.query(`INSERT INTO property_version_chain_metadata(version_id,property_id,chain_id,contract_address,contract_version,deployment_id,block_number,log_index,operation_id,data_salt,chain_commitment)
      VALUES($1,$2,$3,$4,'v2',$5,$6,$7,$8,$9,$10) ON CONFLICT(version_id) DO UPDATE SET chain_id=EXCLUDED.chain_id,
      contract_address=EXCLUDED.contract_address,contract_version=EXCLUDED.contract_version,deployment_id=EXCLUDED.deployment_id,
      block_number=EXCLUDED.block_number,log_index=EXCLUDED.log_index,operation_id=EXCLUDED.operation_id,data_salt=EXCLUDED.data_salt,chain_commitment=EXCLUDED.chain_commitment`,
      [saved.rows[0].id,operation.property_id,receipt.chainId,receipt.contractAddress,receipt.deploymentId,receipt.blockNumber,receipt.logIndex,operationId,operation.data_salt.trim(),operation.chain_commitment.trim()]);
    await client.query(`UPDATE blockchain_operations SET status='confirmed',tx_hash=$2,block_number=$3,log_index=$4,updated_at=now() WHERE operation_id=$1`,[operationId,txHash,receipt.blockNumber,receipt.logIndex]);
    await client.query('COMMIT');
    return {status:'confirmed',version:saved.rows[0],txHash};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
}

module.exports = { registerPropertyVersion, registerPropertyVersions, syncPropertyVersionOperation };
