import React, { useEffect, useRef, useState } from 'react';
import AccountMenu from './AccountMenu.jsx';
import { getCachedUser } from '../lib/authSession.js';

const links = [
  { href: '/dashboard', label: 'Không gian làm việc', icon: '▦', group: 'NGHIỆP VỤ' },
  { href: '/properties', label: 'Quản lý hồ sơ', icon: '▤' },
  { href: '/gis', label: 'Bản đồ địa chính', icon: '⌖' },
  { href: '/verify', label: 'Sổ cái Blockchain', icon: '◇' },
  { href: '/layers', label: 'Lớp dữ liệu GIS', icon: '▱', admin: true, group: 'QUẢN TRỊ & BÁO CÁO' },
  { href: '/users', label: 'Người dùng & phân quyền', icon: '♙', admin: true },
  { href: '/audit', label: 'Nhật ký hoạt động', icon: '≋', admin: true },
  { href: '/api-docs', label: 'Tài liệu tích hợp', icon: '⌘', group: 'TRỢ GIÚP' },
];

const breadcrumbLabels = {
  '/dashboard': 'Không gian làm việc', '/properties': 'Quản lý hồ sơ', '/gis': 'Bản đồ địa chính',
  '/verify': 'Sổ cái Blockchain', '/layers': 'Lớp dữ liệu GIS', '/users': 'Người dùng & phân quyền',
  '/audit': 'Nhật ký hoạt động', '/api-docs': 'Tài liệu tích hợp', '/profile': 'Thông tin cá nhân',
  '/notifications': 'Thông báo',
};

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40" fill="none"><path d="M20 3 36 12 20 21 4 12 20 3Z"/><path d="m4 18 16 9 16-9M4 24l16 9 16-9"/></svg></span>;
}

export default function MainNavigation({ rightSlot = null, mode = 'app' }) {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const user = getCachedUser();
  const [search, setSearch] = useState(new URLSearchParams(window.location.search).get('q') || '');
  const searchRef = useRef(null);
  useEffect(() => {
    const focusSearch = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);
  if (mode === 'landing') return <header className="landing-nav"><a href="/" className="brand-lockup"><BrandMark/><span>GIS<span className="brand-dot">·</span>CHAIN<small>HỆ THỐNG HỒ SƠ KHÔNG GIAN</small></span></a><nav>{[{href:'/gis',label:'Bản đồ'}, {href:'/properties',label:'Hồ sơ'}, {href:'/api-docs',label:'Tài liệu'}].map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}</nav><div className="landing-account"><AccountMenu /></div></header>;
  const visible = links.filter((item) => !item.admin || user?.role === 'Admin');
  const current = path.startsWith('/properties/') ? 'Chi tiết hồ sơ' : breadcrumbLabels[path] || 'Không gian làm việc';
  const submitSearch = (event) => {
    event.preventDefault();
    window.location.assign(`/properties${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`);
  };
  return <>
    <aside className="app-sidebar" aria-label="Điều hướng chính">
      <a href="/" className="brand-lockup"><BrandMark/><span>GIS<span className="brand-dot">·</span>CHAIN<small>HỆ THỐNG QUẢN LÝ ĐỊA CHÍNH</small></span></a>
      <div className="sidebar-workspace"><span className="workspace-code">GIS</span><span><small>KHÔNG GIAN DỮ LIỆU</small><strong>Quản lý địa chính</strong></span><span className="workspace-caret">⌄</span></div>
      <nav className="sidebar-links">{visible.map((item) => <React.Fragment key={item.href}>{item.group && <p className="nav-section-label">{item.group}</p>}<a href={item.href} aria-current={path === item.href || (item.href === '/properties' && path.startsWith('/properties/')) ? 'page' : undefined} className={`sidebar-link ${path === item.href || (item.href === '/properties' && path.startsWith('/properties/')) ? 'is-active' : ''}`}><span className="nav-icon">{item.icon}</span>{item.label}{item.href === '/gis' && <span className="nav-link-hint">↗</span>}</a></React.Fragment>)}</nav>
      <div className="sidebar-bottom"><a className="sidebar-settings" href="/profile"><span>⚙</span>Cài đặt tài khoản</a><div className="sidebar-help"><span className="help-spark">✳</span><div><strong>Trung tâm hỗ trợ</strong><small>Tài liệu hướng dẫn & liên hệ</small></div><a href="/api-docs" aria-label="Mở tài liệu">↗</a></div><div className="sidebar-version">GIS-CHAIN · Hệ thống thông tin địa chính</div></div>
    </aside>
    <header className="mobile-app-header"><a href="/" className="brand-lockup"><BrandMark/><span>GIS<span className="brand-dot">·</span>CHAIN</span></a><AccountMenu /></header>
    <div className="app-context-bar"><div className="app-breadcrumb"><span>Không gian làm việc</span><span className="context-chevron">›</span><strong>{current}</strong></div><div className="app-topbar-actions"><form className="global-search" onSubmit={submitSearch}><span aria-hidden="true">⌕</span><input ref={searchRef} aria-label="Tìm kiếm hồ sơ toàn hệ thống" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hồ sơ, chủ sử dụng, địa chỉ…"/><kbd>⌘ K</kbd></form>{rightSlot && <div className="context-meta">{rightSlot}</div>}<AccountMenu /></div></div>
    <nav className="mobile-nav" aria-label="Điều hướng nhanh">{visible.map((item) => <a key={item.href} href={item.href} aria-current={path === item.href ? 'page' : undefined}><span>{item.icon}</span>{item.label.replace('Quản lý ', '').replace(' địa chính', '')}</a>)}</nav>
  </>;
}
