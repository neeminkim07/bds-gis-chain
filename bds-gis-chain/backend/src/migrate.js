const pool = require('./db');

async function migrate() {
  await pool.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS image_path VARCHAR(255)');
  await pool.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS doc_path VARCHAR(255)');
  await pool.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_properties_active_updated ON properties (updated_at DESC, id) WHERE deleted_at IS NULL');
  console.log('Database migration complete.');
}

migrate()
  .catch((error) => {
    console.error('Database migration failed:', error.code || 'unknown error');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
