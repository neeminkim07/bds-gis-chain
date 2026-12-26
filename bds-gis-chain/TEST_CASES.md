# Bộ trường hợp kiểm thử GIS-CHAIN

## 0. Mốc Git và phần thay đổi cần kiểm tra

Mốc so sánh là `origin/duc` / `HEAD` commit `6ad89802ef94f1d99b3d862a0f185f91fe19bb3a` (`Merge pull request #15 from neeminkim07/khiem`, 15/12/2026). Branch `duc` hiện trùng mốc này, nhưng working tree có thay đổi chưa commit và tệp mới chưa được push. Vì vậy bạn bè chỉ pull Git sẽ chưa thấy các thay đổi dưới đây; muốn test chúng phải nhận đúng bản working tree hoặc chờ commit/push.

| Phần | Khác với commit mốc | Tệp tiêu biểu | Cách kiểm tra thủ công |
|---|---|---|---|
| Hồ sơ và dữ liệu | Thêm trạng thái rao bán, chủ quản hiện tại, yêu cầu mua, chuyển giao, ví đã xác minh và metadata thao tác Blockchain. Migration mới bổ sung bảng/cột; không yêu cầu tạo lại database. | `db/01_schema.sql`, `backend/migrations/20261218_blockchain_upgrade.sql`, `backend/src/migrate.js` | Tạo yêu cầu mua, xử lý yêu cầu, hoàn tất chuyển giao; kiểm tra chủ mới, trạng thái và hồ sơ đã bán. |
| API/nghiệp vụ | Thêm xác minh ví, gửi/hủy yêu cầu mua, danh sách yêu cầu nhận, chuẩn bị/ký bước chuyển giao, đồng bộ operation và lịch sử xác minh. | `backend/src/routes/auth.js`, `properties.js`, `account.js`, `verify.js`, `backend/src/blockchainUpgrade.js`, `propertyVersions.js` | Làm theo các bước web; kiểm tra quyền bằng tài khoản người mua, người bán và tài khoản không liên quan. |
| Ví và Blockchain V2 | Thêm contract commitment phiên bản và chuyển giao bằng định danh opaque; V1 vẫn là nguồn lịch sử cũ. | `contracts/contracts/PropertyVersionRegistryV2.sol`, `PropertyTransferRegistry.sol`, `frontend/src/lib/blockchainWallet.js` | Liên kết MetaMask thử nghiệm, ký đề nghị/chấp nhận, xem lịch sử phiên bản/chuyển giao. |
| Bản đồ và giao diện | Bản đồ cho khách xem hồ sơ; thêm trang chi tiết, yêu cầu mua, chuyển hồ sơ, tab hồ sơ đã bán và thao tác trạng thái rao bán. | `frontend/src/pages/GISMapPage.jsx`, `PropertyDetailPage.jsx`, `MyPropertiesPage.jsx`, `ReceivedInquiriesPage.jsx`, `TransfersPage.jsx`, `ProfilePage.jsx`, `App.jsx` | Làm theo các bước web bên dưới bằng tài khoản Khách, User, người bán và người mua. |
| Hardhat archive | Thêm archive giao dịch local, watcher và restore; cấu hình genesis/account cố định, ghim Hardhat 2.29.2. Đây là thay đổi ngoài giao diện. | `contracts/scripts/archive-chain.js`, `contracts/hardhat.config.js`, `contracts/package.json`, `.gitignore` | Tester kiểm tra luồng Blockchain trên web; người vận hành đối chiếu watcher/archive riêng vì ứng dụng chưa có màn hình trạng thái archive. |
| Tài liệu/API/test | Cập nhật hướng dẫn và hợp đồng API cùng test case so với commit mốc. | `README.md`, `API.md`, `TEST_CASES.md` | Dùng bảng đối chiếu này để biết màn hình và luồng mới cần tập trung test. |

Các thay đổi trong working tree gồm cả những phần được phát triển trước tính năng archive ở lượt này. Bảng này mô tả delta so với commit Git mốc, không khẳng định mọi thay đổi đều vừa được tạo trong một lượt.

### Danh sách tệp so với commit mốc

