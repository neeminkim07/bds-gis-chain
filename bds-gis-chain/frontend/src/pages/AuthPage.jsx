import React, { useEffect, useState } from 'react';
import { clearAuthSession, fetchCurrentUser, getAuthToken, saveAuthSession } from '../lib/authSession.js';

const authApi = {
  login: { path: '/api/auth/login', title: 'Đăng nhập' },
  register: { path: '/api/auth/register', title: 'Tạo tài khoản' },
};

function readApiMessage(data, fallback) {
  return data?.message || data?.error || data?.detail || fallback;
}

export default function AuthPage({ initialMode = 'login', onClose }) {
  const [mode, setMode] = useState(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [sessionUser, setSessionUser] = useState(null);
  const [sessionChecking, setSessionChecking] = useState(false);
  const [sessionError, setSessionError] = useState('');

  const currentApi = authApi[mode];

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return undefined;
    let active = true;
    setSessionChecking(true);
    fetchCurrentUser(token)
      .then((user) => { if (active) setSessionUser(user); })
      .catch((error) => {
        if (!active) return;
        clearAuthSession();
        setSessionUser(null);
        setSessionError(error.message || 'Phiên đăng nhập không còn hợp lệ.');
      })
      .finally(() => { if (active) setSessionChecking(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => { if (event.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  async function handleSubmit(event) {
    event.preventDefault();
    setResult(null);

    if (mode === 'register' && password !== confirmPassword) {
      setResult({ ok: false, message: 'Mật khẩu xác nhận chưa khớp.' });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(currentApi.path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          ...(mode === 'register' && email.trim() ? { email: email.trim() } : {}),
        }),
      });
      const rawBody = await response.text();
      let data;
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = { responseText: rawBody };
      }

      const token = data?.token || data?.accessToken || data?.data?.token;
      if (response.ok && token) {
        setSessionError('');
        try {
          const apiUser = await fetchCurrentUser(token);
          const user = { ...apiUser, ...(data?.user || {}) };
          saveAuthSession(token, user);
          setSessionUser(user);
          if (mode === 'login') {
            if (onClose) onClose();
            else window.location.assign('/');
            return;
          }
        } catch (error) {
          clearAuthSession();
          setSessionUser(null);
          setSessionError(`Đăng nhập thành công nhưng xác minh token thất bại: ${error.message}`);
        }
      }

      setResult({
        ok: response.ok,
        status: response.status,
        message: response.ok
          ? readApiMessage(data, `${currentApi.title} thành công.`)
          : readApiMessage(data, `API trả về HTTP ${response.status}.`),
        data,
      });
    } catch (error) {
      setResult({
        ok: false,
        message: 'Chưa kết nối được dịch vụ tài khoản. Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên.',
        error: error.message,
      });
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setResult(null);
    if (['/login', '/register'].includes(window.location.pathname)) window.history.replaceState(null, '', nextMode === 'login' ? '/login' : '/register');
  }

  function logout() {
    clearAuthSession();
    setSessionUser(null);
    setSessionError('');
    setResult({ ok: true, message: 'Đã xóa token đăng nhập khỏi phiên trình duyệt.' });
  }

  return (
    <div className="auth-popup-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <section className="auth-popup" role="dialog" aria-modal="true" aria-labelledby="auth-popup-heading">
        <button type="button" className="auth-popup-close" onClick={() => onClose?.()} aria-label="Đóng">×</button>
        <div className="auth-popup-brand"><span>GIS</span><strong>GIS·CHAIN</strong><small>Hồ sơ bất động sản trên bản đồ</small></div>
        <div className="auth-popup-tabs" role="tablist" aria-label="Đăng nhập hoặc đăng ký">
          {Object.entries(authApi).map(([key, value]) => <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => switchMode(key)}>{value.title}</button>)}
        </div>
        <div className="auth-popup-heading"><h2 id="auth-popup-heading">{mode === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản mới'}</h2><p>{mode === 'login' ? 'Đăng nhập để tiếp tục khám phá bản đồ.' : 'Tạo tài khoản để lưu và quản lý hồ sơ của bạn.'}</p></div>
        <form onSubmit={handleSubmit} className="auth-popup-form">
          <label><span>{mode === 'login' ? 'Tên đăng nhập hoặc email' : 'Tên đăng nhập'}</span><input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} placeholder={mode === 'login' ? 'Nhập tên đăng nhập hoặc email' : 'Chọn tên đăng nhập'} /></label>
          {mode === 'register' && <label><span>Email <em>(không bắt buộc)</em></span><input autoComplete="email" type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ban@example.com" /></label>}
          <label><span>Mật khẩu {mode === 'register' && <em>(ít nhất 12 ký tự)</em>}</span><div className="auth-popup-password"><input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} type={showPassword ? 'text' : 'password'} required minLength={mode === 'register' ? 12 : undefined} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Nhập mật khẩu" /><button type="button" onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? 'Ẩn' : 'Hiện'}</button></div></label>
          {mode === 'register' && <label><span>Xác nhận mật khẩu</span><input autoComplete="new-password" type="password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Nhập lại mật khẩu" /></label>}
          <button type="submit" disabled={submitting} className="auth-popup-submit">{submitting ? 'Đang xử lý…' : currentApi.title}<span>→</span></button>
        </form>
        {(sessionChecking || sessionUser || sessionError) && <section className="auth-popup-session" aria-live="polite">{sessionChecking && <p>Đang xác minh phiên đăng nhập…</p>}{sessionUser && <div><span><strong>{sessionUser.username}</strong><small>Phiên hợp lệ · {sessionUser.role}</small></span><button type="button" onClick={logout}>Đăng xuất</button></div>}{sessionError && <p>{sessionError}</p>}</section>}
        {result && <div role={result.ok ? 'status' : 'alert'} className={`auth-popup-result ${result.ok ? 'success' : 'error'}`}>{result.message}</div>}
        <p className="auth-popup-foot">Bạn tiếp tục nghĩa là đồng ý với <a href="/terms">điều khoản</a> và <a href="/privacy">chính sách bảo mật</a>.</p>
      </section>
    </div>
  );
}
