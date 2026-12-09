const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Client } = require('pg');
const { coordinatesWithinWgs84, inspectBoundary } = require('../src/routes/gis');

test('accepts nested WGS84 positions for polygon and multiline geometries', () => {
  assert.equal(coordinatesWithinWgs84([[[105.85, 21.02], [105.86, 21.02], [105.85, 21.02]]]), true);
  assert.equal(coordinatesWithinWgs84([[[[105.85, 21.02], [105.86, 21.02]]]]), true);
});

test('rejects empty, malformed, non-finite and out-of-range WGS84 coordinates', () => {
  assert.equal(coordinatesWithinWgs84([]), false);
  assert.equal(coordinatesWithinWgs84([[[181, 21], [180, 21]]]), false);
  assert.equal(coordinatesWithinWgs84([[[105, 91], [105, 90]]]), false);
  assert.equal(coordinatesWithinWgs84([[[105, Number.NaN], [105, 21]]]), false);
  assert.equal(coordinatesWithinWgs84([[[105], [105, 21]]]), false);
});

const postgisUrl = process.env.POSTGIS_TEST_URL;
test('water and restricted intersections affect only their matching checks', { skip: !postgisUrl }, async () => {
  const client = new Client({ connectionString: postgisUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TEMP TABLE reference_layers(id integer PRIMARY KEY,layer_type text) ON COMMIT DROP');
    await client.query('CREATE TEMP TABLE reference_features(layer_id integer,geom geometry(Geometry,4326),properties jsonb) ON COMMIT DROP');
    const { rows } = await client.query('SELECT id,ST_AsGeoJSON(boundary)::json AS boundary FROM properties WHERE boundary IS NOT NULL ORDER BY id LIMIT 1');
    assert.ok(rows[0], 'integration database needs one property polygon');
    const layer = async (type) => {
      await client.query('DELETE FROM reference_features');
      await client.query('DELETE FROM reference_layers');
      await client.query('INSERT INTO reference_layers(id,layer_type) VALUES(1,$1)', [type]);
      await client.query('INSERT INTO reference_features(layer_id,geom,properties) VALUES(1,ST_SetSRID(ST_GeomFromGeoJSON($1),4326),\'{}\'::jsonb)', [JSON.stringify(rows[0].boundary)]);
      return inspectBoundary(client, rows[0].boundary, rows[0].id);
    };

    const water = await layer('water');
    assert.equal(water.checks.find((check) => check.id === 'water').status, 'fail');
    assert.equal(water.checks.find((check) => check.id === 'restricted').status, 'unknown');

    const restricted = await layer('restricted');
    assert.equal(restricted.checks.find((check) => check.id === 'water').status, 'unknown');
    assert.equal(restricted.checks.find((check) => check.id === 'restricted').status, 'fail');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
});
