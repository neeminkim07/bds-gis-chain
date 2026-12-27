// Run manually against a development database after migrations.
const path = require('path');
const fs = require('fs');
const pool = require('../src/db');
const { hashPassword } = require('../src/auth');

const usernames = [1, 2, 3, 4, 5].map(i => 'datdemo0' + i);
async function main() {
  if (process.env.NODE_ENV === 'production') throw Error('Không chạy dữ liệu mẫu ở môi trường production.');
  const file = path.resolve(__dirname, '../../data/properties.land-demo.geojson');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const features = data.features;
  if (data.type !== 'FeatureCollection' || !Array.isArray(features) || features.length !== 100 ||
      new Set(features.map(f => f.properties?.code)).size !== 100 ||
      features.some(f => !/^LAND-DEMO-[0-9]{3}$/.test(f.properties?.code || '') ||
        ![1,2,3,4,5].includes(f.properties.owner_index) ||
        !['Polygon','MultiPolygon'].includes(f.geometry?.type)) ||
      [1,2,3,4,5].some(i => features.filter(f => f.properties.owner_index === i).length !== 20)) {
    throw Error('GeoJSON mẫu không hợp lệ.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE properties, users IN SHARE ROW EXCLUSIVE MODE');
    const users = (await client.query('SELECT id,username,role,is_active FROM users WHERE lower(username)=ANY($1::text[])', [usernames])).rows;
    const codes = features.map(f => f.properties.code);
    const existing = (await client.query('SELECT code,created_by,current_owner_id,deleted_at FROM properties WHERE code=ANY($1::text[])', [codes])).rows;
    const byName = new Map(users.map(u => [u.username, u]));
    const byCode = new Map(existing.map(p => [p.code, p]));
    if (users.length === 5 && users.every(u => u.role === 'User' && u.is_active) &&
        existing.length === 100 && features.every(f => {
          const p = byCode.get(f.properties.code), u = byName.get(usernames[f.properties.owner_index - 1]);
          return p && u && !p.deleted_at && p.created_by === u.id && p.current_owner_id === u.id;
        })) {
      await client.query('COMMIT');
      console.log('100 hồ sơ mẫu đã tồn tại và đúng chủ. Không thay đổi dữ liệu.');
      return;
    }
    if (users.length || existing.length) throw Error('Tên tài khoản hoặc mã hồ sơ đã tồn tại và bộ mẫu không đầy đủ/đã thay đổi. Dừng để tránh ghi đè.');
    const password = process.env.LAND_DEMO_PASSWORD;
    if (!password || password.length < 12) throw Error('Đặt LAND_DEMO_PASSWORD dài ít nhất 12 ký tự trước khi tạo tài khoản.');
    const ids = [];
    for (const name of usernames) {
      const hash = await hashPassword(password);
      const r = await client.query("INSERT INTO users(username,password_hash,role) VALUES($1,$2,'User') RETURNING id", [name,hash]);
      ids.push(r.rows[0].id);
    }
    for (const f of features) {
      const p = f.properties, index = p.owner_index - 1;
      const r = await client.query(`WITH g AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1::text),4326) geom)
        INSERT INTO properties(code,created_by,current_owner_id,owner_name,address,area,type,price,location,boundary,description)
        SELECT $2,$3,$3,$4,$5,ROUND(ST_Area(geom::geography)::numeric,2),'land',$6,
          ST_PointOnSurface(geom),ST_Multi(geom),$7 FROM g
        WHERE ST_IsValid(geom) AND NOT ST_IsEmpty(geom)
        AND NOT EXISTS(SELECT 1 FROM properties old WHERE old.boundary IS NOT NULL
          AND ST_Area(ST_Intersection(old.boundary,geom)::geography)>0.1) RETURNING id`,
        [JSON.stringify(f.geometry),p.code,ids[index],usernames[index],p.address,p.price,p.description]);
      if (r.rowCount !== 1) throw Error('Ranh giới không hợp lệ hoặc chồng lấn ' + p.code);
    }
    await client.query('COMMIT');
    console.log('Đã tạo 5 tài khoản và 100 hồ sơ mẫu, mỗi tài khoản 20 hồ sơ.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
