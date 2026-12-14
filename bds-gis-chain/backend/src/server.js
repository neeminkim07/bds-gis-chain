const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const pool = require('./db');
const authRoutes = require('./routes/auth');
const propertyRoutes = require('./routes/properties');
const attachmentRoutes = require('./routes/attachments');
const gisRoutes = require('./routes/gis');
const userRoutes = require('./routes/users');
const verifyRoutes = require('./routes/verify');
const auditRoutes = require('./routes/audit');
const { optionalAuth, requireAuth } = require('./auth');
const accountRoutes = require('./routes/account');
const geocodeRoutes = require('./routes/geocode');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/geocode', geocodeRoutes);

app.get('/api/health', async (req, res) => {
  try {
    // Câu truy vấn có tham số/không tham số đều đi qua pool; ở đây chỉ cần hỏi phiên bản
    const { rows } = await pool.query(
      'SELECT PostGIS_Version() AS postgis, (SELECT COUNT(*)::int FROM properties WHERE deleted_at IS NULL) AS properties'
    );
    res.json({ ok: true, ...rows[0] });
  } catch (err) {
    console.error('Health check failed:', err.code || 'unknown error');
    res.status(500).json({
      ok: false,
      message: 'Không kết nối được database hoặc chưa chạy schema',
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Không kết nối được database hoặc chưa chạy schema' },
    });
  }
});

// Public property/map reads use optional auth; write handlers enforce ownership.
app.use('/api/properties', optionalAuth, attachmentRoutes);
app.use('/api/properties', optionalAuth, propertyRoutes);
app.use('/api/gis', optionalAuth, gisRoutes);

// Keep health checks public; protect account data and all administrative APIs.
app.use('/api', requireAuth);
app.use('/api/account', accountRoutes);
app.use('/api/users', userRoutes);
app.use('/api/verify', verifyRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api', (_req, res) => res.status(404).json({
  ok: false,
  message: 'API endpoint không tồn tại',
  error: { code: 'NOT_FOUND', message: 'API endpoint không tồn tại' },
}));

// In production, serve the Vite build from Express so direct navigation to
// client routes (for example /api-docs or /gis) returns the SPA entry point.
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
const frontendIndex = path.join(frontendDist, 'index.html');
if (fs.existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.sendFile(frontendIndex);
  });
}

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    const message = 'Request body không phải JSON hợp lệ';
    return res.status(400).json({ ok: false, message, error: { code: 'INVALID_JSON', message } });
  }
  if (err.code === '23505') {
    const message = 'Mã hồ sơ hoặc thông tin tài khoản đã tồn tại';
    return res.status(409).json({ ok: false, message, error: { code: 'CONFLICT', message } });
  }
  if ([400, 404, 413, 502, 503].includes(err.status) || ['23514', '22P02', '22003', 'XX000', '23001'].includes(err.code)) {
    const status = [400, 404, 413, 502, 503].includes(err.status) ? err.status : 400;
    const message = [400, 404, 413, 502, 503].includes(err.status) ? err.message : 'Dữ liệu không hợp lệ theo quy tắc hoặc hình học PostGIS';
    return res.status(status).json({ ok: false, message, error: { code: err.code || 'INVALID_DATA', message } });
  }
  const configured = err.code === 'CONFIG_ERROR';
  if (!configured) console.error('API request failed:', err.code || err.message || 'unknown error');
  const message = configured ? err.message : 'Có lỗi máy chủ, vui lòng thử lại sau';
  return res.status(configured ? 500 : 500).json({ ok: false, message, error: { code: configured ? 'CONFIG_ERROR' : 'INTERNAL_ERROR', message } });
});

const PORT = process.env.PORT || 4000;
async function startServer() {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS property_images (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      filename VARCHAR(255) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS idx_property_images_property ON property_images (property_id, id)');
  } catch (error) {
    console.error('Không thể kiểm tra bảng thư viện ảnh:', error.code || 'database unavailable');
  }
  app.listen(PORT, () => console.log(`Backend chạy tại http://localhost:${PORT}`));
}

startServer();
