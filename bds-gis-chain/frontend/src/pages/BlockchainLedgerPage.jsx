import React, { useEffect, useState } from 'react';
import AdminPageFrame from '../components/AdminPageFrame.jsx';
import { getAuthToken } from '../lib/authSession.js';

async function ledgerGet(path, signal) {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json', Authorization: `Bearer ${getAuthToken()}` } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `Không tải được sổ cái (HTTP ${response.status}).`);
  return body;
}

export default function BlockchainLedgerPage() {
  const [entries, setEntries] = useState([]);
  const [chain, setChain] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 });
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true); setError('');
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (query.trim()) params.set('q', query.trim());
      Promise.all([ledgerGet(`/api/verify/ledger?${params}`, controller.signal), ledgerGet('/api/verify/status', controller.signal)])
        .then(([ledger, status]) => {
          if (controller.signal.aborted) return;
          setEntries(Array.isArray(ledger.data) ? ledger.data : []);
          setPagination(ledger.pagination || { page, pages: 0, total: 0 });
          setChain(status.data || null);
        }).catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || 'Không tải được dữ liệu Blockchain.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [page, query, reloadKey]);

  async function copyHash(hash) {
    try { await navigator.clipboard.writeText(hash); setCopied(hash); window.setTimeout(() => setCopied(''), 1800); }
    catch { setError('Trình duyệt không cho phép sao chép hash lúc này.'); }
  }

  const connected = Boolean(chain?.connected && chain?.contractReady);

  return <AdminPageFrame active="/admin/ledger" title="Sổ cái Blockchain" description="Tra cứu các phiên bản hash được ghi nhận và trạng thái đối chiếu với PostgreSQL.">
    <section className="ledger-summary">
      <article><span className={`ledger-health-dot ${chain?.connected ? 'online' : 'offline'}`} /><div><small>Kết nối node</small><strong>{chain?.connected ? 'Đang kết nối' : chain ? 'Ngoại tuyến' : 'Đang kiểm tra…'}</strong></div></article>
      <article><span className="ledger-summary-icon">◇</span><div><small>Smart contract</small><strong>{chain?.contractReady ? 'Sẵn sàng' : chain ? 'Chưa sẵn sàng' : 'Đang kiểm tra…'}</strong></div></article>
      <article><span className="ledger-summary-icon">▤</span><div><small>Phiên bản trong sổ</small><strong>{pagination.total}</strong></div></article>
      <article><span className="ledger-summary-icon">#</span><div><small>Chain ID / Block</small><strong>{chain?.chainId ?? '—'}{chain?.blockNumber != null ? ` / ${chain.blockNumber}` : ''}</strong></div></article>
    </section>

    <section className="admin-panel ledger-panel">
      <div className="admin-panel-heading"><div><span>SỔ PHIÊN BẢN</span><h2>Hash hồ sơ bất động sản</h2></div><label className="ledger-search"><span>⌕</span><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Mã hồ sơ, địa chỉ hoặc hash" aria-label="Tìm trong sổ cái" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Xóa từ khóa">×</button>}</label></div>
      {!connected && chain && <div className="ledger-note">Sổ cái ứng dụng vẫn hiển thị các phiên bản đã đồng bộ. Node/contract hiện chưa sẵn sàng để đọc trực tiếp hoặc ghi giao dịch mới.</div>}
      {error && <div className="admin-alert" role="alert">{error}<button type="button" onClick={() => { setPage(1); setReloadKey((key) => key + 1); }}>Thử lại</button></div>}
      {copied && <p className="ledger-copied" role="status">Đã sao chép hash vào clipboard.</p>}
      {loading ? <div className="admin-empty-inline">Đang tải các phiên bản…</div> : entries.length ? <div className="ledger-list">{entries.map((entry) => <article key={entry.id} className="ledger-entry">
        <div className="ledger-entry-mark">◇</div>
        <div className="ledger-entry-main"><div className="ledger-entry-heading"><strong>{entry.code}</strong><span>{entry.chain_version ? `Chain v${entry.chain_version}` : `CSDL v${entry.version}`}</span><span className={`ledger-entry-state ${entry.tx_hash ? 'confirmed' : 'synced'}`}>{entry.tx_hash ? 'Đã ghi giao dịch' : 'Đã đồng bộ'}</span></div><p>{entry.address || 'Chưa có địa chỉ'}</p><div className="ledger-entry-data"><span>Hash dữ liệu</span><code title={entry.data_hash}>{entry.data_hash}</code><button type="button" onClick={() => copyHash(entry.data_hash)}>{copied === entry.data_hash ? 'Đã chép' : 'Sao chép'}</button></div>{entry.tx_hash && <div className="ledger-entry-data tx"><span>Tx hash</span><code title={entry.tx_hash}>{entry.tx_hash}</code><button type="button" onClick={() => copyHash(entry.tx_hash)}>{copied === entry.tx_hash ? 'Đã chép' : 'Sao chép'}</button></div>}</div>
        <div className="ledger-entry-time"><span>{entry.block_number ? `Block ${entry.block_number}` : entry.actor ? `Bởi ${entry.actor}` : 'Blockchain'}</span><time>{entry.created_at ? new Date(entry.created_at).toLocaleString('vi-VN') : '—'}</time></div>
      </article>)}</div> : <div className="ledger-empty"><span>◇</span><h3>{query ? 'Không tìm thấy phiên bản phù hợp' : 'Sổ cái chưa có phiên bản nào'}</h3><p>{query ? 'Thử mã hồ sơ hoặc một phần của hash khác.' : 'Khi hồ sơ được ghi nhận thành công lên contract, thông tin phiên bản sẽ xuất hiện ở đây.'}</p><a href="/">Mở bản đồ để xem hồ sơ →</a></div>}
      {!loading && pagination.pages > 1 && <nav className="admin-pagination" aria-label="Phân trang sổ cái"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Trước</button><span>Trang {page} / {pagination.pages}</span><button type="button" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Sau</button></nav>}
    </section>
    <p className="ledger-footnote">Sổ này lưu metadata phiên bản và hash phục vụ đối chiếu toàn vẹn. Dữ liệu bất động sản đầy đủ vẫn được lưu trong PostgreSQL; hash không tự xác nhận quyền sở hữu.</p>
  </AdminPageFrame>;
}
