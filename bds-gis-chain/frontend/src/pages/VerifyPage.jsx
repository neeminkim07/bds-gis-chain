import React, { useEffect, useMemo, useState } from 'react';
import MainNavigation from '../components/MainNavigation.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const typeLabels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
const integrityLabels = {
  MATCH: ['Khớp với phiên bản blockchain', 'bg-emerald-50 text-emerald-800 border-emerald-200'],
  MODIFIED: ['Đã thay đổi · cần ghi phiên bản mới', 'bg-amber-50 text-amber-800 border-amber-200'],
  NOT_REGISTERED: ['Chưa đăng ký phiên bản', 'bg-amber-50 text-amber-800 border-amber-200'],
  NODE_OFFLINE: ['Node blockchain không kết nối', 'bg-slate-100 text-slate-700 border-slate-200'],
  CONTRACT_NOT_READY: ['Contract chưa sẵn sàng', 'bg-amber-50 text-amber-800 border-amber-200'],
  READ_ERROR: ['Không đọc được lịch sử contract', 'bg-rose-50 text-rose-800 border-rose-200'],
};

async function verifyApi(path, options = {}) {
  const token = getAuthToken();
  if (!token) throw new Error('Đăng nhập để xem trạng thái xác minh hồ sơ.');
  const response = await fetch(path, { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `HTTP ${response.status}`);
  return body;
}

function StateBadge({ status }) {
  const [label, style] = integrityLabels[status] || ['Chưa có trạng thái', 'bg-slate-100 text-slate-700 border-slate-200'];
  return <span className={`inline-flex rounded-full border px-3 py-1.5 text-xs font-semibold ${style}`}>{label}</span>;
}

export default function VerifyPage() {
  const [items, setItems] = useState([]);
  const [selectedCode, setSelectedCode] = useState(() => new URLSearchParams(window.location.search).get('code') || '');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState(null);
  const [node, setNode] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [registering, setRegistering] = useState(false);
  const [needsSync, setNeedsSync] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const admin = getCachedUser()?.role === 'Admin';

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    Promise.all([
      verifyApi('/api/verify/properties', { signal: controller.signal }),
      verifyApi('/api/verify/status', { signal: controller.signal }),
    ]).then(([list, status]) => {
      if (controller.signal.aborted) return;
      setItems(list.data || []); setNode(status.data || null);
      setSelectedCode((current) => current || list.data?.[0]?.code || '');
    }).catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    if (!selectedCode) { setDetail(null); return undefined; }
    const controller = new AbortController();
    setDetailLoading(true);
    verifyApi(`/api/verify/${encodeURIComponent(selectedCode)}`, { signal: controller.signal })
      .then((body) => { if (!controller.signal.aborted) setDetail(body.data); })
      .catch((loadError) => { if (!controller.signal.aborted) { setDetail(null); setError(loadError.message); } })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedCode, reloadKey]);

  useEffect(() => {
    const latest = detail?.blockchain?.latest;
    const persisted = latest && detail.database?.history?.some((item) =>
      Number(item.chain_version) === Number(latest.version) && item.data_hash?.trim().toLowerCase() === latest.dataHash,
    );
    setNeedsSync(Boolean(latest && detail.currentHash === latest.dataHash && !persisted));
  }, [detail]);

  const filtered = useMemo(() => items.filter((item) => `${item.code} ${item.address || ''}`.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi'))), [items, query]);

  async function register() {
    if (!detail?.property?.id) return;
    setRegistering(true); setNotice(''); setError('');
    try {
      const result = await verifyApi(`/api/verify/register/${detail.property.id}`, { method: 'POST' });
      setNeedsSync(result.data.databaseSynced === false);
      setNotice(result.data.databaseSynced === false
        ? `Blockchain đã xác nhận giao dịch ${result.data.txHash}, nhưng lịch sử PostgreSQL chưa đồng bộ. Làm mới để đối chiếu và xử lý tiếp.`
        : `Đã ghi phiên bản ${result.data.version} lên blockchain. Transaction: ${result.data.tx_hash}`);
      setReloadKey((key) => key + 1);
    } catch (registerError) { setError(registerError.message); }
    finally { setRegistering(false); }
  }

  async function syncHistory() {
    if (!detail?.property?.id) return;
    setRegistering(true); setError('');
    try {
      const result = await verifyApi(`/api/verify/sync/${detail.property.id}`, { method: 'POST' });
      setNotice(result.data?.synced ? `Đã đồng bộ metadata phiên bản ${result.data.version?.version} từ blockchain vào PostgreSQL.` : result.data?.message || 'Database đã đồng bộ.');
      setNeedsSync(false); setReloadKey((key) => key + 1);
    } catch (syncError) { setError(syncError.message); }
    finally { setRegistering(false); }
  }

  return <main className="min-h-screen bg-canvas"><div className="mx-auto max-w-7xl px-4 pb-12 sm:px-7 lg:px-10"><MainNavigation />
    <header className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-800">Blockchain · dấu vân tay hồ sơ</p><h1 className="mt-2 text-3xl font-semibold text-slate-950">Kiểm tra tính toàn vẹn</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">So sánh hash SHA-256 tính từ dữ liệu hiện tại với phiên bản đã ghi trên smart contract.</p></div><button type="button" onClick={() => setReloadKey((key) => key + 1)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700">Làm mới</button></header>
    <div className="mt-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Node</p><p className="mt-2 text-sm font-semibold text-slate-900">{node?.connected ? `Đã kết nối · chain ${node.chainId}` : 'Chưa kết nối'}</p></div><div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Smart contract</p><p className="mt-2 break-all text-xs font-semibold text-slate-900">{node?.contractReady ? node.contractAddress : 'Chưa deploy hoặc chưa cấu hình'}</p></div><div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Quyền ghi của backend</p><p className="mt-2 text-sm font-semibold text-slate-900">{node?.writerAuthorized ? 'Địa chỉ ký được cấp quyền' : node?.writerConfigured ? 'Địa chỉ ký chưa được cấp quyền' : 'Chưa cấu hình khóa ký'}</p></div></div>
    {error && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error} <a href="/login" className="ml-2 font-semibold underline">Đăng nhập</a></div>}{notice && <p role="status" className="mt-4 break-all rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}
    <div className="mt-5 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-200 p-4"><h2 className="text-sm font-semibold text-slate-900">Hồ sơ</h2><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm mã hoặc địa chỉ…" className="mt-3 w-full border border-slate-200 px-3 py-2.5 text-sm" /></div><div className="max-h-[65vh] divide-y divide-slate-100 overflow-auto">{loading ? <p className="p-8 text-center text-sm text-slate-500">Đang tải…</p> : filtered.map((item) => <button key={item.code} type="button" onClick={() => { setSelectedCode(item.code); setNotice(''); setNeedsSync(false); }} className={`block w-full p-4 text-left ${selectedCode === item.code ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}><div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-900">{item.code}</strong><span className="text-[10px] text-slate-500">{item.db_version ? `DB v${item.db_version}` : 'Chưa có phiên bản'}</span></div><p className="mt-1 truncate text-xs text-slate-500">{item.address}</p></button>)}{!loading && !filtered.length && <p className="p-8 text-center text-sm text-slate-500">Không có hồ sơ phù hợp.</p>}</div></aside>
      <section className="min-w-0 space-y-4">{!selectedCode ? <div className="grid min-h-80 place-items-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Chọn hồ sơ để xem đối chiếu.</div> : detailLoading || !detail ? <div className="grid min-h-80 place-items-center rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">{detailLoading ? 'Đang xác minh…' : 'Không tải được chi tiết hồ sơ.'}</div> : <>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{typeLabels[detail.property.type] || detail.property.type} · {detail.property.code}</p><h2 className="mt-2 text-xl font-semibold text-slate-950">{detail.property.address}</h2><p className="mt-1 text-sm text-slate-500">{number.format(Number(detail.property.area) || 0)} m² · {detail.property.owner_name || 'Chưa cập nhật chủ hồ sơ'}</p></div><StateBadge status={detail.integrity} /></div>
          <div className="mt-5"><p className="text-xs font-semibold text-slate-600">Hash hiện tại</p><code className="mt-2 block break-all rounded-xl bg-slate-50 p-3 font-mono text-xs text-slate-800">{detail.currentHash}</code></div>
          {admin && <button type="button" disabled={registering || !node?.connected || !node?.contractReady || !node?.writerAuthorized} onClick={register} className="mt-4 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{registering ? 'Đang gửi giao dịch…' : 'Ghi phiên bản hiện tại lên blockchain'}</button>}
          {admin && needsSync && <button type="button" disabled={registering || !node?.connected || !node?.contractReady} onClick={syncHistory} className="ml-2 mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 disabled:opacity-40">{registering ? 'Đang đồng bộ…' : 'Đồng bộ metadata từ chain'}</button>}
          {admin && (!node?.connected || !node?.contractReady || !node?.writerAuthorized) && <p className="mt-2 text-xs text-amber-800">Không thể ghi phiên bản cho đến khi node, contract và quyền writer của khóa backend được cấu hình.</p>}
        </article>
        <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-200 px-5 py-4"><h3 className="text-sm font-semibold text-slate-900">Lịch sử on-chain</h3><p className="mt-1 text-xs text-slate-500">Chỉ hash được ghi lên blockchain; dữ liệu hồ sơ vẫn nằm trong PostgreSQL.</p></div>{detail.blockchain.history?.length ? <div className="divide-y divide-slate-100">{[...detail.blockchain.history].reverse().map((item) => <div key={item.version} className="grid gap-2 p-4 sm:grid-cols-[90px_1fr]"><strong className="text-xs text-slate-700">Phiên bản {item.version}</strong><div><code className="block break-all font-mono text-[11px] text-slate-700">{item.dataHash}</code><p className="mt-1 break-all text-[10px] text-slate-500">{new Date(item.timestamp * 1000).toLocaleString('vi-VN')} · {item.registeredBy}</p></div></div>)}</div> : <p className="p-8 text-center text-sm text-slate-500">Chưa có phiên bản trên chain hoặc chưa truy vấn được contract.</p>}</article>
      </>}</section>
    </div><p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">Hash chỉ giúp phát hiện dữ liệu khác với phiên bản đã ghi. Nó không xác nhận tính đúng đắn của hồ sơ hay quyền sở hữu pháp lý.</p>
  </div></main>;
}
