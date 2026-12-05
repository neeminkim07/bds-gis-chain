# Bộ trường hợp kiểm thử GIS-CHAIN

## 1. Mục đích và phạm vi

Bộ test case này dùng để kiểm thử thủ công các luồng hiện có của ứng dụng: đăng ký/đăng nhập, phân quyền, quản lý hồ sơ bất động sản, bản đồ GIS, lớp dữ liệu tham chiếu, kiểm tra hình học, xác minh hash trên blockchain, nhật ký quản trị và các route giao diện.

Các test case không xác nhận tính pháp lý của hồ sơ hoặc độ chính xác địa chính của dữ liệu đầu vào. Kết quả kiểm tra không gian chỉ đúng trong phạm vi các lớp tham chiếu đã nạp.

### Môi trường cần có

- PostgreSQL/PostGIS đang chạy; schema mới nhất đã được áp dụng từ `db/01_schema.sql`.
- Backend chạy tại `http://localhost:4000`.
- Frontend chạy qua Vite tại `http://localhost:5173`; hoặc đã chạy `npm run build` trong `frontend/` để backend phục vụ `frontend/dist`.
- Tài khoản `User` và `Admin`; dữ liệu kiểm thử được đánh dấu DEMO.
- Kiểm thử blockchain cần Hardhat node, contract đã deploy và biến RPC/contract/writer được cấu hình. Các test blockchain được đánh dấu “Chain”.

### Quy ước dữ liệu

- Geometry dùng GeoJSON `Polygon`/`MultiPolygon`, WGS84/EPSG:4326, tọa độ `[kinh độ, vĩ độ]`.
- Dùng mã hồ sơ có tiền tố riêng, ví dụ `QA-2026-001`, để tránh sửa dữ liệu người dùng.
- Không dùng dữ liệu cá nhân hoặc khóa ví thật trong môi trường kiểm thử.
- Khi test lớp nước/khu hạn chế, chuẩn bị hai polygon: một polygon tham chiếu và một polygon lô nằm hẳn bên trong; thêm một lô nằm ngoài để đối chứng.

## 2. Đăng nhập, phân quyền và điều hướng

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| AUTH-01 | P1 | Khách | Frontend/backend hoạt động | Mở `/`, `/login`, `/register` | Mỗi route trả đúng trang frontend, không hiện `Cannot GET`; link giữa đăng nhập/đăng ký hoạt động. |
| AUTH-02 | P1 | Khách | Username mới | Đăng ký với username hợp lệ, email tùy chọn hợp lệ, password từ 12 ký tự | Tạo tài khoản thành công; role mặc định là `User`; password không xuất hiện trong response. |
| AUTH-03 | P1 | Khách | Không cần | Đăng ký password ngắn hơn 12 ký tự hoặc username/email sai định dạng | Form/API từ chối; hiện thông báo có thể hiểu được; không tạo tài khoản. |
| AUTH-04 | P1 | Khách | Đã có username/email | Đăng ký trùng username hoặc email | API trả xung đột; giao diện giữ dữ liệu nhập và báo lỗi. |
| AUTH-05 | P1 | Khách | Tài khoản đang hoạt động | Đăng nhập bằng username; đăng xuất; đăng nhập bằng email nếu đã khai báo | Đăng nhập thành công, phiên được tạo; đăng xuất xóa phiên và đưa về trang đăng nhập. |
| AUTH-06 | P1 | Khách/User | Không cần | Đăng nhập sai mật khẩu hoặc tài khoản bị khóa | Không cấp phiên; lỗi được hiển thị; không lộ chi tiết nhạy cảm. |
| AUTH-07 | P1 | User | Đã đăng nhập | Mở `/dashboard`, `/properties`, `/gis`, `/verify`, `/profile`, `/notifications`, `/api-docs` trực tiếp | SPA trả đúng route; User không thấy mục Admin. |
| AUTH-08 | P1 | User | Đã đăng nhập | Gọi API ghi hồ sơ, quản lý user, quản lý lớp hoặc nhật ký Admin | Backend trả 403; không thay đổi dữ liệu. |
| AUTH-09 | P1 | Admin | Admin đang hoạt động | Mở các route `/layers`, `/users`, `/audit`; tải lại từng route trực tiếp | Trang tương ứng mở được; menu Admin hiển thị đúng. |
| AUTH-10 | P1 | User/Admin | Frontend production đã build | Mở trực tiếp `/api-docs`, `/gis` và `/properties/QA-2026-001` trên origin đang phục vụ frontend | Server trả `index.html`, React mở đúng trang; không trả `Cannot GET`. |
| AUTH-11 | P2 | User/Admin | Đang ở một trang có topbar | Bấm vào ô tìm kiếm hoặc nhấn `Ctrl+K`/`⌘K`, nhập mã/địa chỉ, Enter | Ô tìm kiếm được focus; điều hướng tới `/properties?q=...`; danh sách được lọc theo truy vấn. |