Các đường dẫn dưới đây tính từ thư mục `bds-gis-chain/`. **Đã sửa** nghĩa là tệp đã có ở commit mốc nhưng nội dung working tree khác; **tệp mới** nghĩa là chưa có trong commit đó.

- **Đã sửa — tài liệu/schema/backend:** `.gitignore`, `API.md`, `README.md`, `TEST_CASES.md`, `db/01_schema.sql`, `backend/scripts/import-geojson.js`, `backend/src/blockchain.js`, `migrate.js`, `propertyAccess.js`, `propertyVersions.js`, `backend/src/routes/account.js`, `attachments.js`, `auth.js`, `gis.js`, `properties.js`, `users.js`, `verify.js`, `backend/test/blockchain.test.js`, `backend/test/property-versions.test.js`.
- **Tệp mới — backend:** `backend/migrations/20261218_blockchain_upgrade.sql`, `backend/src/blockchainUpgrade.js`.
- **Đã sửa — contracts:** `contracts/hardhat.config.js`, `contracts/package.json`.
- **Tệp mới — contracts:** `contracts/contracts/PropertyTransferRegistry.sol`, `PropertyVersionRegistryV2.sol`, `contracts/scripts/archive-chain.js`, `deploy-upgrade.js`, `grant-upgrade-writer.js`, `contracts/test/PropertyTransferRegistry.test.js`, `PropertyVersionRegistryV2.test.js`.
- **Đã sửa — frontend:** `frontend/package.json`, `package-lock.json`, `frontend/src/App.jsx`, `components/AccountMenu.jsx`, `index.css`, `pages/AdminUsersPage.jsx`, `GISMapPage.jsx`, `MyPropertiesPage.jsx`, `ProfilePage.jsx`.
- **Tệp mới — frontend:** `frontend/src/lib/blockchainWallet.js`, `frontend/src/pages/PropertyDetailPage.jsx`, `ReceivedInquiriesPage.jsx`, `TransfersPage.jsx`.
- **Dữ liệu local, không thuộc Git:** `contracts/chain-archive/` bị `.gitignore` bỏ qua. Khi tester chỉ pull Git, archive này không tự được tải về.

## Hướng dẫn test tay trên web — không cần chạy lệnh

Người kiểm thử chỉ cần trình duyệt. Người vận hành phải mở sẵn website, backend, database và Hardhat node; contract V2 phải được deploy/cấp quyền, có tài khoản User/Admin và MetaMask với ví Hardhat thử nghiệm. Tester không mở terminal, không chỉnh `.env`, không sửa database. Dùng hồ sơ DEMO/QA; thao tác lưu hoặc ký sẽ tạo dữ liệu và giao dịch thật trên môi trường local.

### A. Khách xem bản đồ và hồ sơ

1. Mở trang bản đồ khi chưa đăng nhập. Tìm một địa chỉ, chọn loại hình hoặc xã/phường, rồi mở một marker.
2. Mở chi tiết hồ sơ. Xác nhận khách xem được thông tin và ảnh; hồ sơ không có ảnh thì vùng ảnh trống/placeholder theo giao diện.
3. Với hồ sơ Mở bán, nhấn **Yêu cầu mua**. Website yêu cầu đăng nhập; khách không tạo được yêu cầu.

**Đạt khi:** tìm kiếm đưa bản đồ tới địa chỉ, hồ sơ mở được và khách không thể gửi yêu cầu mua khi chưa đăng nhập.

### B. User gửi hoặc hủy yêu cầu mua

1. Đăng nhập bằng User thử nghiệm khác chủ hồ sơ. Mở hồ sơ Mở bán trên bản đồ.
2. Nhấn **Yêu cầu mua**. Xác nhận nút đổi thành **Đã gửi yêu cầu mua**.
3. Nhấn lại nút đó; hộp xác nhận hủy xuất hiện. Chọn hủy và xác nhận yêu cầu biến mất/cho gửi lại.
4. Thử cùng thao tác trên hồ sơ Không bán hoặc hồ sơ của chính tài khoản. Hệ thống phải chặn phù hợp.

**Đạt khi:** yêu cầu chỉ tạo một lần, hủy có xác nhận và quyền được kiểm tra theo chủ hồ sơ/trạng thái.

