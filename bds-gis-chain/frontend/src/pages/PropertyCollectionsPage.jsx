import React, { useEffect, useState } from 'react';
import { getAuthToken } from '../lib/authSession.js';

const labels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const area = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function formatActivity(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return 'Chưa có giá';
  return `${money.format(amount)} ₫`;
}

export default function PropertyCollectionsPage({ mode = 'recent' }) {
  const token = getAuthToken();
  const isRecent = mode === 'recent';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState('');
  const [pendingCode, setPendingCode] = useState('');

  useEffect(() => {
    if (!token) { setItems([]); setLoading(false); return undefined; }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch(`/api/account/${isRecent ? 'recent' : 'saved'}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || body.error?.message || `Không tải được danh sách (HTTP ${response.status}).`);
      return Array.isArray(body.data) ? body.data : [];
    }).then((data) => { if (!controller.signal.aborted) setItems(data); })
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || 'Có lỗi khi tải danh sách.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, isRecent]);

  async function removeItem(property) {
    setPendingCode(property.code);
    setError('');
    try {
      const response = await fetch(`/api/account/${isRecent ? 'recent' : 'saved'}/${encodeURIComponent(property.code)}`, {
        method: 'DELETE', headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || body.error?.message || 'Chưa cập nhật được danh sách.');
      setItems((current) => current.filter((item) => item.code !== property.code));
    } catch (removeError) { setError(removeError.message || 'Chưa cập nhật được danh sách.'); }
    finally { setPendingCode(''); }
  }

  return <main className="collection-page">
    <div className="collection-shell">
      <a className="collection-back" href="/">← <span>Quay lại bản đồ</span></a>
      <header className="collection-heading">
        <div><span className="collection-kicker">KHÔNG GIAN CỦA BẠN</span><h1>{isRecent ? 'Đã xem gần đây' : 'Hồ sơ đã lưu'}</h1><p>{isRecent ? 'Tiếp tục xem những bất động sản bạn vừa quan tâm.' : 'Tập hợp những bất động sản bạn muốn theo dõi và xem lại.'}</p></div>
        <div className="collection-heading-icon" aria-hidden="true">{isRecent ? '◷' : '♡'}</div>
      </header>

      <nav className="collection-tabs" aria-label="Danh sách hồ sơ">
        <a href="/recent" aria-current={isRecent ? 'page' : undefined} className={isRecent ? 'active' : ''}><span>◷</span> Đã xem gần đây</a>
        <a href="/saved" aria-current={!isRecent ? 'page' : undefined} className={!isRecent ? 'active' : ''}><span>♡</span> Đã lưu</a>
      </nav>

      {!token ? <section className="collection-state-card"><span className="collection-state-icon">⌑</span><h2>Đăng nhập để xem danh sách của bạn</h2><p>{isRecent ? 'Lịch sử xem trên tài khoản được đồng bộ giữa các lần truy cập. Hồ sơ đã xem khi chưa đăng nhập sẽ được nhập vào tài khoản sau khi bạn đăng nhập.' : 'Hãy đăng nhập để lưu hồ sơ yêu thích và mở lại chúng bất cứ lúc nào.'}</p><a href="/login">Đăng nhập <b>→</b></a></section>
        : loading ? <section className="collection-loading"><span className="listing-spinner" />Đang tải danh sách của bạn…</section>
          : error ? <section className="collection-state-card is-error"><span className="collection-state-icon">!</span><h2>Chưa tải được danh sách</h2><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Thử lại</button></section>
            : items.length ? <section className="collection-results" aria-label={isRecent ? 'Hồ sơ đã xem' : 'Hồ sơ đã lưu'}>
              <div className="collection-results-head"><div><strong>{items.length}</strong> hồ sơ</div><span>{isRecent ? 'Sắp xếp theo lần xem gần nhất' : 'Sắp xếp theo lần lưu gần nhất'}</span></div>
              <div className="collection-list">{items.map((property) => <article className="collection-card" key={property.id}>
                <a className="collection-cover" href={`/?property=${encodeURIComponent(property.code)}`} aria-label={`Xem ${property.address} trên bản đồ`}>
                  {property.image_path ? <img src={`/api/properties/${property.id}/attachments/image`} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : <span>{property.type === 'land' ? '◇' : property.type === 'apartment' ? '▦' : '⌂'}</span>}
                </a>
                <div className="collection-card-copy">
                  <div className="collection-card-meta"><span className="collection-code">{property.code}</span><span className="collection-type">{labels[property.type] || property.type || 'Bất động sản'}</span></div>
                  <h2>{property.address || 'Chưa cập nhật địa chỉ'}</h2>
                  <div className="collection-facts"><span>{property.area ? `${area.format(Number(property.area))} m²` : 'Chưa rõ diện tích'}</span><i /> <span>{formatPrice(property.price)}</span></div>
                  <p className="collection-activity">{isRecent ? 'Đã xem' : 'Đã lưu'} · {formatActivity(property.activity_at)}</p>
                </div>
                <div className="collection-actions"><a href={`/?property=${encodeURIComponent(property.code)}`}>⌖ <span>Xem trên bản đồ</span></a><button type="button" disabled={pendingCode === property.code} onClick={() => removeItem(property)}>{pendingCode === property.code ? 'Đang cập nhật…' : isRecent ? 'Bỏ khỏi lịch sử' : 'Bỏ lưu'}</button></div>
              </article>)}</div>
            </section>
              : <section className="collection-state-card"><span className="collection-state-icon">{isRecent ? '◷' : '♡'}</span><h2>{isRecent ? 'Chưa có hồ sơ nào được xem' : 'Danh sách đã lưu đang trống'}</h2><p>{isRecent ? 'Mở một hồ sơ bất động sản trên bản đồ, hồ sơ đó sẽ xuất hiện ở đây để bạn quay lại nhanh chóng.' : 'Khi xem chi tiết bất động sản trên bản đồ, chọn “Lưu hồ sơ” để thêm vào danh sách này.'}</p><a href="/">Khám phá bản đồ <b>→</b></a></section>}
      {error && items.length > 0 && <p className="collection-inline-error" role="alert">{error}</p>}
      <footer className="collection-footer"><span>GIS·CHAIN</span><p>Danh sách của bạn giúp tìm lại những hồ sơ quan trọng nhanh hơn.</p><a href="/my-properties">Hồ sơ của tôi →</a></footer>
    </div>
  </main>;
}
