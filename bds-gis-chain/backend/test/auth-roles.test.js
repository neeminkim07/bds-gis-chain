const assert = require('node:assert/strict');
const { test } = require('node:test');
const { requireRole } = require('../src/auth');

function callRoleGuard(role, allowedRole = 'Admin') {
  let statusCode = null;
  let responseBody = null;
  let continued = false;
  const req = role ? { user: { role } } : { user: null };
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { responseBody = body; return this; },
  };
  requireRole(allowedRole)(req, res, () => { continued = true; });
  return { statusCode, responseBody, continued };
}

test('blocks unauthenticated requests before role checks', () => {
  const result = callRoleGuard(null);
  assert.equal(result.statusCode, 401);
  assert.equal(result.responseBody.error.code, 'UNAUTHORIZED');
  assert.equal(result.continued, false);
});

test('blocks User from Admin-only routes', () => {
  const result = callRoleGuard('User');
  assert.equal(result.statusCode, 403);
  assert.equal(result.responseBody.error.code, 'FORBIDDEN');
  assert.equal(result.continued, false);
});

test('allows Admin through Admin-only routes', () => {
  const result = callRoleGuard('Admin');
  assert.equal(result.statusCode, null);
  assert.equal(result.responseBody, null);
  assert.equal(result.continued, true);
});
