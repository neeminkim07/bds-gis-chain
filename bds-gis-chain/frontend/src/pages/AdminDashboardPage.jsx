import React, { useEffect, useState } from 'react';
import AdminPageFrame from '../components/AdminPageFrame.jsx';
import { getAuthToken } from '../lib/authSession.js';

async function adminGet(path, signal) {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json', Authorization: `Bearer ${getAuthToken()}` } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `Không tải được dữ liệu (HTTP ${response.status}).`);
  return body;
}

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const currencyFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

export default function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    Promise.all([
      adminGet('/api/gis/statistics', controller.signal),
      adminGet('/api/users?page=1&limit=1', controller.signal),
      adminGet('/api/verify/status', controller.signal),
      adminGet('/api/verify/ledger?page=1&limit=1', controller.signal),
      adminGet('/api/audit?limit=6', controller.signal),
    ]).then(([stats, users, blockchain, ledger, audit]) => {
      if (!controller.signal.aborted) setData({ stats: stats.data, users: users.pagination?.total || 0, blockchain: blockchain.data, ledger: ledger.pagination?.total || 0, audit: audit.data || [] });
    }).catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || 'Không tải được dữ liệu tổng quan.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadKey]);

  const summary = data?.stats?.summary || {};
  const chain = data?.blockchain;
  const chainLabel = !chain?.connected ? 'Node chưa kết nối' : !chain?.contractReady ? 'Chưa có smart contract' : 'Đã kết nối';

  return <AdminPageFrame active="/admin/overview" title="Tổng quan hệ thống" description="Theo dõi nhanh dữ liệu bất động sản, tài khoản và trạng thái ghi nhận Blockchain.">
    {error && <div className="admin-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setReloadKey((key) => key + 1)}>Thử tải lại</button></div>}
    <div className="admin-metrics">
      <article><span className="admin-metric-icon green">⌂</span><small>Tổng hồ sơ</small><strong>{loading ? '…' : numberFormat.format(Number(summary.total) || 0)}</strong><p>Hồ sơ đang hoạt động</p></article>
      <article><span className="admin-metric-icon blue">▱</span><small>Tổng diện tích</small><strong>{loading ? '…' : `${numberFormat.format(Number(summary.total_area_m2) || 0)} m²`}</strong><p>Cộng từ dữ liệu hồ sơ</p></article>
      <article><span className="admin-metric-icon amber">♙</span><small>Tài khoản</small><strong>{loading ? '…' : numberFormat.format(data?.users || 0)}</strong><p>Người dùng và quản trị viên</p></article>
      <article><span className="admin-metric-icon violet">◇</span><small>Phiên bản sổ cái</small><strong>{loading ? '…' : numberFormat.format(data?.ledger || 0)}</strong><p>Hash phiên bản đã ghi nhận</p></article>
    </div>

    <section className="admin-overview-grid">
      <article className="admin-panel">
        <div className="admin-panel-heading"><div><span>PHÂN BỐ DỮ LIỆU</span><h2>Hồ sơ theo loại hình</h2></div><a href="/">Mở bản đồ ↗</a></div>
        {(data?.stats?.by_type || []).length ? <div className="admin-type-bars">{data.stats.by_type.map((item) => {
          const labels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
          const max = Math.max(...data.stats.by_type.map((entry) => Number(entry.count) || 0), 1);
          return <div key={item.type}><div><span>{labels[item.type] || item.type}</span><strong>{numberFormat.format(Number(item.count) || 0)}</strong></div><i><b style={{ width: `${(Number(item.count) / max) * 100}%` }} /></i></div>;
        })}</div> : <div className="admin-empty-inline">{loading ? 'Đang tải thống kê…' : 'Chưa có dữ liệu phân loại.'}</div>}
        <div className="admin-summary-strip"><span>Giá trung bình</span><strong>{loading ? '…' : `${currencyFormat.format(Number(summary.average_price) || 0)} ₫`}</strong></div>
      </article>
      <article className="admin-panel admin-chain-card">
        <div className="admin-panel-heading"><div><span>TRẠNG THÁI MẠNG</span><h2>Blockchain</h2></div><i className={chain?.connected && chain?.contractReady ? 'online' : 'offline'} /></div>
        <strong className="admin-chain-status">{loading ? 'Đang kiểm tra…' : chainLabel}</strong>
        <dl><div><dt>Chain ID</dt><dd>{chain?.chainId ?? '—'}</dd></div><div><dt>Khối hiện tại</dt><dd>{chain?.blockNumber ?? '—'}</dd></div><div><dt>Địa chỉ contract</dt><dd title={chain?.contractAddress || ''}>{chain?.contractAddress || 'Chưa cấu hình'}</dd></div><div><dt>Writer được cấp quyền</dt><dd>{chain?.writerAuthorized ? 'Có' : 'Chưa'}</dd></div></dl>
        <a className="admin-inline-link" href="/admin/ledger">Mở sổ cái Blockchain →</a>
      </article>
    </section>

    <section className="admin-panel admin-activity-panel"><div className="admin-panel-heading"><div><span>NHẬT KÝ HỆ THỐNG</span><h2>Hoạt động gần đây</h2></div><a href="/admin/ledger">Sổ cái Blockchain ↗</a></div>
      {data?.audit?.length ? <div className="admin-activity-list">{data.audit.map((item) => <article key={item.id}><span>{item.entity_type === 'property' ? '⌂' : item.entity_type === 'user' ? '♙' : '◇'}</span><div><strong>{item.summary}</strong><small>{item.actor || 'Tài khoản hệ thống'} · {new Date(item.created_at).toLocaleString('vi-VN')}</small></div><small>{item.entity_type}</small></article>)}</div> : <div className="admin-empty-inline">{loading ? 'Đang tải nhật ký…' : 'Chưa có hoạt động được ghi nhận.'}</div>}
    </section>
  </AdminPageFrame>;
}
