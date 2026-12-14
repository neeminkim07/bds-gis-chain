const express = require('express');
const router = express.Router();
let lastRequestAt = 0;
let geocodeQueue = Promise.resolve();
const cache = new Map();

router.get('/', async (req, res, next) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 180) : '';
  if (query.length < 3) return res.status(400).json({ ok: false, message: 'Nhập ít nhất 3 ký tự địa chỉ.' });
  const viewbox = typeof req.query.viewbox === 'string' ? req.query.viewbox.trim() : '';
  let bounds = null;
  if (viewbox) {
    const values = viewbox.split(',').map(Number);
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value))
      || values[0] < -180 || values[0] > 180 || values[2] < -180 || values[2] > 180
      || values[1] < -90 || values[1] > 90 || values[3] < -90 || values[3] > 90
      || values[0] >= values[2] || values[1] <= values[3]) {
      return res.status(400).json({ ok: false, message: 'viewbox không hợp lệ.' });
    }
    bounds = values.join(',');
  }
  const cacheKey = `${query.toLocaleLowerCase('vi')}|${bounds || ''}|${req.query.bounded === '1' ? 'bounded' : ''}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json({ ok: true, data: cached });
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({
      q: query,
      format: 'jsonv2',
      limit: '5',
      'accept-language': 'vi',
      polygon_geojson: '1',
      polygon_threshold: '0.001',
      ...(bounds ? { viewbox: bounds } : {}),
      ...(bounds && req.query.bounded === '1' ? { bounded: '1' } : {}),
    }).toString();
    const request = geocodeQueue.then(async () => {
      const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      lastRequestAt = Date.now();
      return fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'GIS-CHAIN/1.0 (property map search)' }, signal: AbortSignal.timeout(8000) });
    });
    geocodeQueue = request.catch(() => {});
    const response = await request;
    if (!response.ok) throw Object.assign(new Error('Dịch vụ tìm địa chỉ tạm thời không khả dụng.'), { status: 502 });
    const results = (await response.json()).map((item) => {
      const geometry = item.geojson;
      const lineGeometry = geometry && ['LineString', 'MultiLineString'].includes(geometry.type) ? geometry : null;
      const lineCoordinates = lineGeometry?.type === 'LineString'
        ? (Array.isArray(lineGeometry.coordinates) ? lineGeometry.coordinates.length : 0)
        : (Array.isArray(lineGeometry?.coordinates) ? lineGeometry.coordinates : []).reduce((count, line) => count + (Array.isArray(line) ? line.length : 0), 0);
      return {
        lat: Number(item.lat),
        lon: Number(item.lon),
        display_name: item.display_name,
        geometry: lineCoordinates > 0 && lineCoordinates <= 12000 ? lineGeometry : null,
      };
    })
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
    if (results.length) {
      cache.set(cacheKey, results);
      if (cache.size > 250) cache.delete(cache.keys().next().value);
    }
    res.json({ ok: true, data: results });
  } catch (error) {
    next(error.status ? error : Object.assign(new Error('Không kết nối được dịch vụ tìm địa chỉ. Bản đồ vẫn dùng được; hãy thử lại.'), { status: 503, code: 'GEOCODING_UNAVAILABLE' }));
  }
});

module.exports = router;
