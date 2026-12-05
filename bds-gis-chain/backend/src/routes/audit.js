const express = require('express');
const pool = require('../db');
const { requireRole } = require('../auth');

const router = express.Router();
router.get('/', requireRole('Admin'), async (req, res, next) => {
  try {
    const rawLimit = Number(req.query.limit || 50);
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 50;
    const { rows } = await pool.query(`SELECT l.id,l.action,l.entity_type,l.entity_id,l.summary,l.metadata,l.created_at,
      u.username AS actor FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id
      ORDER BY l.created_at DESC,l.id DESC LIMIT $1`, [limit]);
    res.json({ ok: true, data: rows });
  } catch (error) { next(error); }
});

module.exports = router;
