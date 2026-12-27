# BĐS GIS + Blockchain

## Ghi chú cho người kiểm thử

Checklist test tay trên web và bảng khác biệt so với bản Git đã đẩy nằm trong [TEST_CASES.md](TEST_CASES.md). Mốc so sánh là `origin/duc` commit `6ad89802ef94f1d99b3d862a0f185f91fe19bb3a`. Working tree hiện có thay đổi chưa commit/push; người chỉ pull commit này sẽ chưa có các luồng được liệt kê. Tester không cần chạy lệnh nếu người vận hành đã mở sẵn website, backend, database và Hardhat.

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
| `GET /api/properties*`, `GET /api/gis/*`, đọc ảnh hồ sơ | Public; token tùy chọn để trả cờ quyền sửa/gửi yêu cầu |
| `POST /api/properties/:id/inquiries` | User hoặc Admin đã đăng nhập; chỉ hồ sơ Mở bán của tài khoản khác |
| `GET /api/properties/:id/attachments/document` | User hoặc Admin, cần Bearer token |
| `POST /api/properties`, `PUT/DELETE /api/properties/:id`, upload ảnh/PDF | User đăng nhập với hồ sơ do mình tạo; Admin được thao tác mọi hồ sơ |
| `POST /api/properties/bulk`, quản lý lớp GIS | Admin, cần Bearer token |
| `/api/account/saved*`, `/api/account/recent*` | User hoặc Admin, cần Bearer token |
| `GET /api/account/inquiries/received` | User hoặc Admin, chỉ xem yêu cầu của hồ sơ do tài khoản hiện tại tạo |
| `GET /api/geocode?q=...` | Public; proxy Nominatim, chỉ tìm khi gửi request rõ ràng |

API CRUD hồ sơ, GIS và quản trị tài khoản được khai báo trong `backend/src/routes/`. Không có tài khoản Admin mặc định hoặc API công khai tự nâng quyền; Admin đầu tiên phải được cấp bởi người vận hành trực tiếp trong database. Middleware kiểm tra trạng thái và role hiện tại từ database trên mỗi request đã xác thực, nên đổi role có hiệu lực ngay với backend. Đăng xuất/đăng nhập lại để menu frontend cập nhật role đang lưu trong phiên.

Hồ sơ có trạng thái rao bán `open` (Mở bán), `closed` (Không bán) hoặc `sold` (Đã bán), mặc định `closed` cho dữ liệu hiện có và hồ sơ mới. Chỉ người mua được người bán chọn và xác nhận mới đưa hồ sơ sang Đã bán; trạng thái này ẩn hồ sơ khỏi bản đồ, tìm kiếm theo bán kính/giao cắt và thống kê vùng. Người bán xem yêu cầu tại menu tài khoản → **Yêu cầu mua**, chọn một tài khoản đã gửi yêu cầu, và chờ người mua xác nhận trong **Chuyển hồ sơ**. Khi được xác nhận, `current_owner_id` chuyển sang người mua; `created_by` vẫn lưu người tạo ban đầu. Người bán xem hoàn tất giao dịch trong tab **Hồ sơ đã bán** tại Trang cá nhân. Mỗi tài khoản gửi tối đa một yêu cầu mua cho mỗi hồ sơ; người gửi có thể huỷ yêu cầu trước khi người bán tạo đề nghị chuyển. Thay đổi hồ sơ tạo phiên bản hash Blockchain; việc hoàn tất chuyển giao cũng neo một cam kết hash riêng lên chain. Thông tin tài khoản không được ghi trực tiếp lên Blockchain. Đây là chuyển quyền quản lý hồ sơ trong ứng dụng, không thay thế thủ tục pháp lý chuyển quyền sử dụng đất.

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

### Hồ sơ đất minh họa và vẽ ranh giới

Trong biểu mẫu đăng hoặc sửa hồ sơ, chọn vị trí trên bản đồ rồi vẽ các đỉnh ranh giới. Có thể kéo đỉnh để chỉnh, hoàn tác hoặc vẽ lại. Diện tích được tính từ polygon và PostGIS kiểm tra hình học, chồng lấn và các lớp tham chiếu đã nạp. Khi thiếu lớp vùng nước, kết quả kiểm tra vùng nước chưa xác định.

