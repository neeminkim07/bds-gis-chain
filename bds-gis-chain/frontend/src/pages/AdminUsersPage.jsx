import React, { useCallback, useEffect, useState } from 'react';
import AdminPageFrame from '../components/AdminPageFrame.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const PAGE_SIZE = 25;
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' });
const blankForm = { username: '', email: '', password: '', role: 'User', wallet_address: '' };

async function adminRequest(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${getAuthToken()}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `Yêu cầu thất bại (HTTP ${response.status}).`);
  return body;
}

export default function AdminUsersPage() {
  const self = getCachedUser();
  const [users, setUsers] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, pages: 0 });
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(blankForm);

  const loadUsers = useCallback(async (signal) => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (query.trim()) params.set('q', query.trim());
      const body = await adminRequest(`/api/users?${params}`, { signal });
      if (!signal.aborted) { setUsers(Array.isArray(body.data) ? body.data : []); setPagination(body.pagination || { total: 0, pages: 0 }); }
    } catch (loadError) { if (!signal.aborted) setError(loadError.message || 'Không tải được người dùng.'); }
    finally { if (!signal.aborted) setLoading(false); }
  }, [page, query]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => loadUsers(controller.signal), 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadUsers, reloadKey]);

  function openEditor(user = null) {
    setEditing(user);
    setForm(user ? { username: user.username || '', email: user.email || '', password: '', role: user.role || 'User', wallet_address: user.wallet_address || '' } : blankForm);
    setDialogOpen(true);
  }

  async function saveUser(event) {
    event.preventDefault(); setWorking(true); setError('');
    try {
      const payload = { username: form.username.trim(), email: form.email.trim() || null, role: form.role, wallet_address: form.wallet_address.trim() || null };
      if (editing) await adminRequest(`/api/users/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      else await adminRequest('/api/users', { method: 'POST', body: JSON.stringify({ ...payload, password: form.password }) });
      setNotice(editing ? `Đã cập nhật tài khoản ${payload.username}.` : `Đã tạo tài khoản ${payload.username}.`);
      setDialogOpen(false); setEditing(null); setForm(blankForm); setPage(1); setReloadKey((key) => key + 1);
    } catch (saveError) { setError(saveError.message || 'Không lưu được tài khoản.'); }
    finally { setWorking(false); }
  }

  async function toggleActive(user) {
    setWorking(true); setError(''); setNotice('');
    try {
      await adminRequest(`/api/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: !user.is_active }) });
      setNotice(user.is_active ? `Đã khóa tài khoản ${user.username}.` : `Đã mở khóa tài khoản ${user.username}.`);
      setReloadKey((key) => key + 1);
    } catch (toggleError) { setError(toggleError.message || 'Không đổi được trạng thái tài khoản.'); }
    finally { setWorking(false); }
  }

  return <AdminPageFrame active="/admin/users" title="Quản lý người dùng" description="Tìm tài khoản, cập nhật vai trò, thông tin ví và quyền truy cập.">
    <section className="admin-panel admin-users-panel">
      <div className="admin-users-toolbar"><label><span>⌕</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Tìm username hoặc email…" aria-label="Tìm tài khoản" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Xóa tìm kiếm">×</button>}</label><span>{pagination.total} tài khoản</span><button type="button" className="admin-primary-button" onClick={() => openEditor()}>＋ Thêm tài khoản</button></div>
      {error && <div className="admin-alert" role="alert">{error}<button type="button" onClick={() => setReloadKey((key) => key + 1)}>Tải lại</button></div>}
      {notice && <div className="admin-success" role="status">{notice}<button type="button" onClick={() => setNotice('')}>Đóng</button></div>}
      <p className="admin-users-hint">Tài khoản đang đăng nhập không thể tự khóa hoặc tự hạ quyền. Luôn giữ ít nhất một Admin đang hoạt động.</p>
      <div className="admin-table-wrap"><table className="admin-users-table"><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Ví được cấp quyền</th><th>Trạng thái</th><th>Ngày tạo</th><th>Thao tác</th></tr></thead><tbody>
        {loading && <tr><td colSpan="6" className="admin-table-message">Đang tải danh sách…</td></tr>}
        {!loading && users.map((user) => { const isSelf = String(user.id) === String(self?.id); return <tr key={user.id}><td><strong>{user.username}</strong><small>{user.email || 'Chưa có email'}{isSelf ? ' · Bạn' : ''}</small></td><td><select disabled={working || isSelf} value={user.role} aria-label={`Vai trò của ${user.username}`} onChange={async (event) => { setWorking(true); setError(''); try { await adminRequest(`/api/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ role: event.target.value }) }); setNotice(`Đã cập nhật vai trò của ${user.username}.`); setReloadKey((key) => key + 1); } catch (roleError) { setError(roleError.message); } finally { setWorking(false); } }}><option>User</option><option>Admin</option></select></td><td className="admin-wallet-cell" title={user.wallet_address || ''}>{user.wallet_address || 'Chưa cấp ví'}</td><td><span className={`admin-user-status ${user.is_active ? 'active' : 'locked'}`}><i />{user.is_active ? 'Đang hoạt động' : 'Đã khóa'}</span></td><td>{user.created_at ? dateFormat.format(new Date(user.created_at)) : '—'}</td><td><div className="admin-user-actions"><button type="button" disabled={working} onClick={() => openEditor(user)}>Sửa</button><button type="button" disabled={working || isSelf} className={user.is_active ? 'lock' : 'unlock'} onClick={() => toggleActive(user)}>{user.is_active ? 'Khóa' : 'Mở khóa'}</button></div></td></tr>; })}
        {!loading && !users.length && <tr><td colSpan="6" className="admin-table-message">Không tìm thấy tài khoản phù hợp.</td></tr>}
      </tbody></table></div>
      {!error && pagination.pages > 1 && <nav className="admin-pagination" aria-label="Phân trang tài khoản"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Trước</button><span>Trang {page} / {pagination.pages}</span><button type="button" disabled={page >= pagination.pages || loading} onClick={() => setPage((current) => current + 1)}>Sau</button></nav>}
    </section>
    {dialogOpen && <UserDialog key={editing?.id || 'new-user'} user={editing} form={form} setForm={setForm} working={working} onClose={() => { setDialogOpen(false); setForm(blankForm); }} onSubmit={saveUser} />}
  </AdminPageFrame>;
}

function UserDialog({ user, form, setForm, working, onClose, onSubmit }) {
  return <div className="admin-dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><form className="admin-dialog" onSubmit={onSubmit}>
    <div className="admin-dialog-heading"><div><span>{user ? 'CẬP NHẬT TÀI KHOẢN' : 'TẠO TÀI KHOẢN'}</span><h2>{user ? `Sửa ${user.username}` : 'Thêm người dùng'}</h2></div><button type="button" onClick={onClose} aria-label="Đóng">×</button></div>
    <label>Tên đăng nhập<input required minLength={3} maxLength={50} value={form.username} onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))} /></label>
    <label>Email <small>Không bắt buộc</small><input type="email" maxLength={254} value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></label>
    {!user && <label>Mật khẩu khởi tạo<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} /><small>Tối thiểu 12 ký tự. Hệ thống sẽ lưu mật khẩu dưới dạng đã băm.</small></label>}
    <label>Vai trò<select value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}><option>User</option><option>Admin</option></select></label>
    <label>Địa chỉ ví được cấp quyền <small>Không bắt buộc</small><input maxLength={128} value={form.wallet_address} onChange={(event) => setForm((current) => ({ ...current, wallet_address: event.target.value }))} placeholder="0x…" /></label>
    {form.role === 'Admin' && <p className="admin-dialog-warning">Quyền Admin cho phép quản lý tài khoản và ghi phiên bản lên blockchain.</p>}
    <footer><button type="button" onClick={onClose}>Hủy</button><button type="submit" disabled={working}>{working ? 'Đang lưu…' : user ? 'Lưu thay đổi' : 'Tạo tài khoản'}</button></footer>
  </form></div>;
}
