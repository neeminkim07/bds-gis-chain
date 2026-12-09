# Dàn ý báo cáo và demo bảo vệ

Ghi rõ dữ liệu nào là thật, dữ liệu nào là mô phỏng. Không kết luận quyền sở hữu pháp lý từ kết quả hệ thống.

## Báo cáo môn GIS

1. Mục tiêu và phạm vi hệ thống.
2. Nguồn dữ liệu: khu vực, thời điểm tải, nguồn OSM/QGIS, hệ tọa độ và bước làm sạch.
3. Lược đồ PostGIS: `properties.location`, `properties.boundary`, lớp tham chiếu và chỉ mục GIST.
4. Các truy vấn: `ST_DWithin` cho bán kính, `ST_Intersects` cho vùng vẽ, `ST_Area(...::geography)` cho diện tích, `ST_Covers` cho thống kê vùng.
5. Kết quả: ảnh chụp bản đồ, bảng so sánh diện tích và số lượng theo vùng.
6. Giới hạn: độ chính xác phụ thuộc polygon và lớp tham chiếu đã nạp; basemap không phải dữ liệu địa chính.

## Demo môn GIS — 5 phút

- **0:00–0:40:** Nêu khu vực nghiên cứu, nguồn dữ liệu và EPSG:4326.
- **0:40–1:30:** Bật/tắt lớp bất động sản và lớp tham chiếu.
- **1:30–2:20:** Chọn tâm, tìm trong bán kính; giải thích `ST_DWithin` và đơn vị mét.
- **2:20–3:10:** Vẽ polygon, tìm thửa giao vùng; giải thích `ST_Intersects`.
- **3:10–4:00:** So diện tích nhập với PostGIS; giải thích `ST_Area` và `geography`.
- **4:00–5:00:** Xem thống kê từng polygon `study_area`; chỉ câu SQL và giải thích `ST_Covers`.

## Báo cáo môn Blockchain

1. Kiến trúc React, Express, PostgreSQL/PostGIS, Hardhat và contract.
2. Quy trình chuẩn hóa JSON, SHA-256 và dữ liệu nào được/không được ghi on-chain.
3. `PropertyRegistry`: lịch sử bất biến, `getLatest`, `getVersion`, `getHistoryCount`, quyền writer và event.
4. Luồng tạo/sửa, trạng thái lỗi khi node tắt, retry và đồng bộ metadata DB.
5. Kết quả test contract/backend và ảnh trang xác minh.
6. Giới hạn: hash chỉ chứng minh nội dung khớp dấu vân tay đã ghi, không chứng minh nguồn dữ liệu hay quyền sở hữu.

## Demo môn Blockchain — 5 phút

- **0:00–0:45:** Giới thiệu phần dữ liệu ở PostgreSQL và hash trên local chain.
- **0:45–1:40:** Tạo hồ sơ; cho thấy trạng thái transaction và lịch sử phiên bản.
- **1:40–2:20:** Xác minh trạng thái khớp.
- **2:20–3:15:** Chỉ trên database demo, sửa trực tiếp diện tích; tải lại xác minh và thấy cảnh báo thay đổi.
- **3:15–4:10:** Sửa hồ sơ qua giao diện hoặc ghi lại phiên bản; kiểm tra lịch sử tăng phiên bản.
- **4:10–5:00:** Giải thích writer, transaction failure/retry, dữ liệu cá nhân không lên chain và giới hạn pháp lý.

## Kiểm tra trước buổi demo

- Xác nhận đang dùng database và volume hiện có; không tạo lại hoặc xóa dữ liệu.
- Xác nhận backend health, PostGIS, local chain, địa chỉ contract và writer.
- Chuẩn bị sẵn một hồ sơ demo và lớp `study_area` có tên vùng.
- Dùng database demo riêng hoặc sao lưu hồ sơ sẽ bị sửa trực tiếp.
- Ghi kết quả test backend, contract và frontend build vào `TEST_CASES.md`.

## Kết quả kiểm tra mã nguồn hiện tại — 09/12/2026