Để nạp 100 hồ sơ minh họa trên máy phát triển, chạy migration trong `backend`, đặt `LAND_DEMO_PASSWORD` rồi chạy seed.

```powershell
cd backend
npm run migrate
$env:LAND_DEMO_PASSWORD = Read-Host 'Nhập mật khẩu mẫu (ít nhất 12 ký tự)'
npm run seed:land-demo
Remove-Item Env:LAND_DEMO_PASSWORD
```

Seed tạo 5 tài khoản `datdemo01` đến `datdemo05`, mỗi tài khoản có 20 hồ sơ. Lệnh dừng nếu dữ liệu trùng một phần hoặc chủ quản đã thay đổi. Dữ liệu dựa trên dấu chân công trình OpenStreetMap và chưa được ghi lên blockchain. Nguồn và giới hạn dữ liệu nằm trong [data/README.md](data/README.md).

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

Hardhat node local lưu trạng thái trong bộ nhớ. Nếu đã bật archive, dùng mục **Lưu và khôi phục Hardhat local** để phát lại chain sau khi node dừng; không deploy lại contract trong lúc restore. Nếu chưa có archive hoặc archive bị mất, node mới không có lịch sử/contract cũ và cần triển khai lại như một chain mới. PostgreSQL là database riêng, không bị xóa khi node Hardhat dừng.

Sau khi node và contract hoạt động, chạy `npm run blockchain:smoke` trong `backend/`. Lệnh ghi một hash kiểm tra có mã `SMOKE-*`, đọc lại lịch sử on-chain để so hash và in transaction hash. Dữ liệu kiểm tra chỉ nằm trên node local và mất khi node được reset.

Không có private key mặc định trong backend. Contract chỉ lưu hash SHA-256, không lưu hồ sơ hoặc dữ liệu cá nhân. Xác minh chỉ phát hiện khác biệt so với hash đã ghi; không xác nhận quyền sở hữu hoặc tính pháp lý.

### Cài đặt phần bổ sung trên máy thành viên nhóm

Các phần V2 và archive được mô tả dưới đây đang có trong working tree nhưng chưa nằm ở `origin/duc` commit `6ad8980`. Thành viên nhóm cần nhận đúng source đã cập nhật sau khi được push/chia sẻ; chỉ pull commit mốc hiện tại sẽ thiếu các tệp V2 và archive.

Trong từng thư mục, cài dependencies:

```powershell
cd backend
npm install
```

```powershell
cd frontend
npm install
```

```powershell
cd contracts
npm install
```

Giữ nguyên `.env` đang dùng; không sao chép đè file mẫu. Mỗi máy cần `backend/.env` kết nối tới PostgreSQL local của máy đó, có `JWT_SECRET`, `BLOCKCHAIN_RPC_URL=http://127.0.0.1:8545` và `BLOCKCHAIN_PRIVATE_KEY` là account thử nghiệm Hardhat được cấp writer. `CONTRACT_ADDRESS` tiếp tục trỏ tới PropertyRegistry V1; địa chỉ V2 được đọc từ `deployment-upgrade.local.json`. Không đưa `.env` hoặc khóa riêng lên Git.

Với database hiện có, chạy migration cộng thêm từ `backend/` bằng `npm run migrate`, hoặc để `npm run dev` tự chạy migration trước khi khởi động server. Migration thêm schema cho ví, chủ quản hiện tại, yêu cầu mua, chuyển giao và blockchain operations; không yêu cầu xóa volume hay tạo database mới. Không chạy lại `db/01_schema.sql` thay cho migration trên database đang có.

#### Trình tự cài đặt đầy đủ trên máy mới