### C. Người bán nhận và xử lý yêu cầu

1. Đăng nhập bằng tài khoản đang quản lý hồ sơ. Mở menu tài khoản → **Yêu cầu mua**.
2. Xác nhận thấy người mua, mã hồ sơ và thời điểm yêu cầu. Mở bản đồ/chi tiết hồ sơ từ yêu cầu.
3. Thử **Từ chối** với một yêu cầu DEMO; xác nhận hộp hỏi và kiểm tra yêu cầu không còn ở trạng thái chờ.
4. Với yêu cầu khác, nhấn **Xác nhận**, chọn người mua và xác nhận các hộp thoại. Người bán ký đề nghị trong MetaMask.

**Đạt khi:** chỉ người quản lý hồ sơ thấy và xử lý được yêu cầu của hồ sơ mình; giao diện báo rõ nếu ví/chain chưa sẵn sàng.

### D. Người mua ký nhận chuyển giao

1. Đăng nhập bằng tài khoản người mua đã được chọn. Mở **Chuyển hồ sơ** từ menu tài khoản.
2. Mở đề nghị đang chờ và chọn chấp nhận. Kiểm tra MetaMask hiển thị tài khoản người mua và giao dịch trên Hardhat Local; xác nhận giao dịch.
3. Quay lại web sau khi giao dịch được xác nhận. Kiểm tra trạng thái chuyển giao hoàn tất, hồ sơ xuất hiện trong danh sách do người mua quản lý và không còn là hồ sơ đang bán của người bán.
4. Đăng nhập lại bằng người bán, mở Trang cá nhân → **Hồ sơ đã bán** và kiểm tra hồ sơ cùng người mua/thời điểm.

**Đạt khi:** seller và buyer ký bằng đúng ví đã liên kết; quyền quản lý đổi sang buyer; hồ sơ bán xong ẩn khỏi bản đồ và có lịch sử.

### E. Liên kết ví và lịch sử Blockchain

1. Mở Trang cá nhân → **Ví MetaMask**. Kết nối MetaMask vào mạng Hardhat Local, chain ID `31337`.
2. Nhấn **Liên kết MetaMask**, chọn đúng tài khoản thử nghiệm và ký thông điệp. Đây là chữ ký liên kết, không phải giao dịch trả phí.
3. Mở chi tiết hồ sơ đã sửa/chuyển giao. Xem **Lịch sử phiên bản trên chain** và **Lịch sử chuyển nhượng trên chain**; kiểm tra hash/tx, contract, block và trạng thái khớp thao tác vừa làm.
4. Thử tài khoản không liên quan. Tài khoản đó không được xem các giá trị cũ/mới chi tiết nếu không có quyền.

**Đạt khi:** UI không báo đã ghi/xác nhận trước receipt; lịch sử phân biệt nguồn contract và không lộ nội dung cho tài khoản không có quyền.

### Giới hạn kiểm thử chỉ bằng web

Web hiện không có trang hiển thị trạng thái archive Hardhat. Tester có thể xác nhận giao dịch/hồ sơ trên giao diện; không thể chỉ nhìn web để chứng minh archive đã được ghi xuống đĩa hoặc restore thành công. Người vận hành kiểm tra phần này riêng; không yêu cầu tester chạy lệnh.

