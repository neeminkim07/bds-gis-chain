# BĐS GIS + Blockchain

Backend hiện dùng Express, PostgreSQL/PostGIS (`pg`) và JWT bearer token. Mật khẩu được băm bằng Node.js `crypto.scrypt`; role được lưu trong bảng `users` với hai giá trị `Admin`/`User`.

## Chạy giao diện

Trong lúc phát triển, chạy frontend bằng Vite ở cổng `5173` và backend ở cổng `4000`. Mở giao diện tại `http://localhost:5173`; các đường dẫn như `/api-docs`, `/gis` và `/properties/:code` là route của frontend, không phải endpoint API.

```powershell
cd frontend
npm install
npm run dev
```

Để dùng cùng một cổng backend, build frontend trước bằng `npm run build` trong `frontend/`, rồi chạy backend. Express phục vụ `frontend/dist` và chuyển các đường dẫn giao diện về SPA. Nếu mở trực tiếp `http://localhost:4000/api-docs` trước khi build frontend, route giao diện chưa có để phục vụ.

## Cấu hình môi trường và database

Các tệp `.env` chứa mật khẩu/khóa riêng và đã được Git bỏ qua. Tạo root `.env` từ `.env.example`, rồi thay mật khẩu mẫu bằng chuỗi ngẫu nhiên mới. Trong `backend/.env`, đặt `DATABASE_URL` dùng cùng user, password và database với root `.env`; không đưa hai tệp `.env` vào bản nộp.