1. Cài Node.js phiên bản 20 trở lên, Git và Docker Desktop (để chạy PostgreSQL/PostGIS nếu chưa có database dùng được). Lấy source mới nhất đã chia sẻ; các phần được liệt kê ở đây chưa có trong `origin/duc` commit `6ad8980`.
2. Cài dependencies trong ba thư mục như các lệnh phía trên. Không cần cài Hardhat toàn máy; `npm` dùng phiên bản trong `contracts/package.json`.
3. Giữ file `backend/.env` riêng của máy và xác nhận database mà file này trỏ tới đang chạy. Trong `backend/`, chạy `npm run migrate`. Lệnh chỉ áp dụng migration bổ sung; không xóa DB, volume hay `.env`.
4. Nếu cần một chain mới, mở terminal 1, chạy `cd contracts` rồi `npm run node` và để terminal mở. Với đúng node đó, ở terminal 2 chạy lần lượt:

   ```powershell
   cd contracts
   npm run deploy:local
   npm run deploy:upgrade:local
   npm run grant-writer:upgrade:local
   ```

   Nếu source đã có deployment V1 và bạn đang khôi phục archive của chính deployment đó, **không chạy các lệnh deploy**; làm theo mục khôi phục archive.
5. Thêm Hardhat Local vào MetaMask (RPC `http://127.0.0.1:8545`, Chain ID `31337`). Chỉ import tài khoản thử nghiệm do chính node Hardhat đang chạy in ra. Đăng nhập hai tài khoản GIS·CHAIN riêng, liên kết MetaMask trong **Trang cá nhân → Ví MetaMask**; dùng hai ví thử nghiệm khác nhau cho người bán và người mua.
6. Khi node mới đã deploy xong, tạo archive ban đầu bằng `npm run archive:export`, sau đó bật `npm run archive:watch` ở terminal riêng. Hướng dẫn dừng/khôi phục chi tiết nằm ở mục **Lưu và khôi phục Hardhat local**.
7. Khởi động backend bằng `cd backend; npm run dev` và frontend bằng `cd frontend; npm run dev`. Chạy backend sau khi node/contracts sẵn sàng để chức năng Blockchain hoạt động. Mỗi thành viên tự có `deployment-upgrade.local.json` và `chain-archive/`; nếu cần cùng lịch sử demo, phải sao lưu/chuyển archive cùng deployment tương ứng (không gửi `.env` hay private key).

### Contract V2, MetaMask và lịch sử cũ

Contract `PropertyRegistry` cùng `contracts/deployed-address.json` là nguồn lịch sử cũ. Không deploy lại file đó để nâng cấp. Contract V2 được deploy riêng; lệnh dưới đây không sửa `deployed-address.json` hay `.env` và ghi địa chỉ mới vào `contracts/deployment-upgrade.local.json`, tệp local bị Git bỏ qua:

```powershell
cd contracts
npm run deploy:upgrade:local
npm run grant-writer:upgrade:local
```

Lệnh cấp quyền đọc `BLOCKCHAIN_PRIVATE_KEY` từ `backend/.env` để xác định signer; không in private key. Account #0 deploy đã có quyền sẵn nếu cũng là signer backend. Giữ Hardhat node chạy trong lúc deploy và demo.

Trong MetaMask thêm mạng Hardhat local (RPC `http://127.0.0.1:8545`, Chain ID `31337`). Muốn demo hai người dùng, import hai tài khoản thử nghiệm khác nhau từ danh sách account/private key mà tiến trình `npx hardhat node` in ra; có thể dùng Account #1 cho người bán và Account #2 cho người mua. Chỉ nhập các private key thử nghiệm của node local, tuyệt đối không nhập ví thật. Tại **Trang cá nhân → Ví MetaMask**, từng người ký thông điệp một lần để liên kết địa chỉ ví với tài khoản GIS·CHAIN. Khi chuyển nhượng, người bán và người mua tự ký các giao dịch tương ứng trong MetaMask.

Backend đọc đồng thời contract cũ và contract V2; lịch sử cũ không được nhập lại. Giao diện đánh dấu nguồn V1/V2, còn PostgreSQL lưu chain, contract, phiên bản/deployment, block, log và transaction hash cho giao dịch mới. Nếu Hardhat bị reset, deploy mới sẽ có deployment ID riêng. PostgreSQL vẫn giữ snapshot cũ nhưng node mới không thể xác minh giao dịch của deployment đã mất.

