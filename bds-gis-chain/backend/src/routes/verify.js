const express = require('express');
const pool = require('../db');
const { requireRole } = require('../auth');
const { hashProperty, status, readHistory } = require('../blockchain');
const blockchainUpgrade = require('../blockchainUpgrade');
const { registerPropertyVersion, syncPropertyVersionOperation } = require('../propertyVersions');
const { recordAudit } = require('../audit');

const router = express.Router();
const FIELDS = `id,code,owner_name,address,area,type,price,created_at,updated_at,document_status,listing_status,description,
  ST_AsGeoJSON(location)::json AS location, ST_AsGeoJSON(boundary)::json AS boundary`;

function asyncRoute(handler) { return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next); }

async function persistUpgradeDeployment(state){
  if(!state.connected||!state.deploymentId)return;
  const entries=[['property-version-v2',state.versionAddress,state.versionReady],['property-transfer-v2',state.transferAddress,state.transferReady]];
  for(const [type,address,ready] of entries){
    if(!ready||!address)continue;
    await pool.query(`INSERT INTO blockchain_deployments(chain_id,genesis_hash,contract_address,contract_type,deployment_id,deployed_at)
      VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(chain_id,contract_address,deployment_id)
      DO UPDATE SET genesis_hash=EXCLUDED.genesis_hash,contract_type=EXCLUDED.contract_type`,
    [state.chainId,state.genesisHash,address,type,state.deploymentId]);
  }
}

router.get('/status', asyncRoute(async (_req, res) => {
  const [legacy, upgrade] = await Promise.all([status(), blockchainUpgrade.status()]);
  await persistUpgradeDeployment(upgrade);
  res.json({ ok: true, data: { ...legacy, upgrade } });
}));

router.get('/config', asyncRoute(async (_req, res) => {
  const state = await blockchainUpgrade.status();
  await persistUpgradeDeployment(state);
  res.json({ ok: true, data: {
    chainId: state.chainId, genesisHash: state.genesisHash, deploymentId: state.deploymentId,
    versionAddress: state.versionAddress, transferAddress: state.transferAddress,
    versionAbi: blockchainUpgrade.VERSION_ABI, transferAbi: blockchainUpgrade.TRANSFER_ABI,
    versionReady: state.versionReady, transferReady: state.transferReady,
  } });
}));

router.get('/properties', asyncRoute(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const { rows } = await pool.query(`SELECT p.id,p.code,p.address,p.type,p.updated_at,v.version AS db_version,v.data_hash,v.tx_hash
    FROM properties p LEFT JOIN LATERAL (SELECT version,data_hash,tx_hash FROM property_versions WHERE property_id=p.id ORDER BY version DESC LIMIT 1) v ON true
    WHERE p.deleted_at IS NULL AND ($1::text IS NULL OR p.code ILIKE $1 ESCAPE '\\' OR p.address ILIKE $1 ESCAPE '\\') ORDER BY p.updated_at DESC LIMIT 100`, [pattern]);
  res.json({ ok: true, data: rows });
}));

