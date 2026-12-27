import React, { useEffect, useRef, useState } from 'react';
import { AUTH_CHANGED_EVENT, clearAuthSession, fetchCurrentUser, getAuthToken } from '../lib/authSession.js';

function avatarLetters(username = '') {
  const words = username.trim().split(/[\s._-]+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words[1][0]}` : username.slice(0, 2)).toUpperCase() || 'GC';
}

export default function AccountMenu({ onLogin, onRegister } = {}) {
  const [user, setUser] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef(null);

  useEffect(() => {
    let active = true;
    const loadUser = async () => {
      const token = getAuthToken();
      if (!token) { if (active) setUser(null); return; }
      try {
        const currentUser = await fetchCurrentUser(token);
        if (active) setUser(currentUser);
      } catch {
        clearAuthSession();
        if (active) setUser(null);
      }
    };
    const handleAuthChanged = (event) => {
      setUser(event.detail || null);
      setMenuOpen(false);
    };
    loadUser();
    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    return () => { active = false; window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged); };
  }, []);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const handleClosePopovers = (event) => {
      if (event.detail?.source !== 'account-menu') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('gis:close-popovers', handleClosePopovers);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('gis:close-popovers', handleClosePopovers);
    };
  }, []);

  function toggleMenu() {
    setMenuOpen((open) => {
      const next = !open;
      if (next) window.dispatchEvent(new CustomEvent('gis:close-popovers', { detail: { source: 'account-menu' } }));
      return next;
    });
  }

  if (!user) return <div className="flex items-center gap-2">
    <a href="/recent" className="rounded-xl px-2 py-2.5 text-xs font-medium text-slate-600 transition hover:text-indigo-700">Đã xem</a>
    {onLogin ? <button type="button" onClick={onLogin} className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:text-indigo-700">Đăng nhập</button> : <a href="/login" className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:text-indigo-700">Đăng nhập</a>}
    {onRegister ? <button type="button" onClick={onRegister} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold !text-white shadow-md shadow-indigo-600/15 transition hover:bg-indigo-700">Đăng ký</button> : <a href="/register" className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold !text-white shadow-md shadow-indigo-600/15 transition hover:bg-indigo-700">Đăng ký</a>}
  </div>;

  function logout() {
    clearAuthSession();
    window.location.assign('/login');
  }

  return <div ref={menuContainerRef} className="relative flex items-center gap-2">
    <div className="relative">
      <button type="button" aria-expanded={menuOpen} onClick={toggleMenu} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 shadow-sm transition hover:bg-slate-50">
        <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-xl bg-indigo-100 text-[10px] font-bold text-indigo-700">{user.avatar_data ? <img src={user.avatar_data} alt="" className="h-full w-full object-cover" /> : avatarLetters(user.username)}</span>
        <span className="max-w-28 truncate text-xs font-semibold text-slate-700">{user.username}</span>
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className={`h-3.5 w-3.5 text-slate-500 transition ${menuOpen ? 'rotate-180' : ''}`}><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {menuOpen && <div className="account-menu-dropdown absolute right-0 z-[1150] mt-2 max-h-[80vh] w-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
        <div className="border-b border-slate-100 px-3 py-2.5"><p className="truncate text-xs font-semibold text-slate-900">{user.username}</p><p className="mt-1 text-[10px] text-slate-500">Vai trò: {user.role || 'User'}</p></div>
        <a href="/my-properties" onClick={() => setMenuOpen(false)} className="mt-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-100 text-base text-emerald-800">⌂</span><span><strong className="block font-semibold">Hồ sơ của tôi</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Quản lý BĐS đăng bán & đã mua</small></span><span className="ml-auto text-slate-400">›</span></a>
        <a href="/inquiries" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-orange-50 text-sm text-orange-700">♡</span><span><strong className="block font-semibold">Yêu cầu mua</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Người xem đã gửi yêu cầu mua hồ sơ của bạn</small></span><span className="ml-auto text-slate-400">›</span></a>
        <a href="/transfers" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-sm text-blue-700">⇄</span><span><strong className="block font-semibold">Chuyển hồ sơ</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Xem đề nghị chuyển hồ sơ cho bạn</small></span><span className="ml-auto text-slate-400">›</span></a>
        <a href="/recent" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-sky-50 text-sm text-sky-700">◷</span><span><strong className="block font-semibold">Đã xem gần đây</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Mở lại hồ sơ bạn vừa xem</small></span><span className="ml-auto text-slate-400">›</span></a>
        <a href="/saved" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-sm text-amber-700">♡</span><span><strong className="block font-semibold">Đã lưu</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Danh sách hồ sơ bạn quan tâm</small></span><span className="ml-auto text-slate-400">›</span></a>
        <a href="/profile" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-sm text-violet-700">◎</span><span><strong className="block font-semibold">Trang cá nhân</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Thông tin và cài đặt tài khoản</small></span><span className="ml-auto text-slate-400">›</span></a>
        {user.role === 'Admin' && <><div className="my-1 border-t border-slate-100" /><div className="px-3 pb-1 pt-2 text-[9px] font-bold uppercase tracking-[.14em] text-emerald-800">Quản trị hệ thống</div>
          <a href="/admin/overview" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-sm text-emerald-800">▦</span><span><strong className="block font-semibold">Tổng quan</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Số liệu và tình trạng hệ thống</small></span><span className="ml-auto text-slate-400">›</span></a>
          <a href="/admin/users" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-sm text-blue-700">♙</span><span><strong className="block font-semibold">Quản lý người dùng</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Tài khoản, vai trò và quyền truy cập</small></span><span className="ml-auto text-slate-400">›</span></a>
          <a href="/admin/ledger" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-sm text-amber-700">◇</span><span><strong className="block font-semibold">Sổ cái Blockchain</strong><small className="mt-0.5 block text-[10px] font-normal text-slate-500">Hash và phiên bản đã ghi nhận</small></span><span className="ml-auto text-slate-400">›</span></a>
        </>}
        <div className="my-1 border-t border-slate-100" />
        <button type="button" onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-rose-700 transition hover:bg-rose-50"><span className="grid h-8 w-8 place-items-center rounded-lg bg-rose-50 text-sm text-rose-600">↪</span><span><strong className="block font-semibold">Đăng xuất</strong><small className="mt-0.5 block text-[10px] font-normal text-rose-500">Thoát khỏi tài khoản này</small></span><span className="ml-auto text-rose-300">›</span></button>
      </div>}
    </div>
  </div>;
}
