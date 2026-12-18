-- Repeatable schema setup. Existing tables and rows are preserved.
CREATE EXTENSION IF NOT EXISTS postgis;

-- Users keep the existing username/password_hash/role contract. Email is
-- nullable for compatibility with pre-existing accounts created before email
-- was added; new registrations validate and store it when supplied.
CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(254),
    wallet_address VARCHAR(128),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    password_hash TEXT         NOT NULL,
    avatar_data   TEXT,
    role          VARCHAR(10)  NOT NULL DEFAULT 'User'
                  CHECK (role IN ('Admin', 'User')),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(254);
ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_address VARCHAR(128);
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
    ON users (lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
    ON users (lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS properties (
    id         SERIAL PRIMARY KEY,
    code       VARCHAR(20)   NOT NULL UNIQUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    current_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    owner_name VARCHAR(100),
    address    VARCHAR(255)  NOT NULL,
    area       NUMERIC(12,2) NOT NULL CHECK (area > 0),
    type       VARCHAR(20)   NOT NULL
               CHECK (type IN ('house', 'apartment', 'land', 'commercial')),
    price      NUMERIC(16,0) CHECK (price >= 0),
    location   geometry(Point, 4326),
    boundary   geometry(MultiPolygon, 4326),
    document_status VARCHAR(50) NOT NULL DEFAULT 'Chưa cung cấp',
    listing_status VARCHAR(10) NOT NULL DEFAULT 'closed',
    description TEXT,
    image_path VARCHAR(255),
    doc_path   VARCHAR(255),
    created_at TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ   NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);

ALTER TABLE properties ADD COLUMN IF NOT EXISTS document_status VARCHAR(50) NOT NULL DEFAULT 'Chưa cung cấp';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS listing_status VARCHAR(10) NOT NULL DEFAULT 'closed';
DO $$ DECLARE constraint_definition text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO constraint_definition FROM pg_constraint
    WHERE conname='properties_listing_status_check' AND conrelid='properties'::regclass;
  IF constraint_definition IS NOT NULL AND position('sold' IN constraint_definition)=0 THEN
    ALTER TABLE properties DROP CONSTRAINT properties_listing_status_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='properties_listing_status_check' AND conrelid='properties'::regclass) THEN
    ALTER TABLE properties ADD CONSTRAINT properties_listing_status_check CHECK (listing_status IN ('open','closed','sold'));
  END IF;
END $$;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS image_path VARCHAR(255);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS doc_path VARCHAR(255);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS current_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS property_images (
    id          SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    filename    VARCHAR(255) NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_property_images_property ON property_images (property_id, id);

-- Upgrade a previously created Polygon column in place. Rows are preserved.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM geometry_columns
    WHERE f_table_schema = current_schema()
      AND f_table_name = 'properties'
      AND f_geometry_column = 'boundary'
      AND type = 'POLYGON'
  ) THEN
    ALTER TABLE properties ALTER COLUMN boundary
      TYPE geometry(MultiPolygon, 4326)
      USING CASE WHEN boundary IS NULL THEN NULL
        ELSE ST_Multi(boundary)::geometry(MultiPolygon, 4326) END;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_properties_location_gist ON properties USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_properties_boundary_gist ON properties USING GIST (boundary);
CREATE INDEX IF NOT EXISTS idx_properties_type ON properties (type);
CREATE INDEX IF NOT EXISTS idx_properties_area ON properties (area);
CREATE INDEX IF NOT EXISTS idx_properties_active_updated ON properties (updated_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_created_by ON properties (created_by, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_properties_current_owner ON properties (current_owner_id, updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS app_migrations (
    version    VARCHAR(120) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saved_properties (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    saved_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, property_id)
);

CREATE TABLE IF NOT EXISTS recent_properties (
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    property_id    INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    last_viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_recent_properties_user_viewed ON recent_properties (user_id, last_viewed_at DESC);

CREATE TABLE IF NOT EXISTS property_inquiries (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    interested_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','declined')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (property_id, interested_user_id)
);
ALTER TABLE property_inquiries ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'pending';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='property_inquiries_status_check' AND conrelid='property_inquiries'::regclass) THEN
    ALTER TABLE property_inquiries ADD CONSTRAINT property_inquiries_status_check CHECK (status IN ('pending','declined'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_property_inquiries_property_created ON property_inquiries (property_id, created_at DESC);

CREATE TABLE IF NOT EXISTS property_transfers (
    id SERIAL PRIMARY KEY,
    property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    seller_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    buyer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'pending_buyer'
        CHECK (status IN ('pending_buyer','completed','declined','cancelled')),
    chain_key VARCHAR(64) UNIQUE,
    chain_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (chain_status IN ('pending','confirmed','failed','sync_required')),
    chain_message TEXT,
    transfer_hash CHAR(64),
    chain_version BIGINT,
    tx_hash VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    responded_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_property_transfers_pending_property
    ON property_transfers (property_id) WHERE status='pending_buyer';
CREATE INDEX IF NOT EXISTS idx_property_transfers_seller_completed
    ON property_transfers (seller_user_id, completed_at DESC) WHERE status='completed';
CREATE INDEX IF NOT EXISTS idx_property_transfers_buyer_pending
    ON property_transfers (buyer_user_id, created_at DESC) WHERE status='pending_buyer';

CREATE TABLE IF NOT EXISTS property_versions (
    id          SERIAL PRIMARY KEY,
    property_id INTEGER     NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    version     INTEGER     NOT NULL CHECK (version >= 1),
    data_json   JSONB       NOT NULL,
    data_hash   CHAR(64)    NOT NULL,
    tx_hash     VARCHAR(80),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (property_id, version)
);
ALTER TABLE property_versions ADD COLUMN IF NOT EXISTS chain_version INTEGER CHECK (chain_version IS NULL OR chain_version >= 1);
CREATE INDEX IF NOT EXISTS idx_versions_property ON property_versions (property_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_versions_chain ON property_versions (property_id, chain_version) WHERE chain_version IS NOT NULL;

-- Optional reference layers used to validate parcel geometry. These are
-- explicitly imported datasets, not geometry inferred from the basemap tiles.
CREATE TABLE IF NOT EXISTS reference_layers (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    layer_type  VARCHAR(24) NOT NULL CHECK (layer_type IN ('water', 'restricted', 'study_area', 'road')),
    source      VARCHAR(255) NOT NULL,
    is_synthetic BOOLEAN NOT NULL DEFAULT FALSE,
    created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reference_features (
    id          BIGSERIAL PRIMARY KEY,
    layer_id    INTEGER NOT NULL REFERENCES reference_layers(id) ON DELETE CASCADE,
    geom        geometry(Geometry, 4326) NOT NULL,
    properties  JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_reference_features_geom ON reference_features USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_reference_features_layer ON reference_features (layer_id);

CREATE TABLE IF NOT EXISTS audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    actor_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action      VARCHAR(32) NOT NULL,
    entity_type VARCHAR(32) NOT NULL,
    entity_id   VARCHAR(80),
    summary     VARCHAR(255) NOT NULL,
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
