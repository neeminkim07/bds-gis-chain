import React, { useEffect, useState } from 'react';
import MainNavigation from '../components/MainNavigation.jsx';
import { fetchCurrentUser, getAuthToken, saveAuthSession } from '../lib/authSession.js';

function initials(username = '') {
  const parts = username.trim().split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : username.slice(0, 2)).toUpperCase() || 'GC';
}

function roleLabel(role) {
  if (role === 'Admin') return 'Quản trị viên';
  if (role === 'User') return 'Người dùng';
  return role || 'Người dùng';
}

export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ username: '', email: '' });
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    if (!token) {
      setLoading(false);
      return undefined;
    }
    fetchCurrentUser(token)
      .then((user) => {
        if (!active) return;
        setProfile(user);
        setForm({ username: user.username || '', email: user.email || '' });
      })
      .catch((error) => {
        if (active) setMessage({ ok: false, text: error.message || 'Không tải được thông tin tài khoản.' });
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  async function saveProfile(event) {
    event.preventDefault();
    const token = getAuthToken();
    if (!token) {
      setMessage({ ok: false, text: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: form.username.trim(), email: form.email.trim() || null }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const fallback = `Không lưu được hồ sơ (HTTP ${response.status}).`;
        throw new Error(data?.message || data?.error?.message || fallback);
      }
      const nextUser = data?.data?.user || data?.user || { ...profile, username: form.username.trim(), email: form.email.trim() };
      setProfile(nextUser);
      setForm({ username: nextUser.username || '', email: nextUser.email || '' });
      saveAuthSession(token, nextUser);
      setEditing(false);
      setMessage({ ok: true, text: data?.message || 'Thông tin tài khoản đã được cập nhật.' });
    } catch (error) {
      setMessage({ ok: false, text: error.message || 'Không gọi được API cập nhật hồ sơ.' });
    } finally {
      setSaving(false);
    }
  }

  const token = getAuthToken();

  return <main className="min-h-screen bg-canvas text-slate-100 profile-page">
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-7 lg:px-10">
      <MainNavigation />

      <section className="profile-heading">
        <div>
          <span className="profile-eyebrow">TÀI KHOẢN CỦA BẠN</span>
          <h1>Hồ sơ cá nhân</h1>
          <p>Quản lý thông tin đăng nhập và tìm nhanh những khu vực bạn thường dùng.</p>
        </div>
        <a className="profile-map-link" href="/gis"><span aria-hidden="true">⌖</span> Mở bản đồ</a>
      </section>

      {loading ? <section className="profile-state-card" aria-live="polite"><span className="profile-state-icon">…</span><div><h2>Đang tải hồ sơ</h2><p>Chờ một chút, chúng tôi đang lấy thông tin tài khoản của bạn.</p></div></section>
        : !profile ? <section className="profile-state-card profile-state-error">
          <span className="profile-state-icon" aria-hidden="true">i</span>
          <div className="profile-state-copy">
            <h2>{token ? 'Chưa tải được hồ sơ' : 'Bạn cần đăng nhập'}</h2>
            <p>{token ? 'Có thể kết nối đang gián đoạn. Thử tải lại để tiếp tục quản lý tài khoản.' : 'Đăng nhập để xem thông tin tài khoản và các hồ sơ đã lưu.'}</p>
            {message && <p role="alert" className="profile-message is-error">{message.text}</p>}
            {token ? <button type="button" className="profile-primary-button" onClick={() => { setLoading(true); setMessage(null); setLoadAttempt((attempt) => attempt + 1); }}>Thử tải lại</button> : <a className="profile-primary-button" href="/login">Đăng nhập</a>}
          </div>
        </section>
          : <>
            <section className="profile-welcome-card">
              <span className="profile-avatar" aria-hidden="true">{initials(profile.username)}</span>
              <div className="profile-welcome-copy">
                <span className="profile-welcome-label">TÀI KHOẢN GIS-CHAIN</span>
                <h2>{profile.username}</h2>
                <p>{profile.email || 'Bạn chưa thêm địa chỉ email'}</p>
              </div>
              <span className="profile-role-chip"><i aria-hidden="true" />{roleLabel(profile.role)}</span>
              {!editing && <button type="button" className="profile-edit-button" onClick={() => { setForm({ username: profile.username || '', email: profile.email || '' }); setMessage(null); setEditing(true); }}>Chỉnh sửa thông tin</button>}
            </section>

            <div className="profile-content-grid">
              <section className="profile-info-card">
                <div className="profile-card-heading">
                  <span className="profile-card-icon" aria-hidden="true">◎</span>
                  <div><h2>Thông tin tài khoản</h2><p>Thông tin này giúp bạn nhận diện tài khoản khi sử dụng hệ thống.</p></div>
                </div>
                {editing ? <form onSubmit={saveProfile} className="profile-form">
                  <label>Tên đăng nhập <span>Bắt buộc</span>
                    <input required minLength={3} maxLength={50} value={form.username} onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))} autoComplete="username" />
                    <small>Dùng tên dễ nhớ, tối thiểu 3 ký tự.</small>
                  </label>
                  <label>Email <span className="optional">Không bắt buộc</span>
                    <input type="email" maxLength={254} value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="ten@example.com" autoComplete="email" />
                    <small>Email giúp mọi người nhận diện và liên hệ với bạn.</small>
                  </label>
                  <div className="profile-form-actions">
                    <button disabled={saving} type="submit" className="profile-primary-button">{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
                    <button type="button" className="profile-cancel-button" onClick={() => { setEditing(false); setMessage(null); }}>Hủy</button>
                  </div>
                </form> : <dl className="profile-details">
                  <div><dt>Tên đăng nhập</dt><dd>{profile.username || 'Chưa cập nhật'}</dd></div>
                  <div><dt>Email</dt><dd>{profile.email || 'Chưa thêm email'}{!profile.email && <span className="profile-inline-hint">Có thể bổ sung khi chỉnh sửa thông tin.</span>}</dd></div>
                  <div><dt>Quyền sử dụng</dt><dd>{roleLabel(profile.role)}<span className="profile-inline-hint">Quyền truy cập các chức năng trong GIS-CHAIN.</span></dd></div>
                  <div><dt>Mã tài khoản</dt><dd>{profile.id ?? '—'}<span className="profile-inline-hint">Mã này dùng để hệ thống nhận diện tài khoản.</span></dd></div>
                </dl>}
                {message && <p role={message.ok ? 'status' : 'alert'} className={`profile-message ${message.ok ? 'is-success' : 'is-error'}`}>{message.text}</p>}
              </section>

              <aside className="profile-guide-card">
                <div className="profile-card-heading">
                  <span className="profile-card-icon is-guide" aria-hidden="true">✳</span>
                  <div><h2>Bắt đầu từ đâu?</h2><p>Ba lối tắt thường dùng trên GIS-CHAIN.</p></div>
                </div>
                <a className="profile-shortcut" href="/gis"><span className="shortcut-icon">⌖</span><span><strong>Khám phá bản đồ</strong><small>Tìm vị trí và xem hồ sơ trên bản đồ.</small></span><b aria-hidden="true">→</b></a>
                <a className="profile-shortcut" href="/my-properties"><span className="shortcut-icon">▤</span><span><strong>Hồ sơ của tôi</strong><small>Xem các hồ sơ bạn đã đăng.</small></span><b aria-hidden="true">→</b></a>
                <a className="profile-shortcut" href="/saved"><span className="shortcut-icon">♡</span><span><strong>Danh sách đã lưu</strong><small>Mở lại hồ sơ bạn quan tâm.</small></span><b aria-hidden="true">→</b></a>
                <div className="profile-help-note"><span aria-hidden="true">i</span><p>Bạn có thể quay lại trang này bất cứ lúc nào từ menu avatar ở góc trên.</p></div>
              </aside>
            </div>
          </>}
    </div>
  </main>;
}
