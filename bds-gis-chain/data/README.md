# Nguồn dữ liệu GIS

## Ranh giới hành chính Hà Nội 2025

- Tệp: [`hanoi_wards_2025.geojson`](hanoi_wards_2025.geojson)
- Phạm vi: 126 xã/phường Hà Nội sau sắp xếp năm 2025; GeoJSON WGS84/EPSG:4326.
- Nguồn tệp: [tinhthanhpho.com — wards-01.geojson](https://www.tinhthanhpho.com/data/wards-01.geojson)
- Phiên bản dữ liệu nguồn: `2026.10.8`, tạo ngày `2026-10-06`.
- Giấy phép: CC BY 4.0; ghi công `tinhthanhpho.com`.
- Metadata của nguồn ghi hình học được tổng hợp từ bản đồ `sapnhap.bando.com.vn` do Nhà xuất bản Tài nguyên Môi trường và Bản đồ Việt Nam cung cấp, cùng danh mục hành chính và nghị quyết liên quan.
- Bản GeoJSON trong dự án có một chỉnh sửa dữ liệu: polygon xã Bất Bạt (mã `09676`) tự giao cắt. PostGIS `ST_MakeValid` chuyển geometry thành `MultiPolygon` hợp lệ; diện tích trước/sau bằng nhau. Metadata `geometry_repairs` trong tệp ghi lại thao tác này.
- Bản đồ hành chính mới được cơ quan Chính phủ giới thiệu để tra cứu 34 tỉnh/thành và các đơn vị cấp xã sau sắp xếp; Hà Nội có 126 xã/phường hoạt động từ 01/07/2025. Xem [Cổng Thông tin Chính phủ](https://baochinhphu.vn/tra-cuu-dia-gioi-sau-sap-nhap-qua-ban-do-dien-tu-102250708175104468.htm) và [Nghị quyết 1656/NQ-UBTVQH15](https://xaydungchinhsach.chinhphu.vn/toan-van-nghi-quyet-so-1656-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-ha-noi-nam-2025-119250616192433872.htm).

Tệp là bản phân phối của bên thứ ba, không phải hồ sơ địa giới do dự án tự đo đạc hay tệp địa chính thửa đất. Dùng làm lớp `study_area` để gán hồ sơ theo điểm và thống kê theo xã/phường. Không dùng để xác định ranh thửa, diện tích pháp lý hoặc quyền sử dụng đất.

Lớp đã được nạp vào database local ban đầu với loại `study_area`; 126 geometry đều hợp lệ. Để nạp vào database của máy khác, cấu hình `backend/.env` với `DATABASE_URL`, khởi tạo schema và PostGIS (`npm run migrate` trong thư mục `backend`), rồi chạy `npm run import:hanoi-wards`. Lệnh đọc tệp này, tạo hoặc cập nhật lớp `Hà Nội — xã/phường 2025`, và thay thế các feature của lớp đó trong một giao dịch. Có thể chạy lại để cập nhật dữ liệu mà không tạo lớp trùng. Xem thêm hướng dẫn tại [README dự án](../README.md#ranh-giới-hà-nội-2025).

## Hồ sơ đất minh họa

- [properties.land-demo.geojson](properties.land-demo.geojson) gồm 100 dấu chân công trình tại Hoàn Kiếm, Ba Đình và Đống Đa (tên quận trước sắp xếp 2025). Nguồn OpenStreetMap, © OpenStreetMap contributors, ODbL. Mỗi feature có liên kết nguồn trong trường source. Xem https://www.openstreetmap.org/copyright.
- Vị trí được đối chiếu với lớp mặt nước OpenStreetMap. Hình học là dấu chân công trình, không phải ranh địa chính. Giá và chủ sở hữu là dữ liệu minh họa. owner_index tương ứng datdemo01 đến datdemo05. Script import GeoJSON mặc định không gán tài khoản theo owner_index.

### Nạp bộ hồ sơ mẫu trên máy phát triển

Sau khi cấu hình PostgreSQL/PostGIS và chạy `npm run migrate` trong thư mục `backend`, có thể chạy thủ công `npm run seed:land-demo`. Lần đầu cần đặt biến môi trường `LAND_DEMO_PASSWORD` dài ít nhất 12 ký tự. Năm tài khoản `datdemo01`–`datdemo05` dùng mật khẩu này, mỗi tài khoản có 20 hồ sơ.

Ví dụ trong PowerShell

```powershell
$env:LAND_DEMO_PASSWORD = Read-Host "Nhập mật khẩu mẫu"
npm run seed:land-demo
Remove-Item Env:LAND_DEMO_PASSWORD
```

Lệnh không tự chạy khi khởi động. Nếu bộ mẫu đã tồn tại và đúng chủ, lệnh không thay đổi dữ liệu hoặc mật khẩu. Nếu trùng một phần hoặc chủ đã thay đổi, lệnh dừng để tránh ghi đè. Lệnh từ chối môi trường production. Hồ sơ được nạp trực tiếp vào PostGIS và chưa được ghi lên blockchain.
