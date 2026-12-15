# BĐS GIS + Blockchain

Backend hiện dùng Express, PostgreSQL/PostGIS (`pg`) và JWT bearer token. Mật khẩu được băm bằng Node.js `crypto.scrypt`; role được lưu trong bảng `users` với hai giá trị `Admin`/`User`.

## Chạy dự án đã cài

Mở hai PowerShell riêng. Trước tiên xác nhận PostgreSQL/PostGIS đang chạy trong Docker Desktop. Backend có thể kiểm tra kết nối tại `http://localhost:4000/api/health`.

Terminal 1 — backend:

```powershell
cd backend
npm run dev
```

Terminal 2 — frontend:

```powershell
cd frontend
npm run dev
```

Mở `http://localhost:5173`. Nếu vừa clone dự án và chưa có `node_modules`, chạy `npm install` một lần trong từng thư mục `backend/`, `frontend/` và `contracts/`.

Nếu database/container hiện có đang chạy và chứa dữ liệu cần giữ, không chạy lệnh sao chép `.env`, `docker compose down` hoặc lệnh xóa volume. Không cần chạy lại Compose chỉ để khởi động backend/frontend.

## Chạy giao diện

Trong lúc phát triển, chạy frontend bằng Vite ở cổng `5173` và backend ở cổng `4000`. Mở giao diện tại `http://localhost:5173`; trang đầu là bản đồ tra cứu, `/gis` mở cùng bản đồ, còn `/properties/:code` là trang chi tiết hồ sơ.

Ô tìm kiếm trên bản đồ gợi ý hồ sơ đã đăng theo mã, địa chỉ hoặc chủ hồ sơ (không phân biệt dấu); chọn hồ sơ để phóng tới thửa và mở chi tiết. Nếu không có hồ sơ phù hợp, gửi địa chỉ bằng Enter/nút Tìm để geocode và chọn một trong các địa điểm tìm được. Geocode dùng Nominatim công cộng, chỉ gọi khi gửi biểu mẫu và giới hạn tối thiểu 1 giây giữa các request trong một backend process; không gọi dịch vụ theo từng ký tự. Khi triển khai nhiều process hoặc lưu lượng lớn, cần cấu hình dịch vụ geocoding riêng phù hợp chính sách nhà cung cấp.

Bộ lọc hành chính dùng mô hình hiện hành: tỉnh/thành phố → xã/phường. Dữ liệu bản đồ của dự án hiện là Hà Nội với 126 xã/phường; chọn thành phố hoặc xã/phường sẽ làm nổi ranh tương ứng, nhấn Enter trên bộ lọc để bay tới vùng đó. Quận/huyện không còn là cấp hành chính hiện hành từ 01/07/2025.

Khách có thể đọc hồ sơ và ảnh. Khách không tải PDF và không lưu hồ sơ vào tài khoản; mục đã xem của khách giữ trong localStorage của trình duyệt đó. Sau đăng nhập, lịch sử khách được gộp lên tài khoản. Tài khoản đăng nhập có danh sách đã lưu và đã xem đồng bộ qua PostgreSQL trên các máy. Người dùng tạo và quản lý hồ sơ của mình; Admin quản lý toàn bộ. Migration bổ sung cột chủ sở hữu và bảng cá nhân; nếu tài khoản Admin `aaaa` đang hoạt động, hồ sơ mẫu chưa có chủ sở hữu sẽ được gán cho tài khoản đó đúng một lần.

```powershell
cd frontend
npm install
npm run dev
```

Để dùng cùng một cổng backend, build frontend trước bằng `npm run build` trong `frontend/`, rồi chạy backend. Express phục vụ `frontend/dist` và chuyển các đường dẫn giao diện về SPA. Nếu mở trực tiếp `http://localhost:4000/api-docs` trước khi build frontend, route giao diện chưa có để phục vụ.

## Cấu hình môi trường và database

Các tệp `.env` chứa mật khẩu/khóa riêng và đã được Git bỏ qua. Root `.env` cung cấp biến cho Docker Compose; `backend/.env` cung cấp `DATABASE_URL`, `JWT_SECRET` và cấu hình Blockchain cho backend. Không đưa hai tệp `.env` vào Git.

### Cài mới, chưa có `.env` hoặc database cần giữ

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Thay mật khẩu mẫu trong root `.env`; đặt `backend/.env` → `DATABASE_URL` cùng user, password và database, ví dụ `postgres://bds_gis:<password>@localhost:5431/bds_gis`. Tạo một giá trị ngẫu nhiên khác cho `JWT_SECRET` (ít nhất 32 ký tự) trong `backend/.env`.

