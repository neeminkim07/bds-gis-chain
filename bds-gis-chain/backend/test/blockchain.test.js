const test = require('node:test');
const assert = require('node:assert/strict');
const { hashProperty } = require('../src/blockchain');

test('property hash is stable when object keys are reordered', () => {
  const first = { code: 'LOT-1', address: 'A', area: '100.00', type: 'land', price: '500000', boundary: { type: 'Point', coordinates: [106.7, 10.8] } };
  const reordered = { boundary: { coordinates: [106.7, 10.8], type: 'Point' }, price: 500000, type: 'land', area: 100, address: 'A', code: 'LOT-1' };
  assert.equal(hashProperty(first).hash, hashProperty(reordered).hash);
});

test('property hash changes when a business field changes', () => {
  const record = { code: 'LOT-1', address: 'A', area: 100, type: 'land', price: 500000, boundary: null };
  assert.notEqual(hashProperty(record).hash, hashProperty({ ...record, area: 101 }).hash);
});

test('internal database identifiers and timestamps do not affect the hash', () => {
  const record = { id: 1, created_at: 'yesterday', code: 'LOT-1', address: 'A', area: 100, type: 'land', price: null, boundary: null };
  const next = { ...record, id: 8, created_at: 'today' };
  assert.equal(hashProperty(record).hash, hashProperty(next).hash);
});