```powershell
Copy-Item .env.example .env
Copy-Item backend/.env.example backend/.env
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

`docker compose up -d` khởi chạy PostgreSQL/PostGIS với thông tin lấy từ root `.env`. Nếu volume database cũ đã được khởi tạo bằng mật khẩu khác, đổi mật khẩu role trong database trước khi cập nhật `.env`; Docker không tự đổi mật khẩu trên volume cũ.

## Khởi chạy backend

```powershell
cd backend
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
# Dán secret vừa tạo vào JWT_SECRET trong backend/.env.
npm install
npm run dev
```

`npm run dev` dùng Nodemon: khi bạn lưu thay đổi trong backend, server tự khởi động lại. `dev` và `start` tự chạy migration idempotent để thêm cột `deleted_at` cho lưu trữ hồ sơ. Có thể chạy riêng bằng `npm run migrate`.

`JWT_SECRET` cần là chuỗi ngẫu nhiên ít nhất 32 ký tự. Backend luôn đọc file `backend/.env` theo đường dẫn của mã nguồn, kể cả khi tiến trình được khởi chạy từ thư mục gốc; biến môi trường của hệ thống được ưu tiên nếu đã đặt. Không dùng giá trị placeholder trong môi trường chia sẻ.

PostgreSQL được Compose mở ở `localhost:5431`:

```powershell
docker compose up -d
```

Schema tự chạy khi tạo volume lần đầu. Với database/volume đã tồn tại, áp dụng `db/01_schema.sql` để thêm bảng/cột còn thiếu mà không xóa dữ liệu. Migration khởi động backend thêm cột lưu trữ cho hồ sơ hiện có. Hồ sơ lưu trữ bị ẩn khỏi danh sách, bản đồ, thống kê và xác minh hiện hành; phiên bản PostgreSQL và lịch sử blockchain được giữ nguyên. Mã hồ sơ đã lưu trữ không thể dùng để nhập hồ sơ khác.

## API xác thực

### Đăng ký

`POST /api/auth/register` là public. Tương thích form hiện tại với `username` và `password`; có thể gửi thêm `email`. Username được chuẩn hóa chữ thường và duy nhất không phân biệt hoa/thường. Nếu có email, API chuẩn hóa chữ thường, kiểm tra định dạng và bảo đảm duy nhất. Email tùy chọn để giữ tương thích schema và client hiện tại chỉ gửi username. Mọi tài khoản đăng ký mới luôn có role `User`; trường `role` trong request bị bỏ qua.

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

`GET /api/auth/me` trả hồ sơ hiện tại theo tài khoản trong database. `PATCH /api/auth/me` nhận `username` và `email` (email có thể `null`) để cập nhật hồ sơ; username/email phải duy nhất.

### Quyền truy cập

| Endpoint/nhóm | Quyền |
|---|---|
| `GET /api/health` | Public |
| `POST /api/auth/register` | Public |
| `POST /api/auth/login` | Public |
| `GET /api/auth/me` | User hoặc Admin, cần Bearer token |
| `PATCH /api/auth/me` | User hoặc Admin, cần Bearer token |
| `GET /api/users` | Admin, cần Bearer token; hỗ trợ tìm kiếm và phân trang |
| `POST /api/users`, `PATCH /api/users/:id`, `DELETE /api/users/:id` | Admin quản lý tài khoản; không thể tự khóa/hạ quyền/xóa hoặc gỡ Admin cuối cùng |
| `GET /api/properties*`, `GET /api/gis/*` | User hoặc Admin, cần Bearer token |
| `POST`, `PUT`, `DELETE /api/properties*` | Bearer token + role Admin |

API CRUD hồ sơ, GIS và quản trị tài khoản được khai báo trong `backend/src/routes/`. Không có tài khoản Admin mặc định hoặc API công khai tự nâng quyền; Admin đầu tiên phải được cấp bởi người vận hành trực tiếp trong database. Middleware kiểm tra trạng thái và role hiện tại từ database trên mỗi request đã xác thực, nên đổi role có hiệu lực ngay với backend. Đăng xuất/đăng nhập lại để menu frontend cập nhật role đang lưu trong phiên.

Chi tiết endpoint, tham số lọc, định dạng GeoJSON và ví dụ request xem tại [API.md](API.md).

Lỗi API dùng dạng `{ "ok": false, "error": { "code": "...", "message": "..." } }`. Lỗi database trả thông báo chung và không lộ query/credential.

## Lớp dữ liệu GIS tham chiếu

Admin có thể mở **Lớp dữ liệu GIS** để nhập GeoJSON cho vùng nước, khu vực hạn chế, đường và khu vực nghiên cứu. Mỗi lớp yêu cầu khai báo nguồn và có thể được gắn nhãn mô phỏng. Các lớp được lưu trong PostGIS và bật/tắt trên bản đồ. Khi tạo/sửa lô, hệ thống kiểm tra geometry, chồng lấn và giao cắt với các lớp đã nạp. Nếu chưa nạp lớp sông/nước, kết quả ghi rõ chưa thể kiểm tra; ảnh nền bản đồ không được xem là dữ liệu địa chính.

Áp dụng `db/01_schema.sql` sau khi cập nhật. Với database đã có dữ liệu, script dùng `CREATE TABLE IF NOT EXISTS` để bổ sung bảng lớp tham chiếu và giữ nguyên các bảng hiện tại.

## Blockchain local

Mã contract nằm trong `contracts/contracts/PropertyRegistry.sol`. Cài dependencies ở `contracts/`, mở node `npm run node`, rồi deploy ở cửa sổ khác bằng `npm run deploy:local`. Deployment lưu địa chỉ vào `contracts/deployed-address.json`. Backend đọc `BLOCKCHAIN_RPC_URL`, `CONTRACT_ADDRESS` và `BLOCKCHAIN_PRIVATE_KEY` từ `backend/.env`. Dùng khóa của một tài khoản Hardhat local; không dùng khóa phát triển công khai này trên testnet/mainnet. Chủ contract đã có quyền writer; nếu dùng khóa khác, chạy `npm run grant-writer:local` (script tự đọc khóa backend và cấp quyền).

Sau khi node và contract hoạt động, chạy `npm run blockchain:smoke` trong `backend/`. Lệnh ghi một hash kiểm tra có mã `SMOKE-*`, đọc lại lịch sử on-chain để so hash và in transaction hash. Dữ liệu kiểm tra chỉ nằm trên node local và mất khi node được reset.

Không có private key mặc định trong backend. Contract chỉ lưu hash SHA-256, không lưu hồ sơ hoặc dữ liệu cá nhân. Xác minh chỉ phát hiện khác biệt so với hash đã ghi; không xác nhận quyền sở hữu hoặc tính pháp lý.

Chạy `npm test` từ `backend/` để kiểm tra tính ổn định của hash; chạy `npm test` từ `contracts/` để kiểm tra quyền ghi và phiên bản contract. Các kiểm tra database/PostGIS cần database thật đang chạy.