Các lần sửa thông tin hồ sơ vẫn do backend ký bằng `BLOCKCHAIN_PRIVATE_KEY`; MetaMask chỉ ký liên kết ví và chuyển nhượng. Contract V2 nhận mã hồ sơ ngẫu nhiên và commitment có salt, không nhận mã hồ sơ, địa chỉ hay thông tin cá nhân. Địa chỉ gửi giao dịch vẫn công khai trên chain. Đề nghị chuyển nhượng hết hạn sau 7 ngày theo thời gian block; người mua ký chấp nhận/từ chối, người bán ký hủy. Contract cho phép bất kỳ ví nào ghi nhận hết hạn; trong ứng dụng, tài khoản đã đăng nhập có thể mở MetaMask bất kỳ để gửi thao tác này, không cần liên kết ví trước.

### Lưu và khôi phục Hardhat local

Archive lưu transaction đã ký, receipt và thông tin block trong `contracts/chain-archive/`. Thư mục này bị Git bỏ qua; hãy sao lưu riêng nếu cần bảo vệ khi mất ổ đĩa hoặc thư mục dự án. Archive không chứa private key. Không sửa `.env` hoặc database khi chạy các lệnh này.

Khi node hiện tại còn chạy, tạo archive ban đầu trước khi tắt node. Chạy trong terminal 1:

```powershell
cd contracts
npm run archive:export
```

Sau khi export báo hoàn tất, mở terminal 2 và chạy:

```powershell
cd contracts
npm run archive:watch
```

Giữ watcher chạy trong terminal riêng. Chỉ bắt đầu backend sau khi export ban đầu hoàn tất.

#### Dừng demo và giữ dữ liệu cho lần sau

1. Trước khi dừng, chờ mọi giao dịch MetaMask hoàn tất và đồng bộ xong trong giao diện. Nếu giao diện báo lỗi sau khi MetaMask báo giao dịch đã xác nhận, không bấm gửi lại; giữ Hardhat chạy và xử lý đồng bộ trước khi tắt.
2. Dừng backend bằng `Ctrl+C` (và dừng frontend nếu muốn). Database PostgreSQL là độc lập với Hardhat; không xóa Docker volume và không dùng `docker compose down -v`.
3. Nếu `archive:watch` đang chạy, nhấn `Ctrl+C` trong terminal watcher và chờ `Final archive sync complete.` để ghi block cuối.
4. Giữ Hardhat node chạy. Từ terminal `contracts/`, chạy `npm run archive:export` để bắt kịp mọi block còn thiếu và xác nhận dòng `Archive complete through block N`. Nếu watcher vừa dừng, export lại vẫn an toàn; lệnh sẽ không ghi trùng block đã archive.
5. Chỉ sau khi export hoàn tất mới nhấn `Ctrl+C` trong terminal Hardhat node. Không cần dừng/xóa database để lưu blockchain.

Trước khi tắt node, archive phải tới block mới nhất của node. Có thể xem số block trong terminal node và số `archivedThrough` trong `contracts/chain-archive/manifest.json`. Nếu watcher không chạy, phải tự chạy `npm run archive:export` trước mỗi lần tắt node.

Sau khi node bị tắt hoặc reset, khởi động lại theo thứ tự sau. Không chạy backend trong lúc restore:

```powershell
cd contracts
npm run node
```

Mở terminal thứ hai; chạy restore trước khi watcher:

```powershell
cd contracts
npm run archive:restore
npm run archive:watch
```

Chỉ chạy backend/frontend sau khi restore báo thành công. Lệnh restore chỉ chấp nhận node mới ở block 0, xác minh chain, genesis, Hardhat/EDR version, account, transaction hash, receipt, event và contract deployment; metadata deployment local sẽ được khôi phục nếu thiếu. Nếu restore lỗi giữa chừng, không dùng node dở dang; khởi động lại một node mới rồi chạy restore lại. Không deploy contract mới trong quá trình này.

Archive watcher dò block mỗi 500 ms. Nếu máy tắt đúng lúc một block mới được mine nhưng chưa kịp ghi vào archive, block đó có thể chưa được khôi phục. Replay giữ transaction hash và trạng thái contract khi dữ liệu giao dịch gốc cho phép; block hash có thể khác. Dùng đúng Hardhat 2.29.2 và giữ nguyên thư mục archive để genesis/deployment hiện tại tiếp tục khớp.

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