Ghi `Pass`, `Fail` hoặc `Blocked` cho từng luồng. Nếu MetaMask chưa ở chain `31337`, contract chưa sẵn sàng hoặc người vận hành chưa bật watcher, ghi `Blocked` kèm tiền điều kiện; không ghi lỗi giao diện là lỗi Blockchain nếu chưa kiểm tra trạng thái môi trường.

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
| AUTH-07 | P1 | User | Đã đăng nhập | Mở `/` hoặc `/gis` | Frontend mở bản đồ GIS; User chỉ thấy các chức năng trong giao diện bản đồ. |
| AUTH-08 | P1 | User | Đã đăng nhập | Gọi API ghi hồ sơ, quản lý user, quản lý lớp hoặc nhật ký Admin | Backend trả 403; không thay đổi dữ liệu. |
| AUTH-09 | P1 | Admin | Admin đang hoạt động | Mở các route `/layers`, `/users`, `/audit`; tải lại từng route trực tiếp | Trang tương ứng mở được; menu Admin hiển thị đúng. |
| AUTH-10 | P1 | User/Admin | Frontend production đã build | Mở trực tiếp `/api-docs`, `/gis` và `/properties/QA-2026-001` trên origin đang phục vụ frontend | Server trả `index.html`, React mở đúng trang; không trả `Cannot GET`. |
| AUTH-11 | P1 | Operator | Có một User hoạt động; chưa có Admin hoạt động | Chạy `npm run promote-first-admin -- <username>`; chạy lại với Admin đã có hoặc username sai | Lần đầu nâng đúng User lên Admin; lần sau và username không tồn tại bị từ chối; transaction được rollback khi từ chối. |
| AUTH-12 | P2 | User/Admin | Đang ở một trang có topbar | Bấm vào ô tìm kiếm hoặc nhấn `Ctrl+K`/`⌘K`, nhập mã/địa chỉ, Enter | Ô tìm kiếm được focus; điều hướng tới `/properties?q=...`; danh sách được lọc theo truy vấn. |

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
| PROP-11 | P2 | Admin | GeoJSON property hợp lệ 1–500 feature | Mở nhập hàng loạt, chọn file, xem số lượng, xác nhận nhập | Hiện số bản ghi đọc được; upsert thành công; bản ghi ngoài file còn nguyên; mỗi hồ sơ có kết quả ghi Blockchain riêng. |
| PROP-12 | P1 | Admin | File không hợp lệ hoặc vượt giới hạn | Chọn JSON sai, GeoJSON sai cấu trúc, hơn 500 hồ sơ hoặc file trên 10 MB | Báo lỗi cụ thể; không ghi một phần dữ liệu. |
| PROP-13 | P1 | Admin | Hồ sơ đã lưu | Tải ảnh JPEG/PNG/WebP và tài liệu PDF; tải lại trang rồi mở tệp | Tệp được lưu với tên ngẫu nhiên; ảnh tối đa 10 MB, PDF tối đa 20 MB; tệp cũ được thay thế an toàn. |
| PROP-14 | P1 | User/Admin | Có hồ sơ | User thử upload; Admin gửi sai loại hoặc nội dung giả mạo MIME | User bị từ chối; file sai bị từ chối và không đổi metadata hiện có. |
| SALE-01 | P1 | User | Có hồ sơ cũ và database đã migrate | Mở danh sách hồ sơ và tạo hồ sơ mới | Hồ sơ cũ/mới mặc định “Không bán”; dữ liệu cũ và tệp đính kèm vẫn còn nguyên. |
| SALE-02 | P1 | User | Có hồ sơ của mình | Chỉnh sửa trạng thái `closed` → `open`, lưu rồi tải lại | UI hiện “Mở bán”; hồ sơ vẫn trên bản đồ; có phiên bản hash mới nếu chain sẵn sàng. |
| SALE-03 | P1 | User | Hồ sơ đang `open` | Khách xem hồ sơ rồi thử gửi; sau đó User đăng nhập và gửi | Khách được yêu cầu đăng nhập; User gửi thành công và thấy trạng thái đã gửi. |
| SALE-04 | P1 | User | Hồ sơ đang `closed` | Tài khoản khác gọi API gửi yêu cầu hoặc bấm thao tác trên UI | API từ chối và UI ghi rõ hồ sơ không mở bán. |
| SALE-05 | P1 | User | User A có hồ sơ `open`; User B đã gửi yêu cầu | B gửi lần nữa; A mở `/inquiries`; User C thử gọi API nhận | B không tạo bản trùng; A thấy username, mã/địa chỉ hồ sơ và thời điểm; C không xem được yêu cầu của A. |
| SALE-06 | P1 | User | Có hồ sơ `open` của User A | A thử gửi yêu cầu cho chính hồ sơ của mình | UI không hiển thị nút gửi; API từ chối nếu gọi trực tiếp. |
| SALE-07 | P1 | User | Hồ sơ đã ghi phiên bản sau khi thay đổi trạng thái | Đổi `listing_status` trực tiếp trong PostgreSQL rồi xác minh | Trang/API xác minh báo dữ liệu không khớp hash mới nhất; thông tin người quan tâm không nằm trên chain. |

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
| GIS-08 | P1 | Admin | Đang nạp lớp | Nạp GeoJSON sai geometry type, tọa độ ngoài WGS84, geometry lỗi, file rỗng hoặc hơn 1.000 feature | Báo lỗi; không tạo lớp một phần. |
| GIS-09 | P2 | Admin | Lớp `is_synthetic=true` | Hiển thị lớp trên map | Nhãn DEMO/MÔ PHỎNG xuất hiện; không bị trình bày như dữ liệu địa chính chính thức. |
| GIS-10 | P1 | Admin | Có lớp tham chiếu được dùng | Xóa lớp rồi mở lại bản đồ | Lớp biến mất; feature tham chiếu bị xóa theo; các hồ sơ bất động sản không bị xóa. |
| GIS-11 | P1 | User | Có nhiều polygon trong lớp `study_area`, mỗi vùng có tên/mã | Mở trang GIS và so số lượng với điểm hồ sơ trong từng vùng | API/UI trả số hồ sơ theo từng polygon; điểm nằm trên biên được tính trong vùng. |
| GIS-12 | P1 | Admin | Có polygon và diện tích nhập tay | Bấm tính/so sánh diện tích PostGIS | Hiện diện tích nhập, diện tích tính và độ chênh có dấu; không tự kết luận pháp lý. |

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
| GEO-11 | P1 | Admin | Chỉ nạp water hoặc chỉ nạp restricted, từng lớp giao với polygon kiểm tra | Kiểm tra polygon lần lượt theo từng lớp | Chỉ ca tương ứng fail; lớp loại còn lại ở trạng thái unknown, không báo giao nhầm. |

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
| CHAIN-10 | P1 | Admin | Node, contract và writer sẵn sàng | Tạo rồi sửa hồ sơ qua giao diện | Mỗi thao tác tạo/sửa nhận phiên bản mới; DB lưu hash, tx hash và chain version. |
| CHAIN-11 | P1 | Admin | Node đang tắt | Tạo hồ sơ, bật node lại, thử ghi từ trang xác minh | Hồ sơ vẫn được lưu; giao diện không báo ghi thành công giả; có thể đăng ký lại sau khi chain sẵn sàng. |
| CHAIN-12 | P1 | Admin | Node, contract và writer sẵn sàng; GeoJSON có ít nhất hai hồ sơ | Nhập nhiều hồ sơ mới/cập nhật cùng một request | Mỗi hồ sơ nhận phiên bản chain riêng theo thứ tự; API trả trạng thái từng mã và tổng số xác nhận. |

