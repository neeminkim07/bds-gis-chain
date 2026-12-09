const test = require('node:test');
const assert = require('node:assert/strict');
const { registerPropertyVersion, registerPropertyVersions } = require('../src/propertyVersions');

const property = {
  id: 7, code: 'BDS001', address: 'Đường mẫu', owner_name: null,
  area: 100, type: 'land', price: 0, boundary: null, location: null,
  description: null, document_status: 'Chưa cung cấp',
};

test('stores a new chain version when registration succeeds', async () => {
  let savedParams;
  const result = await registerPropertyVersion(property, {
    getStatus: async () => ({ connected: true, contractReady: true, writerConfigured: true, writerAuthorized: true }),
    writeVersion: async () => ({ txHash: '0xtx', blockNumber: 12, chainVersion: 2 }),
    pool: { query: async (_sql, params) => { savedParams = params; return { rows: [{ version: 2, chain_version: 2, tx_hash: '0xtx' }] }; } },
  });

  assert.equal(result.status, 'confirmed');
  assert.equal(result.version.chain_version, 2);
  assert.equal(savedParams[0], property.id);
  assert.equal(savedParams[1], 2);
  assert.equal(savedParams[4], '0xtx');
});

test('keeps a confirmed chain transaction retryable when database sync fails', async () => {
  const result = await registerPropertyVersion(property, {
    getStatus: async () => ({ connected: true, contractReady: true, writerConfigured: true, writerAuthorized: true }),
    writeVersion: async () => ({ txHash: '0xtx', blockNumber: 12, chainVersion: 2 }),
    pool: { query: async () => { throw new Error('database unavailable'); } },
  });

  assert.equal(result.status, 'sync_required');
  assert.equal(result.txHash, '0xtx');
});

test('reports chain unavailable without attempting a write', async () => {
  let attempted = false;
  const result = await registerPropertyVersion(property, {
    getStatus: async () => ({ connected: false, contractReady: false, writerConfigured: true, writerAuthorized: false }),
    writeVersion: async () => { attempted = true; },
    pool: { query: async () => { throw new Error('must not reach database'); } },
  });

  assert.equal(result.status, 'failed');
  assert.equal(attempted, false);
});

test('keeps database-save requests successful when reading blockchain status throws', async () => {
  const result = await registerPropertyVersion(property, {
    getStatus: async () => { throw new Error('invalid RPC config'); },
    writeVersion: async () => { throw new Error('must not attempt a write'); },
    pool: { query: async () => { throw new Error('must not reach database'); } },
  });

  assert.equal(result.status, 'failed');
  assert.match(result.message, /Hồ sơ đã lưu/);
});

test('reports a rejected blockchain transaction and leaves version history untouched', async () => {
  let databaseTouched = false;
  const result = await registerPropertyVersion(property, {
    getStatus: async () => ({ connected: true, contractReady: true, writerConfigured: true, writerAuthorized: true }),
    writeVersion: async () => { throw new Error('transaction reverted'); },
    pool: { query: async () => { databaseTouched = true; return { rows: [] }; } },
  });

  assert.equal(result.status, 'failed');
  assert.match(result.message, /Hồ sơ đã lưu/);
  assert.equal(databaseTouched, false);
});

test('registers every bulk-import property sequentially after one chain status check', async () => {
  const writes = [];
  const savedIds = [];
  let statusChecks = 0;
  const imported = [property, { ...property, id: 8, code: 'BDS002' }];

  const results = await registerPropertyVersions(imported, {
    getStatus: async () => {
      statusChecks += 1;
      return { connected: true, contractReady: true, writerConfigured: true, writerAuthorized: true };
    },
    writeVersion: async (code) => {
      writes.push(code);
      return { txHash: `0xtx${writes.length}`, chainVersion: 1 };
    },
    pool: { query: async (_sql, params) => {
      savedIds.push(params[0]);
      return { rows: [{ version: 1, chain_version: 1, tx_hash: params[4] }] };
    } },
  });

  assert.deepEqual(writes, ['BDS001', 'BDS002']);
  assert.deepEqual(savedIds, [7, 8]);
  assert.equal(statusChecks, 1);
  assert.deepEqual(results.map(({ code, status }) => ({ code, status })), [
    { code: 'BDS001', status: 'confirmed' },
    { code: 'BDS002', status: 'confirmed' },
  ]);
});

test('reports each bulk chain failure and keeps processing later properties', async () => {
  const writes = [];
  const imported = [property, { ...property, id: 8, code: 'BDS002' }];
  const results = await registerPropertyVersions(imported, {
    getStatus: async () => ({ connected: true, contractReady: true, writerConfigured: true, writerAuthorized: true }),
    writeVersion: async (code) => {
      writes.push(code);
      if (code === 'BDS001') throw new Error('transaction rejected');
      return { txHash: '0xtx2', chainVersion: 1 };
    },
    pool: { query: async () => ({ rows: [{ version: 1, chain_version: 1, tx_hash: '0xtx2' }] }) },
  });

  assert.deepEqual(writes, ['BDS001', 'BDS002']);
  assert.deepEqual(results.map(({ code, status }) => ({ code, status })), [
    { code: 'BDS001', status: 'failed' },
    { code: 'BDS002', status: 'confirmed' },
  ]);
});
