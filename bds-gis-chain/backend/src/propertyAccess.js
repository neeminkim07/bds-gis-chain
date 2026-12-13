const pool = require('./db');

function requirePropertyWrite(req, res, next) {
  if (req.user?.role === 'Admin') return next();
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ ok: false, message: 'ID hồ sơ không hợp lệ', error: { code: 'INVALID_ID', message: 'ID hồ sơ không hợp lệ' } });
  pool.query('SELECT created_by FROM properties WHERE id=$1 AND deleted_at IS NULL', [id])
    .then(({ rows }) => {
      if (!rows[0]) return res.status(404).json({ ok: false, message: 'Không tìm thấy hồ sơ', error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ' } });
      if (rows[0].created_by !== req.user?.sub) return res.status(403).json({ ok: false, message: 'Bạn chỉ có thể chỉnh sửa hồ sơ do mình tạo', error: { code: 'FORBIDDEN', message: 'Bạn chỉ có thể chỉnh sửa hồ sơ do mình tạo' } });
      return next();
    })
    .catch(next);
}

module.exports = { requirePropertyWrite };