Chạy `docker compose up -d` **chỉ với cấu hình root `.env` đã kiểm tra** để tạo/chạy PostgreSQL/PostGIS. Docker không tự đổi mật khẩu role trên volume cũ khi `.env` thay đổi. Nếu đang dùng volume có sẵn, giữ cấu hình đúng với database đó; không chép đè `.env` để thử mật khẩu.

### Đang dùng database/container có sẵn

Giữ nguyên cả hai `.env`; xác nhận `backend/.env` → `DATABASE_URL` kết nối được tới database đang chạy. Không chạy `docker compose down`, không xóa volume. Nếu backend báo `28P01`, đó là thông tin đăng nhập PostgreSQL không khớp; cần khôi phục đúng credential hiện tại, không tạo lại database.

## Khởi chạy backend

```powershell
cd backend
npm install
npm run dev
```

`npm run dev` dùng Nodemon: khi bạn lưu thay đổi trong backend, server tự khởi động lại. `dev` và `start` tự chạy migration idempotent để thêm `deleted_at`, `created_by`, ảnh đại diện, thư viện ảnh hồ sơ, các bảng đã lưu/đã xem và chỉ mục cần thiết. Migration không xóa hoặc dựng lại dữ liệu hiện có. Có thể chạy riêng bằng `npm run migrate`.

`JWT_SECRET` cần là chuỗi ngẫu nhiên ít nhất 32 ký tự. Backend luôn đọc file `backend/.env` theo đường dẫn của mã nguồn, kể cả khi tiến trình được khởi chạy từ thư mục gốc; biến môi trường của hệ thống được ưu tiên nếu đã đặt. Không dùng giá trị placeholder trong môi trường chia sẻ.

Compose mở PostgreSQL tại `localhost:5431`. Schema tự chạy khi tạo volume lần đầu. Với database/volume đã tồn tại, migration khởi động backend tự bổ sung cột lưu trữ; nếu cần bổ sung bảng/cột GIS khác, áp dụng `db/01_schema.sql` theo hướng dẫn trong file. Không xóa volume. Hồ sơ lưu trữ bị ẩn khỏi danh sách, bản đồ, thống kê và xác minh hiện hành; mã đã lưu trữ không thể dùng để nhập hồ sơ khác.

## API xác thực

### Đăng ký

`POST /api/auth/register` là public. Tương thích form hiện tại với `username` và `password`; có thể gửi thêm `email`. Username được chuẩn hóa chữ thường và duy nhất không phân biệt hoa/thường. Nếu có email, API chuẩn hóa chữ thường, kiểm tra định dạng và bảo đảm duy nhất. Email tùy chọn để giữ tương thích schema và client hiện tại chỉ gửi username. Mọi tài khoản đăng ký mới luôn có role `User`; trường `role` trong request bị bỏ qua.

Để cấp Admin đầu tiên, đăng ký một tài khoản User rồi chạy `npm run promote-first-admin -- <username>` trong `backend/`. Script chỉ nâng User đang hoạt động khi chưa có Admin hoạt động; nếu đã có Admin, script từ chối. Nó dùng cấu hình kết nối DB hiện tại và không tạo hoặc đổi mật khẩu.

```json
{
  "username": "khiem",
  "email": "khiem@example.com",
  "password": "a-long-password-12"
}
```

Mật khẩu dài 12–128 ký tự. Thành công trả HTTP 201:

```json
{
  "ok": true,
  "message": "Tạo tài khoản thành công",
  "data": { "user": { "id": 1, "username": "khiem", "email": "khiem@example.com", "role": "User", "created_at": "..." } }
}
```

Email hoặc username trùng trả HTTP 409; dữ liệu sai trả HTTP 400. Mật khẩu/hash không có trong response. API không có endpoint công khai tạo/nâng Admin.

### Đăng nhập

`POST /api/auth/login` là public. Gửi `username` (có thể là email) và `password`; response token được trả ở top-level `token` để tương thích `frontend/src/pages/AuthPage.jsx`:

```json
{
  "ok": true,
  "message": "Đăng nhập thành công",
  "token": "<JWT>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "user": { "id": 1, "username": "khiem", "email": "khiem@example.com", "role": "User" }
}
```

Sai thông tin hoặc tài khoản có role không hợp lệ trả HTTP 401 với thông báo chung. Token HS256 hết hạn sau một giờ; gửi cho API được bảo vệ bằng `Authorization: Bearer <JWT>`.

