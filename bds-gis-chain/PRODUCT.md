# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Visitors search and browse property records on a map without an account.
- Signed-in users save interesting records and create/manage their own records.
- Admins manage the sample catalogue and all user records.

## Product Purpose

Provide a map-first way to find Hanoi property records by address, property type, administrative area, and radius, inspect record details, save records, and manage user-owned listings.

## Positioning

Property records are shown with their mapped location and can be checked against append-only blockchain hashes. The hash supports integrity checking; it does not prove legal ownership.

## Operating Context

- The landing route opens the map and supports public read access.
- Hanoi's 2025 commune/ward boundaries are used for the administrative-area filter.
- Address search uses Nominatim when the visitor submits a query; the map moves to the returned location.
- Radius search reuses the existing map-click center interaction.
- Registered users' saved and recently viewed records sync through PostgreSQL across devices. Guest recent views stay in browser storage and merge without duplicates after sign-in.

## Capabilities and Constraints

- Guests can read full property record fields and view property images. PDF attachments remain private. Missing images render as an empty image area.
- A registered user can create and manage records linked to that account; Admins can manage all records.
- The 100 existing sample records belong to Admin account `aaaa`.
- Terms, privacy, help, and contact pages display “Đang cập nhật”.
- Existing PostgreSQL data and `.env` files must be preserved. Schema changes must be additive and idempotent.
- Nominatim queries are submitted explicitly; do not geocode on every keystroke.

## Brand Commitments

- Product name: GIS-CHAIN.
- The supplied annotated map screenshot and Google Maps / quyhoach.hanoi.vn are interaction and layout references.
- Preserve the existing GIS basemap options and 2025 administrative boundary data.

## Evidence on Hand

- `data/hanoi_wards_2025.geojson`: 126 Hanoi communes/wards; administrative boundaries, not cadastral parcel boundaries.
- Existing sample catalogue: 100 property records in PostgreSQL.
- User-provided annotated map screenshot in the conversation.

## Product Principles

- Put the map and address search first.
- Keep browsing available without sign-in; require sign-in for personal saved lists and record management.
- Scope ordinary users' writes to their own records; Admins retain system-wide management.
- Keep GIS and blockchain claims factual and distinguish record integrity from legal ownership.

## Accessibility & Inclusion

- Search, filters, map selection, and account actions must remain keyboard-operable and have accessible labels.
# Cập nhật biểu mẫu và dữ liệu đất minh họa

Người đăng có thể vẽ ranh giới trên bản đồ, kéo chỉnh đỉnh, hoàn tác và vẽ lại. Hệ thống tính diện tích và kiểm tra chồng lấn bằng PostGIS. Kết quả kiểm tra vùng nước phụ thuộc vào lớp tham chiếu đã nạp.

Đội phát triển có thể nạp 100 hồ sơ minh họa cho 5 tài khoản bằng `npm run seed:land-demo` trong `backend`. Hướng dẫn và nguồn dữ liệu nằm trong `data/README.md`.