## 3. Hồ sơ bất động sản

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| PROP-01 | P1 | User | Có hồ sơ trong DB | Mở `/properties` | Danh sách, phân trang và thông tin hồ sơ tải được; User chỉ xem, không có nút ghi/xóa. |
| PROP-02 | P1 | User | Có nhiều hồ sơ khác nhau | Tìm theo mã, địa chỉ và chủ hồ sơ | Kết quả khớp truy vấn; xóa truy vấn trả danh sách ban đầu. |
| PROP-03 | P2 | User | Có dữ liệu nhiều loại/diện tích | Lọc loại, diện tích tối thiểu/tối đa; sắp xếp theo mã, diện tích, giá | Danh sách cập nhật đúng; trang hiện tại quay về trang đầu khi đổi bộ lọc. |
| PROP-04 | P1 | User | Mã hồ sơ tồn tại | Mở hồ sơ từ hàng và tải trực tiếp `/properties/<mã>` | Chi tiết đúng hồ sơ; nút quay lại danh sách hoạt động. |
| PROP-05 | P1 | User | Mã hồ sơ không tồn tại | Mở `/properties/QA-KHONG-TON-TAI` | Hiện trạng thái không tìm thấy và đường quay lại; không vỡ giao diện. |
| PROP-06 | P1 | Admin | Admin đã đăng nhập | Tạo hồ sơ với mã, địa chỉ, loại hợp lệ và geometry hợp lệ | Hồ sơ được ghi; hiện xác nhận; hồ sơ mới xuất hiện trong danh sách/map. |
| PROP-07 | P1 | Admin | Đang tạo hồ sơ | Bỏ trống mã/địa chỉ, dùng loại không hợp lệ, area âm hoặc price âm | Form/API từ chối; không ghi hồ sơ; lỗi gắn với trường phù hợp. |
| PROP-08 | P1 | Admin | Đã tồn tại mã hồ sơ | Tạo hồ sơ dùng mã trùng | API trả xung đột; bản ghi cũ không bị ghi đè ngoài ý muốn. |
| PROP-09 | P1 | Admin | Có polygon hợp lệ | Sửa địa chỉ/giá/mô tả và lưu | Chỉ hồ sơ mục tiêu được cập nhật; thông tin mới hiển thị sau tải lại. |
| PROP-10 | P1 | Admin | Có hồ sơ DEMO | Xóa hồ sơ và xác nhận; thử lần nữa với thao tác hủy | Xác nhận thì xóa; hủy thì dữ liệu còn nguyên. |
| PROP-11 | P2 | Admin | GeoJSON property hợp lệ 1–500 feature | Mở nhập hàng loạt, chọn file, xem số lượng, xác nhận nhập | Hiện số bản ghi đọc được; upsert thành công; bản ghi không nằm trong file không bị xóa. |
| PROP-12 | P1 | Admin | File không hợp lệ hoặc vượt giới hạn | Chọn JSON sai, GeoJSON sai cấu trúc, hơn 500 hồ sơ hoặc file trên 10 MB | Báo lỗi cụ thể; không ghi một phần dữ liệu. |

## 4. Bản đồ GIS và lớp tham chiếu

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| GIS-01 | P1 | User | Có hồ sơ có geometry | Mở `/gis`, chờ tải bản đồ | Polygon/điểm hồ sơ và danh sách xuất hiện; không có geometry thì có empty state. |
| GIS-02 | P1 | User | Có hồ sơ trên bản đồ | Chọn một hồ sơ trong danh sách và chọn polygon trên bản đồ | Map zoom tới thửa; panel chi tiết bên phải hiển thị đúng mã, địa chỉ, diện tích, loại và chủ hồ sơ. |
| GIS-03 | P2 | User | Bản đồ đã tải | Chuyển nền Mặc định/Vệ tinh | Basemap đổi; polygon và panel kết quả vẫn giữ nguyên. |
| GIS-04 | P1 | User | Có vị trí trong DB | Bật tìm bán kính, chọn bán kính, click một tâm trên map | Kết quả PostGIS trong bán kính được cập nhật; khoảng cách hiển thị theo đơn vị phù hợp. |
| GIS-05 | P1 | User | Có boundary trong DB | Bật vẽ vùng, thêm ít nhất 3 điểm, tìm thửa giao vùng | Polygon truy vấn được đóng; hồ sơ giao vùng được lọc; nút lùi điểm/xóa vùng hoạt động. |
| GIS-06 | P2 | User | Đang bật bộ lọc/bán kính | Thay đổi truy vấn hoặc loại hình | Kết quả cập nhật đúng theo cả điều kiện thuộc tính lẫn không gian. |
| GIS-07 | P1 | Admin | Có GeoJSON nước/khu hạn chế/đường/khu nghiên cứu hợp lệ | Nạp từng loại lớp ở `/layers` | Lớp được lưu và hiện trong danh sách; bản đồ có toggle và màu/legend tương ứng. |
| GIS-08 | P1 | Admin | Đang nạp lớp | Nạp GeoJSON sai geometry type, geometry lỗi, file rỗng hoặc hơn 1.000 feature | Báo lỗi; không tạo lớp một phần. |
| GIS-09 | P2 | Admin | Lớp `is_synthetic=true` | Hiển thị lớp trên map | Nhãn DEMO/MÔ PHỎNG xuất hiện; không bị trình bày như dữ liệu địa chính chính thức. |
| GIS-10 | P1 | Admin | Có lớp tham chiếu được dùng | Xóa lớp rồi mở lại bản đồ | Lớp biến mất; feature tham chiếu bị xóa theo; các hồ sơ bất động sản không bị xóa. |

