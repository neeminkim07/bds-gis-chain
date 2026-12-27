# Backend API

Base URL: `http://localhost:4000/api`. JSON success responses use `{ "ok": true, "data": ... }`. Public reads include health, authentication, property reads, GIS reads, geocoding, and property images; write and account endpoints require `Authorization: Bearer <token>` unless noted. Tokens expire after one hour. Registration assigns the `User` role; an operator must promote an account to `Admin` directly in PostgreSQL.

## Authentication

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | PostgreSQL/PostGIS health and property count |
| POST | `/auth/register` | Register with username, optional email, and password |
| POST | `/auth/login` | Login by username or email and receive a token |
| GET | `/auth/me` | Return identity from the bearer token |
| PATCH | `/auth/me` | Update the current username and/or email |
| PATCH | `/auth/me/avatar` | Set or remove a PNG/JPG/WebP profile picture (max 2 MB) |
| PATCH | `/auth/me/password` | Change password after verifying the current password |
| GET | `/users?page=1&limit=50&q=...` | List accounts (Admin only; no password fields) |
| POST | `/users` | Create an account (Admin only; password is hashed) |
| PATCH | `/users/:id` | Edit account, role, wallet, or active status (Admin only) |
| DELETE | `/users/:id` | Delete account (Admin only) |

Passwords must be 12–128 characters and are stored as salted scrypt hashes. `JWT_SECRET` must contain at least 32 characters and is read from `backend/.env`.

The profile update body accepts `username` and optionally `email`; send `email: null` to clear an email address. Omitted email is preserved. Avatar updates accept `{ "avatar": "data:image/png;base64,..." }`; send `{ "avatar": null }` to remove it. Password changes accept `{ "currentPassword": "...", "newPassword": "..." }`. Passwords must be 12–128 characters.

Admin user creation accepts `username`, `password`, optional `email`, `role`, and `wallet_address`. Admin updates accept `username`, `email`, `role`, `wallet_address`, and/or `is_active`. The current account cannot demote, disable, or delete itself; the final active Admin cannot be demoted, disabled, or deleted. Disabling an account immediately blocks login and protected API requests.

## Properties

Property reads and GIS analysis reads are public. Token is optional for public property reads so responses can include `can_edit`. A signed-in user may create a property and update/archive/upload attachments for their own properties; Admin may manage all properties. Bulk import and reference-layer administration require Admin.

| Method | Path | Purpose |
|---|---|---|
| GET | `/properties?page=1&limit=20` | List, search, filter, and paginate |
| GET | `/properties/by-code/:code` | Read the complete public property record by property code |
| GET | `/properties/:id` | Read a property by numeric ID |
| POST | `/properties` | Create a property (signed-in user; creator is recorded) |
| POST | `/properties/bulk` | Upsert 1–500 properties atomically (Admin) |
| PUT | `/properties/:id` | Update a property (creator or Admin) |
| POST | `/properties/:id/inquiries` | Send interest in an open listing (signed-in account; one request per account/listing) |
| DELETE | `/properties/:id/inquiries` | Cancel the signed-in account's own purchase inquiry |
| PUT | `/properties/:id/attachments/image` or `/document` | Upload an image or PDF (creator or Admin; raw request body) |
| GET | `/properties/:id/attachments/images` | List the legacy cover image and gallery images |
| POST | `/properties/:id/attachments/images` | Add one image to the property's gallery (repeat for multiple images) |
| GET/DELETE | `/properties/:id/attachments/images/:imageId` | Read or remove one gallery image |
| DELETE | `/properties/:id/attachments/image` | Remove the legacy cover image |
| GET | `/properties/:id/attachments/image` | Read an image (public) |
| GET | `/properties/:id/attachments/document` | Read a PDF (signed-in user or Admin) |
| DELETE | `/properties/:id` | Archive a property (creator or Admin) |

`GET /properties/by-code/:code` includes a public `listing_account` object for the active account that created the property (`username`, `avatar_data`, and `created_at`). It does not expose the account email, password data, or wallet details.

Additional filters include `mine=1` (signed-in account only) and `region=<code-or-name>` (matches properties inside a `study_area` feature).

List filters: `q` searches code and address; `type`, `area_min`, `area_max`, `price_min`, `price_max`, `page`, and `limit` are optional. `limit` is 1–100. Create/update JSON uses `code`, `address`, `type`, optional `owner_name`, `area`, `price`, `description`, `document_status`, `listing_status` (`open` or `closed`, default `closed`), GeoJSON `boundary`, and GeoJSON Point `location`. `open` is shown as “Mở bán”; `closed` as “Không bán”; `sold` as “Đã bán” and can only be set by the buyer accepting a transfer. Sold properties remain stored and visible to the current account manager in their property list and direct detail/verification pages, but are excluded from public map listings, radius/intersection results, and regional map counts. Only `open` accepts inquiries. The point uses WGS84/EPSG:4326 coordinates in `[longitude, latitude]` order and lets a user place a property on the map without drawing a parcel outline. A boundary uses Polygon/MultiPolygon in the same coordinate system; when provided, its point-on-surface is used as the location. A property needs either `area` or `boundary`. Bulk upsert validates the full array before one transaction; matching codes are updated and unrelated database rows are kept. After the database commit, the backend registers one chain version per imported property in order. A chain failure does not undo the import; the response includes per-code status and counts for confirmed, failed, and database-sync-required versions.

