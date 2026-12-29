import React, { useEffect, useState } from 'react';
import { getAuthToken } from '../lib/authSession.js';
import { submitBlockchainAction, syncPendingBlockchainOperations } from '../lib/blockchainWallet.js';

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Thời điểm không xác định' : date.toLocaleString('vi-VN');
}

export default function ReceivedInquiriesPage() {
  const token = getAuthToken();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');

  async function loadItems(signal) {
    if (!token) return undefined;
    const synced=await syncPendingBlockchainOperations(token);
    if(synced)setNotice(`Đã đồng bộ ${synced} giao dịch Blockchain đang chờ.`);
    const response = await fetch('/api/account/inquiries/received', {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal,
    })
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || body?.message || `Không tải được yêu cầu (HTTP ${response.status}).`);
    setItems(Array.isArray(body.data) ? body.data : []);
  }

  useEffect(() => {
    const controller = new AbortController();
    loadItems(controller.signal).catch((error) => { if (!controller.signal.aborted) setLoadError(error.message || 'Không tải được yêu cầu mua.'); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token]);

  async function chooseBuyer(item, resume=false) {
    if (!window.confirm(`${item.interested_username} đã gửi yêu cầu mua hồ sơ ${item.code}. Bạn xác nhận chọn người này làm người mua?`)) return;
    if (!window.confirm(`Xác nhận lần cuối: tạo đề nghị chuyển hồ sơ ${item.code} cho ${item.interested_username}? Hồ sơ sẽ tạm ngừng bán cho đến khi người mua xác nhận.`)) return;
    setBusyId(item.id); setError(''); setNotice('');
    try {
      const response = resume
        ? await fetch(`/api/account/transfers/${item.pending_transfer_id}/prepare`, { method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({action:'propose'}) })
        : await fetch(`/api/properties/${item.property_id}/transfers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ buyer_user_id: item.interested_user_id }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || body?.message || 'Không tạo được đề nghị chuyển hồ sơ.');
      const signingData=resume?body.data:{...body.data.transfer,transferId:body.data.transfer.id,buyerAddress:body.data.transfer.buyerWallet,action:'propose',chainId:body.data.blockchain.chainId,contractAddress:body.data.blockchain.contractAddress,deploymentId:body.data.blockchain.deploymentId,abi:body.data.blockchain.abi};
      const result=await submitBlockchainAction(signingData,token);
      setNotice(result.syncStatus==='synced'?'Đề nghị đã được ký, xác nhận trên Blockchain và đồng bộ.':'Giao dịch đã được xác nhận trên chain; đang chờ đồng bộ phiên bản hồ sơ.');
      await loadItems();
    } catch (actionError) { setError(actionError.message); }
    finally { setBusyId(null); }
  }

  async function declineInquiry(item) {
    if (!window.confirm(`Bạn muốn từ chối yêu cầu mua hồ sơ ${item.code} của ${item.interested_username}?`)) return;
    if (!window.confirm(`Xác nhận lần cuối: từ chối yêu cầu này? Người dùng vẫn có thể gửi yêu cầu mới nếu hồ sơ còn mở bán.`)) return;
    setBusyId(item.id); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/account/inquiries/received/${item.id}/decline`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || body?.message || 'Không từ chối được yêu cầu mua.');
      setNotice(`Đã từ chối yêu cầu mua ${item.code}.`); await loadItems();
    } catch (actionError) { setError(actionError.message); }
    finally { setBusyId(null); }
  }

  async function cancelTransfer(item) {
    if (!window.confirm(`Hủy đề nghị chuyển hồ sơ ${item.code}? Hồ sơ sẽ mở bán trở lại.`)) return;
    setBusyId(item.id); setError(''); setNotice('');
    try {
      const prepareResponse=await fetch(`/api/account/transfers/${item.pending_transfer_id}/prepare`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({action:'cancel'})});
      const prepared=await prepareResponse.json().catch(()=>({}));
      if(!prepareResponse.ok)throw new Error(prepared?.error?.message||'Không chuẩn bị được giao dịch hủy.');
      const result=await submitBlockchainAction(prepared.data,token);
      setNotice(result.syncStatus==='synced'?'Đã ký hủy đề nghị; hồ sơ được mở bán trở lại.':'Giao dịch hủy đã lên chain; đang chờ đồng bộ.'); await loadItems();
    } catch (actionError) { setError(actionError.message); }
    finally { setBusyId(null); }
  }

  async function expireTransfer(item) {
    if(!window.confirm(`Đề nghị mua hồ sơ ${item.code} đã quá hạn. Gửi giao dịch đánh dấu hết hạn lên Blockchain?`))return;
    setBusyId(item.id);setError('');setNotice('');
    try{
      const response=await fetch(`/api/account/transfers/${item.pending_transfer_id}/prepare`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({action:'expire'})});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(body?.error?.message||'Chưa thể đánh dấu đề nghị hết hạn.');
      const result=await submitBlockchainAction(body.data,token);
      setNotice(result.syncStatus==='synced'?'Đề nghị hết hạn đã được ghi nhận; hồ sơ mở bán trở lại.':'Giao dịch hết hạn đã lên chain; đang chờ đồng bộ.');
      await loadItems();
    }catch(actionError){setError(actionError.message||'Không đánh dấu được đề nghị hết hạn.');}
    finally{setBusyId(null);}
  }

  return <main className="collection-page">
    <div className="collection-shell">
      <a className="collection-back" href="/">← <span>Quay lại bản đồ</span></a>
      <header className="collection-heading">
        <div><span className="collection-kicker">HỘP YÊU CẦU</span><h1>Yêu cầu mua</h1><p>Người dùng đã gửi yêu cầu mua các hồ sơ do tài khoản của bạn đăng.</p></div>
        <div className="collection-heading-icon" aria-hidden="true">▤</div>
      </header>

      {!token ? <section className="collection-state-card"><span className="collection-state-icon" aria-hidden="true">▤</span><h2>Đăng nhập để xem yêu cầu mua</h2><p>Các yêu cầu mua gửi đến hồ sơ bạn đăng sẽ hiển thị tại đây.</p><a href="/login">Đăng nhập <b>→</b></a></section>
        : loading ? <section className="collection-loading"><span className="listing-spinner" />Đang tải yêu cầu mua…</section>
            : loadError ? <section className="collection-state-card is-error"><span className="collection-state-icon">!</span><h2>Chưa tải được yêu cầu</h2><p>{loadError}</p><button type="button" onClick={() => window.location.reload()}>Thử lại</button></section>
            : items.length ? <section className="collection-results" aria-label="Yêu cầu mua đã nhận">
              <div className="collection-results-head"><div><strong>{items.length}</strong> yêu cầu đã nhận</div><span>Sắp xếp theo thời gian gửi</span></div>
              <div className="collection-list">{items.map((item) => <article className="collection-card inquiry-request-card" key={item.id}>
                <span className="collection-cover" aria-hidden="true">▤</span>
                <div className="collection-card-copy">
                  <div className="collection-card-meta"><span className="collection-code">YÊU CẦU MUA</span></div>
                  <h2>{item.interested_username} yêu cầu mua hồ sơ {item.code}</h2>
                  <p className="collection-activity">{item.address}</p>
                </div>
                <time className="collection-request-time" dateTime={item.created_at}>{formatDate(item.created_at)}</time>
                <div className="collection-actions"><a href={`/?property=${encodeURIComponent(item.code)}`}>⌖ <span>Xem trên bản đồ</span></a>{item.pending_transfer_id ? item.pending_buyer_user_id === item.interested_user_id ? <>{item.pending_chain_status==='awaiting_wallet'?<button type="button" className="inquiry-confirm-button" disabled={busyId===item.id} onClick={()=>chooseBuyer(item,true)}>Ký đề nghị</button>:<span className="inquiry-pending-label">Chờ {item.pending_buyer_username || 'người mua'} xác nhận</span>}<button type="button" className="inquiry-decline-button" disabled={busyId === item.id||item.pending_chain_status!=='confirmed'} onClick={() => cancelTransfer(item)}>Hủy đề nghị</button>{item.pending_chain_status==='confirmed'&&item.pending_expires_at&&new Date(item.pending_expires_at).getTime()<Date.now()&&<button type="button" className="inquiry-decline-button" disabled={busyId===item.id} onClick={()=>expireTransfer(item)}>Ghi nhận hết hạn</button>}</> : <span>Đang chờ người mua khác</span> : item.listing_status === 'open' ? <><button type="button" className="inquiry-confirm-button" disabled={busyId === item.id} onClick={() => chooseBuyer(item)}>{busyId === item.id ? 'Đang xử lý…' : 'Xác nhận'}</button><button type="button" className="inquiry-decline-button" disabled={busyId === item.id} onClick={() => declineInquiry(item)}>Từ chối</button></> : <span>Hồ sơ hiện không mở bán</span>}</div>
              </article>)}</div>
            </section>
              : <section className="collection-state-card"><span className="collection-state-icon" aria-hidden="true">▤</span><h2>Chưa có yêu cầu mua nào</h2><p>Khi người dùng gửi yêu cầu mua một hồ sơ đang mở bán, yêu cầu sẽ xuất hiện ở đây.</p><a href="/my-properties">Quản lý hồ sơ <b>→</b></a></section>}
      {error && <p className="collection-inline-error" role="alert">{error}</p>}{notice && <p className="collection-inline-success" role="status">{notice}</p>}
      <footer className="collection-footer"><span>GIS·CHAIN</span><p>Thông tin liên hệ chỉ hiển thị trong tài khoản người đăng.</p><a href="/">Mở bản đồ →</a></footer>
    </div>
  </main>;
}
