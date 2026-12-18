import React, { useEffect, useState } from 'react';
import AccountMenu from '../components/AccountMenu.jsx';
import { AUTH_CHANGED_EVENT, getAuthToken } from '../lib/authSession.js';

const typeLabels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
const fieldLabels={code:'Mã hồ sơ',address:'Địa chỉ',owner_name:'Tên chủ hồ sơ',area:'Diện tích',type:'Loại hình',price:'Giá',boundary:'Ranh giới',location:'Vị trí',description:'Mô tả',document_status:'Tình trạng giấy tờ',listing_status:'Trạng thái rao bán'};
const integrityLabels = {
  MATCH: ['Dữ liệu khớp với phiên bản mới nhất trên Blockchain', 'match'],
  MODIFIED: ['Dữ liệu hiện tại khác hash đã ghi trên Blockchain', 'modified'],
  NOT_REGISTERED: ['Hồ sơ chưa có phiên bản trên Blockchain', 'pending'],
  NODE_OFFLINE: ['Không kết nối được node Blockchain', 'pending'],
  CONTRACT_NOT_READY: ['Contract chưa sẵn sàng để xác minh', 'pending'],
  READ_ERROR: ['Không đọc được lịch sử từ Blockchain', 'pending'],
};

function dateLabel(value) {
  if (!value) return 'Thời điểm không xác định';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Thời điểm không xác định' : date.toLocaleString('vi-VN');
}

function moneyLabel(value) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? `${price.toLocaleString('vi-VN')} ₫` : 'Chưa có giá';
}

function accountInitials(username = '') {
  const parts = username.trim().split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : username.slice(0, 2)).toUpperCase() || 'GC';
}

