-- Side tables are used instead of ALTERing the legacy users/property_versions
-- tables, which may be owned by a different PostgreSQL role in existing installs.
CREATE TABLE IF NOT EXISTS verified_user_wallets (
  user_id INTEGER PRIMARY KEY,
  wallet_address CHAR(42) NOT NULL UNIQUE,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS wallet_link_challenges (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  nonce CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wallet_challenges_user ON wallet_link_challenges(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS property_chain_keys (
  property_id INTEGER PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  property_key CHAR(66) NOT NULL UNIQUE,
  manager_initialized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE property_chain_keys ALTER COLUMN property_key TYPE CHAR(66);

CREATE TABLE IF NOT EXISTS property_version_chain_metadata (
  version_id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL,
  chain_id NUMERIC(78,0),
  contract_address CHAR(42),
  contract_version VARCHAR(32),
  deployment_id CHAR(66),
  block_number BIGINT,
  log_index INTEGER,
  operation_id CHAR(66) UNIQUE,
  data_salt CHAR(66),
  chain_commitment CHAR(66)
);
CREATE INDEX IF NOT EXISTS idx_property_version_chain_metadata_property
  ON property_version_chain_metadata(property_id,version_id);

CREATE TABLE IF NOT EXISTS blockchain_deployments (
  chain_id NUMERIC(78,0) NOT NULL,
  genesis_hash CHAR(66),
  contract_address CHAR(42) NOT NULL,
  contract_type VARCHAR(48) NOT NULL,
  deployment_id CHAR(66),
  deployed_at TIMESTAMPTZ,
  PRIMARY KEY (chain_id, contract_address, deployment_id)
);

ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS transfer_key CHAR(66);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS property_key CHAR(66);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS operation_id CHAR(66);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS proposal_tx_hash VARCHAR(80);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS response_tx_hash VARCHAR(80);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS chain_id NUMERIC(78,0);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS contract_address CHAR(42);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS deployment_id CHAR(66);
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS block_number BIGINT;
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS log_index INTEGER;
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE property_transfers ADD COLUMN IF NOT EXISTS sync_status VARCHAR(24) NOT NULL DEFAULT 'synced';

ALTER TABLE property_transfers DROP CONSTRAINT IF EXISTS property_transfers_status_check;
ALTER TABLE property_transfers ADD CONSTRAINT property_transfers_status_check
  CHECK (status IN ('pending_buyer','completed','declined','cancelled','expired','legacy_pending'));
ALTER TABLE property_transfers DROP CONSTRAINT IF EXISTS property_transfers_chain_status_check;
ALTER TABLE property_transfers ADD CONSTRAINT property_transfers_chain_status_check
  CHECK (chain_status IN ('pending','confirmed','failed','sync_required','awaiting_wallet','legacy_unverified','expired'));
ALTER TABLE property_transfers DROP CONSTRAINT IF EXISTS property_transfers_sync_status_check;
ALTER TABLE property_transfers ADD CONSTRAINT property_transfers_sync_status_check
  CHECK (sync_status IN ('synced','pending','sync_required','failed'));

UPDATE property_transfers SET status='legacy_pending',chain_status='legacy_unverified'
  WHERE status='pending_buyer' AND transfer_key IS NULL;
DROP INDEX IF EXISTS idx_property_transfers_pending_property;
CREATE UNIQUE INDEX IF NOT EXISTS idx_property_transfers_pending_property
  ON property_transfers (property_id) WHERE status='pending_buyer';

CREATE TABLE IF NOT EXISTS blockchain_operations (
  operation_id CHAR(66) PRIMARY KEY,
  operation_type VARCHAR(24) NOT NULL CHECK (operation_type IN ('version','initialize','propose','accept','reject','cancel','expire')),
  property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
  transfer_id INTEGER REFERENCES property_transfers(id) ON DELETE SET NULL,
  actor_user_id INTEGER,
  chain_id NUMERIC(78,0),
  contract_address CHAR(42),
  deployment_id CHAR(66),
  tx_hash VARCHAR(80) UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'awaiting_wallet'
    CHECK (status IN ('awaiting_wallet','submitted','confirmed','sync_required','failed','expired')),
  block_number BIGINT,
  log_index INTEGER,
  snapshot_json JSONB,
  data_hash CHAR(64),
  data_salt CHAR(66),
  chain_commitment CHAR(66),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE blockchain_operations ADD COLUMN IF NOT EXISTS snapshot_json JSONB;
ALTER TABLE blockchain_operations ADD COLUMN IF NOT EXISTS data_hash CHAR(64);
ALTER TABLE blockchain_operations ADD COLUMN IF NOT EXISTS data_salt CHAR(66);
ALTER TABLE blockchain_operations ADD COLUMN IF NOT EXISTS chain_commitment CHAR(66);
CREATE INDEX IF NOT EXISTS idx_blockchain_operations_pending
  ON blockchain_operations(status, updated_at) WHERE status IN ('submitted','sync_required');
