const pool = require('./db');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

async function migrate() {
  const client = await pool.connect();
  await client.query('BEGIN');
  try {
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS image_path VARCHAR(255)');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS doc_path VARCHAR(255)');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
    await client.query('ALTER TABLE properties ADD COLUMN IF NOT EXISTS current_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
    await client.query("ALTER TABLE properties ADD COLUMN IF NOT EXISTS listing_status VARCHAR(10) NOT NULL DEFAULT 'closed'");
    await client.query(`DO $$ DECLARE constraint_definition text; BEGIN
      SELECT pg_get_constraintdef(oid) INTO constraint_definition FROM pg_constraint
        WHERE conname='properties_listing_status_check' AND conrelid='properties'::regclass;
      IF constraint_definition IS NOT NULL AND position('sold' IN constraint_definition)=0 THEN
        ALTER TABLE properties DROP CONSTRAINT properties_listing_status_check;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='properties_listing_status_check' AND conrelid='properties'::regclass) THEN
        ALTER TABLE properties ADD CONSTRAINT properties_listing_status_check CHECK (listing_status IN ('open','closed','sold'));
      END IF;
    END $$`);
    await client.query(`CREATE TABLE IF NOT EXISTS property_images (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      filename VARCHAR(255) NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await client.query('CREATE INDEX IF NOT EXISTS idx_property_images_property ON property_images (property_id, id)');
    await client.query('CREATE INDEX IF NOT EXISTS idx_properties_active_updated ON properties (updated_at DESC, id) WHERE deleted_at IS NULL');
    await client.query('CREATE INDEX IF NOT EXISTS idx_properties_created_by ON properties (created_by, updated_at DESC) WHERE deleted_at IS NULL');
    await client.query('CREATE INDEX IF NOT EXISTS idx_properties_current_owner ON properties (current_owner_id, updated_at DESC) WHERE deleted_at IS NULL');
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
    await client.query(`CREATE TABLE IF NOT EXISTS property_inquiries (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      interested_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','declined')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (property_id, interested_user_id)
    )`);
    await client.query("ALTER TABLE property_inquiries ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'pending'");
    await client.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='property_inquiries_status_check' AND conrelid='property_inquiries'::regclass) THEN
        ALTER TABLE property_inquiries ADD CONSTRAINT property_inquiries_status_check CHECK (status IN ('pending','declined'));
      END IF;
    END $$`);
    await client.query('CREATE INDEX IF NOT EXISTS idx_property_inquiries_property_created ON property_inquiries (property_id, created_at DESC)');
    await client.query(`CREATE TABLE IF NOT EXISTS property_transfers (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      seller_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      buyer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending_buyer' CHECK (status IN ('pending_buyer','completed','declined','cancelled')),
      chain_key VARCHAR(64) UNIQUE,
      chain_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (chain_status IN ('pending','confirmed','failed','sync_required')),
      chain_message TEXT,
      transfer_hash CHAR(64), chain_version BIGINT, tx_hash VARCHAR(80),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), responded_at TIMESTAMPTZ, completed_at TIMESTAMPTZ
    )`);
    await client.query('ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS chain_message TEXT');
    await client.query("CREATE UNIQUE INDEX IF NOT EXISTS idx_property_transfers_pending_property ON property_transfers (property_id) WHERE status='pending_buyer'");
    await client.query("CREATE INDEX IF NOT EXISTS idx_property_transfers_seller_completed ON property_transfers (seller_user_id, completed_at DESC) WHERE status='completed'");
    await client.query("CREATE INDEX IF NOT EXISTS idx_property_transfers_buyer_pending ON property_transfers (buyer_user_id, created_at DESC) WHERE status='pending_buyer'");

    const owner = await client.query("SELECT id FROM users WHERE lower(username)='aaaa' AND role='Admin' AND is_active=TRUE LIMIT 1");
    const seeded = await client.query('SELECT 1 FROM app_migrations WHERE version=$1', ['20261213_assign_sample_properties_to_aaaa']);
    if (owner.rows[0] && !seeded.rowCount) {
      await client.query('UPDATE properties SET created_by=$1,current_owner_id=$1 WHERE created_by IS NULL AND deleted_at IS NULL', [owner.rows[0].id]);
      await client.query('INSERT INTO app_migrations(version) VALUES($1)', ['20261213_assign_sample_properties_to_aaaa']);
    }
    const ownersBackfilled = await client.query('SELECT 1 FROM app_migrations WHERE version=$1', ['20261218_backfill_current_property_owner']);
    if (!ownersBackfilled.rowCount) {
      await client.query('UPDATE properties SET current_owner_id=created_by WHERE current_owner_id IS NULL AND created_by IS NOT NULL');
      await client.query('INSERT INTO app_migrations(version) VALUES($1)', ['20261218_backfill_current_property_owner']);
    }

    const blockchainUpgrade = await client.query('SELECT 1 FROM app_migrations WHERE version=$1', ['20261218_wallet_blockchain_upgrade']);
    if (!blockchainUpgrade.rowCount) {
      const upgradeSql = fs.readFileSync(path.resolve(__dirname, '../migrations/20261218_blockchain_upgrade.sql'), 'utf8');
      await client.query(upgradeSql);
      const { rows: keyRows } = await client.query(`SELECT p.id FROM properties p
        LEFT JOIN property_chain_keys k ON k.property_id=p.id WHERE k.property_id IS NULL ORDER BY p.id`);
      for (const row of keyRows) {
        const propertyKey = `0x${crypto.randomBytes(32).toString('hex')}`;
        await client.query('INSERT INTO property_chain_keys(property_id,property_key) VALUES($1,$2) ON CONFLICT(property_id) DO NOTHING', [row.id, propertyKey]);
      }
      await client.query('INSERT INTO app_migrations(version) VALUES($1)', ['20261218_wallet_blockchain_upgrade']);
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
