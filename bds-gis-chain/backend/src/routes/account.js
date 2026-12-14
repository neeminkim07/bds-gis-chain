const express = require('express');
const pool = require('../db');
const router = express.Router();

const propertyFields = `p.id,p.code,p.address,p.owner_name,p.area,p.type,p.price,p.image_path,p.created_at,p.updated_at,
  ST_AsGeoJSON(p.location)::json AS location,ST_AsGeoJSON(p.boundary)::json AS boundary`;

router.get('/saved', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT ${propertyFields},s.saved_at AS activity_at FROM saved_properties s
      JOIN properties p ON p.id=s.property_id WHERE s.user_id=$1 AND p.deleted_at IS NULL ORDER BY s.saved_at DESC`, [req.user.sub]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

router.put('/saved/:code', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`INSERT INTO saved_properties(user_id,property_id)
      SELECT $1,id FROM properties WHERE code=$2 AND deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET saved_at=now() RETURNING property_id`, [req.user.sub, req.params.code]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy hồ sơ.' });
    res.json({ ok: true, data: { saved: true } });
  } catch (error) { next(error); }
});

router.delete('/saved/:code', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM saved_properties s USING properties p WHERE s.property_id=p.id AND s.user_id=$1 AND p.code=$2', [req.user.sub, req.params.code]);
    res.json({ ok: true, data: { saved: false } });
  } catch (error) { next(error); }
});

router.get('/recent', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT ${propertyFields},r.last_viewed_at AS activity_at FROM recent_properties r
      JOIN properties p ON p.id=r.property_id WHERE r.user_id=$1 AND p.deleted_at IS NULL
      ORDER BY r.last_viewed_at DESC LIMIT 100`, [req.user.sub]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

router.post('/recent/merge', async (req, res, next) => {
  try {
    const codes = Array.isArray(req.body?.codes) ? [...new Set(req.body.codes.filter((code) => typeof code === 'string').slice(0, 100))] : [];
    if (codes.length) await pool.query(`INSERT INTO recent_properties(user_id,property_id,last_viewed_at)
      SELECT $1,p.id,now() - ((incoming.ordinality - 1) * interval '1 second')
      FROM unnest($2::text[]) WITH ORDINALITY AS incoming(code,ordinality)
      JOIN properties p ON p.code=incoming.code AND p.deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET last_viewed_at=GREATEST(recent_properties.last_viewed_at,EXCLUDED.last_viewed_at)`, [req.user.sub, codes]);
    res.json({ ok: true, data: { merged: codes.length } });
  } catch (error) { next(error); }
});

router.put('/recent/:code', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`INSERT INTO recent_properties(user_id,property_id)
      SELECT $1,id FROM properties WHERE code=$2 AND deleted_at IS NULL
      ON CONFLICT(user_id,property_id) DO UPDATE SET last_viewed_at=now() RETURNING property_id`, [req.user.sub, req.params.code]);
    if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy hồ sơ.' });
    res.json({ ok: true, data: { recorded: true } });
  } catch (error) { next(error); }
});

router.delete('/recent/:code', async (req, res, next) => {
  try {
    await pool.query(`DELETE FROM recent_properties r USING properties p
      WHERE r.property_id=p.id AND r.user_id=$1 AND p.code=$2`, [req.user.sub, req.params.code]);
    res.json({ ok: true, data: { removed: true } });
  } catch (error) { next(error); }
});

module.exports = router;