- Backend: `npm test` — lần chạy hiện tại có 21 ca đạt, 0 lỗi, 1 ca tích hợp PostGIS bị bỏ qua vì lần chạy này không cấu hình `POSTGIS_TEST_URL`.
- Smart contract: `npm test` — 3/3 ca đạt.
- Frontend: `npm run build` — đạt.
- Blockchain local: smoke test trên chain ID `31337` đã ghi phiên bản 1 và đọc lại hash khớp. Smoke test dùng signer mặc định local của Hardhat tạm trong tiến trình; không ghi khóa vào `.env`.
- Schema PostGIS: đã áp dụng `db/01_schema.sql` theo dạng cộng thêm lên container hiện có. PostGIS 3.4 hoạt động; giữ nguyên 100 hồ sơ. Cả 100 hồ sơ đều có location, boundary hợp lệ; đã có chỉ mục GIST.
- GeoJSON mẫu `data/properties.sample.geojson` có 100 feature nhưng không có metadata về nguồn, thời điểm thu thập hoặc tên khu vực. Cần đối chiếu quy trình QGIS/OSM thực tế trước khi ghi nguồn dữ liệu vào báo cáo.
- So sánh chỉ đọc GeoJSON với DB: 100/100 mã, chủ thể, địa chỉ, loại, giá và polygon khớp; diện tích khớp sau khi làm tròn 2 chữ số theo kiểu cột DB. Diện tích DB so với `ST_Area(geometry::geography)` nằm trong 5% ở cả 100 hồ sơ; sai khác tuyệt đối trung bình `9.55 m²`, lớn nhất `34.54 m²`.
- Bộ kiểm tra dữ liệu `npm run check`: cả 7 kiểm tra đạt — 100 hồ sơ; 0 polygon không hợp lệ, 0 sai SRID, 0 thiếu location/boundary, 0 marker ngoài polygon, 0 cặp polygon chồng lấn; có 2 chỉ mục GiST.
- API GIS qua backend kiểm tra tạm bằng credential trong container: health, danh sách hồ sơ, thống kê, layers, tìm bán kính, tính diện tích, giao polygon và validate boundary đều trả HTTP 200. Kiểm tra validate boundary đã phát hiện và sửa hai lỗi SQL trong truy vấn.
- Nhập hàng loạt: sau khi toàn bộ DB transaction commit, backend ghi phiên bản Blockchain lần lượt cho từng hồ sơ và trả trạng thái từng mã. Test helper xác nhận thứ tự ghi, chỉ đọc chain status một lần và tiếp tục các hồ sơ sau khi một giao dịch lỗi. Chưa chạy API E2E trên hồ sơ thật do DB hiện chưa có Admin.
- Ranh giới hành chính Hà Nội 2025: đã nạp 126 xã/phường vào lớp `study_area` trong DB local. Toàn bộ geometry hợp lệ sau khi sửa một ring tự giao cắt tại xã Bất Bạt bằng `ST_MakeValid`; diện tích trước/sau không đổi. 100/100 vị trí hồ sơ thuộc đúng một vùng: Hoàn Kiếm 93, Cửa Nam 6, Hồng Hà 1; không có hồ sơ ngoài vùng hoặc gán trùng. Chưa xác nhận luồng thống kê trên UI sau khi nạp.
- GeoJSON ranh giới là bản phân phối của bên thứ ba, CC BY 4.0, phiên bản `2026.10.8`; nguồn và lịch sử chỉnh geometry ghi trong `data/README.md` và metadata của tệp. Dữ liệu chỉ là ranh hành chính, không phải bản đồ thửa địa chính.
- Kết nối DB local: backend dùng role `bds_gis` tới `localhost:5431/bds_gis`; truy vấn kiểm tra kết nối thành công, `npm run migrate` hoàn tất, và `npm run check` đạt 7/7. Không sửa root `.env` hoặc xóa volume.
- Bản nạp ranh giới ban đầu dùng role DB trực tiếp; lớp có `created_by=NULL` và chưa có audit event. DB hiện có 100 hồ sơ, 2 tài khoản, `duc` đã được nâng thành Admin, 1 lớp tham chiếu và 126 feature. Chưa chạy tạo/sửa/upload/import qua API có phiên đăng nhập; Hardhat node hiện không chạy nên chưa xác nhận CRUD → chain và đồng bộ metadata trên chính DB này.

Kết quả test đơn vị và build không thay thế kiểm thử tích hợp đầy đủ. Trước khi demo cần đăng nhập tài khoản `duc`, chạy local Hardhat node, kiểm tra các luồng tạo/sửa/upload và Blockchain, rồi bổ sung các lớp tham chiếu khác nếu phần demo yêu cầu. Không xóa volume hoặc khởi tạo lại database.