## 5. Kiểm tra ranh giới

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| GEO-01 | P1 | Admin | Polygon khép kín, đơn giản, nằm trong study area và ngoài vùng loại trừ | Vẽ/tạo hồ sơ rồi chạy kiểm tra | Geometry hợp lệ; không chồng lấn; các lớp có dữ liệu cho kết quả đạt; cho phép lưu. |
| GEO-02 | P1 | Admin | Polygon self-crossing hoặc ring không khép kín | Gửi kiểm tra/lưu | Từ chối lưu và nêu hình học/ring không hợp lệ. |
| GEO-03 | P1 | Admin | Có property A; tạo property B giao diện tích với A trên 0,1 m² | Tạo B | Báo chồng lấn và không cho lưu. |
| GEO-04 | P1 | Admin | Có lớp water hoặc restricted; lô giao vùng trên 0,5 m² | Tạo lô giao vùng | Kiểm tra vùng nước/khu hạn chế thất bại; không lưu. |
| GEO-05 | P1 | Admin | Có study area; lô nằm một phần/toàn phần ngoài vùng | Tạo lô | Kiểm tra khu nghiên cứu thất bại; không lưu. |
| GEO-06 | P2 | Admin | Có road layer; lô cách đường ≤50 m | Tạo lô | Kiểm tra đường đạt. |
| GEO-07 | P2 | Admin | Có road layer; lô cách mọi đường >50 m | Tạo lô | Hiện cảnh báo cần kiểm tra thủ công; cảnh báo đường không tự biến thành kết luận pháp lý. |
| GEO-08 | P1 | Admin | Không nạp water/restricted/study_area | Tạo lô hợp lệ về hình học | Các kiểm tra tương ứng hiển thị “Chưa thể kiểm tra/Chưa nạp lớp”, không báo đạt giả; không chặn chỉ vì dữ liệu tham chiếu thiếu. |
| GEO-09 | P1 | Admin | Lô chồng với hồ sơ hiện hữu nhưng đang cập nhật chính hồ sơ đó | Sửa mô tả/giá không đổi boundary | Không báo tự chồng lấn với chính hồ sơ; vẫn phát hiện chồng lấn với hồ sơ khác. |
| GEO-10 | P1 | Admin | Nhập hàng loạt có một feature sai hoặc vi phạm overlap | Import nhiều hồ sơ trong một batch | Toàn batch rollback; không có bản ghi nhập dở. |

## 6. Xác minh blockchain

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| CHAIN-01 | P1 | User/Admin | Hardhat node chưa chạy | Mở dashboard/verify | Trạng thái node mất kết nối; trang vẫn dùng được cho dữ liệu DB; không báo đã xác minh. |
| CHAIN-02 | P1 | User/Admin | Node chạy, chưa deploy contract | Mở trạng thái blockchain | Hiện node đã kết nối nhưng contract chưa sẵn sàng. |
| CHAIN-03 | P1 | Admin | Contract có code, backend không có private key | Mở verify và thử ghi | Hiện thiếu cấu hình writer; không gửi transaction. |
| CHAIN-04 | P1 | Admin | Có private key nhưng chưa được cấp writer | Thử ghi phiên bản | Nút ghi bị vô hiệu hóa hoặc API trả lỗi quyền writer; chain không đổi. |
| CHAIN-05 | P1 | Admin | Node, contract và writer đều sẵn sàng | Ghi hash hồ sơ lần đầu | Transaction thành công; hash/tx hash/version hiển thị; lịch sử DB và chain được cập nhật. |
| CHAIN-06 | P1 | User/Admin | Hồ sơ đã đăng ký hash | Đọc lại hồ sơ không sửa dữ liệu | Trạng thái `MATCH`; hash hiện tại bằng hash mới nhất trên chain. |
| CHAIN-07 | P1 | Admin | Hồ sơ có phiên bản trên chain | Sửa một trường nghiệp vụ rồi mở verify | Trạng thái `MODIFIED`; hash hiện tại khác hash chain cũ. |
| CHAIN-08 | P2 | Admin | Một hash đã được ghi | Ghi phiên bản mới sau khi hồ sơ thay đổi | Contract tăng chain version; database lưu riêng `version` và `chain_version`, không ghi đè lịch sử trước. |
| CHAIN-09 | P2 | Admin | Chain đã có phiên bản nhưng thiếu metadata DB | Gọi đồng bộ từ UI | Metadata mới được thêm một lần; gọi lặp lại không nhân bản hoặc ghi đè lịch sử. |

