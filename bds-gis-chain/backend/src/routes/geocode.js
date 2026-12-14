const express = require('express');
const router = express.Router();
let lastRequestAt = 0;
let geocodeQueue = Promise.resolve();
const cache = new Map();

router.get('/', async (req, res, next) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 180) : '';
  if (query.length < 3) return res.status(400).json({ ok: false, message: 'Nhập ít nhất 3 ký tự địa chỉ.' });
  const cached = cache.get(query.toLocaleLowerCase('vi'));
  if (cached) return res.json({ ok: true, data: cached });
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5' }).toString();
    const request = geocodeQueue.then(async () => {
      const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      lastRequestAt = Date.now();
      return fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'GIS-CHAIN/1.0 (property map search)' }, signal: AbortSignal.timeout(8000) });
    });
    geocodeQueue = request.catch(() => {});
    const response = await request;
    if (!response.ok) throw Object.assign(new Error('Dịch vụ tìm địa chỉ tạm thời không khả dụng.'), { status: 502 });
    const results = (await response.json()).map((item) => ({ lat: Number(item.lat), lon: Number(item.lon), display_name: item.display_name }))
      .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
    if (results.length) {
      cache.set(query.toLocaleLowerCase('vi'), results);
      if (cache.size > 250) cache.delete(cache.keys().next().value);
    }
    res.json({ ok: true, data: results });
  } catch (error) {
    next(error.status ? error : Object.assign(new Error('Không kết nối được dịch vụ tìm địa chỉ. Bản đồ vẫn dùng được; hãy thử lại.'), { status: 503, code: 'GEOCODING_UNAVAILABLE' }));
  }
});

module.exports = router;