async function getJson(path, { method = 'GET', signal } = {}) {
  const token = getAuthToken();
  const response = await fetch(path, {
    method,
    signal,
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `Yêu cầu thất bại (HTTP ${response.status}).`);
  return body;
}

export default function PropertyDetailPage({ code }) {
  const token = getAuthToken();
  const [refreshKey, setRefreshKey] = useState(0);
  const [property, setProperty] = useState(null);
  const [images, setImages] = useState([]);
  const [verification, setVerification] = useState(null);
  const [verificationError, setVerificationError] = useState('');
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncingOperation, setSyncingOperation] = useState('');

  useEffect(() => {
    const refresh = () => setRefreshKey((value) => value + 1);
    window.addEventListener(AUTH_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setVerificationError('');
    Promise.all([
      getJson(`/api/properties/by-code/${encodeURIComponent(code)}`, { signal: controller.signal }),
      token ? getJson(`/api/verify/${encodeURIComponent(code)}`, { signal: controller.signal }).catch((verifyError) => ({ error: verifyError.message })) : Promise.resolve(null),
    ])
      .then(async ([propertyResponse, verifyResponse]) => {
        if (controller.signal.aborted) return;
        const nextProperty = propertyResponse.data;
        setProperty(nextProperty);
        setVerification(verifyResponse?.data || null);
        setVerificationError(verifyResponse?.error || '');
        const imageResponse = await getJson(`/api/properties/${nextProperty.id}/attachments/images`, { signal: controller.signal }).catch(() => null);
        if (!controller.signal.aborted) setImages(Array.isArray(imageResponse?.data) ? imageResponse.data : []);
        if (token) {
          const savedResponse = await getJson('/api/account/saved', { signal: controller.signal }).catch(() => null);
          if (!controller.signal.aborted) setSaved((savedResponse?.data || []).some((item) => item.code === nextProperty.code));
        } else setSaved(false);
      })
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || 'Không tải được hồ sơ này.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [code, refreshKey, token]);

  async function toggleSaved() {
    if (!property || !getAuthToken() || busy) return;
    setBusy(true); setActionError(''); setActionMessage('');
    try {
      await getJson(`/api/account/saved/${encodeURIComponent(property.code)}`, { method: saved ? 'DELETE' : 'PUT' });
      setSaved(!saved);
      setActionMessage(saved ? 'Đã bỏ hồ sơ khỏi danh sách đã lưu.' : 'Đã lưu hồ sơ vào tài khoản của bạn.');
    } catch (saveError) { setActionError(saveError.message || 'Không cập nhật được hồ sơ đã lưu.'); }
    finally { setBusy(false); }
  }

  async function sendInquiry() {
    if (!property || !getAuthToken() || !property.can_inquire || busy) return;
    const alreadySent = Boolean(property.has_inquired);
    if (alreadySent && !window.confirm('Bạn muốn huỷ yêu cầu mua hồ sơ này?')) return;
    setBusy(true); setActionError(''); setActionMessage('');
    try {
      if (alreadySent) {
        await getJson(`/api/properties/${property.id}/inquiries`, { method: 'DELETE' });
        setProperty((current) => ({ ...current, has_inquired: false }));
        setActionMessage('Đã huỷ yêu cầu mua hồ sơ này.');
      } else {
        const result = await getJson(`/api/properties/${property.id}/inquiries`, { method: 'POST' });
        setProperty((current) => ({ ...current, has_inquired: true }));
        setActionMessage(result.data?.alreadySent ? 'Bạn đã gửi yêu cầu mua hồ sơ này.' : 'Đã gửi yêu cầu mua đến người đăng.');
      }
    } catch (sendError) { setActionError(sendError.message || 'Chưa gửi được yêu cầu quan tâm.'); }
    finally { setBusy(false); }
  }

  async function syncVersionOperation(operationId){
    setSyncingOperation(operationId);setVerificationError('');
    try{
      const result=await getJson(`/api/verify/operations/${operationId}/sync`,{method:'POST'});
      setActionMessage(result.data?.status==='pending'?'Giao dịch đang chờ được xác nhận trên chain.':'Đã đồng bộ phiên bản blockchain vào PostgreSQL.');
      setRefreshKey((value)=>value+1);
    }catch(error){setVerificationError(error.message||'Chưa đồng bộ được phiên bản.');}
    finally{setSyncingOperation('');}
  }

  const mapHref = `/?property=${encodeURIComponent(code)}`;
  const integrity = verification?.integrity || 'NOT_REGISTERED';
  const integrityView = integrityLabels[integrity] || ['Chưa xác định được trạng thái xác minh', 'pending'];

  return <main className="property-detail-page">
    <header className="property-detail-topbar"><a className="property-detail-brand" href="/">GIS·CHAIN</a><a className="property-detail-map-link" href={mapHref}>⌖ <span>Xem hồ sơ trên bản đồ</span></a><AccountMenu /></header>
    <div className="property-detail-shell">
      <a className="property-detail-back" href={mapHref}>← Quay lại bản đồ và vị trí hồ sơ</a>
      {loading ? <div className="property-detail-state">Đang tải hồ sơ…</div> : error ? <section className="property-detail-state error" role="alert"><strong>Không mở được hồ sơ</strong><p>{error}</p><a href="/">Quay lại bản đồ</a></section> : property && <>
        <section className="property-detail-heading"><div><span className="property-detail-eyebrow">HỒ SƠ BẤT ĐỘNG SẢN</span><h1>{property.code}</h1><p>{property.address}</p></div><span className={`property-detail-status ${property.listing_status === 'open' ? 'open' : property.listing_status === 'sold' ? 'sold' : ''}`}>{property.listing_status === 'open' ? 'Mở bán' : property.listing_status === 'sold' ? 'Đã bán' : 'Không bán'}</span></section>

        <div className="property-detail-grid">
          <section className="property-detail-main">
            <div className="property-detail-gallery">
              {images.length ? images.map((image, index) => <img key={image.id || image.url} src={image.url} alt={`Ảnh ${index + 1} của ${property.code}`} />) : <div className="property-detail-no-image" aria-label="Hồ sơ chưa có ảnh"><span className="property-detail-no-image-icon" aria-hidden="true">▧</span><span>Chưa có ảnh bất động sản</span></div>}
            </div>
            <section className="property-detail-card"><h2>Thông tin bất động sản</h2><div className="property-detail-facts">
              <div><small>Giá rao</small><strong>{moneyLabel(property.price)}</strong></div>
              <div><small>Diện tích</small><strong>{Number(property.area || 0).toLocaleString('vi-VN')} m²</strong></div>
              <div><small>Loại hình</small><strong>{typeLabels[property.type] || property.type}</strong></div>
              <div><small>Tình trạng giấy tờ</small><strong>{property.document_status || 'Chưa cung cấp'}</strong></div>
              <div><small>Chủ hồ sơ</small><strong>{property.owner_name || 'Chưa cập nhật'}</strong></div>
              <div><small>Mã hồ sơ</small><strong>{property.code}</strong></div>
              <div><small>Cập nhật lần cuối</small><strong>{dateLabel(property.updated_at)}</strong></div>
            </div>{property.description && <div className="property-detail-description"><h3>Mô tả</h3><p>{property.description}</p></div>}</section>

            <section className="property-detail-card"><h2>Xác minh Blockchain</h2>{token ? <>
              <p className={`property-integrity ${integrityView[1]}`}><span />{integrityView[0]}</p>
              {verification?.listingStatusIntegrity === 'NOT_RECORDED' && <p className="property-detail-note">Phiên bản cũ trên chain chưa chứa trạng thái rao bán. Lần cập nhật tiếp theo sẽ ghi trạng thái vào phiên bản mới.</p>}
              <div className="property-detail-hash"><small>Hash dữ liệu hiện tại</small><code>{verification?.currentHash || 'Chưa có hash'}</code></div>
              <h3>Lịch sử phiên bản trên chain</h3>
              {verification?.blockchain?.history?.length ? <ol className="property-chain-history">{[...verification.blockchain.history].reverse().map((version) => <li key={`${version.source}-${version.deploymentId}-${version.version}-${version.txHash||version.timestamp}`}><div><strong>{version.source==='v2'?`Contract V2 · phiên bản ${version.version}`:`Contract cũ V1 · phiên bản ${version.version}`}</strong><time>{dateLabel(version.timestamp * 1000)}</time></div><code>{version.dataHash||version.commitment?.replace(/^0x/,'')}</code><small>Chain {version.chainId} · Contract {version.contractAddress} · deployment {version.deploymentId||'chưa đối chiếu'} · {version.blockNumber==null?'Block không rõ':`block ${version.blockNumber}`}{version.logIndex==null?'':` · log ${version.logIndex}`}</small><small>Giao dịch {version.txHash||'chưa có metadata'} · ghi bởi {version.registeredBy}</small></li>)}</ol> : <p className="property-detail-muted">{integrity === 'NODE_OFFLINE' || integrity === 'CONTRACT_NOT_READY' ? integrityView[0] : 'Chưa có phiên bản nào trên chain.'}</p>}
              {verification?.database?.history?.length>0&&<><h3>Thay đổi đã lưu trong PostgreSQL</h3><ol className="property-chain-history">{verification.database.history.map((version)=><li key={`db-${version.id}`}><div><strong>Phiên bản ứng dụng {version.version}</strong><time>{dateLabel(version.created_at)}</time></div><code>{version.data_hash}</code>{version.changes?.length?<ul>{version.changes.map((change)=><li key={`${version.id}-${change.field}`}><strong>{fieldLabels[change.field]||change.field}:</strong> {String(change.oldValue??'—')} → {String(change.newValue??'—')}</li>)}</ul>:<small>Phiên bản đầu tiên hoặc không có trường thay đổi.</small>}{version.contract_address&&<small>Nguồn {version.contract_version||'legacy'} · chain {version.chain_id} · contract {version.contract_address} · deployment {version.deployment_id||'chưa đối chiếu'} · block {version.block_number??'—'} · log {version.log_index??'—'} · {version.chainSourceStatus}</small>}<small>Tx {version.tx_hash||'chưa ghi'}</small></li>)}</ol></>}
              {verification?.blockchain?.transferHistory?.length>0&&<><h3>Lịch sử chuyển nhượng trên chain</h3><ol className="property-chain-history">{[...verification.blockchain.transferHistory].reverse().map((event)=><li key={`${event.operationId}-${event.txHash}`}><div><strong>{({PROPOSED:'Đề nghị chuyển nhượng',ACCEPTED:'Người mua chấp nhận',REJECTED:'Người mua từ chối',CANCELLED:'Người bán hủy',EXPIRED:'Đề nghị hết hạn'})[event.status]||event.status}</strong><time>{dateLabel(event.timestamp*1000)}</time></div><small>{event.sellerUsername||event.seller||'Người bán'} → {event.buyerUsername||event.buyer||'Người mua'}</small><small>Chain {event.chainId} · Contract {event.contractAddress} · block {event.blockNumber} · tx {event.txHash}</small></li>)}</ol></>}
              {verification?.database?.pendingOperations?.map((operation)=><p className="property-detail-note" key={operation.operation_id}>Giao dịch {operation.tx_hash||operation.operation_id} đã gửi nhưng metadata chưa đồng bộ. <button type="button" disabled={syncingOperation===operation.operation_id} onClick={()=>syncVersionOperation(operation.operation_id)}>{syncingOperation===operation.operation_id?'Đang đồng bộ…':'Thử đồng bộ'}</button></p>)}
            </> : token ? <p className="property-detail-muted">{verificationError || 'Chưa tải được thông tin xác minh Blockchain.'}</p> : <p className="property-detail-muted">Đăng nhập để xem trạng thái xác minh và lịch sử phiên bản Blockchain.</p>}</section>
          </section>

          <aside className="property-detail-aside">
            <section className="property-detail-card property-owner-card">
              <span className="property-owner-eyebrow">TÀI KHOẢN NGƯỜI ĐĂNG</span>
              <div className="property-owner-identity">
                <span className="property-owner-avatar">{property.listing_account?.avatar_data ? <img src={property.listing_account.avatar_data} alt="" /> : accountInitials(property.listing_account?.username)}</span>
                <span><strong>{property.listing_account?.username || 'Tài khoản người đăng không còn hoạt động'}</strong><small>{property.listing_account ? 'Người đăng hồ sơ này' : 'Thông tin tài khoản không khả dụng'}</small></span>
              </div>
              {property.listing_account?.created_at && <p className="property-owner-since">Tham gia GIS·CHAIN · {dateLabel(property.listing_account.created_at)}</p>}
              <div className="property-owner-actions">
                {property.listing_status === 'open' && (!token ? <a className="property-detail-primary" href="/login">Đăng nhập để yêu cầu mua</a> : property.can_inquire ? <button className="property-detail-primary" disabled={busy} onClick={sendInquiry}>{busy ? 'Đang xử lý yêu cầu…' : property.has_inquired ? 'Đã gửi yêu cầu mua' : 'Yêu cầu mua'}</button> : <span className="property-owner-self">Đây là hồ sơ bạn đã đăng</span>)}
                {property.listing_status === 'sold' && <span className="property-owner-self">Hồ sơ đã bán</span>}
                {property.listing_status === 'closed' && <span className="property-owner-self">Hồ sơ hiện không mở bán</span>}
                {token ? <button className="property-detail-secondary" disabled={busy} onClick={toggleSaved}>{saved ? '♥ Đã lưu · Bỏ lưu' : '♡ Lưu hồ sơ'}</button> : <a className="property-detail-secondary" href="/login">Đăng nhập để lưu hồ sơ</a>}
                {actionError && <p className="property-detail-feedback error" role="alert">{actionError}</p>}{actionMessage && <p className="property-detail-feedback" role="status">{actionMessage}</p>}
              </div>
            </section>
            <section className="property-detail-card"><h2>Vị trí</h2><p>{property.address}</p>{property.location?.coordinates && <p className="property-detail-coordinate">{property.location.coordinates[1].toFixed(6)}, {property.location.coordinates[0].toFixed(6)}</p>}<a className="property-detail-map-link inline" href={mapHref}>Xem trên bản đồ →</a></section>
          </aside>
        </div>
      </>}
      <footer className="property-detail-footer"><span>GIS·CHAIN</span><p>Thông tin hồ sơ mang tính tham khảo. Hash Blockchain hỗ trợ đối chiếu thay đổi dữ liệu, không xác nhận quyền sở hữu pháp lý.</p></footer>
    </div>
  </main>;
}
