const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pool = require('../db');
const { requireAuth } = require('../auth');
const { validateAttachment } = require('../propertyFiles');

const router = express.Router();
const uploadDirectory = path.resolve(__dirname, '../../uploads');
const columns = { image: 'image_path', document: 'doc_path' };

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

async function readBody(req, limit) {
  // Giới hạn ngay khi stream để request vượt dung lượng không bị giữ hết trong RAM.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw Object.assign(new Error(`Tệp vượt quá giới hạn ${limit / (1024 * 1024)} MB.`), { status: 413, code: 'FILE_TOO_LARGE' });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

router.put('/:id/attachments/:kind', requireAuth, asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const column = Object.hasOwn(columns, req.params.kind) ? columns[req.params.kind] : null;
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID hồ sơ không hợp lệ.' } });
  if (!column) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Loại tệp không tồn tại.' } });
  const property = await pool.query('SELECT id,image_path,doc_path,created_by FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]);
  if (!property.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  if (req.user.role !== 'Admin' && property.rows[0].created_by !== req.user.sub) return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Bạn chỉ có thể cập nhật tệp của hồ sơ do mình tạo.' } });

  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const limit = req.params.kind === 'image' ? 10 * 1024 * 1024 : 20 * 1024 * 1024;
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    req.resume();
    return res.status(413).json({ ok: false, error: { code: 'FILE_TOO_LARGE', message: `Tệp vượt quá giới hạn ${limit / (1024 * 1024)} MB.` } });
  }
  const data = await readBody(req, limit);
  const file = validateAttachment(req.params.kind, contentType, data);
  await fs.promises.mkdir(uploadDirectory, { recursive: true });
  const filename = `${crypto.randomUUID()}${file.extension}`;
  const fullPath = path.join(uploadDirectory, filename);
  await fs.promises.writeFile(fullPath, data, { flag: 'wx' });
  try {
    const saved = await pool.query(`UPDATE properties SET ${column}=$1,updated_at=now() WHERE id=$2 AND deleted_at IS NULL RETURNING id`, [filename, id]);
    if (!saved.rowCount) throw Object.assign(new Error('Không tìm thấy hồ sơ đang hoạt động.'), { status: 404, code: 'NOT_FOUND' });
  } catch (error) {
    await fs.promises.unlink(fullPath).catch(() => {});
    throw error;
  }
  const oldFilename = property.rows[0][column];
  if (oldFilename && /^[a-f0-9-]+\.(jpg|png|webp|pdf)$/i.test(oldFilename)) {
    await fs.promises.unlink(path.join(uploadDirectory, oldFilename)).catch(() => {});
  }
  res.status(201).json({ ok: true, data: { property_id: id, kind: req.params.kind, filename, size: data.length } });
}));

router.get('/:id/attachments/:kind', asyncRoute(async (req, res, next) => {
  const id = Number(req.params.id);
  const column = Object.hasOwn(columns, req.params.kind) ? columns[req.params.kind] : null;
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID hồ sơ không hợp lệ.' } });
  if (!column) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Loại tệp không tồn tại.' } });
  if (req.params.kind === 'document' && !req.user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Đăng nhập để tải tài liệu đính kèm.' } });
  const { rows } = await pool.query(`SELECT ${column} AS filename FROM properties WHERE id=$1 AND deleted_at IS NULL`, [id]);
  const filename = rows[0]?.filename;
  if (!filename) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hồ sơ chưa có tệp này.' } });
  if (!/^[a-f0-9-]+\.(jpg|png|webp|pdf)$/i.test(filename)) return res.status(404).json({ ok: false, error: { code: 'FILE_NOT_FOUND', message: 'Không tìm thấy tệp đính kèm.' } });
  const fullPath = path.join(uploadDirectory, filename);
  if (!fs.existsSync(fullPath)) return res.status(404).json({ ok: false, error: { code: 'FILE_NOT_FOUND', message: 'Tệp đính kèm không còn trên máy chủ.' } });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', req.params.kind === 'image' ? ({ '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(filename)]) : 'application/pdf');
  res.setHeader('Content-Disposition', req.params.kind === 'image' ? 'inline' : 'attachment');
  res.sendFile(fullPath, (error) => { if (error && !res.headersSent) next(error); });
}));

module.exports = router;
