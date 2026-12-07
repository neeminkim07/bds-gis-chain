import React, { useEffect, useMemo, useState } from 'react';
import MainNavigation from '../components/MainNavigation.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const actionLabels = { create: 'Tạo', update: 'Cập nhật', delete: 'Lưu trữ', bulk_upsert: 'Nhập dữ liệu', register_hash: 'Ghi hash', import: 'Nạp lớp' };
const entityLabels = { property: 'Hồ sơ', user: 'Tài khoản', reference_layer: 'Lớp GIS' };

async function fetchAudit() {
  const token = getAuthToken();
  if (!token) throw new Error('Đăng nhập để xem nhật ký.');
  const response = await fetch('/api/audit?limit=100', { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `HTTP ${response.status}`);
  return body.data || [];
}

export default function AuditPage() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const admin = getCachedUser()?.role === 'Admin';
  useEffect(() => {
    let active = true;
    if (!admin) { setLoading(false); return () => { active = false; }; }
    setLoading(true); setError('');
    fetchAudit().then((data) => { if (active) setItems(data); }).catch((loadError) => { if (active) setError(loadError.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, admin]);
  const filtered = useMemo(() => filter === 'all' ? items : items.filter((item) => item.entity_type === filter), [filter, items]);

  return <main className="min-h-screen bg-canvas"><div className="mx-auto max-w-7xl px-4 pb-12 sm:px-7 lg:px-10"><MainNavigation />
    <header className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-800">Kiểm soát thay đổi</p><h1 className="mt-2 text-3xl font-semibold text-slate-950">Nhật ký hoạt động</h1><p className="mt-2 text-sm text-slate-600">Theo dõi thay đổi hồ sơ, tài khoản, lớp GIS và giao dịch ghi hash.</p></div><button type="button" onClick={() => setReload((value) => value + 1)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700">Làm mới</button></header>
    {!admin && <p role="alert" className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Nhật ký hệ thống chỉ dành cho Admin.</p>}
    {error && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4"><p className="text-sm font-semibold text-slate-800">{loading ? 'Đang tải…' : `${filtered.length} sự kiện`}</p><select aria-label="Lọc nhật ký theo loại dữ liệu" value={filter} onChange={(event) => setFilter(event.target.value)} className="border border-slate-200 px-3 py-2 text-sm"><option value="all">Tất cả hoạt động</option><option value="property">Hồ sơ</option><option value="reference_layer">Lớp GIS</option><option value="user">Tài khoản</option></select></div>
    <section className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white">{loading ? <p className="p-10 text-center text-sm text-slate-500">Đang tải nhật ký…</p> : !filtered.length ? <div className="p-10 text-center"><p className="text-sm font-semibold text-slate-800">Chưa có sự kiện</p><p className="mt-1 text-xs text-slate-500">Các thao tác mới sẽ được ghi tại đây.</p></div> : <div className="divide-y divide-slate-100">{filtered.map((item) => <article key={item.id} className="grid gap-2 px-5 py-4 sm:grid-cols-[170px_1fr_190px]"><div><span className="text-xs font-bold text-emerald-800">{actionLabels[item.action] || item.action} · {entityLabels[item.entity_type] || item.entity_type}</span><p className="mt-1 text-[11px] text-slate-500">{new Date(item.created_at).toLocaleString('vi-VN')}</p></div><div><p className="text-sm font-medium text-slate-900">{item.summary}</p>{item.metadata?.txHash && <code className="mt-1 block break-all text-[10px] text-slate-500">Tx: {item.metadata.txHash}</code>}</div><p className="text-xs text-slate-500">Thực hiện bởi <strong className="font-semibold text-slate-700">{item.actor || 'Tài khoản đã xóa'}</strong></p></article>)}</div>}</section>
    <p className="mt-4 text-xs leading-5 text-slate-500">Nhật ký là bản ghi vận hành của ứng dụng. Hash blockchain giúp đối chiếu nội dung phiên bản; nhật ký không phải bằng chứng pháp lý.</p>
  </div></main>;
}