router.get('/ledger', requireRole('Admin'), asyncRoute(async (req, res) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 25);
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'page phải >= 1 và limit phải từ 1 đến 100.' } });
  }
  const search = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const params = [search, limit, (page - 1) * limit];
  const { rows } = await pool.query(`SELECT v.id,v.property_id,p.code,p.address,v.version,v.chain_version,
      v.data_hash,v.tx_hash,v.created_at,
      audit.metadata->>'blockNumber' AS block_number,
      audit.actor,
      COUNT(*) OVER()::int AS total_count
    FROM property_versions v
    JOIN properties p ON p.id=v.property_id
    LEFT JOIN LATERAL (
      SELECT l.metadata,u.username AS actor
      FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id
      WHERE l.entity_type='property' AND l.entity_id=p.id::text
        AND l.action IN ('register_hash','sync_chain_history')
        AND (l.metadata->>'txHash'=v.tx_hash OR l.metadata->>'dataHash'=TRIM(v.data_hash))
      ORDER BY l.created_at DESC,l.id DESC LIMIT 1
    ) audit ON true
    WHERE $1::text IS NULL OR p.code ILIKE $1 ESCAPE '\\' OR p.address ILIKE $1 ESCAPE '\\'
      OR v.data_hash ILIKE $1 ESCAPE '\\' OR COALESCE(v.tx_hash,'') ILIKE $1 ESCAPE '\\'
    ORDER BY v.created_at DESC,v.id DESC LIMIT $2 OFFSET $3`, params);
  const total = rows[0]?.total_count || 0;
  res.json({ ok: true, data: rows.map(({ total_count, ...row }) => row), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.post('/operations/:operationId/sync', asyncRoute(async (req,res)=>{
  const operationId=String(req.params.operationId||'');
  if(!/^0x[0-9a-f]{64}$/i.test(operationId))return res.status(400).json({ok:false,error:{code:'INVALID_OPERATION',message:'Mã thao tác không hợp lệ.'}});
  const found=await pool.query(`SELECT o.property_id,p.current_owner_id FROM blockchain_operations o
    JOIN properties p ON p.id=o.property_id WHERE o.operation_id=$1 AND o.operation_type='version'`,[operationId]);
  if(!found.rows[0])return res.status(404).json({ok:false,error:{code:'OPERATION_NOT_FOUND',message:'Không tìm thấy thao tác ghi phiên bản.'}});
  if(req.user.role!=='Admin'&&Number(found.rows[0].current_owner_id)!==Number(req.user.sub)){
    const related=await pool.query('SELECT 1 FROM property_transfers WHERE property_id=$1 AND (seller_user_id=$2 OR buyer_user_id=$2) LIMIT 1',[found.rows[0].property_id,req.user.sub]);
    if(!related.rowCount)return res.status(403).json({ok:false,error:{code:'FORBIDDEN',message:'Bạn không có quyền đồng bộ lịch sử hồ sơ này.'}});
  }
  const result=await syncPropertyVersionOperation(operationId);
  res.json({ok:true,data:result});
}));

router.get('/:code', asyncRoute(async (req, res) => {
  const code = String(req.params.code || '').trim();
  const { rows } = await pool.query(`SELECT ${FIELDS},current_owner_id FROM properties WHERE code=$1 AND deleted_at IS NULL`, [code]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  const property = rows[0];
  if (req.user.role !== 'Admin' && Number(property.current_owner_id) !== Number(req.user.sub)) {
    const related = await pool.query(`SELECT 1 FROM property_transfers WHERE property_id=$1
      AND (seller_user_id=$2 OR buyer_user_id=$2) LIMIT 1`, [property.id, req.user.sub]);
    if (!related.rowCount) return res.status(403).json({ ok: false, error: { code: 'HISTORY_FORBIDDEN', message: 'Lịch sử chi tiết chỉ dành cho người quản lý hồ sơ, các bên mua/bán liên quan và Admin.' } });
  }
  const current = hashProperty(property);
  const legacyCurrent = hashProperty(property, { includeListingStatus: false });
  const keyResult = await pool.query('SELECT property_key FROM property_chain_keys WHERE property_id=$1', [property.id]);
  const propertyKey = keyResult.rows[0]?.property_key?.trim() || null;
  const upgradeState = await blockchainUpgrade.status();
  const [chainStatus, historyResult, newHistoryResult, transferHistoryResult, dbHistory, transferDbHistory] = await Promise.all([
    status(), readHistory(code).then((history) => ({ history, error: null })).catch((error) => ({ history: [], error: error.message })),
    propertyKey ? blockchainUpgrade.readVersionHistory(propertyKey).then((history) => ({ history, error: null })).catch((error) => ({ history: [], error: error.message })) : Promise.resolve({ history: [], error: null }),
    propertyKey ? blockchainUpgrade.readTransferHistory(propertyKey).then((history) => ({ history, error: null })).catch((error) => ({ history: [], error: error.message })) : Promise.resolve({ history: [], error: null }),
    pool.query(`SELECT v.id,v.version,v.chain_version,v.data_json,v.data_hash,v.tx_hash,v.created_at,m.chain_id,m.contract_address,m.contract_version,
      m.deployment_id,m.block_number,m.log_index,m.operation_id,m.data_salt,m.chain_commitment,o.status AS operation_status
      FROM property_versions v LEFT JOIN property_version_chain_metadata m ON m.version_id=v.id
      LEFT JOIN blockchain_operations o ON o.operation_id=m.operation_id WHERE v.property_id=$1 ORDER BY v.version ASC`, [property.id]),
    pool.query(`SELECT t.status,t.created_at,t.responded_at,t.completed_at,t.expires_at,t.proposal_tx_hash,t.response_tx_hash,t.chain_id,t.contract_address,t.deployment_id,t.block_number,t.log_index,
        seller.username AS seller_username,buyer.username AS buyer_username
      FROM property_transfers t LEFT JOIN users seller ON seller.id=t.seller_user_id LEFT JOIN users buyer ON buyer.id=t.buyer_user_id
      WHERE t.property_id=$1 ORDER BY t.created_at ASC,t.id ASC`,[property.id]),
  ]);
  const history = historyResult.history;
  const newHistory = newHistoryResult.history;
  const latest = newHistory.at(-1) || history.at(-1) || null;
  let integrity = 'NOT_REGISTERED';
  const latestDatabaseVersion = latest?.source === 'v2' && latest.operationId
    ? dbHistory.rows.find((row) => row.operation_id?.trim().toLowerCase() === latest.operationId.toLowerCase())
    : dbHistory.rows.at(-1);
  const expectedCommitment = latestDatabaseVersion?.data_salt
    ? blockchainUpgrade.saltedCommitment(JSON.stringify(current.canonical), latestDatabaseVersion.data_salt.trim()).commitment.slice(2).toLowerCase()
    : null;
  const chainVersionMatches = latest?.source === 'v2'
    ? Boolean(expectedCommitment && latest.commitment.slice(2).toLowerCase() === expectedCommitment)
    : latest ? latest.dataHash === current.hash || latest.dataHash === legacyCurrent.hash : false;
  if (!chainStatus.connected && !upgradeState.connected) integrity = 'NODE_OFFLINE';
  else if (!history.length && !newHistory.length) integrity = historyResult.error || newHistoryResult.error ? 'READ_ERROR' : 'NOT_REGISTERED';
  else integrity = chainVersionMatches ? 'MATCH' : 'MODIFIED';
  const listingStatusIntegrity = latest?.source === 'legacy-v1' && latest.dataHash === legacyCurrent.hash ? 'NOT_RECORDED'
    : !latest ? 'NOT_REGISTERED' : integrity;
  const historyGroups = new Map();
  for (const item of [...history, ...newHistory]) {
    const groupKey = `${item.chainId || 'unknown'}:${item.deploymentId || item.contractAddress || item.source || 'unknown'}`;
    if (!historyGroups.has(groupKey)) historyGroups.set(groupKey, []);
    historyGroups.get(groupKey).push(item);
  }
  // Block order is comparable only within the same chain deployment. Keep old
  // and new deployments as separate source groups instead of implying a total order.
  const chainHistory = [...historyGroups.values()].flatMap((items) => items.sort((a, b) =>
    (Number(a.blockNumber ?? 0) - Number(b.blockNumber ?? 0)) || (Number(a.logIndex ?? 0) - Number(b.logIndex ?? 0))));
  let previous = null;
  const v2EventsByOperation=new Map(newHistory.filter((event)=>event.operationId).map((event)=>[event.operationId.toLowerCase(),event]));
  const databaseHistory = dbHistory.rows.map((row) => {
    const snapshot = row.data_json || {};
    const changes = previous ? Object.keys(snapshot).filter((field) => JSON.stringify(previous[field]) !== JSON.stringify(snapshot[field]))
      .map((field) => ({ field, oldValue: previous[field] ?? null, newValue: snapshot[field] ?? null })) : [];
    previous = snapshot;
    const { data_json, ...metadata } = row;
    let chainSourceStatus='source_unrecorded';
    if(metadata.contract_version==='v2'){
      const event=v2EventsByOperation.get(metadata.operation_id?.trim().toLowerCase());
      if(event&&event.txHash?.toLowerCase()===metadata.tx_hash?.toLowerCase()&&event.deploymentId?.toLowerCase()===metadata.deployment_id?.trim().toLowerCase())chainSourceStatus='verified_on_recorded_deployment';
      else chainSourceStatus=metadata.deployment_id?.trim().toLowerCase()===upgradeState.deploymentId?.toLowerCase()?'event_not_found':'deployment_unavailable';
    }
    return { ...metadata, snapshot, changes,chainSourceStatus };
  }).reverse();
  const transferHistory=[...transferHistoryResult.history].map((event)=>{
    const related=transferDbHistory.rows.find((row)=>row.proposal_tx_hash?.toLowerCase()===event.txHash?.toLowerCase()||row.response_tx_hash?.toLowerCase()===event.txHash?.toLowerCase());
    return {...event,sellerUsername:related?.seller_username||null,buyerUsername:related?.buyer_username||null,
      chainId:event.chainId||upgradeState.chainId,contractAddress:event.contractAddress||upgradeState.transferAddress,deploymentId:event.deploymentId||upgradeState.deploymentId};
  });
  const transferDatabaseHistory=transferDbHistory.rows.map((row)=>({...row,
    chainSourceStatus:transferHistory.some((event)=>event.txHash&&[row.proposal_tx_hash,row.response_tx_hash].includes(event.txHash)&&event.deploymentId?.toLowerCase()===row.deployment_id?.trim().toLowerCase())?'verified_on_recorded_deployment':!row.deployment_id?'source_unrecorded':row.deployment_id.trim().toLowerCase()!==upgradeState.deploymentId?.toLowerCase()?'deployment_unavailable':'event_not_found'}));
  const pendingOperations=await pool.query(`SELECT operation_id,status,tx_hash,created_at,error_message FROM blockchain_operations
    WHERE property_id=$1 AND operation_type='version' AND status IN ('submitted','sync_required') ORDER BY created_at DESC`,[property.id]);
  res.json({ ok: true, data: { property, currentHash: current.hash, canonicalData: current.canonical, integrity, listingStatusIntegrity,
    blockchain: { ...chainStatus, upgrade: upgradeState, readError: historyResult.error, versionV2ReadError: newHistoryResult.error, transferReadError:transferHistoryResult.error, historyOrder: 'sorted_within_chain_deployment_only', latest, history: chainHistory,transferHistory },
    database: { history: databaseHistory,transfers:transferDatabaseHistory,pendingOperations:pendingOperations.rows } } });
}));

router.post('/sync/:id', requireRole('Admin'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID hồ sơ không hợp lệ.' } });
  const { rows } = await pool.query(`SELECT ${FIELDS} FROM properties WHERE id=$1 AND deleted_at IS NULL`, [id]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  const property = rows[0];
  const state = await status();
  if (!state.connected || !state.contractReady) return res.status(503).json({ ok: false, error: { code: 'BLOCKCHAIN_UNAVAILABLE', message: 'Node hoặc contract chưa sẵn sàng.' } });
  const history = await readHistory(property.code);
  const latest = history.at(-1);
  if (!latest) return res.status(409).json({ ok: false, error: { code: 'NOT_REGISTERED', message: 'Chưa có phiên bản trên blockchain để đồng bộ.' } });
  const { hash, canonical } = hashProperty(property);
  if (hash !== latest.dataHash) return res.status(409).json({ ok: false, error: { code: 'CHAIN_DIFFERS_FROM_CURRENT', message: 'Hash on-chain không khớp hồ sơ hiện tại; không thể đồng bộ phiên bản này.' } });
  const existing = await pool.query('SELECT version,chain_version,data_hash,tx_hash FROM property_versions WHERE property_id=$1 AND chain_version=$2', [id, latest.version]);
  if (existing.rows[0]) {
    if (existing.rows[0].data_hash.trim() !== latest.dataHash) return res.status(409).json({ ok: false, error: { code: 'CHAIN_VERSION_CONFLICT', message: 'Phiên bản chain này đã được ánh xạ sang hash khác trong database; cần kiểm tra thủ công.' } });
    return res.json({ ok: true, data: { synced: false, version: existing.rows[0], message: 'Database đã có metadata của phiên bản chain mới nhất.' } });
  }
  const saved = await pool.query(`INSERT INTO property_versions(property_id,version,chain_version,data_json,data_hash,tx_hash,created_at)
    SELECT $1,COALESCE(MAX(version),0)+1,$2,$3::jsonb,$4,NULL,to_timestamp($5) FROM property_versions WHERE property_id=$1
    RETURNING id,property_id,version,chain_version,data_hash,tx_hash,created_at`, [id, latest.version, JSON.stringify(canonical), hash, latest.timestamp]);
  await recordAudit(req, { action: 'sync_chain_history', entityType: 'property', entityId: id, summary: `Đồng bộ lịch sử hash ${property.code} từ blockchain`, metadata: { databaseVersion: saved.rows[0].version, chainVersion: latest.version, dataHash: hash } });
  res.json({ ok: true, data: { synced: true, version: saved.rows[0] } });
}));

router.post('/register/:id', requireRole('Admin'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID hồ sơ không hợp lệ.' } });
  const { rows } = await pool.query(`SELECT ${FIELDS} FROM properties WHERE id=$1 AND deleted_at IS NULL`, [id]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  const property = rows[0];
  const result=await registerPropertyVersion(property);
  await recordAudit(req, { action: 'register_hash', entityType: 'property', entityId: id, summary: `Ghi commitment phiên bản hồ sơ ${property.code} lên blockchain`, metadata: { operationId: result.operationId, txHash: result.txHash, status: result.status } });
  const httpStatus=result.status==='confirmed'?201:result.status==='sync_required'?202:503;
  res.status(httpStatus).json({ok:result.status!=='failed',message:result.message,data:{...result,integrity:result.status==='confirmed'?'MATCH':'PENDING',databaseSynced:result.status==='confirmed'}});
}));

module.exports = router;
