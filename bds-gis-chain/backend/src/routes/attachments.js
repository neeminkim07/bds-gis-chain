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

async function propertyForWriter(req, id) {
  const { rows } = await pool.query('SELECT id,image_path,doc_path,current_owner_id FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw Object.assign(new Error('Không tìm thấy hồ sơ.'), { status: 404, code: 'NOT_FOUND' });
  if (req.user.role !== 'Admin' && rows[0].current_owner_id !== req.user.sub) {
    throw Object.assign(new Error('Bạn không còn quyền quản lý tệp của hồ sơ này.'), { status: 403, code: 'FORBIDDEN' });
  }
  return rows[0];
}

function attachmentId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw Object.assign(new Error('ID hồ sơ không hợp lệ.'), { status: 400, code: 'INVALID_ID' });
  return id;
}

function sendImage(filename, res, next) {
  if (!filename || !/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(filename)) {
    return res.status(404).json({ ok: false, error: { code: 'FILE_NOT_FOUND', message: 'Không tìm thấy ảnh.' } });
  }
  const fullPath = path.join(uploadDirectory, filename);
  if (!fs.existsSync(fullPath)) return res.status(404).json({ ok: false, error: { code: 'FILE_NOT_FOUND', message: 'Ảnh không còn trên máy chủ.' } });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', ({ '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(filename).toLowerCase()]));
  res.setHeader('Content-Disposition', 'inline');
  return res.sendFile(fullPath, (error) => { if (error && !res.headersSent) next(error); });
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
  const property = await pool.query('SELECT id,image_path,doc_path,current_owner_id FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]);
  if (!property.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  if (req.user.role !== 'Admin' && property.rows[0].current_owner_id !== req.user.sub) return res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Bạn không còn quyền quản lý tệp của hồ sơ này.' } });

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

router.get('/:id/attachments/images', asyncRoute(async (req, res) => {
  const id = attachmentId(req.params.id);
  const [property, images] = await Promise.all([
    pool.query('SELECT image_path FROM properties WHERE id=$1 AND deleted_at IS NULL', [id]),
    pool.query('SELECT id,filename,created_at FROM property_images WHERE property_id=$1 ORDER BY id', [id]),
  ]);
  if (!property.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy hồ sơ.' } });
  const data = [
    ...(property.rows[0].image_path ? [{ id: null, legacy: true, url: `/api/properties/${id}/attachments/image` }] : []),
    ...images.rows.map((image) => ({ id: image.id, legacy: false, url: `/api/properties/${id}/attachments/images/${image.id}`, created_at: image.created_at })),
  ];
  res.json({ ok: true, data });
}));

router.post('/:id/attachments/images', requireAuth, asyncRoute(async (req, res) => {
  const id = attachmentId(req.params.id);
  const property = await propertyForWriter(req, id);
  const count = await pool.query('SELECT COUNT(*)::int AS count FROM property_images WHERE property_id=$1', [id]);
  const existingCount = Number(count.rows[0]?.count || 0) + (property.image_path ? 1 : 0);
  if (existingCount >= 10) return res.status(400).json({ ok: false, error: { code: 'IMAGE_LIMIT', message: 'Mỗi hồ sơ có thể có tối đa 10 ảnh.' } });
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const limit = 10 * 1024 * 1024;
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    req.resume();
    return res.status(413).json({ ok: false, error: { code: 'FILE_TOO_LARGE', message: 'Mỗi ảnh tối đa 10 MB.' } });
  }
  const data = await readBody(req, limit);
  const file = validateAttachment('image', contentType, data);
  await fs.promises.mkdir(uploadDirectory, { recursive: true });
  const filename = `${crypto.randomUUID()}${file.extension}`;
  const fullPath = path.join(uploadDirectory, filename);
  await fs.promises.writeFile(fullPath, data, { flag: 'wx' });
  let galleryImage;
  try {
    galleryImage = (await pool.query('INSERT INTO property_images(property_id,filename) VALUES($1,$2) RETURNING id,filename,created_at', [id, filename])).rows[0];
    await pool.query('UPDATE properties SET updated_at=now() WHERE id=$1 AND deleted_at IS NULL', [id]);
    res.status(201).json({ ok: true, data: { ...galleryImage, url: `/api/properties/${id}/attachments/images/${galleryImage.id}` } });
  } catch (error) {
    if (galleryImage) await pool.query('DELETE FROM property_images WHERE id=$1', [galleryImage.id]).catch(() => {});
    await fs.promises.unlink(fullPath).catch(() => {});
    throw error;
  }
}));

router.delete('/:id/attachments/image', requireAuth, asyncRoute(async (req, res) => {
  const id = attachmentId(req.params.id);
  const property = await propertyForWriter(req, id);
  if (!property.image_path) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Hồ sơ chưa có ảnh này.' } });
  await pool.query('UPDATE properties SET image_path=NULL,updated_at=now() WHERE id=$1', [id]);
  if (/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(property.image_path)) await fs.promises.unlink(path.join(uploadDirectory, property.image_path)).catch(() => {});
  res.json({ ok: true, data: { property_id: id, deleted: true } });
}));

router.delete('/:id/attachments/images/:imageId', requireAuth, asyncRoute(async (req, res) => {
  const id = attachmentId(req.params.id);
  const imageId = attachmentId(req.params.imageId);
  await propertyForWriter(req, id);
  const deleted = await pool.query('DELETE FROM property_images WHERE id=$1 AND property_id=$2 RETURNING filename', [imageId, id]);
  if (!deleted.rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy ảnh trong hồ sơ.' } });
  if (/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(deleted.rows[0].filename)) await fs.promises.unlink(path.join(uploadDirectory, deleted.rows[0].filename)).catch(() => {});
  await pool.query('UPDATE properties SET updated_at=now() WHERE id=$1', [id]);
  res.json({ ok: true, data: { property_id: id, image_id: imageId, deleted: true } });
}));

router.get('/:id/attachments/images/:imageId', asyncRoute(async (req, res, next) => {
  const id = attachmentId(req.params.id);
  const imageId = attachmentId(req.params.imageId);
  const { rows } = await pool.query(`SELECT pi.filename FROM property_images pi
    JOIN properties p ON p.id=pi.property_id AND p.deleted_at IS NULL
    WHERE pi.id=$1 AND pi.property_id=$2`, [imageId, id]);
  if (!rows[0]) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Không tìm thấy ảnh trong hồ sơ.' } });
  return sendImage(rows[0].filename, res, next);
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
  if (req.params.kind === 'image') return sendImage(filename, res, next);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', req.params.kind === 'image' ? ({ '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(filename)]) : 'application/pdf');
  res.setHeader('Content-Disposition', req.params.kind === 'image' ? 'inline' : 'attachment');
  res.sendFile(fullPath, (error) => { if (error && !res.headersSent) next(error); });
}));

module.exports = router;
