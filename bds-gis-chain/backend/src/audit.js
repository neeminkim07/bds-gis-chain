const pool = require('./db');

async function recordAudit(req, { action, entityType, entityId = null, summary, metadata = {} }) {
  try {
    await pool.query(`INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,summary,metadata)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [req.user?.sub || null, action, entityType, entityId == null ? null : String(entityId), summary, JSON.stringify(metadata)]);
  } catch (error) {
    console.error('Audit log write failed:', error.code || 'unknown error');
  }
}

module.exports = { recordAudit };
