import React, { useEffect, useState } from 'react';
import { getAuthToken } from '../lib/authSession.js';
import { submitBlockchainAction, syncPendingBlockchainOperations } from '../lib/blockchainWallet.js';

function dateLabel(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Thời điểm không rõ' : date.toLocaleString('vi-VN'); }

export default function TransfersPage() {
  const token = getAuthToken();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(token));
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load(signal) {
    const synced=await syncPendingBlockchainOperations(token);
    if(synced)setNotice(`Đã đồng bộ ${synced} giao dịch Blockchain đang chờ.`);
    const response = await fetch('/api/account/transfers/pending', { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || body?.message || 'Không tải được đề nghị chuyển hồ sơ.');
    setItems(Array.isArray(body.data) ? body.data : []);
  }

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    load(controller.signal).catch((reason) => { if (!controller.signal.aborted) setError(reason.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token]);

  async function respond(item, accepted) {
    const verb = accepted ? 'Nhận chuyển hồ sơ' : 'Từ chối đề nghị';
    if (!window.confirm(`${verb} ${item.code}${accepted ? '? Tài khoản quản lý sẽ chuyển sang bạn và hồ sơ được đánh dấu Đã bán.' : '?'}`)) return;
    setBusyId(item.transfer_id); setError(''); setNotice('');
    try {
      const prepareResponse=await fetch(`/api/account/transfers/${item.transfer_id}/prepare`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({action:accepted?'accept':'reject'})});
      const prepared=await prepareResponse.json().catch(()=>({}));
      if(!prepareResponse.ok)throw new Error(prepared?.error?.message||'Không chuẩn bị được giao dịch MetaMask.');
      const result=await submitBlockchainAction(prepared.data,token);
      setNotice(accepted
        ? `Giao dịch nhận hồ sơ đã được xác nhận trên chain. ${result.syncStatus==='synced'?'Quyền quản lý đã đồng bộ sang tài khoản của bạn.':'Đang đồng bộ PostgreSQL.'}`
        : `Giao dịch từ chối đã được xác nhận trên chain. ${result.syncStatus==='synced'?'Hồ sơ đã mở bán lại cho người bán.':'Đang đồng bộ PostgreSQL.'}`);
      await load();
    } catch (actionError) { setError(actionError.message); }
    finally { setBusyId(null); }
  }

  return <main className="collection-page"><div className="collection-shell">
    <a className="collection-back" href="/">← <span>Quay lại bản đồ</span></a>
    <header className="collection-heading"><div><span className="collection-kicker">CHUYỂN GIAO HỒ SƠ</span><h1>Đề nghị chuyển hồ sơ</h1><p>Người bán đã chọn tài khoản của bạn. Xác nhận để quyền quản lý hồ sơ được chuyển sang bạn.</p></div><div className="collection-heading-icon" aria-hidden="true">⇄</div></header>
    {!token ? <section className="collection-state-card"><h2>Đăng nhập để xem đề nghị</h2><p>Đề nghị chuyển hồ sơ chỉ hiển thị với tài khoản người mua được chọn.</p><a href="/login">Đăng nhập →</a></section>
      : loading ? <section className="collection-loading">Đang tải đề nghị…</section>
        : error && !items.length ? <section className="collection-state-card is-error"><h2>Chưa tải được đề nghị</h2><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Thử lại</button></section>
          : items.length ? <section className="collection-results"><div className="collection-results-head"><div><strong>{items.length}</strong> đề nghị đang chờ</div><span>Chỉ người mua được chọn mới có thể xác nhận</span></div><div className="collection-list">{items.map((item) => <article className="collection-card" key={item.transfer_id}>
            <span className="collection-cover" aria-hidden="true">⇄</span><div className="collection-card-copy"><div className="collection-card-meta"><span className="collection-code">{item.code}</span><span className="collection-type">{dateLabel(item.created_at)}</span></div><h2>{item.address}</h2><p className="collection-activity">Người bán: {item.seller_username || 'Tài khoản không còn hoạt động'} · {item.price == null ? 'Chưa có giá' : `${Number(item.price).toLocaleString('vi-VN')} ₫`}</p></div><div className="collection-actions"><a href={`/properties/${encodeURIComponent(item.code)}`}>Xem hồ sơ</a><button type="button" disabled={busyId === item.transfer_id} onClick={() => respond(item, false)}>Từ chối</button><button type="button" disabled={busyId === item.transfer_id} onClick={() => respond(item, true)}>{busyId === item.transfer_id ? 'Đang xử lý…' : 'Nhận chuyển hồ sơ'}</button></div>
          </article>)}</div></section>
          : <section className="collection-state-card"><span className="collection-state-icon" aria-hidden="true">⇄</span><h2>Không có đề nghị nào đang chờ</h2><p>Khi người bán chọn bạn để nhận hồ sơ, đề nghị sẽ xuất hiện tại đây.</p><a href="/">Quay lại bản đồ →</a></section>}
    {error && items.length > 0 && <p className="collection-inline-error" role="alert">{error}</p>}{notice && <p className="collection-inline-success" role="status">{notice}</p>}
    <footer className="collection-footer"><span>GIS·CHAIN</span><p>Chuyển quyền quản lý trong ứng dụng không thay thế thủ tục pháp lý về quyền sử dụng đất.</p><a href="/profile">Trang cá nhân →</a></footer>
  </div></main>;
}