### Hồ sơ cá nhân

`GET /api/auth/me` trả hồ sơ hiện tại theo tài khoản trong database. `PATCH /api/auth/me` nhận `username` và `email` (email có thể `null`) để cập nhật hồ sơ; username/email phải duy nhất. `PATCH /api/auth/me/avatar` nhận ảnh PNG/JPG/WebP dạng data URL tối đa 2 MB (gửi `avatar: null` để gỡ ảnh). `PATCH /api/auth/me/password` yêu cầu `currentPassword` và mật khẩu mới dài 12–128 ký tự.

### Quyền truy cập

| Endpoint/nhóm | Quyền |
|---|---|
| `GET /api/health` | Public |
| `POST /api/auth/register` | Public |
| `POST /api/auth/login` | Public |
| `GET /api/auth/me` | User hoặc Admin, cần Bearer token |
| `PATCH /api/auth/me` | User hoặc Admin, cần Bearer token |
| `PATCH /api/auth/me/avatar` | User hoặc Admin, cần Bearer token; ảnh PNG/JPG/WebP tối đa 2 MB |
| `PATCH /api/auth/me/password` | User hoặc Admin, cần Bearer token và mật khẩu hiện tại |
| `GET /api/users` | Admin, cần Bearer token; hỗ trợ tìm kiếm và phân trang |
| `POST /api/users`, `PATCH /api/users/:id`, `DELETE /api/users/:id` | Admin quản lý tài khoản; không thể tự khóa/hạ quyền/xóa hoặc gỡ Admin cuối cùng |
| `GET /api/properties*`, `GET /api/gis/*`, đọc ảnh hồ sơ | Public; token tùy chọn để trả cờ quyền sửa |
| `GET /api/properties/:id/attachments/document` | User hoặc Admin, cần Bearer token |
| `POST /api/properties`, `PUT/DELETE /api/properties/:id`, upload ảnh/PDF | User đăng nhập với hồ sơ do mình tạo; Admin được thao tác mọi hồ sơ |
| `POST /api/properties/bulk`, quản lý lớp GIS | Admin, cần Bearer token |
| `/api/account/saved*`, `/api/account/recent*` | User hoặc Admin, cần Bearer token |
| `GET /api/geocode?q=...` | Public; proxy Nominatim, chỉ tìm khi gửi request rõ ràng |

API CRUD hồ sơ, GIS và quản trị tài khoản được khai báo trong `backend/src/routes/`. Không có tài khoản Admin mặc định hoặc API công khai tự nâng quyền; Admin đầu tiên phải được cấp bởi người vận hành trực tiếp trong database. Middleware kiểm tra trạng thái và role hiện tại từ database trên mỗi request đã xác thực, nên đổi role có hiệu lực ngay với backend. Đăng xuất/đăng nhập lại để menu frontend cập nhật role đang lưu trong phiên.

Chi tiết endpoint, tham số lọc, định dạng GeoJSON và ví dụ request xem tại [API.md](API.md).

Lỗi API dùng dạng `{ "ok": false, "error": { "code": "...", "message": "..." } }`. Lỗi database trả thông báo chung và không lộ query/credential.

## Lớp dữ liệu GIS tham chiếu

Admin có thể mở **Lớp dữ liệu GIS** để nhập GeoJSON cho vùng nước, khu vực hạn chế, đường và khu vực nghiên cứu. Mỗi lớp yêu cầu khai báo nguồn và có thể được gắn nhãn mô phỏng. Các lớp được lưu trong PostGIS và bật/tắt trên bản đồ. Khi tạo/sửa lô, hệ thống kiểm tra geometry, chồng lấn và giao cắt với các lớp đã nạp. Nếu chưa nạp lớp sông/nước, kết quả ghi rõ chưa thể kiểm tra; ảnh nền bản đồ không được xem là dữ liệu địa chính.

### Ranh giới Hà Nội 2025

Tệp `data/hanoi_wards_2025.geojson` chứa ranh giới 126 xã/phường. Để nạp lớp `study_area` vào database trên máy mới:

1. Cấu hình `backend/.env` để `DATABASE_URL` trỏ tới database đã khởi tạo schema và PostGIS.
2. Mở terminal trong `backend` và chạy `npm run migrate` nếu database chưa được khởi tạo.
3. Chạy `npm run import:hanoi-wards` để nạp dữ liệu.

Lệnh có thể chạy lại để cập nhật lớp mà không tạo lớp trùng. Chi tiết nguồn, giấy phép và giới hạn dữ liệu xem tại [`data/README.md`](data/README.md). Lớp này dùng để thống kê hồ sơ theo xã/phường, không thể hiện thửa đất.