### Nâng cấp V2 — kiểm thử cần chạy trên Hardhat local

Các ca dưới đây là kịch bản thủ công, chưa được tính là đạt nếu chưa chạy với node local, migration mới, deployment V2 và hai tài khoản MetaMask thử nghiệm.

| ID | Ưu tiên | Điều kiện | Thao tác | Kết quả mong đợi |
|---|---|---|---|---|
| V2-WALLET-01 | P1 | User chưa liên kết ví | Liên kết ví bằng chữ ký hợp lệ; thử chữ ký sai, nonce đã dùng và nonce quá 5 phút | Chỉ chữ ký đúng được liên kết; nonce dùng một lần; địa chỉ ví đã liên kết với tài khoản khác bị từ chối. |
| V2-VERSION-01 | P1 | Node, hai contract mới và backend writer sẵn sàng | Tạo/sửa hồ sơ, rồi thử DB lỗi sau khi receipt thành công và gọi đồng bộ lại | Có commitment salted cùng provenance; đồng bộ theo operation ID/tx hash không tạo phiên bản trùng. |
| V2-HISTORY-01 | P1 | Có lịch sử legacy V1 và V2 | Mở lịch sử hồ sơ với tài khoản có quyền và tài khoản không liên quan | Đọc nguồn V1/V2 tách biệt; hiện chain/contract/deployment/block/log/tx; chặn người không có quyền xem snapshot và giá trị cũ/mới. |
| V2-TRANSFER-01 | P1 | Seller/buyer đã liên kết MetaMask, hồ sơ mở bán, buyer đã gửi yêu cầu | Seller đề nghị; buyer chấp nhận; kiểm tra listing và tài khoản quản lý | Seller phải ký đề nghị; buyer phải ký nhận; chỉ receipt đúng mới cập nhật current manager và tạo phiên bản hồ sơ. |
| V2-TRANSFER-02 | P1 | Đề nghị đang chờ | Buyer từ chối, seller hủy, thử ký sai ví, thử chấp nhận sau 7 ngày, ghi nhận hết hạn | Chỉ đúng vai trò được xử lý; quá hạn không thể nhận; mỗi trạng thái terminal không thể nhận lại và seller tạo được đề nghị mới. |
| V2-RECOVERY-01 | P1 | Transaction đã mined nhưng PostgreSQL không đồng bộ | Khởi động lại backend/trình duyệt, mở lại hộp yêu cầu hoặc lịch sử và thử đồng bộ | Hiện “đã xác nhận trên chain, đang đồng bộ”; retry dùng lại transaction/operation cũ, không phát sinh giao dịch hoặc phiên bản lặp. |
| CHAIN-13 | P1 | Admin | GeoJSON hợp lệ; node tắt | Nhập nhiều hồ sơ | DB commit thành công; response nêu từng mã chưa ghi chain; không báo Blockchain thành công giả. |

