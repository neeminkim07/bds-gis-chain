// Load the bundled Hanoi 2025 commune/ward boundaries into the GIS study_area layer.
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');

const DATA_FILE = path.resolve(__dirname, '..', '..', 'data', 'hanoi_wards_2025.geojson');
const LAYER_NAME = 'Hà Nội — xã/phường 2025';
const SOURCE = 'tinhthanhpho.com; wards-01; CC BY 4.0; phiên bản 2026.10.8';

function validate(collection) {
  if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features) || !collection.features.length) {
    throw new Error('Tệp phải là GeoJSON FeatureCollection có ít nhất một feature.');
  }

  const codes = new Set();
  for (const [index, feature] of collection.features.entries()) {
    const code = String(feature?.properties?.code ?? '').trim();
    const name = String(feature?.properties?.name ?? '').trim();
    if (!code || !name) throw new Error(`Feature #${index + 1} cần có properties.code và properties.name.`);
    if (codes.has(code)) throw new Error(`Mã xã/phường bị lặp: ${code}.`);
    codes.add(code);
    if (!['Polygon', 'MultiPolygon'].includes(feature?.geometry?.type)) {
      throw new Error(`${name} (${code}) cần có geometry Polygon hoặc MultiPolygon.`);
    }
  }
  return collection.features;
}

async function main() {
  if (!fs.existsSync(DATA_FILE)) throw new Error(`Không tìm thấy tệp dữ liệu: ${DATA_FILE}`);

  let collection;
  try {
    collection = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    throw new Error('Tệp ranh giới không phải JSON hợp lệ.');
  }

  const features = validate(collection);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('gis-chain:hanoi-wards-2025'))");

    const existing = await client.query(
      'SELECT id FROM reference_layers WHERE name=$1 AND layer_type=$2 ORDER BY id LIMIT 1 FOR UPDATE',
      [LAYER_NAME, 'study_area'],
    );
    let layerId;
    if (existing.rows[0]) {
      layerId = existing.rows[0].id;
      await client.query('UPDATE reference_layers SET source=$2,is_synthetic=FALSE WHERE id=$1', [layerId, SOURCE]);
      await client.query('DELETE FROM reference_features WHERE layer_id=$1', [layerId]);
    } else {
      const inserted = await client.query(
        'INSERT INTO reference_layers(name,layer_type,source,is_synthetic) VALUES($1,$2,$3,FALSE) RETURNING id',
        [LAYER_NAME, 'study_area', SOURCE],
      );
      layerId = inserted.rows[0].id;
    }

    for (const feature of features) {
      const { rows } = await client.query(`WITH parsed AS (
          SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS geom
        ), repaired AS (
          SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(geom),3))::geometry(MultiPolygon,4326) AS geom FROM parsed
        )
        INSERT INTO reference_features(layer_id,geom,properties)
        SELECT $2,geom,$3::jsonb FROM repaired WHERE NOT ST_IsEmpty(geom) AND ST_IsValid(geom)
        RETURNING id`, [
        JSON.stringify(feature.geometry),
        layerId,
        JSON.stringify({ ...feature.properties, code: String(feature.properties.code).trim(), name: String(feature.properties.name).trim() }),
      ]);
      if (rows.length !== 1) throw new Error(`Không tạo được geometry hợp lệ cho ${feature.properties.name} (${feature.properties.code}).`);
    }

    await client.query('COMMIT');
    console.log(`Đã nạp ${features.length} xã/phường vào lớp “${LAYER_NAME}” (study_area).`);
    console.log('Chạy lại lệnh này sẽ cập nhật lớp hiện có, không tạo bản sao.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw new Error(`Đã rollback, không giữ dữ liệu nạp dở dang. ${error.message}`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(async (error) => {
  console.error(`Lỗi nạp ranh giới Hà Nội: ${error.message}`);
  await pool.end();
  process.exitCode = 1;
});