Áp dụng `db/01_schema.sql` sau khi cập nhật. Với database đã có dữ liệu, script dùng `CREATE TABLE IF NOT EXISTS` để bổ sung bảng lớp tham chiếu và giữ nguyên các bảng hiện tại.

## Blockchain local

Mã contract nằm trong `contracts/contracts/PropertyRegistry.sol`. Chạy ở hai PowerShell riêng:

```powershell
cd contracts
npm install
npm run node
```

Giữ node chạy. Ở terminal thứ hai:

```powershell
cd contracts
npm run deploy:local
```

Lệnh deploy in ra địa chỉ `PropertyRegistry` và lưu vào `contracts/deployed-address.json`. Trong `backend/.env`:

- `BLOCKCHAIN_RPC_URL=http://127.0.0.1:8545`
- `CONTRACT_ADDRESS` là địa chỉ **PropertyRegistry sau deploy**, không phải địa chỉ Account #0. Có thể để trống để backend đọc `deployed-address.json`.
- `BLOCKCHAIN_PRIVATE_KEY` là khóa ví backend dùng để ký giao dịch. Với Hardhat local, Account #0 deploy contract và được quyền writer sẵn. Chỉ dùng khóa tài khoản thử nghiệm local; không dùng trên mạng công khai.

Khởi động lại backend sau khi đổi các biến này. Nếu dùng khóa account khác với chủ contract, cấp quyền từ thư mục `contracts/` bằng `npm run grant-writer:local`.

Hardhat node local lưu trạng thái trong bộ nhớ. Khi dừng/khởi động lại node, lịch sử chain và contract trên node đó mất; cần deploy lại và ghi lại phiên bản muốn kiểm tra. PostgreSQL là database riêng, không bị xóa khi node Hardhat dừng.

Sau khi node và contract hoạt động, chạy `npm run blockchain:smoke` trong `backend/`. Lệnh ghi một hash kiểm tra có mã `SMOKE-*`, đọc lại lịch sử on-chain để so hash và in transaction hash. Dữ liệu kiểm tra chỉ nằm trên node local và mất khi node được reset.

Không có private key mặc định trong backend. Contract chỉ lưu hash SHA-256, không lưu hồ sơ hoặc dữ liệu cá nhân. Xác minh chỉ phát hiện khác biệt so với hash đã ghi; không xác nhận quyền sở hữu hoặc tính pháp lý.

API tạo/sửa một hồ sơ tự đăng ký phiên bản hash. Nếu chain lỗi, hồ sơ PostgreSQL vẫn được lưu và response báo trạng thái chưa ghi; vào trang **Xác minh** để thử lại hoặc đồng bộ metadata. Upload ảnh chấp nhận JPEG/PNG/WebP tối đa 10 MB; tài liệu chấp nhận PDF tối đa 20 MB. Tệp lưu trong `backend/uploads/`, không được commit vào Git.

API nhập nhiều hồ sơ (`POST /api/properties/bulk`) kiểm tra toàn bộ GeoJSON rồi ghi DB trong một giao dịch. Sau khi commit, backend đăng ký lần lượt một phiên bản Blockchain cho mỗi hồ sơ. Nếu node hoặc giao dịch lỗi, dữ liệu DB vẫn được giữ; response và giao diện nêu mã hồ sơ cần thử lại hoặc đồng bộ metadata.

Trên bản đồ, thống kê vùng dùng polygon trong lớp `study_area`; thuộc tính `region_name`, `name` hoặc `region_code` đặt tên vùng. Điểm hồ sơ được gán vùng bằng `ST_Covers`, tính cả điểm nằm trên biên.

## Kiểm tra trước khi demo

Chạy từng lệnh trong đúng thư mục:

```powershell
cd backend
npm test
npm run check
```

```powershell
cd contracts
npm test
```

```powershell
cd frontend
npm run build
```

`npm run check` và các test tích hợp PostGIS cần database thật đang chạy; một ca tích hợp có thể bị bỏ qua nếu chưa cấu hình `POSTGIS_TEST_URL`. Nếu bỏ qua, ghi rõ là `Skipped` thay vì tính là đạt. Smoke test Blockchain: `npm run blockchain:smoke` từ `backend/`, khi Hardhat node, contract và writer đều sẵn sàng. Ghi kết quả thực tế và các ca kiểm thử giao diện trong [TEST_CASES.md](TEST_CASES.md).