## 7. Tài khoản, nhật ký và các trang phụ

| ID | Ưu tiên | Vai trò | Tiền điều kiện | Các bước | Kết quả mong đợi |
|---|---|---|---|---|---|
| USER-01 | P1 | Admin | Admin đăng nhập; có tài khoản thử | Tạo user, sửa email/role, khóa/mở khóa | Mỗi thay đổi cập nhật danh sách và nhật ký; tài khoản bị khóa không đăng nhập được. |
| USER-02 | P1 | Admin | Admin cuối cùng hoặc tài khoản đang đăng nhập | Thử tự khóa/xóa hoặc xóa Admin cuối cùng | Backend từ chối; dữ liệu và quyền Admin còn nguyên. |
| AUDIT-01 | P1 | Admin | Thực hiện tạo/sửa/xóa hồ sơ hoặc nhập lớp | Mở `/audit`, tải lại, lọc theo hành động | Nhật ký hiện actor, thời gian, đối tượng và mô tả; dữ liệu mới nhất đứng trước. |
| AUDIT-02 | P1 | User | User đăng nhập | Gọi `/api/audit` hoặc mở `/audit` | API không cho đọc nhật ký Admin; không lộ metadata. |
| PROFILE-01 | P2 | User | User đăng nhập | Sửa username/email hợp lệ và lưu | Profile cập nhật; sau tải lại thông tin vẫn đúng. |
| PROFILE-02 | P2 | User | Email/username đã thuộc tài khoản khác | Thử cập nhật trùng | Hiện lỗi; không thay đổi profile. |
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

### Kết quả thực tế — 09/12/2026

