const test = require('node:test');
const assert = require('node:assert/strict');
const { promoteFirstAdmin } = require('../scripts/promote-first-admin');

function mockPool(responses) {
  const calls = [];
  let index = 0;
  const client = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      const response = responses[index++];
      if (response instanceof Error) throw response;
      return response || { rows: [], rowCount: 0 };
    },
    release: () => { calls.push({ sql: 'RELEASE' }); },
  };
  return { pool: { connect: async () => client }, calls };
}

test('promotes an existing active User when no active Admin exists', async () => {
  const { pool, calls } = mockPool([
    {}, {}, { rows: [], rowCount: 0 },
    { rows: [{ id: 8, username: 'qa_user', role: 'User' }], rowCount: 1 },
    { rows: [{ id: 8, username: 'qa_user', role: 'Admin' }], rowCount: 1 }, {},
  ]);

  const result = await promoteFirstAdmin(pool, 'QA_User');

  assert.deepEqual(result, { id: 8, username: 'qa_user', role: 'Admin' });
  assert.match(calls[1].sql, /pg_advisory_xact_lock/);
  assert.match(calls[3].sql, /is_active\s*=\s*true/i);
  assert.match(calls[4].sql, /SET role\s*=\s*'Admin'/i);
  assert.equal(calls.some((call) => call.sql === 'COMMIT'), true);
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('refuses to promote another account when an active Admin already exists', async () => {
  const { pool, calls } = mockPool([{}, {}, { rows: [{ id: 1 }], rowCount: 1 }]);

  await assert.rejects(promoteFirstAdmin(pool, 'qa_user'), /Admin hoạt động/i);

  assert.equal(calls.some((call) => /UPDATE users/i.test(call.sql)), false);
  assert.equal(calls.some((call) => call.sql === 'ROLLBACK'), true);
  assert.equal(calls.at(-1).sql, 'RELEASE');
});

test('refuses a username that does not belong to an active account', async () => {
  const { pool, calls } = mockPool([{}, {}, { rows: [], rowCount: 0 }, { rows: [], rowCount: 0 }]);

  await assert.rejects(promoteFirstAdmin(pool, 'missing_user'), /User đang hoạt động/i);

  assert.equal(calls.some((call) => /UPDATE users/i.test(call.sql)), false);
  assert.equal(calls.some((call) => call.sql === 'ROLLBACK'), true);
});

test('rejects an invalid username before opening a database connection', async () => {
  let connected = false;
  const pool = { connect: async () => { connected = true; } };

  await assert.rejects(promoteFirstAdmin(pool, 'x'), /username/i);
  assert.equal(connected, false);
});
