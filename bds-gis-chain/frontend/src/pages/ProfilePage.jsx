import React, { useEffect, useRef, useState } from 'react';
import { fetchCurrentUser, getAuthToken, saveAuthSession } from '../lib/authSession.js';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

async function accountRequest(path, token, body, method = 'PATCH') {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.message || data?.error?.message || `Yêu cầu thất bại (HTTP ${response.status}).`);
  return data;
}

function initials(username = '') {
  const parts = username.trim().split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : username.slice(0, 2)).toUpperCase() || 'GC';
}

export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [activeTab, setActiveTab] = useState('profile');
  const [profileForm, setProfileForm] = useState({ username: '', email: '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pendingAvatar, setPendingAvatar] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [message, setMessage] = useState(null);
  const [soldItems, setSoldItems] = useState([]);
  const [soldLoading, setSoldLoading] = useState(false);
  const [soldError, setSoldError] = useState('');
  const [linkingWallet, setLinkingWallet] = useState(false);
  const fileInput = useRef(null);
  const token = getAuthToken();

  useEffect(() => {
    let active = true;
    if (!token) { setLoading(false); return undefined; }
    fetchCurrentUser(token)
      .then((user) => {
        if (!active) return;
        setProfile(user);
        setProfileForm({ username: user.username || '', email: user.email || '' });
      })
      .catch((error) => { if (active) setMessage({ type: 'error', text: error.message || 'Không tải được hồ sơ.' }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (activeTab !== 'sold' || !token) return undefined;
    const controller = new AbortController(); setSoldLoading(true); setSoldError('');
    fetch('/api/account/transfers/sold', { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(async (response) => { const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body?.error?.message || body?.message || 'Không tải được lịch sử hồ sơ đã bán.'); return body; })
      .then((body) => { if (!controller.signal.aborted) setSoldItems(Array.isArray(body.data) ? body.data : []); })
      .catch((error) => { if (!controller.signal.aborted) setSoldError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setSoldLoading(false); });
    return () => controller.abort();
  }, [activeTab, token]);

  function updateSessionUser(user, text) {
    setProfile(user);
    setProfileForm({ username: user.username || '', email: user.email || '' });
    saveAuthSession(token, user);
    setMessage({ type: 'success', text });
  }

  async function saveProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setMessage(null);
    try {
      const data = await accountRequest('/api/auth/me', token, { username: profileForm.username.trim(), email: profileForm.email.trim() || null });
      updateSessionUser(data?.data?.user || data?.user || { ...profile, ...profileForm }, 'Thông tin cá nhân đã được cập nhật.');
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSavingProfile(false); }
  }

  async function saveAvatar(avatar) {
    setSavingAvatar(true);
    setMessage(null);
    try {
      const data = await accountRequest('/api/auth/me/avatar', token, { avatar });
      updateSessionUser(data?.data?.user || data?.user || { ...profile, avatar_data: avatar }, avatar ? 'Ảnh đại diện đã được cập nhật.' : 'Đã xóa ảnh đại diện.');
      setPendingAvatar('');
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSavingAvatar(false); }
  }

  async function handleAvatarFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setMessage({ type: 'error', text: 'Vui lòng chọn ảnh PNG, JPG hoặc WebP.' });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setMessage({ type: 'error', text: 'Ảnh cần nhỏ hơn 2 MB. Hãy chọn ảnh khác hoặc giảm kích thước ảnh.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPendingAvatar(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => setMessage({ type: 'error', text: 'Không đọc được ảnh. Vui lòng thử lại.' });
    reader.readAsDataURL(file);
  }

  async function changePassword(event) {
    event.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setMessage({ type: 'error', text: 'Mật khẩu mới và phần xác nhận chưa trùng khớp.' });
      return;
    }
    setSavingPassword(true);
    setMessage(null);
    try {
      const data = await accountRequest('/api/auth/me/password', token, { currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setMessage({ type: 'success', text: data?.message || 'Đã đổi mật khẩu thành công.' });
    } catch (error) { setMessage({ type: 'error', text: error.message }); }
    finally { setSavingPassword(false); }
  }

  async function linkMetaMask() {
    if (!window.ethereum) { setMessage({ type: 'error', text: 'Không tìm thấy MetaMask. Hãy cài MetaMask rồi tải lại trang.' }); return; }
    setLinkingWallet(true); setMessage(null);
    try {
      const configResponse = await fetch('/api/auth/wallet/config', { headers: { Authorization: `Bearer ${token}` } });
      const configBody = await configResponse.json().catch(() => ({}));
      if (!configResponse.ok) throw new Error(configBody?.error?.message || 'Không đọc được cấu hình mạng blockchain.');
      const targetChainId = Number(configBody.data?.chainId || 31337);
      const targetChainHex = `0x${targetChainId.toString(16)}`;
      let chainId = await window.ethereum.request({ method: 'eth_chainId' });
      if (BigInt(chainId) !== BigInt(targetChainId)) {
        try {
          await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: targetChainHex }] });
        } catch (switchError) {
          if (switchError?.code === 4902) {
            await window.ethereum.request({
              method: 'wallet_addEthereumChain',
              params: [{
                chainId: targetChainHex,
                chainName: 'Hardhat Local',
                rpcUrls: ['http://127.0.0.1:8545'],
                nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
              }],
            });
          } else {
            throw switchError;
          }
        }
        chainId = await window.ethereum.request({ method: 'eth_chainId' });
      }
      if (BigInt(chainId) !== BigInt(targetChainId)) throw new Error(`MetaMask cần kết nối Hardhat local (Chain ID ${targetChainId}).`);
      const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (!address) throw new Error('Bạn chưa chọn tài khoản MetaMask.');
      const challengeResponse = await fetch('/api/auth/wallet/challenge', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const challenge = await challengeResponse.json().catch(() => ({}));
      if (!challengeResponse.ok) throw new Error(challenge?.error?.message || 'Không tạo được yêu cầu xác minh ví.');
      const messageHex = `0x${Array.from(new TextEncoder().encode(challenge.data.message), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
      const signature = await window.ethereum.request({ method: 'personal_sign', params: [messageHex, address] });
      const verifyResponse = await fetch('/api/auth/wallet/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ nonce: challenge.data.nonce, walletAddress: address, signature }),
      });
      const verified = await verifyResponse.json().catch(() => ({}));
      if (!verifyResponse.ok) throw new Error(verified?.error?.message || 'Không xác minh được chữ ký MetaMask.');
      updateSessionUser({ ...profile, ...verified.data.user }, 'Ví MetaMask đã được liên kết và xác minh. Chữ ký này không tạo giao dịch.');
    } catch (error) {
      setMessage({ type: 'error', text: error?.code === 4001 ? 'Bạn đã từ chối yêu cầu trong MetaMask.' : error.message || 'Không liên kết được ví MetaMask.' });
    } finally { setLinkingWallet(false); }
  }

  if (!token) return <main className="profile-page"><section className="profile-access-card"><span className="profile-page-icon">GC</span><h1>Trang cá nhân</h1><p>Đăng nhập để chỉnh sửa thông tin và bảo mật tài khoản.</p><a className="profile-action-primary" href="/login">Đăng nhập</a><a className="profile-back-link" href="/">Quay lại bản đồ</a></section></main>;

  return <main className="profile-page">
    <div className="profile-page-shell">
      <a className="profile-back-link profile-top-back" href="/">← <span>Quay lại bản đồ</span></a>
      <header className="profile-page-heading">
        <span className="profile-overline">GIS·CHAIN / TÀI KHOẢN</span>
        <h1>Trang cá nhân</h1>
        <p>Cập nhật thông tin, ảnh đại diện và cài đặt bảo mật của bạn.</p>
      </header>

      {loading ? <section className="profile-card profile-loading" aria-live="polite">Đang tải thông tin tài khoản…</section> : profile ? <>
        <section className="profile-identity-card">
          <div className="profile-avatar-editor">
            {pendingAvatar || profile.avatar_data ? <img src={pendingAvatar || profile.avatar_data} alt="Ảnh đại diện" /> : <span>{initials(profile.username)}</span>}
            <button type="button" aria-label="Chọn ảnh đại diện" onClick={() => fileInput.current?.click()}>＋</button>
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleAvatarFile} hidden />
          </div>
          <div className="profile-identity-copy">
            <span className="profile-account-label">TÀI KHOẢN CỦA BẠN</span>
            <h2>{profile.username}</h2>
            <p>{profile.email || 'Chưa thêm email'}</p>
            <span className="profile-role-badge">{profile.role === 'Admin' ? 'Quản trị viên' : 'Người dùng'}</span>
          </div>
          <div className="profile-avatar-actions">
            <button type="button" className="profile-action-secondary" onClick={() => fileInput.current?.click()}>Tải ảnh lên</button>
            {pendingAvatar && <button type="button" className="profile-action-primary" onClick={() => saveAvatar(pendingAvatar)} disabled={savingAvatar}>{savingAvatar ? 'Đang lưu…' : 'Lưu ảnh'}</button>}
            {!pendingAvatar && profile.avatar_data && <button type="button" className="profile-text-button" onClick={() => saveAvatar(null)} disabled={savingAvatar}>Xóa ảnh</button>}
            {pendingAvatar && <button type="button" className="profile-text-button" onClick={() => setPendingAvatar('')}>Hủy</button>}
            <small>PNG, JPG hoặc WebP · tối đa 2 MB</small>
          </div>
        </section>

        <nav className="profile-tabs" aria-label="Tài khoản, ví và hồ sơ đã bán" role="tablist">
          <button type="button" role="tab" aria-selected={activeTab === 'profile'} onClick={() => { setActiveTab('profile'); setMessage(null); }}>Thông tin cá nhân</button>
          <button type="button" role="tab" aria-selected={activeTab === 'security'} onClick={() => { setActiveTab('security'); setMessage(null); }}>Mật khẩu & bảo mật</button>
          <button type="button" role="tab" aria-selected={activeTab === 'wallet'} onClick={() => { setActiveTab('wallet'); setMessage(null); }}>Ví MetaMask</button>
          <button type="button" role="tab" aria-selected={activeTab === 'sold'} onClick={() => { setActiveTab('sold'); setMessage(null); }}>Hồ sơ đã bán</button>
        </nav>

        <div className="profile-workspace">
          <section className="profile-card profile-form-card" role="tabpanel">
            {activeTab === 'sold' ? <>
              <div className="profile-section-heading"><span className="profile-section-icon">↗</span><div><h2>Hồ sơ đã bán</h2><p>Các hồ sơ đã chuyển cho người mua và hoàn tất xác nhận trong hệ thống.</p></div></div>
              {soldLoading ? <p className="profile-sold-state">Đang tải lịch sử…</p> : soldError ? <p className="profile-feedback error" role="alert">{soldError}</p> : soldItems.length ? <div className="profile-sold-list">{soldItems.map((item) => <article className="profile-sold-item" key={item.transfer_id}><div><strong>{item.code}</strong><span>{item.address}</span><small>Người nhận: {item.buyer_username || 'Tài khoản không còn hoạt động'} · {item.completed_at ? new Date(item.completed_at).toLocaleString('vi-VN') : 'Thời điểm không rõ'}</small>{item.chain_status === 'confirmed' && <small className="profile-chain-state">Đã neo dấu vết chuyển giao lên Blockchain · phiên bản {item.chain_version}</small>}{item.chain_status !== 'confirmed' && <small className="profile-chain-pending">Blockchain: {item.chain_message || 'Chưa xác nhận dấu vết chuyển giao trên chain.'}</small>}</div><a href={`/properties/${encodeURIComponent(item.code)}`}>Chi tiết →</a></article>)}</div> : <div className="profile-sold-state"><strong>Chưa có hồ sơ nào đã bán</strong><span>Hồ sơ sẽ xuất hiện ở đây sau khi người mua xác nhận chuyển giao.</span></div>}
            </> : activeTab === 'wallet' ? <>
              <div className="profile-section-heading"><span className="profile-section-icon">◇</span><div><h2>Ví Blockchain</h2><p>Liên kết ví để ký trực tiếp các bước chuyển nhượng hồ sơ.</p></div></div>
              <div className="profile-wallet-panel">
                <strong>{profile.wallet_verified_at ? 'Ví đã xác minh' : profile.wallet_address ? 'Ví cũ chưa được xác minh' : 'Chưa liên kết ví'}</strong>
                <code>{profile.wallet_address || 'MetaMask sẽ cung cấp địa chỉ ví sau khi bạn xác nhận.'}</code>
                <p>MetaMask giữ khóa riêng. Ứng dụng không yêu cầu seed phrase và không dùng thao tác liên kết này để gửi giao dịch.</p>
                <button type="button" className="profile-action-primary" onClick={linkMetaMask} disabled={linkingWallet}>{linkingWallet ? 'Đang chờ MetaMask…' : profile.wallet_verified_at ? 'Đổi ví đã liên kết' : 'Liên kết MetaMask'}</button>
              </div>
            </> : activeTab === 'profile' ? <>
              <div className="profile-section-heading"><span className="profile-section-icon">✦</span><div><h2>Thông tin cá nhân</h2><p>Các thay đổi sẽ được áp dụng cho tài khoản của bạn.</p></div></div>
              <form onSubmit={saveProfile} className="profile-edit-form">
                <label>Tên đăng nhập <span className="profile-required">Bắt buộc</span>
                  <input required minLength={3} maxLength={50} autoComplete="username" value={profileForm.username} onChange={(event) => setProfileForm((form) => ({ ...form, username: event.target.value }))} />
                  <small>3–50 ký tự; dùng chữ cái, số, dấu chấm, gạch ngang hoặc gạch dưới.</small>
                </label>
                <label>Email <span className="profile-optional">Không bắt buộc</span>
                  <input type="email" maxLength={254} autoComplete="email" placeholder="ten@example.com" value={profileForm.email} onChange={(event) => setProfileForm((form) => ({ ...form, email: event.target.value }))} />
                  <small>Email giúp nhận diện tài khoản của bạn.</small>
                </label>
                <div className="profile-form-footer"><span>Mã tài khoản <strong>#{profile.id}</strong></span><button className="profile-action-primary" disabled={savingProfile}>{savingProfile ? 'Đang lưu…' : 'Lưu thay đổi'}</button></div>
              </form>
            </> : <>
              <div className="profile-section-heading"><span className="profile-section-icon is-lock">⌑</span><div><h2>Mật khẩu & bảo mật</h2><p>Đổi mật khẩu định kỳ để bảo vệ tài khoản của bạn.</p></div></div>
              <form onSubmit={changePassword} className="profile-edit-form">
                <label>Mật khẩu hiện tại
                  <input required type="password" autoComplete="current-password" maxLength={128} value={passwordForm.currentPassword} onChange={(event) => setPasswordForm((form) => ({ ...form, currentPassword: event.target.value }))} />
                </label>
                <label>Mật khẩu mới
                  <input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={passwordForm.newPassword} onChange={(event) => setPasswordForm((form) => ({ ...form, newPassword: event.target.value }))} />
                  <small>Mật khẩu mới cần dài ít nhất 12 ký tự.</small>
                </label>
                <label>Nhập lại mật khẩu mới
                  <input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={passwordForm.confirmPassword} onChange={(event) => setPasswordForm((form) => ({ ...form, confirmPassword: event.target.value }))} />
                </label>
                <div className="profile-form-footer"><span>Không chia sẻ mật khẩu với người khác.</span><button className="profile-action-primary" disabled={savingPassword}>{savingPassword ? 'Đang cập nhật…' : 'Đổi mật khẩu'}</button></div>
              </form>
            </>}
            {message && <p className={`profile-feedback ${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}
          </section>

          <aside className="profile-side-card">
            <div className="profile-side-icon">✓</div>
            <h2>Tài khoản của bạn</h2>
            <p>Quyền truy cập: <strong>{profile.role === 'Admin' ? 'Quản trị viên' : 'Người dùng'}</strong></p>
            <div className="profile-security-note"><span aria-hidden="true">i</span><p>Thông tin tài khoản được dùng để đăng nhập và quản lý hồ sơ trên bản đồ GIS.</p></div>
            <a href="/" className="profile-map-cta">Tiếp tục xem bản đồ <span aria-hidden="true">→</span></a>
          </aside>
        </div>
      </> : <section className="profile-access-card"><span className="profile-page-icon">!</span><h1>Không tải được hồ sơ</h1><p>{message?.text || 'Kiểm tra kết nối rồi thử tải lại trang.'}</p><button className="profile-action-primary" onClick={() => window.location.reload()}>Thử lại</button></section>}
    </div>
  </main>;
}
