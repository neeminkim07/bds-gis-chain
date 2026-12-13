import React, { useEffect, useState } from 'react';
import { getAuthToken } from '../lib/authSession.js';

export default function PersonalPropertiesPage({ kind }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const signedIn = Boolean(getAuthToken());
  const title = kind === 'saved' ? 'Hồ sơ đã lưu' : kind === 'recent' ? 'Đã xem gần đây' : 'Hồ sơ của tôi';
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const token = getAuthToken();
        if (kind === 'saved' && !token) { setRows([]); return; }
        if (kind === 'recent' && !token) {
          const codes = JSON.parse(localStorage.getItem('bdsGuestRecent') || '[]');
          const response = await fetch('/api/properties?limit=100', { signal: controller.signal });
          const body = await response.json();
          const byCode = new Map((body.data || []).map((item) => [item.code, item]));
          setRows(codes.map((code) => byCode.get(code)).filter(Boolean));
          return;
        }
        const endpoint = kind === 'mine' ? '/api/properties?mine=1&limit=100' : `/api/account/${kind}`;
        const response = await fetch(endpoint, { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || body.error?.message || 'Không thể tải danh sách.');
        setRows(body.data || []);
      } catch (cause) { if (!controller.signal.aborted) setError(cause.message || 'Có lỗi khi tải dữ liệu.'); }
    }
    load();
    return () => controller.abort();
  }, [kind]);

  return <main className="min-h-screen bg-[#f4f6f4] px-4 py-8 text-[#17251f] sm:px-8"><div className="mx-auto max-w-5xl">
    <a href="/" className="text-sm font-semibold text-[#086b52]">← Bản đồ</a>
    <div className="mt-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-2 text-sm text-[#66776d]">{kind === 'mine' ? 'Quản lý hồ sơ do tài khoản của bạn tạo.' : 'Danh sách hồ sơ của bạn trên GIS·CHAIN.'}</p></div>{kind === 'mine' && <a href="/properties" className="rounded-md bg-[#086b52] px-4 py-2.5 text-sm font-semibold text-white">Tạo hồ sơ</a>}</div>
    {!signedIn && kind === 'saved' && <p className="mt-8 rounded-md border border-[#dfe7e2] bg-white p-5 text-sm">Đăng nhập để lưu hồ sơ và xem danh sách đã lưu trên các thiết bị.</p>}
    {error && <p role="alert" className="mt-6 text-sm text-rose-700">{error}</p>}
    {rows.length ? <div className="mt-6 divide-y divide-[#e5ebe7] border-y border-[#e5ebe7] bg-white">{rows.map((item) => <a key={item.code} href={`/properties/${encodeURIComponent(item.code)}`} className="flex items-center justify-between gap-4 px-4 py-4 hover:bg-[#f8faf8]"><span><strong className="block text-sm">{item.code}</strong><span className="mt-1 block text-xs text-[#66776d]">{item.address}</span></span><span className="text-xs text-[#66776d]">{item.area ? `${Number(item.area).toLocaleString('vi-VN')} m²` : ''}　›</span></a>)}</div> : !error && (kind !== 'saved' || signedIn) && <p className="mt-8 rounded-md border border-[#dfe7e2] bg-white p-5 text-sm text-[#66776d]">Chưa có hồ sơ nào trong danh sách này.</p>}
  </div></main>;
}
