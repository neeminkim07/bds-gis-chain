import React, { useEffect, useState } from 'react';
import MainNavigation from '../components/MainNavigation.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const layerLabels = { water: 'Sông, hồ, vùng nước', restricted: 'Khu vực hạn chế', study_area: 'Ranh giới khu vực nghiên cứu', road: 'Đường giao thông' };

async function layersApi(path, options = {}) {
  const token = getAuthToken();
  if (!token) throw new Error('Đăng nhập bằng tài khoản Admin để quản lý lớp dữ liệu.');
  const response = await fetch(path, { ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `HTTP ${response.status}`);
  return body;
}

export default function ReferenceLayersPage() {
  const admin = getCachedUser()?.role === 'Admin';
  const [layers, setLayers] = useState([]);
  const [name, setName] = useState('');
  const [layerType, setLayerType] = useState('water');
  const [source, setSource] = useState('');
  const [synthetic, setSynthetic] = useState(false);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function reload() {
    setLoading(true);
    try { setLayers((await layersApi('/api/gis/layers')).data || []); setError(''); }
    catch (loadError) { setError(loadError.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, []);

  async function selectFile(event) {
    const selected = event.target.files?.[0] || null;
    setFile(selected); setPreview(null); setError('');
    if (!selected) return;
    if (selected.size > 10 * 1024 * 1024) { setError('Tệp vượt quá 10 MB. Hãy chia nhỏ dữ liệu GeoJSON.'); return; }
    try {
      const parsed = JSON.parse(await selected.text());
      if (parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) throw new Error('Tệp phải là GeoJSON FeatureCollection.');
      setPreview(parsed);
    } catch (parseError) { setError(parseError.message || 'Không đọc được GeoJSON.'); }
  }

  async function importLayer(event) {
    event.preventDefault(); const formElement = event.currentTarget; setError(''); setNotice('');
    if (!preview) { setError('Chọn một GeoJSON hợp lệ trước khi nhập.'); return; }
    setSaving(true);
    try {
      const result = await layersApi('/api/gis/layers', { method: 'POST', body: JSON.stringify({ name, layer_type: layerType, source, is_synthetic: synthetic, feature_collection: preview }) });
      setNotice(`Đã nhập ${result.data.feature_count} đối tượng vào lớp “${result.data.name}”.`);
      setName(''); setSource(''); setFile(null); setPreview(null); setSynthetic(false);
      formElement.reset();
      await reload();
    } catch (saveError) { setError(saveError.message || 'Không nhập được lớp dữ liệu.'); }
    finally { setSaving(false); }
  }

  async function removeLayer(layer) {
    if (!window.confirm(`Xóa lớp “${layer.name}” và toàn bộ geometry bên trong?`)) return;
    setError(''); setNotice('');
    try { await layersApi(`/api/gis/layers/${layer.id}`, { method: 'DELETE' }); setNotice(`Đã xóa lớp “${layer.name}”.`); await reload(); }
    catch (removeError) { setError(removeError.message); }
  }

  if (!admin) return <main className="min-h-screen bg-canvas"><div className="mx-auto max-w-5xl px-4 pb-10 sm:px-7"><MainNavigation /><section className="mt-10 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950"><h1 className="text-xl font-semibold">Cần quyền quản trị</h1><p className="mt-2 text-sm">Chỉ Admin được thêm hoặc gỡ lớp dữ liệu tham chiếu.</p></section></div></main>;

  return <main className="min-h-screen bg-canvas"><div className="mx-auto max-w-7xl px-4 pb-12 sm:px-7 lg:px-10"><MainNavigation />
    <header className="mt-8 flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-800">Quản trị dữ liệu GIS</p><h1 className="mt-2 text-3xl font-semibold text-slate-950">Lớp dữ liệu tham chiếu</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Nạp lớp sông, khu vực hạn chế, đường và ranh giới nghiên cứu để bản đồ hiển thị và kiểm tra ranh giới lô. Ảnh nền bản đồ không được dùng thay dữ liệu kiểm tra.</p></div><a href="/gis" className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700">Mở bản đồ</a></header>
    {error && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}
    <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_1.1fr]">
      <form onSubmit={importLayer} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div><h2 className="text-base font-semibold text-slate-900">Nhập lớp từ GeoJSON</h2><p className="mt-1 text-xs leading-5 text-slate-500">Polygon cho vùng nước/vùng hạn chế/khu nghiên cứu; LineString cho mạng đường. Tối đa 1.000 đối tượng, 10 MB.</p></div>
        <label className="mt-5 block text-xs font-semibold text-slate-600">Tên lớp<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Sông hồ quận 1" className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <label className="mt-4 block text-xs font-semibold text-slate-600">Loại lớp<select value={layerType} onChange={(e) => setLayerType(e.target.value)} className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm">{Object.entries(layerLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="mt-4 block text-xs font-semibold text-slate-600">Nguồn dữ liệu<input required maxLength={255} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Đơn vị cung cấp, URL hoặc mã bộ dữ liệu" className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <label className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-600"><input type="checkbox" checked={synthetic} onChange={(e) => setSynthetic(e.target.checked)} className="mt-0.5" /><span>Đây là dữ liệu mô phỏng. Bản đồ và cảnh báo sẽ hiển thị nhãn dữ liệu demo.</span></label>
        <label className="mt-4 block text-xs font-semibold text-slate-600">GeoJSON<input required type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={selectFile} className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
        {preview && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Đọc được <strong>{preview.features.length}</strong> đối tượng{file ? ` từ ${file.name}` : ''}. Hệ tọa độ đầu vào cần là WGS84/EPSG:4326.</div>}
        <button type="submit" disabled={saving || !preview} className="mt-5 w-full rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Đang nhập và kiểm tra…' : 'Nhập lớp dữ liệu'}</button>
      </form>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-200 px-5 py-4"><div><h2 className="text-base font-semibold text-slate-900">Các lớp đã nạp</h2><p className="mt-1 text-xs text-slate-500">Chỉ các lớp ở đây có thể tham gia kiểm tra không gian.</p></div><button type="button" onClick={reload} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Làm mới</button></div>
        {loading ? <p className="p-8 text-center text-sm text-slate-500">Đang tải lớp…</p> : !layers.length ? <div className="p-8 text-center"><p className="text-sm font-semibold text-slate-800">Chưa có lớp tham chiếu</p><p className="mt-2 text-xs leading-5 text-slate-500">Nếu chưa nạp lớp sông, hệ thống sẽ ghi “chưa thể kiểm tra” thay vì khẳng định lô nằm trên đất liền.</p></div> : <div className="divide-y divide-slate-100">{layers.map((layer) => <article key={layer.id} className="flex flex-wrap items-start justify-between gap-3 p-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-slate-900">{layer.name}</h3>{layer.is_synthetic && <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">MÔ PHỎNG</span>}</div><p className="mt-1 text-xs text-emerald-800">{layerLabels[layer.layer_type] || layer.layer_type} · {layer.feature_count} đối tượng</p><p className="mt-2 break-all text-xs text-slate-500">Nguồn: {layer.source}</p></div><button type="button" onClick={() => removeLayer(layer)} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">Xóa lớp</button></article>)}</div>}
      </section>
    </div>
    <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">Các phép kiểm tra chỉ so sánh với bộ dữ liệu được nạp và nguồn được khai báo. Kết quả không thay thế đo đạc địa chính hoặc xác nhận quyền sử dụng đất.</p>
  </div></main>;
}
