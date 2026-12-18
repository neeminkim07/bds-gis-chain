const express = require('express');
const pool = require('../db');
const { requireRole } = require('../auth');
const { recordAudit } = require('../audit');
const router = express.Router();

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function number(value, name, { min = -Infinity, max = Infinity } = {}) {
  const parsed = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
    const error = new Error(`${name} không hợp lệ`);
    error.status = 400;
    error.code = 'VALIDATION_ERROR';
    throw error;
  }
  return parsed;
}

function geometry(value) {
  if (!value || !['Polygon', 'MultiPolygon'].includes(value.type) || !Array.isArray(value.coordinates)) {
    const error = new Error('geometry phải là GeoJSON Polygon hoặc MultiPolygon');
    error.status = 400;
    error.code = 'VALIDATION_ERROR';
    throw error;
  }
  const polygons = value.type === 'Polygon' ? [value.coordinates] : value.coordinates;
  if (!polygons.length || polygons.some((polygon) => !Array.isArray(polygon) || !polygon.length || polygon.some((ring) => !Array.isArray(ring) || ring.length < 4 || ring.some((point) => !Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || point[0] < -180 || point[0] > 180 || point[1] < -90 || point[1] > 90) || ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]))) {
    const error = new Error('geometry có ring hoặc tọa độ không hợp lệ; dùng [kinh độ, vĩ độ] EPSG:4326');
    error.status = 400;
    error.code = 'VALIDATION_ERROR';
    throw error;
  }
  return value;
}

function coordinatesWithinWgs84(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
  if (typeof coordinates[0] === 'number') {
    return coordinates.length >= 2 && Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1])
      && coordinates[0] >= -180 && coordinates[0] <= 180
      && coordinates[1] >= -90 && coordinates[1] <= 90;
  }
  return coordinates.every(coordinatesWithinWgs84);
}

const LAYER_TYPES = new Set(['water', 'restricted', 'study_area', 'road']);
const POLYGON_LAYERS = new Set(['water', 'restricted', 'study_area']);