## 7. Tài khoản, nhật ký và các trang phụ

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| USER-01 | P1 | Admin | Admin đăng nhập; có tài khoản thử | Tạo user, sửa email/role, khóa/mở khóa | Mỗi thay đổi cập nhật danh sách và nhật ký; tài khoản bị khóa không đăng nhập được. |
| USER-02 | P1 | Admin | Admin cuối cùng hoặc tài khoản đang đăng nhập | Thử tự khóa/xóa hoặc xóa Admin cuối cùng | Backend từ chối; dữ liệu và quyền Admin còn nguyên. |
| AUDIT-01 | P1 | Admin | Thực hiện tạo/sửa/xóa hồ sơ hoặc nhập lớp | Mở `/audit`, tải lại, lọc theo hành động | Nhật ký hiện actor, thời gian, đối tượng và mô tả; dữ liệu mới nhất đứng trước. |
| AUDIT-02 | P1 | User | User đăng nhập | Gọi `/api/audit` hoặc mở `/audit` | API không cho đọc nhật ký Admin; không lộ metadata. |
| PROFILE-01 | P2 | User | User đăng nhập | Sửa username/email hợp lệ và lưu | Profile cập nhật; sau tải lại thông tin vẫn đúng. |
| PROFILE-02 | P2 | User | Email/username đã thuộc tài khoản khác | Thử cập nhật trùng | Hiện lỗi; không thay đổi profile. |
| NOTIF-01 | P3 | User | Backend hiện chưa có notification API | Bấm chuông, chọn xem tất cả | Menu và route mở được; giao diện nói rõ thông báo chưa kết nối, không giả hiển thị dữ liệu. |
| DOC-01 | P1 | User/Admin | Frontend đang chạy ở 5173 hoặc đã build trên backend | Mở `/api-docs` từ menu và tải lại trực tiếp | Trang tài liệu API hiển thị; không chuyển sang trang Express `Cannot GET`. |

## 8. Responsive, giao diện và lỗi kết nối

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| UI-01 | P2 | User/Admin | Mở ở desktop 1440px | Kiểm tra sidebar, topbar, bảng và GIS 3 panel | Sidebar không che nội dung; bảng đọc được; map/list/detail có thể cuộn riêng hợp lý. |
| UI-02 | P2 | User/Admin | Mở ở mobile 390px | Mở menu, hồ sơ, bảng và bản đồ | Không tràn ngang ngoài ý muốn; điều hướng cuộn được; panel chi tiết không che toàn bộ thao tác bản đồ. |
| UI-03 | P2 | User/Admin | Bật throttling hoặc ngắt backend | Tải dashboard/property/map | Có loading/error/retry; không hiện thành công giả; thao tác không treo vô hạn. |
| UI-04 | P2 | User/Admin | Nạp DB rỗng | Mở dashboard, property, map, layers, audit | Từng trang hiển thị empty state có hướng dẫn; không báo lỗi JavaScript. |
| UI-05 | P2 | User/Admin | Dùng bàn phím | Tab qua navigation, form, dialog; nhấn Enter/Escape khi phù hợp | Focus nhìn thấy được; form submit đúng; dialog có thể đóng theo hành vi thiết kế. |

## 9. Ghi nhận kết quả chạy

Khi thực hiện, thêm các cột sau vào bản sao của bảng test hoặc ghi dưới từng ID:

| ID | Kết quả (Pass/Fail/Blocked) | Phiên bản/commit | Người chạy | Thời điểm | Ghi chú/ảnh lỗi |
|---|---|---|---|---|---|
| Ví dụ: DOC-01 |  |  |  |  |  |

Nếu một test bị chặn do database, lớp GIS, Hardhat node hoặc quyền Admin chưa được cấu hình, ghi `Blocked` và nêu rõ tiền điều kiện còn thiếu; không ghi là `Fail` của chức năng.
