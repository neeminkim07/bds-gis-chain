const express = require('express');
const pool = require('../db');
const { requireRole } = require('../auth');
const { hashProperty, status, readHistory, writeVersion } = require('../blockchain');
const { recordAudit } = require('../audit');

const router = express.Router();
const FIELDS = `id,code,owner_name,address,area,type,price,created_at,updated_at,document_status,description,
  ST_AsGeoJSON(location)::json AS location, ST_AsGeoJSON(boundary)::json AS boundary`;

function asyncRoute(handler) { return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next); }

router.get('/status', asyncRoute(async (_req, res) => res.json({ ok: true, data: await status() })));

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

router.get('/:code', asyncRoute(async (req, res) => {
  const code = String(req.params.code || '').trim();
  const { rows } = await pool.query(`SELECT ${FIELDS} FROM properties WHERE code=$1 AND deleted_at IS NULL`, [code]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  const property = rows[0];
  const current = hashProperty(property);
  const [chainStatus, historyResult, dbHistory] = await Promise.all([
    status(), readHistory(code).then((history) => ({ history, error: null })).catch((error) => ({ history: [], error: error.message })),
    pool.query('SELECT version,data_hash,tx_hash,created_at FROM property_versions WHERE property_id=$1 ORDER BY version DESC', [property.id]),
  ]);
  const history = historyResult.history;
  const latest = history.at(-1) || null;
  let integrity = 'NOT_REGISTERED';
  if (!chainStatus.connected) integrity = 'NODE_OFFLINE';
  else if (!chainStatus.contractReady) integrity = 'CONTRACT_NOT_READY';
  else if (historyResult.error) integrity = 'READ_ERROR';
  else if (latest) integrity = latest.dataHash === current.hash ? 'MATCH' : 'MODIFIED';
  res.json({ ok: true, data: { property, currentHash: current.hash, canonicalData: current.canonical, integrity, blockchain: { ...chainStatus, readError: historyResult.error, latest, history }, database: { history: dbHistory.rows } } });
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
  const { hash, canonical } = hashProperty(property);
  const state = await status();
  if (!state.connected || !state.contractReady || !state.writerConfigured || !state.writerAuthorized) return res.status(503).json({ ok: false, error: { code: 'BLOCKCHAIN_UNAVAILABLE', message: !state.connected ? 'Node blockchain chưa kết nối.' : !state.contractReady ? 'Smart contract chưa được deploy/cấu hình.' : !state.writerConfigured ? 'Backend chưa cấu hình khóa ký giao dịch.' : 'Địa chỉ ký giao dịch chưa được cấp quyền writer trong contract.' }, data: state });
  let tx;
  try { tx = await writeVersion(property.code, hash); }
  catch (error) {
    res.status(502).json({ ok: false, error: { code: 'BLOCKCHAIN_TRANSACTION_FAILED', message: error.message || 'Giao dịch blockchain thất bại.' } });
    return;
  }
  try {
    const chainVersion = tx.chainVersion || (await readHistory(property.code)).at(-1)?.version;
    if (!chainVersion) throw new Error('Không đọc được số phiên bản từ event của giao dịch.');
    const versionResult = await pool.query(`INSERT INTO property_versions(property_id,version,chain_version,data_json,data_hash,tx_hash,created_at)
      SELECT $1,COALESCE(MAX(version),0)+1,$2,$3::jsonb,$4,$5,now() FROM property_versions WHERE property_id=$1
      RETURNING id,property_id,version,chain_version,data_hash,tx_hash,created_at`, [id, chainVersion, JSON.stringify(canonical), hash, tx.txHash]);
    await recordAudit(req, { action: 'register_hash', entityType: 'property', entityId: id, summary: `Ghi hash hồ sơ ${property.code} lên blockchain`, metadata: { code: property.code, databaseVersion: versionResult.rows[0].version, chainVersion, txHash: tx.txHash, blockNumber: tx.blockNumber } });
    res.status(201).json({ ok: true, data: { ...versionResult.rows[0], blockNumber: tx.blockNumber, integrity: 'MATCH', databaseSynced: true } });
  } catch (error) {
    await recordAudit(req, { action: 'register_hash', entityType: 'property', entityId: id, summary: `Chain đã ghi hash ${property.code}, database chưa đồng bộ`, metadata: { code: property.code, txHash: tx.txHash, blockNumber: tx.blockNumber, databaseSynced: false } });
    res.status(202).json({ ok: true, message: 'Giao dịch đã được xác nhận trên chain nhưng lịch sử database chưa đồng bộ.', data: { txHash: tx.txHash, blockNumber: tx.blockNumber, dataHash: hash, integrity: 'MATCH', databaseSynced: false, syncError: error.code || 'DATABASE_ERROR' } });
  }
}));

module.exports = router;
