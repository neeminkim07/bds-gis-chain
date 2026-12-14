const pool = require('./db');

async function migrate() {
  const client = await pool.connect();
  await client.query('BEGIN');
  try {
    await client.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS image_path VARCHAR(255)');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS doc_path VARCHAR(255)');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
    await client.query(`CREATE TABLE IF NOT EXISTS property_images (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      filename VARCHAR(255) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await client.query('CREATE INDEX IF NOT EXISTS idx_property_images_property ON property_images (property_id, id)');
    await client.query('CREATE INDEX IF NOT EXISTS idx_properties_active_updated ON properties (updated_at DESC, id) WHERE deleted_at IS NULL');
    await client.query('CREATE INDEX IF NOT EXISTS idx_properties_created_by ON properties (created_by, updated_at DESC) WHERE deleted_at IS NULL');
    await client.query(`CREATE TABLE IF NOT EXISTS app_migrations (
      version VARCHAR(120) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS saved_properties (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      saved_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, property_id)
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS recent_properties (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, property_id)
    )`);
    await client.query('CREATE INDEX IF NOT EXISTS idx_recent_properties_user_viewed ON recent_properties (user_id, last_viewed_at DESC)');

    const owner = await client.query("SELECT id FROM users WHERE lower(username)='aaaa' AND role='Admin' AND is_active=TRUE LIMIT 1");
    const seeded = await client.query('SELECT 1 FROM app_migrations WHERE version=$1', ['20261213_assign_sample_properties_to_aaaa']);
    if (owner.rows[0] && !seeded.rowCount) {
      await client.query('UPDATE properties SET created_by=$1 WHERE created_by IS NULL AND deleted_at IS NULL', [owner.rows[0].id]);
      await client.query('INSERT INTO app_migrations(version) VALUES($1)', ['20261213_assign_sample_properties_to_aaaa']);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  console.log('Database migration complete.');
}

migrate()
  .catch((error) => {
    console.error('Database migration failed:', error.code || 'unknown error');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
