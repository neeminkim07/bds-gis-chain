const express = require('express');
const pool = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { requirePropertyWrite } = require('../propertyAccess');
const { recordAudit } = require('../audit');
const { inspectBoundary } = require('./gis');
const { registerPropertyVersion, registerPropertyVersions } = require('../propertyVersions');
const crypto = require('crypto');
const blockchainUpgrade = require('../blockchainUpgrade');

const router = express.Router();
const TYPES = ['house', 'apartment', 'land', 'commercial'];
const LISTING_STATUSES = ['open', 'closed', 'sold', 'all'];
const DOCUMENT_STATUSES = ['Chưa cung cấp', 'Đã tiếp nhận', 'Cần bổ sung'];
const OWNERSHIP_SCOPES = ['posted', 'purchased'];

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function number(value, name, { required = false, min = -Infinity, max = Infinity, integer = false } = {}) {
  if ((value === undefined || value === null || value === '') && !required) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) {
    throw badRequest(`${name} không hợp lệ`);
  }
  return parsed;
}

function validateGeometry(geometry, name = 'geometry') {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type) || !Array.isArray(geometry.coordinates)) {
    throw badRequest(`${name} phải là GeoJSON Polygon hoặc MultiPolygon`);
  }
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  if (!polygons.length) throw badRequest(`${name} không có polygon`);
  let positions = 0;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !polygon.length) throw badRequest(`${name} có ring không hợp lệ`);
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4) throw badRequest(`${name}: mỗi ring cần ít nhất 4 tọa độ`);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (!Array.isArray(first) || !Array.isArray(last) || first[0] !== last[0] || first[1] !== last[1]) {
        throw badRequest(`${name}: mỗi ring phải khép kín`);
      }
      for (const point of ring) {
        if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || point[0] < -180 || point[0] > 180 || point[1] < -90 || point[1] > 90) {
          throw badRequest(`${name} cần tọa độ [kinh độ, vĩ độ] trong EPSG:4326`);
        }
        positions += 1;
      }
    }
  }
  if (!positions) throw badRequest(`${name} không có tọa độ`);
}

function validatePoint(location) {
  if (location == null) return;
  if (location.type !== 'Point' || !Array.isArray(location.coordinates) || location.coordinates.length < 2) {
    throw badRequest('location phải là GeoJSON Point');
  }
  const [longitude, latitude] = location.coordinates;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    throw badRequest('location cần tọa độ [kinh độ, vĩ độ] hợp lệ trong EPSG:4326');
  }
}

