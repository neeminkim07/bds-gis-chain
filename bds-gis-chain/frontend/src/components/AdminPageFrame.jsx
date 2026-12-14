import React from 'react';
import { getCachedUser, getAuthToken } from '../lib/authSession.js';

const sections = [
  { href: '/admin/overview', label: 'Tổng quan', icon: '▦' },
  { href: '/admin/users', label: 'Quản lý người dùng', icon: '♙' },
  { href: '/admin/ledger', label: 'Sổ cái Blockchain', icon: '◇' },
];

export default function AdminPageFrame({ active, title, description, eyebrow = 'KHÔNG GIAN QUẢN TRỊ', children }) {
  const isAdmin = Boolean(getAuthToken() && getCachedUser()?.role === 'Admin');
  if (!isAdmin) return <main className="admin-page"><div className="admin-shell"><a className="admin-back" href="/">← Quay lại bản đồ</a><section className="admin-access-card"><span>403</span><h1>Khu vực dành cho quản trị viên</h1><p>Đăng nhập bằng tài khoản Admin để truy cập các công cụ quản trị.</p><a href="/login">Đăng nhập Admin</a></section></div></main>;

  return <main className="admin-page"><div className="admin-shell">
    <div className="admin-page-top"><a className="admin-back" href="/">← Quay lại bản đồ</a><span className="admin-session-chip"><i /> Chế độ Admin</span></div>
    <header className="admin-heading"><div><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div><div className="admin-heading-mark" aria-hidden="true">GC</div></header>
    <nav className="admin-tabs" aria-label="Công cụ quản trị">{sections.map((section) => <a href={section.href} key={section.href} className={active === section.href ? 'active' : ''} aria-current={active === section.href ? 'page' : undefined}><span>{section.icon}</span>{section.label}</a>)}</nav>
    {children}
  </div></main>;
}