router.get('/layers', asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT l.id,l.name,l.layer_type,l.source,l.is_synthetic,l.created_at,
    COUNT(f.id)::int AS feature_count
    FROM reference_layers l LEFT JOIN reference_features f ON f.layer_id=l.id
    GROUP BY l.id ORDER BY l.layer_type,l.name`);
  res.json({ ok: true, data: rows });
}));

router.get('/layers/:id/features', asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { min: 1 });
  const { rows } = await pool.query(`SELECT jsonb_build_object('type','FeatureCollection','features',
    COALESCE(jsonb_agg(jsonb_build_object('type','Feature','geometry',ST_AsGeoJSON(geom)::jsonb,'properties',properties) ORDER BY id),'[]'::jsonb)) AS collection
    FROM reference_features WHERE layer_id=$1`, [id]);
  const layer = await pool.query('SELECT id FROM reference_layers WHERE id=$1', [id]);
  if (!layer.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy lớp dữ liệu.' } });
  res.json({ ok: true, data: rows[0].collection });
}));

router.get('/layers/:id/boundary', asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { min: 1 });
  const layer = await pool.query('SELECT id,layer_type FROM reference_layers WHERE id=$1', [id]);
  if (!layer.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy lớp dữ liệu.' } });
  if (layer.rows[0].layer_type !== 'study_area') return res.status(400).json({ ok: false, error: { code: 'INVALID_LAYER', message: 'Chỉ có thể gộp ranh giới lớp khu vực.' } });
  const { rows } = await pool.query(`SELECT ST_AsGeoJSON(
      ST_CollectionExtract(ST_UnaryUnion(ST_Collect(geom)),3)
    )::json AS geometry FROM reference_features WHERE layer_id=$1`, [id]);
  res.json({ ok: true, data: rows[0]?.geometry ? { type: 'Feature', properties: {}, geometry: rows[0].geometry } : null });
}));

router.post('/layers', requireRole('Admin'), asyncRoute(async (req, res) => {
  const { name, layer_type: layerType, source, is_synthetic: isSynthetic = false, feature_collection: collection } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) throw Object.assign(new Error('Tên lớp bắt buộc, tối đa 120 ký tự.'), { status: 400 });
  if (!LAYER_TYPES.has(layerType)) throw Object.assign(new Error('layer_type phải là water, restricted, study_area hoặc road.'), { status: 400 });
  if (typeof source !== 'string' || !source.trim() || source.trim().length > 255) throw Object.assign(new Error('Cần khai báo nguồn dữ liệu (tối đa 255 ký tự).'), { status: 400 });
  if (typeof isSynthetic !== 'boolean') throw Object.assign(new Error('is_synthetic phải là true hoặc false.'), { status: 400 });
  if (!collection || collection.type !== 'FeatureCollection' || !Array.isArray(collection.features) || !collection.features.length || collection.features.length > 1000) throw Object.assign(new Error('feature_collection cần có từ 1 đến 1.000 feature.'), { status: 400 });
  const featureTypes = collection.features.map((feature) => feature?.geometry?.type);
  const allowed = POLYGON_LAYERS.has(layerType) ? ['Polygon', 'MultiPolygon'] : ['LineString', 'MultiLineString'];
  if (featureTypes.some((type) => !allowed.includes(type))) throw Object.assign(new Error(`Lớp ${layerType} chỉ nhận geometry: ${allowed.join(', ')}.`), { status: 400 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const layerResult = await client.query(`INSERT INTO reference_layers(name,layer_type,source,is_synthetic,created_by)
      VALUES($1,$2,$3,$4,$5) RETURNING id,name,layer_type,source,is_synthetic,created_at`, [name.trim(), layerType, source.trim(), Boolean(isSynthetic), req.user.sub]);
    const layer = layerResult.rows[0];
    for (const feature of collection.features) {
      if (!feature.geometry || typeof feature.geometry !== 'object') throw Object.assign(new Error('Feature thiếu geometry.'), { status: 400 });
      if (!coordinatesWithinWgs84(feature.geometry.coordinates)) throw Object.assign(new Error('Lớp dữ liệu có tọa độ ngoài WGS84; dùng [kinh độ, vĩ độ] trong EPSG:4326.'), { status: 400, code: 'VALIDATION_ERROR' });
      const geometryCheck = await client.query('SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)) AS valid', [JSON.stringify(feature.geometry)]);
      if (!geometryCheck.rows[0].valid) throw Object.assign(new Error('Lớp dữ liệu có geometry không hợp lệ.'), { status: 400 });
      await client.query(`INSERT INTO reference_features(layer_id,geom,properties)
        VALUES($1,ST_SetSRID(ST_GeomFromGeoJSON($2),4326),$3::jsonb)`, [layer.id, JSON.stringify(feature.geometry), JSON.stringify(feature.properties || {})]);
    }
    await client.query('COMMIT');
    await recordAudit(req, { action: 'create', entityType: 'reference_layer', entityId: layer.id, summary: `Nhập lớp GIS “${layer.name}”`, metadata: { layerType, featureCount: collection.features.length, source: source.trim(), isSynthetic: Boolean(isSynthetic) } });
    res.status(201).json({ ok: true, data: { ...layer, feature_count: collection.features.length } });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}));

router.delete('/layers/:id', requireRole('Admin'), asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { min: 1 });
  const result = await pool.query('DELETE FROM reference_layers WHERE id=$1 RETURNING id', [id]);
  if (!result.rowCount) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy lớp dữ liệu.' } });
  await recordAudit(req, { action: 'delete', entityType: 'reference_layer', entityId: id, summary: `Xóa lớp GIS ID ${id}` });
  res.json({ ok: true, data: { id, deleted: true } });
}));

async function inspectBoundary(db, input, excludeId = null) {
  const { rows } = await db.query(`WITH candidate AS (
      SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326)::geometry(Geometry,4326) AS geom
    ), normalized AS (
      SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(geom),3))::geometry(MultiPolygon,4326) AS geom FROM candidate
    ), reference AS (
      SELECT l.layer_type,f.geom FROM reference_layers l JOIN reference_features f ON f.layer_id=l.id
    ), checks AS (
      SELECT ST_IsValid(c.geom) AS geometry_valid,ST_IsEmpty(c.geom) AS geometry_empty,
        ROUND((SELECT ST_Area(n.geom::geography)::numeric FROM normalized n),2) AS calculated_area,
        EXISTS(SELECT 1 FROM properties p,normalized x WHERE p.deleted_at IS NULL AND p.id IS DISTINCT FROM $2 AND p.boundary IS NOT NULL
        AND ST_Area(ST_Intersection(p.boundary,x.geom)::geography)>0.1) AS overlaps_property,
        EXISTS(SELECT 1 FROM reference r,normalized x WHERE r.layer_type='water'
          AND ST_Dimension(r.geom)=2 AND ST_Area(ST_Intersection(r.geom,x.geom)::geography)>0.5) AS intersects_water,
        EXISTS(SELECT 1 FROM reference r,normalized x WHERE r.layer_type='restricted'
          AND ST_Dimension(r.geom)=2 AND ST_Area(ST_Intersection(r.geom,x.geom)::geography)>0.5) AS intersects_exclusion,
        EXISTS(SELECT 1 FROM reference WHERE layer_type='water') AS has_water,
        EXISTS(SELECT 1 FROM reference WHERE layer_type='restricted') AS has_restricted,
        EXISTS(SELECT 1 FROM reference WHERE layer_type='study_area') AS has_study_area,
        EXISTS(SELECT 1 FROM reference WHERE layer_type='road') AS has_roads,
        (SELECT ST_CoveredBy(x.geom,(SELECT ST_UnaryUnion(ST_Collect(r.geom)) FROM reference r WHERE r.layer_type='study_area')) FROM normalized x) AS inside_study_area,
        (SELECT ST_DWithin(x.geom::geography,r.geom::geography,50) FROM normalized x,reference r WHERE r.layer_type='road' ORDER BY x.geom <-> r.geom LIMIT 1) AS near_road
      FROM normalized c
    )
    SELECT * FROM checks`, [JSON.stringify(input), excludeId]);
  const result = rows[0];
  const checks = [
    { id: 'geometry', status: result.geometry_valid && !result.geometry_empty ? 'pass' : 'fail', message: result.geometry_valid && !result.geometry_empty ? 'Hình học hợp lệ.' : 'Hình học rỗng hoặc không hợp lệ.' },
    { id: 'overlap', status: result.overlaps_property ? 'fail' : 'pass', message: result.overlaps_property ? 'Ranh giới chồng lấn lên hồ sơ bất động sản khác.' : 'Không phát hiện chồng lấn diện tích với hồ sơ khác.' },
    { id: 'water', status: result.has_water ? (result.intersects_water ? 'fail' : 'pass') : 'unknown', message: result.has_water ? (result.intersects_water ? 'Ranh giới giao với lớp vùng nước.' : 'Không giao với vùng nước đã nạp.') : 'Chưa nạp lớp vùng nước; không thể kiểm tra vị trí trên sông.' },
    { id: 'restricted', status: result.has_restricted ? (result.intersects_exclusion ? 'fail' : 'pass') : 'unknown', message: result.has_restricted ? (result.intersects_exclusion ? 'Ranh giới giao với khu vực hạn chế.' : 'Không giao với khu vực hạn chế đã nạp.') : 'Chưa nạp lớp khu vực hạn chế.' },
    { id: 'study_area', status: result.has_study_area ? (result.inside_study_area ? 'pass' : 'fail') : 'unknown', message: result.has_study_area ? (result.inside_study_area ? 'Ranh giới nằm trong khu vực nghiên cứu.' : 'Ranh giới nằm ngoài khu vực nghiên cứu đã nạp.') : 'Chưa nạp ranh giới khu vực nghiên cứu.' },
    { id: 'road', status: result.has_roads ? (result.near_road ? 'pass' : 'warning') : 'unknown', message: result.has_roads ? (result.near_road ? 'Có đường tham chiếu trong bán kính 50 m.' : 'Không thấy đường tham chiếu trong bán kính 50 m; cần kiểm tra thủ công.') : 'Chưa nạp lớp đường; chưa thể đánh giá khả năng tiếp cận.' },
  ];
  const area = Number(result.calculated_area);
  if (!Number.isFinite(area) || area <= 0) checks.push({ id: 'area', status: 'fail', message: 'Diện tích hình học phải lớn hơn 0.' });
  return { valid: !checks.some((item) => item.status === 'fail'), calculated_area_m2: area, checks };
}

router.post('/validate-boundary', asyncRoute(async (req, res) => {
  const input = geometry(req.body?.geometry);
  const excludeId = req.body?.property_id == null ? null : number(req.body.property_id, 'property_id', { min: 1, integer: true });
  res.json({ ok: true, data: await inspectBoundary(pool, input, excludeId) });
}));

router.get('/radius', asyncRoute(async (req, res) => {
  const lon = number(req.query.lon, 'lon', { min: -180, max: 180 });
  const lat = number(req.query.lat, 'lat', { min: -90, max: 90 });
  const radius = number(req.query.radius_m, 'radius_m', { min: 0.01, max: 100000 });
  const { rows } = await pool.query(`SELECT id,code,address,area,type,price,
      ST_Distance(location::geography,ST_SetSRID(ST_MakePoint($1,$2),4326)::geography)::numeric(14,2) AS distance_m,
      ST_AsGeoJSON(location)::json AS location
    FROM properties WHERE deleted_at IS NULL AND listing_status <> 'sold' AND location IS NOT NULL
      AND ST_DWithin(location::geography,ST_SetSRID(ST_MakePoint($1,$2),4326)::geography,$3)
    ORDER BY distance_m`, [lon,lat,radius]);
  res.json({ ok: true, data: rows, units: { distance: 'm' } });
}));

router.post('/intersects', asyncRoute(async (req, res) => {
  const area = geometry(req.body?.geometry);
  const { rows } = await pool.query(`WITH g AS (
      SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)),3))::geometry(MultiPolygon,4326) AS geom
    )
    SELECT p.id,p.code,p.address,p.area,p.type,p.price,ST_AsGeoJSON(p.boundary)::json AS boundary
    FROM properties p,g WHERE p.deleted_at IS NULL AND p.listing_status <> 'sold' AND p.boundary IS NOT NULL AND ST_Intersects(p.boundary,g.geom) ORDER BY p.id`, [JSON.stringify(area)]);
  res.json({ ok: true, data: rows });
}));

router.post('/area', asyncRoute(async (req, res) => {
  const input = geometry(req.body?.geometry);
  const enteredArea = req.body?.entered_area_m2 == null ? null : number(req.body.entered_area_m2, 'entered_area_m2', { min: 0.01 });
  const { rows } = await pool.query(`SELECT ROUND(ST_Area(
      ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)),3))::geography
    )::numeric,2) AS area_m2`, [JSON.stringify(input)]);
  const calculatedArea = Number(rows[0].area_m2);
  res.json({ ok: true, data: { calculated_area_m2: calculatedArea, entered_area_m2: enteredArea, difference_m2: enteredArea == null ? null : Number((calculatedArea - enteredArea).toFixed(2)) }, units: { area: 'm2' } });
}));

router.get('/statistics', asyncRoute(async (_req, res) => {
  const [byType, summary, byRegion] = await Promise.all([
    pool.query('SELECT type,COUNT(*)::int AS count,COALESCE(SUM(area),0)::numeric(16,2) AS area_m2 FROM properties WHERE deleted_at IS NULL GROUP BY type ORDER BY type'),
    pool.query('SELECT COUNT(*)::int AS total,COALESCE(AVG(price),0)::numeric(16,2) AS average_price,COALESCE(SUM(area),0)::numeric(16,2) AS total_area_m2 FROM properties WHERE deleted_at IS NULL'),
    pool.query(`SELECT f.id AS region_id,
        COALESCE(NULLIF(BTRIM(f.properties->>'region_name'),''),NULLIF(BTRIM(f.properties->>'name'),''),NULLIF(BTRIM(f.properties->>'region_code'),''),'Vùng '||f.id::text) AS region_name,
        COUNT(p.id)::int AS property_count,COALESCE(SUM(p.area),0)::numeric(16,2) AS area_m2
      FROM reference_features f JOIN reference_layers l ON l.id=f.layer_id AND l.layer_type='study_area'
      LEFT JOIN properties p ON p.deleted_at IS NULL AND p.listing_status <> 'sold' AND p.location IS NOT NULL AND ST_Covers(f.geom,p.location)
      GROUP BY f.id,f.properties ORDER BY region_name,f.id`),
  ]);
  res.json({ ok: true, data: { summary: summary.rows[0], by_type: byType.rows, by_region: byRegion.rows, units: { area: 'm2', price: 'VND' } } });
}));

module.exports = router;
module.exports.inspectBoundary = inspectBoundary;
module.exports.coordinatesWithinWgs84 = coordinatesWithinWgs84;
