const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPropertyVersion, registerPropertyVersions } = require('../src/propertyVersions');

const property = { id: 7, code: 'BDS001', address: 'Đường mẫu', owner_name: null, area: 100, type: 'land', price: 0,
  boundary: null, location: null, description: null, document_status: 'Chưa cung cấp', listing_status: 'closed' };
const status = { connected: true, versionReady: true, writerConfigured: true, writerAuthorized: true,
  chainId: '31337', versionAddress: '0xcontract', deploymentId: '0xdeployment' };
function dependencies({ failMetadata = false, failWrite = false, statusValue = status } = {}) {
  const queries = [];
  const writes = [];
  const db = { query: async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.includes('SELECT id,property_id,version')) return { rows: [] };
    if (sql.includes('INSERT INTO blockchain_operations')) return { rows: [] };
    if (sql.includes('INSERT INTO property_versions')) {
      if (failMetadata) throw new Error('database unavailable');
      return { rows: [{ version: 2, chain_version: 2, tx_hash: '0xtx' }] };
    }
    return { rows: [] };
  } };
  return {
    queries, writes,
    getUpgradeStatus: async () => statusValue,
    propertyKey: async () => `0x${'1'.repeat(64)}`,
    opaqueId: () => `0x${'2'.repeat(64)}`,
    saltedCommitment: () => ({ salt: `0x${'3'.repeat(64)}`, commitment: `0x${'4'.repeat(64)}` }),
    writeVersion: async ({ onSubmitted }) => {
      if (failWrite) throw new Error('transaction reverted');
      writes.push(true);
      await onSubmitted('0xtx');
      return { txHash: '0xtx', blockNumber: 12, chainVersion: 2, chainId: '31337',
        contractAddress: '0xcontract', deploymentId: '0xdeployment', logIndex: 0 };
    },
    pool: db,
  };
}

test('stores V2 provenance after the chain confirms a version', async () => {
  const deps = dependencies();
  const result = await registerPropertyVersion(property, deps);
  assert.equal(result.status, 'confirmed');
  assert.equal(result.version.chain_version, 2);
  assert.equal(deps.writes.length, 1);
  assert.ok(deps.queries.some(({ sql }) => sql.includes("status='submitted'")));
  assert.ok(deps.queries.some(({ sql }) => sql.includes('contract_version')));
});

test('keeps a confirmed chain transaction retryable when metadata sync fails', async () => {
  const deps = dependencies({ failMetadata: true });
  const result = await registerPropertyVersion(property, deps);
  assert.equal(result.status, 'sync_required');
  assert.equal(result.txHash, '0xtx');
  assert.equal(result.operationId, `0x${'2'.repeat(64)}`);
});

test('reports chain unavailable without writing or reading database history', async () => {
  const deps = dependencies({ statusValue: { ...status, connected: false } });
  deps.pool.query = async () => { throw new Error('database should not be queried'); };
  const result = await registerPropertyVersion(property, deps);
  assert.equal(result.status, 'failed');
  assert.match(result.message, /Hồ sơ đã lưu/);
  assert.equal(deps.writes.length, 0);
});

test('records failed writer transaction without creating a version', async () => {
  const deps = dependencies({ failWrite: true });
  const result = await registerPropertyVersion(property, deps);
  assert.equal(result.status, 'failed');
  assert.match(result.message, /Hồ sơ đã lưu/);
  assert.equal(deps.queries.some(({ sql }) => sql.includes('INSERT INTO property_versions')), false);
});

test('checks chain status once and processes bulk properties sequentially', async () => {
  let statusChecks = 0;
  const writes = [];
  const imported = [property, { ...property, id: 8, code: 'BDS002' }];
  const deps = dependencies();
  deps.getUpgradeStatus = async () => { statusChecks += 1; return status; };
  deps.writeVersion = async ({ onSubmitted }) => {
    writes.push(true); await onSubmitted(`0xtx${writes.length}`);
    return { txHash: `0xtx${writes.length}`, blockNumber: 12, chainVersion: 1, chainId: '31337',
      contractAddress: '0xcontract', deploymentId: '0xdeployment', logIndex: 0 };
  };
  deps.pool.query = async (sql) => {
    if (sql.includes('SELECT id,property_id,version')) return { rows: [] };
    if (sql.includes('INSERT INTO property_versions')) return { rows: [{ version: 1, chain_version: 1 }] };
    return { rows: [] };
  };
  const results = await registerPropertyVersions(imported, deps);
  assert.equal(statusChecks, 1);
  assert.equal(writes.length, 2);
  assert.deepEqual(results.map(({ code, status: resultStatus }) => [code, resultStatus]), [['BDS001', 'confirmed'], ['BDS002', 'confirmed']]);
});