### Buyer transfer workflow

- `POST /api/auth/wallet/challenge`, then `POST /api/auth/wallet/verify` (authenticated): create a one-time five-minute message and verify MetaMask `personal_sign`; the signed-in user links their own address. Admin-entered legacy addresses are not verified.
- `GET /api/verify/config` (authenticated): return local chain, V2 contract addresses and ABIs for MetaMask transactions.
- `POST /api/properties/:id/transfers` (authenticated current owner): JSON `{ "buyer_user_id": 123 }`. Both parties need verified wallets and the chosen buyer needs an inquiry. Creates a prepared operation; the seller must sign the proposal before the listing is closed.
- `GET /api/account/transfers/pending` (authenticated): on-chain confirmed offers waiting for the current buyer.
- `POST /api/account/transfers/:id/prepare` with `{ "action": "propose"|"accept"|"reject"|"cancel"|"expire" }`: authorize the actor and persist a pending operation before MetaMask opens. `propose` resumes an existing offer awaiting the seller signature.
- `POST /api/account/transfers/:id/submit` with `{ "operationId", "txHash" }`: persist the wallet transaction hash before waiting for its receipt.
- `POST /api/account/transfers/:id/sync` with `{ "operationId", "txHash" }`: verify receipt, contract, event and signer, then apply the PostgreSQL state transition. Safe to retry.
- `GET /api/account/blockchain-operations/pending` (authenticated): submitted transfer transactions available for retry from another signed-in session.
- `GET /api/account/transfers/sold` (authenticated): completed transfers for the current seller.

Offers expire after seven days by block timestamp. Acceptance, rejection, cancellation and expiry permanently close that offer; the seller can create a new one with a fresh random key. The expiry contract call is permissionless; any signed-in account can use any MetaMask address to record it, with the receipt checked against the transaction sender. PostgreSQL changes current manager and listing status only after the matching acceptance receipt is verified. The resulting property version is still backend-signed. This transfers management of the application record, not legal land title or land-use rights.

Bulk response `data.blockchain` has `confirmed`, `failed`, and `syncRequired` counts plus a `results` array keyed by `code`. Each result includes its `status` and, when available, `txHash`, `chainVersion`, or an explanatory `message`.

## GIS

| Method | Path | Purpose |
|---|---|---|
| GET | `/gis/radius?lon=...&lat=...&radius_m=...` | Find properties by radius |
| POST | `/gis/intersects` | Find boundaries intersecting `{ "geometry": ... }` |
| POST | `/gis/area` | Calculate square meters and optional difference from `entered_area_m2` |
| GET | `/gis/statistics` | Summary, counts by type, and counts by `study_area` feature |

Radius and area values use meters and square meters. Spatial calculations use PostGIS geography for distance and area. Regional counts use each feature in a `study_area` layer and assign a property by `ST_Covers(region.geom, property.location)`. Region labels use `region_name`, `name`, or `region_code` in that order. Points on a region boundary count as covered.

`POST /gis/area` accepts optional `entered_area_m2` and returns `calculated_area_m2`, `entered_area_m2`, and signed `difference_m2` (`calculated - entered`).

## Import

From `backend/`, run `npm run import -- [path/to/file.geojson]`. The importer validates the complete FeatureCollection before writing, accepts Polygon and MultiPolygon, and wraps all upserts in one transaction. Invalid input or a database error rolls back the whole import. The repeatable schema in `db/01_schema.sql` preserves existing rows and migrates existing Polygon boundaries to MultiPolygon in place.

The property management page reads and writes property records through this API. GIS reference layers and the blockchain verification endpoints below use persisted backend data.

## Attachments

Upload with `PUT /api/properties/:id/attachments/image` or `/document`. The image route remains available for compatibility as a single legacy cover image. For a gallery, repeat `POST /api/properties/:id/attachments/images` once per image; a property can have up to 10 images total, including its legacy cover image. Send raw file bytes, not JSON or multipart data. Set `Content-Type` to `image/jpeg`, `image/png`, `image/webp`, or `application/pdf`. Each image is limited to 10 MB; PDFs to 20 MB. The backend checks file signatures, stores randomized filenames under `backend/uploads/`, and stores gallery filenames in `property_images`; the legacy image and PDF continue to use `image_path` and `doc_path`. The creator or Admin can upload or delete images; gallery images are public and PDFs require sign-in.

## Account lists and geocoding

