const pool = require('./db');
const { hashProperty, status, readHistory, writeVersion } = require('./blockchain');

function unavailableMessage(chain) {
  if (!chain.connected) return 'Node blockchain chưa kết nối.';
  if (!chain.contractReady) return 'Smart contract chưa được deploy hoặc cấu hình.';
  if (!chain.writerConfigured) return 'Backend chưa cấu hình khóa ký giao dịch.';
  if (!chain.writerAuthorized) return 'Địa chỉ ký chưa được cấp quyền writer.';
  return null;
}

async function registerPropertyVersion(property, dependencies = {}) {
  const db = dependencies.pool || pool;
  const getStatus = dependencies.getStatus || status;
  const write = dependencies.writeVersion || writeVersion;
  const read = dependencies.readHistory || readHistory;
  const { hash, canonical } = hashProperty(property);
  let chain;
  if (Object.hasOwn(dependencies, 'chainStatus')) {
    chain = dependencies.chainStatus;
    if (!chain) return { status: 'failed', dataHash: hash, message: 'Không đọc được trạng thái blockchain. Hồ sơ đã lưu; hãy thử lại.' };
  } else {
    try { chain = await getStatus(); }
    catch { return { status: 'failed', dataHash: hash, message: 'Không đọc được trạng thái blockchain. Hồ sơ đã lưu; hãy thử lại.' }; }
  }
  const unavailable = unavailableMessage(chain);
  if (unavailable) return { status: 'failed', dataHash: hash, message: unavailable };

  let tx;
  try {
    tx = await write(property.code, hash);
  } catch {
    return { status: 'failed', dataHash: hash, message: 'Giao dịch blockchain thất bại. Hồ sơ đã lưu; hãy thử ghi lại.' };
  }

  try {
    const chainVersion = tx.chainVersion || (await read(property.code)).at(-1)?.version;
    if (!chainVersion) throw new Error('Missing chain version');
    const saved = await db.query(`INSERT INTO property_versions(property_id,version,chain_version,data_json,data_hash,tx_hash,created_at)
      SELECT $1,COALESCE(MAX(version),0)+1,$2,$3::jsonb,$4,$5,now() FROM property_versions WHERE property_id=$1
      RETURNING id,property_id,version,chain_version,data_hash,tx_hash,created_at`,
    [property.id, chainVersion, JSON.stringify(canonical), hash, tx.txHash]);
    return { status: 'confirmed', dataHash: hash, txHash: tx.txHash, version: saved.rows[0] };
  } catch {
    return { status: 'sync_required', dataHash: hash, txHash: tx.txHash, message: 'Chain đã ghi phiên bản; metadata PostgreSQL cần đồng bộ.' };
  }
}

async function registerPropertyVersions(properties, dependencies = {}) {
  let chainStatus;
  try { chainStatus = await (dependencies.getStatus || status)(); }
  catch { chainStatus = null; }

  const results = [];
  for (const property of properties) {
    const result = await registerPropertyVersion(property, { ...dependencies, chainStatus });
    results.push({ code: property.code, ...result });
  }
  return results;
}

module.exports = { registerPropertyVersion, registerPropertyVersions };