function readProperty(body, { allowSold = false } = {}) {
  const { code, address, type } = body || {};
  if (typeof code !== 'string' || !/^[\p{L}\p{N}._-]{1,20}$/u.test(code.trim())) throw badRequest('code bắt buộc, tối đa 20 ký tự');
  if (typeof address !== 'string' || !address.trim() || address.trim().length > 255) throw badRequest('address bắt buộc, tối đa 255 ký tự');
  if (!TYPES.includes(type)) throw badRequest(`type phải thuộc ${TYPES.join(', ')}`);
  if (body.owner_name != null && (typeof body.owner_name !== 'string' || body.owner_name.length > 100)) throw badRequest('owner_name tối đa 100 ký tự');
  if (body.description != null && (typeof body.description !== 'string' || body.description.length > 1000)) throw badRequest('description tối đa 1000 ký tự');
  const documentStatus = body.document_status || 'Chưa cung cấp';
  if (!['Chưa cung cấp', 'Đã tiếp nhận', 'Cần bổ sung'].includes(documentStatus)) throw badRequest('document_status không hợp lệ');
  const listingStatus = body.listing_status ?? 'closed';
  if (!['open', 'closed', ...(allowSold ? ['sold'] : [])].includes(listingStatus)) throw badRequest('Trạng thái Đã bán chỉ được xác nhận khi người mua nhận chuyển giao hồ sơ.');
  if (body.boundary != null) validateGeometry(body.boundary, 'boundary');
  if (body.location != null) validatePoint(body.location);
  if (body.area == null && body.boundary == null) throw badRequest('Cần area hoặc boundary');
  const area = number(body.area, 'area', { min: Number.EPSILON, max: 9999999999.99 });
  const price = number(body.price, 'price', { min: 0, max: 9999999999999999 });
  return { code: code.trim(), address: address.trim(), type, owner_name: body.owner_name?.trim() || null, area, price, boundary: body.boundary || null, location: body.location || null, description: body.description || null, document_status: documentStatus, listing_status: listingStatus };
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

const FIELDS = `id,code,owner_name,address,area,type,price,image_path,doc_path,created_by,current_owner_id,created_at,updated_at,
  document_status,listing_status,description,ST_AsGeoJSON(location)::json AS location, ST_AsGeoJSON(boundary)::json AS boundary`;

function serializeProperty(row, req) {
  const { doc_path: documentPath, created_by: createdBy, current_owner_id: currentOwnerId, has_inquired: hasInquired, is_purchased: isPurchased, transfer_summary: transferSummary, listing_account: listingAccount, ...publicFields } = row;
  return {
    ...publicFields,
    ...(listingAccount ? { listing_account: listingAccount } : {}),
    ...(req.user ? { doc_path: documentPath, created_by: createdBy } : {}),
    ...(req.user ? { has_inquired: Boolean(hasInquired), is_purchased: Boolean(isPurchased), ...(transferSummary ? { transfer_summary: transferSummary } : {}), can_inquire: row.listing_status === 'open' && currentOwnerId !== req.user.sub } : {}),
    can_edit: Boolean(req.user && (req.user.role === 'Admin' || currentOwnerId === req.user.sub)),
  };
}

router.get('/', asyncRoute(async (req, res) => {
  const limit = number(req.query.limit ?? 20, 'limit', { min: 1, max: 100, integer: true });
  const page = number(req.query.page ?? 1, 'page', { min: 1, max: 1000000, integer: true });
  const areaMin = number(req.query.area_min, 'area_min', { min: 0 });
  const areaMax = number(req.query.area_max, 'area_max', { min: 0 });
  const priceMin = number(req.query.price_min, 'price_min', { min: 0 });
  const priceMax = number(req.query.price_max, 'price_max', { min: 0 });
  if (req.query.type && !TYPES.includes(req.query.type)) throw badRequest('type không hợp lệ');
  if (req.query.listing_status && !LISTING_STATUSES.includes(req.query.listing_status)) throw badRequest('listing_status không hợp lệ');
  if (req.query.document_status && !DOCUMENT_STATUSES.includes(req.query.document_status)) throw badRequest('document_status không hợp lệ');
  if (req.query.ownership && !OWNERSHIP_SCOPES.includes(req.query.ownership)) throw badRequest('ownership không hợp lệ');
  if ((areaMin != null && areaMax != null && areaMin > areaMax) || (priceMin != null && priceMax != null && priceMin > priceMax)) throw badRequest('Giá trị min không được lớn hơn max');
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const search = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
  const ownerQuery = typeof req.query.owner_name === 'string' ? req.query.owner_name.trim().slice(0, 100) : '';
  const ownerSearch = ownerQuery ? `%${ownerQuery.replace(/[\\%_]/g, '\\$&')}%` : null;
  const region = typeof req.query.region === 'string' ? req.query.region.trim().slice(0, 80) : null;
  const ownership = req.query.ownership || null;
  const mine = !ownership && req.query.mine === '1' ? (req.user?.sub || -1) : null;
  const actorId = req.user?.sub || -1;
  const listingStatus = req.query.listing_status || null;
  const documentStatus = req.query.document_status || null;
  const params = [
    req.query.type || null,
    areaMin,
    areaMax,
    priceMin,
    priceMax,
    search,
    limit,
    (page - 1) * limit,
    region,
    mine,
    req.user?.sub || null,
    listingStatus,
    documentStatus,
    ownerSearch,
    ownership,
    actorId,
  ];
  const { rows } = await pool.query(`SELECT ${FIELDS},
      ($11::int IS NOT NULL AND EXISTS (SELECT 1 FROM property_inquiries pi WHERE pi.property_id=properties.id AND pi.interested_user_id=$11 AND pi.status='pending')) AS has_inquired,
      ($11::int IS NOT NULL AND (
        EXISTS (SELECT 1 FROM property_transfers pt WHERE pt.property_id=properties.id AND pt.buyer_user_id=$11 AND pt.status='completed')
        OR (current_owner_id=$11 AND created_by IS DISTINCT FROM $11)
      )) AS is_purchased,
      CASE WHEN $11::int IS NULL THEN NULL ELSE (
        SELECT jsonb_build_object(
          'seller_username', seller_u.username,
          'buyer_username', buyer_u.username,
          'completed_at', pt.completed_at
        )
        FROM property_transfers pt
        LEFT JOIN users seller_u ON seller_u.id = pt.seller_user_id
        LEFT JOIN users buyer_u ON buyer_u.id = pt.buyer_user_id
        WHERE pt.property_id = properties.id AND pt.status = 'completed'
          AND (pt.buyer_user_id = $11 OR pt.seller_user_id = $11)
        ORDER BY pt.completed_at DESC, pt.id DESC
        LIMIT 1
      ) END AS transfer_summary,
      COUNT(*) OVER()::int AS total_count FROM properties
    WHERE deleted_at IS NULL
      AND (
        ($12::text = 'all')
        OR ($12::text IS NOT NULL AND listing_status = $12)
        OR ($12::text IS NULL AND (listing_status <> 'sold' OR $10::int IS NOT NULL OR $15::text IS NOT NULL))
      )
      AND ($1::text IS NULL OR type=$1) AND ($2::numeric IS NULL OR area >= $2) AND ($3::numeric IS NULL OR area <= $3)
      AND ($4::numeric IS NULL OR price >= $4) AND ($5::numeric IS NULL OR price <= $5)
      AND ($6::text IS NULL OR code ILIKE $6 ESCAPE '\\' OR address ILIKE $6 ESCAPE '\\' OR owner_name ILIKE $6 ESCAPE '\\')
      AND ($9::text IS NULL OR EXISTS (SELECT 1 FROM reference_features rf JOIN reference_layers rl ON rl.id=rf.layer_id AND rl.layer_type='study_area'
        WHERE ST_Covers(rf.geom,properties.location) AND (rf.properties->>'code'=$9 OR rf.properties->>'name'=$9 OR rf.properties->>'region_code'=$9 OR rf.properties->>'region_name'=$9)))
      AND ($10::int IS NULL OR current_owner_id=$10)
      AND ($13::text IS NULL OR COALESCE(document_status, 'Chưa cung cấp') = $13)
      AND ($14::text IS NULL OR owner_name ILIKE $14 ESCAPE '\\')
      AND (
        $15::text IS NULL
        OR ($15::text = 'posted' AND (
          created_by = $16
          OR (current_owner_id = $16 AND NOT EXISTS (
            SELECT 1 FROM property_transfers pt
            WHERE pt.property_id = properties.id AND pt.buyer_user_id = $16 AND pt.status = 'completed'
          ))
        ))
        OR ($15::text = 'purchased' AND (
          EXISTS (
            SELECT 1 FROM property_transfers pt
            WHERE pt.property_id = properties.id AND pt.buyer_user_id = $16 AND pt.status = 'completed'
          )
          OR (current_owner_id = $16 AND created_by IS DISTINCT FROM $16)
        ))
      )
    ORDER BY updated_at DESC,id LIMIT $7 OFFSET $8`, params);
  const total = rows[0]?.total_count || 0;
  res.json({ ok: true, data: rows.map(({ total_count, ...row }) => serializeProperty(row, req)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/by-code/:code', asyncRoute(async (req, res) => {
  const code = String(req.params.code || '').trim();
  const { rows } = await pool.query(`SELECT ${FIELDS},
      ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM property_inquiries pi WHERE pi.property_id=properties.id AND pi.interested_user_id=$2 AND pi.status='pending')) AS has_inquired,
      (SELECT jsonb_build_object('username',u.username,'avatar_data',to_jsonb(u)->>'avatar_data','created_at',u.created_at)
        FROM users u WHERE u.id=properties.current_owner_id AND u.is_active=TRUE) AS listing_account
    FROM properties WHERE code=$1 AND deleted_at IS NULL`, [code, req.user?.sub || null]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  res.json({ ok: true, data: serializeProperty(rows[0], req) });
}));

router.get('/:id', asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const { rows } = await pool.query(`SELECT ${FIELDS},
    ($2::int IS NOT NULL AND EXISTS (SELECT 1 FROM property_inquiries pi WHERE pi.property_id=properties.id AND pi.interested_user_id=$2 AND pi.status='pending')) AS has_inquired
    FROM properties WHERE id=$1 AND deleted_at IS NULL`, [id, req.user?.sub || null]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ' } });
  res.json({ ok: true, data: serializeProperty(rows[0], req) });
}));

const UPSERT = `WITH geom AS (
  SELECT
    CASE WHEN $7::jsonb IS NULL THEN NULL ELSE
      ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($7::text),4326)),3))::geometry(MultiPolygon,4326)
    END AS boundary,
    CASE WHEN $11::jsonb IS NULL THEN NULL ELSE
      ST_SetSRID(ST_GeomFromGeoJSON($11::text),4326)::geometry(Point,4326)
    END AS selected_location
)
INSERT INTO properties(code,owner_name,address,area,type,price,location,boundary,description,document_status,created_by,current_owner_id,listing_status)
SELECT $1,$2,$3,COALESCE($4,ROUND(ST_Area(boundary::geography)::numeric,2)),$5,$6,
       CASE WHEN boundary IS NULL THEN selected_location ELSE ST_PointOnSurface(boundary)::geometry(Point,4326) END,boundary,$8,$9,$10,$10,$12
FROM geom WHERE boundary IS NULL OR (NOT ST_IsEmpty(boundary) AND ST_IsValid(boundary))
RETURNING ${FIELDS}`;

router.post('/bulk', requireAuth, requireRole('Admin'), asyncRoute(async (req, res) => {
  const properties = req.body?.properties;
  if (!Array.isArray(properties) || !properties.length || properties.length > 500) throw badRequest('properties phải là mảng từ 1 đến 500 hồ sơ');
  const validated = properties.map(readProperty);
  const codes = new Set();
  for (const property of validated) {
    if (codes.has(property.code.toLowerCase())) throw badRequest(`Mã hồ sơ ${property.code} bị lặp trong request`);
    codes.add(property.code.toLowerCase());
  }
  const client = await pool.connect();
  const savedProperties = [];
  try {
    await client.query('BEGIN');
    for (const property of validated) {
      if (property.boundary) {
        const existing = await client.query('SELECT id,deleted_at FROM properties WHERE lower(code)=lower($1)', [property.code]);
        if (existing.rows[0]?.deleted_at) throw badRequest(`Mã ${property.code} thuộc hồ sơ đã lưu trữ và không thể nhập lại.`);
        const boundaryChecks = await inspectBoundary(client, property.boundary, existing.rows[0]?.id ?? null);
        const failures = boundaryChecks.checks.filter((check) => check.status === 'fail');
        if (failures.length) throw Object.assign(new Error(failures.map((check) => check.message).join(' ')), { status: 400, code: 'BOUNDARY_VALIDATION_FAILED' });
      }
      const upsert = await client.query(`${UPSERT.replace('RETURNING', 'ON CONFLICT(code) DO UPDATE SET owner_name=EXCLUDED.owner_name,address=EXCLUDED.address,area=EXCLUDED.area,type=EXCLUDED.type,price=EXCLUDED.price,location=EXCLUDED.location,boundary=EXCLUDED.boundary,description=EXCLUDED.description,document_status=EXCLUDED.document_status,updated_at=now() WHERE properties.deleted_at IS NULL RETURNING')}`,
      [property.code,property.owner_name,property.address,property.area,property.type,property.price,property.boundary ? JSON.stringify(property.boundary) : null,property.description,property.document_status,req.user.sub,property.location ? JSON.stringify(property.location) : null,property.listing_status]);
      if (!upsert.rows[0]) throw badRequest(`Mã ${property.code} thuộc hồ sơ đã lưu trữ và không thể nhập lại.`);
      savedProperties.push(upsert.rows[0]);
    }
    await client.query('COMMIT');
    await recordAudit(req, { action: 'bulk_upsert', entityType: 'property', entityId: null, summary: `Nhập/cập nhật ${validated.length} hồ sơ`, metadata: { count: validated.length } });
    const versions = await registerPropertyVersions(savedProperties);
    const blockchain = {
      confirmed: versions.filter((item) => item.status === 'confirmed').length,
      failed: versions.filter((item) => item.status === 'failed').length,
      syncRequired: versions.filter((item) => item.status === 'sync_required').length,
      results: versions.map(({ code, status, txHash, version, message }) => ({
        code, status, ...(txHash ? { txHash } : {}),
        ...(version?.chain_version ? { chainVersion: version.chain_version } : {}),
        ...(message ? { message } : {}),
      })),
    };
    res.json({ ok: true, data: { upserted: validated.length, blockchain } });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}));

router.post('/', requireAuth, asyncRoute(async (req, res) => {
  const property = readProperty(req.body);
  const duplicate = await pool.query('SELECT id FROM properties WHERE lower(code)=lower($1) AND deleted_at IS NULL', [property.code]);
  if (duplicate.rows[0]) return res.status(409).json({ ok: false, error: { code: 'PROPERTY_EXISTS', message: 'Mã hồ sơ đã tồn tại. Hãy mở hồ sơ trong mục Hồ sơ của tôi để chỉnh sửa.' } });
  if (property.boundary) {
    const validation = await inspectBoundary(pool, property.boundary);
    const failures = validation.checks.filter((check) => check.status === 'fail');
    if (failures.length) throw Object.assign(new Error(failures.map((check) => check.message).join(' ')), { status: 400, code: 'BOUNDARY_VALIDATION_FAILED' });
  }
  const { rows } = await pool.query(UPSERT, [property.code, property.owner_name, property.address, property.area, property.type, property.price, property.boundary ? JSON.stringify(property.boundary) : null,property.description,property.document_status,req.user.sub,property.location ? JSON.stringify(property.location) : null,property.listing_status]);
  if (!rows[0]) return res.status(400).json({ ok: false, error: { code: 'INVALID_GEOMETRY', message: 'Ranh giới rỗng hoặc không tạo được polygon hợp lệ' } });
  const blockchain = await registerPropertyVersion(rows[0]);
  await recordAudit(req, { action: 'create', entityType: 'property', entityId: rows[0].id, summary: `Tạo hồ sơ ${rows[0].code}`, metadata: { code: rows[0].code } });
  res.status(201).json({ ok: true, data: { ...rows[0], blockchain } });
}));

router.post('/:id/inquiries', requireAuth, asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const propertyResult = await client.query(`SELECT id,code,current_owner_id,listing_status FROM properties
      WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [id]);
    const property = propertyResult.rows[0];
    if (!property) {
      await client.query('ROLLBACK');
      return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
    }
    if (property.listing_status !== 'open') {
      await client.query('ROLLBACK');
      const sold = property.listing_status === 'sold';
      return res.status(409).json({ ok: false, error: { code: sold ? 'LISTING_SOLD' : 'LISTING_CLOSED', message: sold ? 'Hồ sơ đã bán, không nhận yêu cầu mua.' : 'Hồ sơ hiện không mở bán.' } });
    }
    if (property.current_owner_id == null) {
      await client.query('ROLLBACK');
      return res.status(409).json({ ok: false, error: { code: 'LISTING_OWNER_UNAVAILABLE', message: 'Hồ sơ chưa được gắn với tài khoản người đăng.' } });
    }
    if (property.current_owner_id === req.user.sub) {
      await client.query('ROLLBACK');
      return res.status(403).json({ ok: false, error: { code: 'OWN_LISTING', message: 'Bạn không thể gửi yêu cầu quan tâm cho hồ sơ của mình.' } });
    }
    const inserted = await client.query(`INSERT INTO property_inquiries(property_id,interested_user_id)
      VALUES($1,$2) ON CONFLICT(property_id,interested_user_id) DO UPDATE
      SET status='pending',created_at=now() WHERE property_inquiries.status='declined' RETURNING id,created_at`, [id, req.user.sub]);
    let inquiry = inserted.rows[0];
    if (!inquiry) {
      const existing = await client.query("SELECT id,created_at FROM property_inquiries WHERE property_id=$1 AND interested_user_id=$2 AND status='pending'", [id, req.user.sub]);
      inquiry = existing.rows[0];
    }
    await client.query('COMMIT');
    return res.status(inserted.rowCount ? 201 : 200).json({ ok: true, data: { sent: true, alreadySent: !inserted.rowCount, propertyCode: property.code, created_at: inquiry.created_at } });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}));

router.delete('/:id/inquiries', requireAuth, asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const { rowCount } = await pool.query('DELETE FROM property_inquiries WHERE property_id=$1 AND interested_user_id=$2', [id, req.user.sub]);
  res.json({ ok: true, data: { cancelled: rowCount > 0, alreadyCancelled: rowCount === 0 } });
}));

router.post('/:id/transfers', requireAuth, asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const buyerId = number(req.body?.buyer_user_id, 'buyer_user_id', { required: true, min: 1, integer: true });
  const chain = await blockchainUpgrade.status();
  if (!chain.connected || !chain.transferReady || !chain.registrarAuthorized) return res.status(503).json({ok:false,error:{code:'TRANSFER_CONTRACT_NOT_READY',message:!chain.transferReady?'Contract chuyển nhượng V2 chưa sẵn sàng trên Hardhat local.':'Backend signer chưa có quyền registrar; hãy cấp quyền trong contract mới.'}});
  const client = await pool.connect();
  let property;
  let transfer;
  let sellerWallet;
  let buyerWallet;
  try {
    await client.query('BEGIN');
    const result = await client.query(`SELECT id,code,current_owner_id,listing_status FROM properties
      WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [id]);
    property = result.rows[0];
    if (!property) { await client.query('ROLLBACK'); return res.status(404).json({ ok:false,error:{code:'NOT_FOUND',message:'Không tìm thấy hồ sơ.'} }); }
    if (property.current_owner_id !== req.user.sub) { await client.query('ROLLBACK'); return res.status(403).json({ ok:false,error:{code:'NOT_OWNER',message:'Chỉ tài khoản đang quản lý hồ sơ mới được đề nghị chuyển.'} }); }
    if (property.listing_status !== 'open') { await client.query('ROLLBACK'); return res.status(409).json({ ok:false,error:{code:'LISTING_NOT_OPEN',message:'Chỉ hồ sơ đang Mở bán mới chuyển được.'} }); }
    if (buyerId === req.user.sub) { await client.query('ROLLBACK'); return res.status(400).json({ ok:false,error:{code:'INVALID_BUYER',message:'Không thể chuyển hồ sơ cho chính mình.'} }); }
    const walletResult = await client.query(`SELECT users.id,COALESCE(verified_user_wallets.wallet_address,users.wallet_address) AS wallet_address,
        verified_user_wallets.verified_at AS wallet_verified_at FROM users LEFT JOIN verified_user_wallets ON verified_user_wallets.user_id=users.id
      WHERE users.id=ANY($1::int[])`, [[req.user.sub,buyerId]]);
    const seller = walletResult.rows.find((user) => Number(user.id) === Number(req.user.sub));
    const buyer = walletResult.rows.find((user) => Number(user.id) === Number(buyerId));
    if (!seller?.wallet_verified_at || !buyer?.wallet_verified_at || !seller.wallet_address || !buyer.wallet_address) { await client.query('ROLLBACK'); return res.status(409).json({ok:false,error:{code:'WALLET_LINK_REQUIRED',message:'Người bán và người mua cần tự liên kết, xác minh ví MetaMask trước.'}}); }
    sellerWallet=seller.wallet_address; buyerWallet=buyer.wallet_address;
    const inquiry = await client.query("SELECT 1 FROM property_inquiries WHERE property_id=$1 AND interested_user_id=$2 AND status='pending'", [id,buyerId]);
    if (!inquiry.rowCount) { await client.query('ROLLBACK'); return res.status(400).json({ ok:false,error:{code:'BUYER_HAS_NOT_INQUIRED',message:'Chỉ có thể chọn người đã gửi yêu cầu mua hồ sơ.'} }); }
    const key = await blockchainUpgrade.propertyKey(client,id);
    const inserted = await client.query(`INSERT INTO property_transfers(property_id,seller_user_id,buyer_user_id,status,chain_status,property_key)
      VALUES($1,$2,$3,'pending_buyer','awaiting_wallet',$4) RETURNING *`, [id,req.user.sub,buyerId,key]);
    transfer = inserted.rows[0];
    const transferKey=`0x${crypto.randomBytes(32).toString('hex')}`;
    const operationId=blockchainUpgrade.opaqueId();
    await client.query(`UPDATE property_transfers SET transfer_key=$2,operation_id=$3,chain_id=$4,contract_address=$5,deployment_id=$6 WHERE id=$1`,
      [transfer.id,transferKey,operationId,chain.chainId,chain.transferAddress,chain.deploymentId]);
    transfer.transfer_key=transferKey; transfer.operation_id=operationId; transfer.property_key=key;
    await client.query(`INSERT INTO blockchain_operations(operation_id,operation_type,property_id,transfer_id,actor_user_id,chain_id,contract_address,deployment_id)
      VALUES($1,'propose',$2,$3,$4,$5,$6,$7)`, [operationId,id,transfer.id,req.user.sub,chain.chainId,chain.transferAddress,chain.deploymentId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    if (error.code === '23505') return res.status(409).json({ok:false,error:{code:'TRANSFER_PENDING',message:'Đã có đề nghị chuyển hồ sơ đang chờ xác nhận.'}});
    throw error;
  } finally { client.release(); }
  let managerInitialization;
  const initializationOperation=blockchainUpgrade.opaqueId();
  await pool.query(`INSERT INTO blockchain_operations(operation_id,operation_type,property_id,transfer_id,actor_user_id,chain_id,contract_address,deployment_id)
    VALUES($1,'initialize',$2,$3,$4,$5,$6,$7)`,[initializationOperation,id,transfer.id,req.user.sub,chain.chainId,chain.transferAddress,chain.deploymentId]);
  try {
    managerInitialization=await blockchainUpgrade.initializeManager(transfer.property_key,sellerWallet,async(txHash)=>{
      await pool.query(`UPDATE blockchain_operations SET tx_hash=$2,status='submitted',updated_at=now() WHERE operation_id=$1`,[initializationOperation,txHash]);
    });
    if(managerInitialization.initialized){
      await pool.query(`UPDATE blockchain_operations SET status='confirmed',block_number=$2,updated_at=now() WHERE operation_id=$1`,[initializationOperation,managerInitialization.blockNumber]);
      await pool.query('UPDATE property_chain_keys SET manager_initialized=TRUE WHERE property_id=$1',[id]);
    }else await pool.query('DELETE FROM blockchain_operations WHERE operation_id=$1',[initializationOperation]);
    await pool.query(`UPDATE property_transfers SET chain_status='awaiting_wallet',chain_message=NULL WHERE id=$1`,[transfer.id]);
  }
  catch (error) {
    await pool.query(`UPDATE property_transfers SET chain_message=$2,sync_status='sync_required' WHERE id=$1`,[transfer.id,'Khởi tạo ví quản lý chưa hoàn tất; hãy thử lại thao tác đề nghị.']).catch(()=>{});
    await pool.query(`UPDATE blockchain_operations SET status=CASE WHEN tx_hash IS NULL THEN 'failed' ELSE 'sync_required' END,
      error_message='Khởi tạo ví quản lý cần được kiểm tra lại.',updated_at=now() WHERE operation_id=$1`,[initializationOperation]).catch(()=>{});
    return res.status(409).json({ok:false,error:{code:'CHAIN_MANAGER_INIT_FAILED',message:`${error.message||'Không khởi tạo được ví quản lý trên contract.'} Đề nghị được giữ lại; hãy thử lại từ trang yêu cầu mua.`}});
  }
  await recordAudit(req,{action:'transfer_offer',entityType:'property',entityId:id,summary:`Đề nghị chuyển hồ sơ ${property.code}`,metadata:{transferId:transfer.id,buyerUserId:buyerId}});
  res.status(201).json({ok:true,data:{transfer:{id:transfer.id,status:'pending_buyer',operationId:transfer.operation_id.trim(),transferKey:transfer.transfer_key.trim(),propertyKey:transfer.property_key.trim(),buyerWallet,actorAddress:sellerWallet,expiresAt:null},managerInitialization,blockchain:{chainId:chain.chainId,contractAddress:chain.transferAddress,deploymentId:chain.deploymentId,abi:blockchainUpgrade.TRANSFER_ABI}}});
}));

router.put('/:id', requireAuth, requirePropertyWrite, asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const existing = await pool.query('SELECT listing_status FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]);
  if (!existing.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ' } });
  const property = readProperty(req.body, { allowSold: existing.rows[0].listing_status === 'sold' });
  if (property.boundary) {
    const validation = await inspectBoundary(pool, property.boundary, id);
    const failures = validation.checks.filter((check) => check.status === 'fail');
    if (failures.length) throw Object.assign(new Error(failures.map((check) => check.message).join(' ')), { status: 400, code: 'BOUNDARY_VALIDATION_FAILED' });
  }
  const { rows } = await pool.query(`UPDATE properties SET code=$2,owner_name=$3,address=$4,area=CASE WHEN $8::jsonb IS NOT NULL THEN ROUND(ST_Area(ST_SetSRID(ST_GeomFromGeoJSON($8::text),4326)::geography)::numeric,2) ELSE COALESCE($5,area) END,type=$6,price=$7,description=$9,document_status=$10,listing_status=$14,
    boundary=CASE WHEN $8::jsonb IS NULL THEN boundary ELSE ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($8::text),4326)),3))::geometry(MultiPolygon,4326) END,
    location=CASE WHEN $8::jsonb IS NOT NULL THEN ST_PointOnSurface(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($8::text),4326)),3)))::geometry(Point,4326)
      WHEN $11::jsonb IS NOT NULL THEN ST_SetSRID(ST_GeomFromGeoJSON($11::text),4326)::geometry(Point,4326) ELSE location END,
    updated_at=now() WHERE id=$1 AND deleted_at IS NULL AND ($12::boolean OR current_owner_id=$13) RETURNING ${FIELDS}`, [id,property.code,property.owner_name,property.address,property.area,property.type,property.price,property.boundary ? JSON.stringify(property.boundary) : null,property.description,property.document_status,property.location ? JSON.stringify(property.location) : null,req.user.role==='Admin',req.user.sub,property.listing_status]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ' } });
  const blockchain = await registerPropertyVersion(rows[0]);
  await recordAudit(req, { action: 'update', entityType: 'property', entityId: rows[0].id, summary: `Cập nhật hồ sơ ${rows[0].code}`, metadata: { code: rows[0].code } });
  res.json({ ok: true, data: { ...rows[0], blockchain } });
}));

router.delete('/:id', requireAuth, requirePropertyWrite, asyncRoute(async (req, res) => {
  const id = number(req.params.id, 'id', { required: true, min: 1, integer: true });
  const { rows } = await pool.query('UPDATE properties SET deleted_at=now(),updated_at=now() WHERE id=$1 AND deleted_at IS NULL AND ($2::boolean OR current_owner_id=$3) RETURNING id,code', [id,req.user.role==='Admin',req.user.sub]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ đang hoạt động' } });
  await recordAudit(req, { action: 'delete', entityType: 'property', entityId: id, summary: `Lưu trữ hồ sơ ${rows[0].code}`, metadata: { code: rows[0].code, softDeleted: true } });
  res.json({ ok: true, data: { id, code: rows[0].code, deleted: true, softDeleted: true } });
}));

module.exports = router;