| Kiểm tra | Kết quả | Bằng chứng/Giới hạn |
|---|---|---|
| Backend tests | Partial | Lần chạy hiện tại: 21 đạt, 0 lỗi, 1 bỏ qua (ca tích hợp PostGIS); chưa chạy `POSTGIS_TEST_URL` trong lần này. |
| Contract tests | Pass | Chạy lại `npm test`: 3/3, gồm lịch sử phiên bản và quyền writer. |
| Frontend build | Pass | Đã chạy ở lượt kiểm tra trước: `npm run build`. |
| Blockchain local smoke | Pass | Chain `31337`; ghi phiên bản 1 và đọc lại hash khớp bằng signer local tạm trong tiến trình. Chưa kiểm tra metadata PostgreSQL. |
| Schema PostGIS đang chạy | Pass | Migration hoàn tất trên DB/volume hiện có; PostGIS 3.4; 100 hồ sơ còn nguyên, 100/100 có point và polygon hợp lệ. |
| Kiểm tra dữ liệu không gian | Pass | `npm run check`: 7/7 mục đạt; 0 geometry/SRID lỗi, 0 marker ngoài polygon, 0 polygon chồng lấn, 2 chỉ mục GiST. |
| GeoJSON mẫu ↔ DB | Pass | 100/100 mã, trường nghiệp vụ và polygon khớp; diện tích khớp sau làm tròn numeric(12,2). Cả 100 diện tích nhập nằm trong 5% diện tích geography do PostGIS tính. |
| GIS-04, GIS-05, GIS-12 (API) | Partial | Radius, intersects, area đều HTTP 200; radius trả 100, intersects trả 1, area mẫu `461.91 m²`. Chưa kiểm thử thao tác trên UI. |
| GEO-08, GEO-09 (API) | Partial | Validate boundary HTTP 200, geometry/overlap đạt. Ranh giới `study_area` đã có dữ liệu; UI và các lớp exclusion chưa được kiểm tra sau khi nạp. |
| GEO-11 (PostGIS regression) | Pass | Water-only intersection làm `water` fail và `restricted` unknown; restricted-only cho kết quả ngược lại; test chạy trên bảng tạm rồi rollback. |
| GIS-11 | Partial | Đã nạp `study_area` Hà Nội 2025 (126 xã/phường); 100/100 hồ sơ thuộc đúng một vùng. Chưa xác nhận endpoint thống kê và UI sau lần nạp này. |
| PROP-06, PROP-09, PROP-11, PROP-13, CHAIN-10, CHAIN-12, CHAIN-13 (end-to-end) | Blocked | Đã nâng `duc` lên Admin; backend đang chạy và health trả HTTP 200. Chưa có phiên đăng nhập API để chạy thao tác ghi; Hardhat node tại `localhost:8545` hiện chưa chạy. |
| Backend health/migration | Pass | Kết nối DB local thành công qua cấu hình hiện có; `npm run migrate` hoàn tất, `/api/health` trả HTTP 200. Không thay đổi root `.env` hoặc xóa volume. |

Nếu một test bị chặn do database, lớp GIS, Hardhat node hoặc quyền Admin chưa được cấu hình, ghi `Blocked` và nêu rõ tiền điều kiện còn thiếu; không ghi là `Fail` của chức năng.

### Kết quả archive Hardhat — 18/12/2026

| Kiểm tra | Kết quả | Bằng chứng/Giới hạn |
|---|---|---|
| Archive node hiện tại | Pass | Export chain `31337` từ genesis đến block 4; mỗi block có transaction đã ký và receipt; tx hash tính lại khớp. Archive nằm trong `contracts/chain-archive/`, bị Git bỏ qua. |
| Restore lịch sử hiện có | Pass | Replay trên node phụ cổng `18545`; genesis, deployment V2, địa chỉ contract, tx hash, receipt, event và trạng thái contract khớp. Block hash đầu cuối trong lần chạy này cũng khớp. |
| Watch và replay trạng thái mới | Pass | Trên archive tạm, watcher lưu giao dịch block 5; thêm phiên bản hồ sơ, khởi tạo manager, đề nghị/chấp nhận chuyển nhượng ở block 6–9; node phụ replay đến block 9 và xác minh storage, event, tx hash. Không ghi giao dịch test vào archive thật. |
| Archive hỏng/sai chain | Pass | Sửa timestamp block 1 trong archive tạm: restore từ chối checksum. Đổi chain ID và checksum manifest: restore từ chối chain mismatch. Cả hai lần node kiểm tra vẫn ở block 0. |
| Contract tests | Pass | `npm test`: 8/8 đạt. |
| Phạm vi môi trường | Pass | Không sửa `.env`, không chạy migration hoặc thay đổi database; node chính `localhost:8545` không dùng cho replay test. |
# Kiểm tra bộ hồ sơ đất minh họa

- Chạy `npm run seed:land-demo` trong `backend` sau migration với `LAND_DEMO_PASSWORD` đã đặt.
- Kiểm tra 5 tài khoản `datdemo01` đến `datdemo05`, mỗi tài khoản có 20 hồ sơ.
- Chạy lại seed và kiểm tra số hồ sơ không tăng, mật khẩu hiện có được giữ.
- Mở biểu mẫu, vẽ ranh giới, kéo đỉnh, hoàn tác và vẽ lại. Kiểm tra diện tích cập nhật và cảnh báo khi chồng lấn.
