# Map-First Property Explorer Implementation Plan

> **For agentic workers:** This plan is being executed inline in this session.

**Goal:** Replace the welcome landing page with a public, map-first property explorer and account-aware record tools.

**Architecture:** Reuse the existing Leaflet map and PostGIS queries. Add additive ownership/favorites/recents storage, public read-only property and image access, ownership-scoped writes, and a backend Nominatim proxy. Keep PDF and write endpoints authenticated.

**Tech Stack:** React, Leaflet, Express, PostgreSQL/PostGIS, Hardhat, Nominatim.

**Spec:** `PRODUCT.md` and the user's annotated screenshot and confirmed requirements in this conversation.

## Global Constraints

- Do not edit `.env`, recreate the database, or delete Docker volumes.
- Public visitors may read full property fields and images, but never PDFs.
- Assign the 100 existing sample properties to Admin `aaaa` using an additive, repeatable migration.
- Ordinary users can write only their own records; Admin can manage all records.
- Favorites and signed-in recent views sync through PostgreSQL; guest recent views use browser storage and merge/deduplicate on sign-in.
- Geocode only on explicit submit; rate-limit Nominatim usage to its public service policy.
- The area filter uses 2025 Hanoi communes/wards. Keep the existing click-to-set radius center.
- Legal/help/contact routes display “Đang cập nhật”.

## Review Focus

- Public API responses and image access must not expose PDFs or mutation capabilities.
- A user must not read or edit another user's private management data.
- Existing 100 records must be assigned exactly once and migration reruns must not duplicate data.
- Guest recent history must deduplicate when merged into the signed-in account.
- Failed/empty geocoding must leave map state usable and show a clear message.

---

### Task 1: Add owner, favorite, and recent-view storage

**Files:** `db/01_schema.sql`, `backend/src/migrate.js`, migration SQL if the repository migration pattern supports a separate file.

- [x] Add nullable property creator foreign key and idempotent favorites/recent-view tables.
- [x] Assign unowned active properties to account `aaaa` once, when that active Admin exists.
- [x] Preserve existing property, version, and audit data; use one PostgreSQL transaction for the additive migration.

### Task 2: Add public reads and owner-scoped writes

**Files:** `backend/src/server.js`, `backend/src/routes/properties.js`, `backend/src/routes/attachments.js`, shared query helpers as needed.

- [x] Allow unauthenticated read of property fields, GIS filters/statistics, and image files only.
- [x] Keep PDF reads and all mutations authenticated.
- [x] Allow User create/edit/archive only for their own records; keep Admin access to all.

### Task 3: Add account lists and guest-history merge

**Files:** new backend saved/recent routes, `frontend/src/lib` state helpers, auth callback/session entry.

- [x] Add authenticated APIs for saved properties and recent views.
- [x] Store guest recent views in the browser.
- [x] On sign-in, merge guest recents into the account without duplicate property entries and preserve their order.

### Task 4: Add address geocoding

**Files:** new backend geocoding route/service; map search component/state.

- [x] Query Nominatim only after form submit, with an identifying user agent, cache, and serialized one-request-per-second limit.
- [x] On result, center map and display a temporary address marker; preserve property markers.
- [x] Handle no result/provider errors without blocking map browsing.

### Task 5: Replace landing with map-first explorer

**Files:** `frontend/src/App.jsx`, `frontend/src/pages/GISMapPage.jsx`, new focused components, navigation/styles.

- [x] Make `/` open the map, with search and filters at the top.
- [x] Open selected property details in the left panel, with a save action gated by sign-in.
- [x] Add account navigation for personal records, recents, and saved records.
- [x] Filter by 2025 commune/ward and retain existing radius behavior.
- [x] Add responsive behavior and “Đang cập nhật” policy/help/contact routes.

### Task 6: Update usage documentation

**Files:** `README.md`, `API.md`, relevant report/test-case status docs.

- [x] Document public reads, user ownership, saved/recent sync, Nominatim search limits, and private PDFs.
- [ ] Record runtime verification after the user chooses a safe time to restart the backend (migration runs at startup).

## Runtime verification pending

No backend restart, database migration execution, browser interaction, test suite, or frontend build was run during implementation. The next backend start runs the additive migration; confirm its “Database migration complete.” output, load `/`, sign in as `aaaa`, and exercise the new UI/API before treating the feature as verified. Existing `.env` and Docker data were left intact.