| Method | Path | Purpose |
|---|---|---|
| GET | `/account/saved` | List saved properties for the current account |
| PUT/DELETE | `/account/saved/:code` | Save or remove a property |
| GET | `/account/recent` | List recently viewed properties for the current account |
| PUT/DELETE | `/account/recent/:code` | Record a view or remove it from recent history |
| POST | `/account/recent/merge` | Merge up to 100 guest recent codes after sign-in |
| GET | `/account/inquiries/received` | List inquiries for properties created by the current account |
| GET | `/geocode?q=...` | Explicit address/road lookup through Nominatim; returns up to five candidate places; optional `viewbox=west,north,east,south&bounded=1` limits results to a map area |

Saved/recent endpoints require a bearer token. Guest recent codes live only in that browser's localStorage. The geocoder sends no autocomplete requests; its public Nominatim use is rate-limited in-process. The map search suggests local property records while typing and calls the geocoder only after an explicit search submission when no property record matches.

Inquiries also require a bearer token. The body for `POST /properties/:id/inquiries` is empty; it returns `201` for a new request and `200` with `alreadySent: true` for a repeat. A closed listing, the creator's own listing, or a listing without an account owner is rejected. `DELETE /properties/:id/inquiries` removes only the signed-in account's inquiry for that property and is safe to repeat. The received list is scoped to properties whose `created_by` matches the current account; inquiry identity and timestamp remain in PostgreSQL and are not written to Blockchain.

Example new inquiry response: `{ "ok": true, "data": { "sent": true, "alreadySent": false, "propertyCode": "BDS001", "created_at": "..." } }`.

## Reference layers and boundary validation

The property editor uses `POST /gis/validate-boundary` to check a proposed boundary. Property creation and updates also validate the supplied boundary. Validation excludes the edited property from overlap checks. The response reports individual checks, including unknown results when reference data is missing.

For development, `npm run seed:land-demo` in `backend` loads the illustrative dataset described in `data/README.md`. It requires `LAND_DEMO_PASSWORD` for initial account creation.

| Method | Path | Purpose |
|---|---|---|
| GET | `/gis/layers` | List configured reference layers and feature counts |
| GET | `/gis/layers/:id/features` | Return one layer as a GeoJSON FeatureCollection |
| GET | `/gis/layers/:id/boundary` | Dissolve a `study_area` layer to one province/city outline |
| POST | `/gis/layers` | Import a reference GeoJSON layer (Admin; up to 1,000 features) |
| DELETE | `/gis/layers/:id` | Remove a reference layer (Admin) |
| POST | `/gis/validate-boundary` | Check a proposed polygon against configured layers and existing parcels |

Import bodies contain `name`, `layer_type` (`water`, `restricted`, `study_area`, `road`), `source`, boolean `is_synthetic`, and `feature_collection`. Water/restricted/study-area layers accept Polygon or MultiPolygon; road layers accept LineString or MultiLineString. Coordinates are interpreted as WGS84/EPSG:4326. Only imported geometry is used for spatial validation; basemap imagery is not a data source. Missing water or study-area layers produce `unknown` checks, not a pass. Water/restricted intersections, invalid/empty geometry, and parcel overlaps prevent saving. A road farther than 50 m is a warning for manual review, not a legal or cadastral conclusion.

## Blockchain verification

| Method | Path | Purpose |
|---|---|---|
| GET | `/verify/status` | Report RPC, chain, contract, and backend writer authorization |
| GET | `/verify/config` | Return the local chain and V2 contract configuration/ABIs for authenticated MetaMask flows |
| GET | `/verify/properties?q=...` | List properties with latest database version information |
| GET | `/verify/ledger?page=1&limit=25&q=...` | Search the property version ledger (Admin only; up to 100 per page) |
| GET | `/verify/:code` | Hash current normalized record and compare with the latest on-chain hash |
| POST | `/verify/register/:id` | Register the current property hash (Admin only) |
| POST | `/verify/sync/:id` | Restore latest on-chain version metadata to PostgreSQL when the transaction succeeded but the database write failed (Admin only) |
| POST | `/verify/operations/:operationId/sync` | Retry a V2 property version from its stored transaction hash or operation event (property manager, related transfer parties, or Admin) |
| GET | `/audit?limit=50&action=...` | Read recent activity events (Admin only; up to 100) |

`CONTRACT_ADDRESS`/`deployed-address.json` continues to identify legacy `PropertyRegistry`. V2 reads addresses from ignored local `contracts/deployment-upgrade.local.json` (or optional `VERSION_V2_CONTRACT_ADDRESS` and `TRANSFER_CONTRACT_ADDRESS`). New property edits write salted commitments with the backend signer; retry rows store the snapshot, salt, contract, chain and operation id before the transaction. Old V1 history remains on V1 and is never re-registered into V2. New transfer events contain random opaque identifiers and status, while transaction sender and buyer/seller addresses remain public on chain. Detailed old/new values are restricted in the application to current managers, related transfer parties and Admin.

`property_versions.version` is the local database sequence; `chain_version` records the independent version number emitted by the contract. This preserves PostgreSQL history if the two sequences diverge after an interrupted transaction.

The audit endpoint records property changes, reference-layer changes, user administration, and blockchain registration/synchronization actions. Audit writes are best-effort and do not roll back an already completed business operation.
