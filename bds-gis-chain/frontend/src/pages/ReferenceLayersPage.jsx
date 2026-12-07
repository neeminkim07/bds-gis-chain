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
  const [importOpen, setImportOpen] = useState(false);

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
      setName(''); setSource(''); setFile(null); setPreview(null); setSynthetic(false); setImportOpen(false);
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

  const importForm = <form onSubmit={importLayer} className="h-full w-full max-w-[480px] overflow-y-auto border-l border-slate-200 bg-white p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-semibold text-slate-900">Nhập lớp từ GeoJSON</h2><p className="mt-1 text-xs leading-5 text-slate-500">Polygon cho vùng nước, khu vực hạn chế, khu nghiên cứu; LineString cho mạng đường. Tối đa 1.000 đối tượng và 10 MB.</p></div><button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">Đóng</button></div>
    <label className="mt-5 block text-xs font-semibold text-slate-600">Tên lớp<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Sông hồ quận 1" className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
    <label className="mt-4 block text-xs font-semibold text-slate-600">Loại lớp<select value={layerType} onChange={(e) => setLayerType(e.target.value)} className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm">{Object.entries(layerLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label className="mt-4 block text-xs font-semibold text-slate-600">Nguồn dữ liệu<input required maxLength={255} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Đơn vị cung cấp, URL hoặc mã bộ dữ liệu" className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
    <label className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-600"><input type="checkbox" checked={synthetic} onChange={(e) => setSynthetic(e.target.checked)} className="mt-0.5" /><span>Đây là dữ liệu mô phỏng.</span></label>
    <label className="mt-4 block text-xs font-semibold text-slate-600">GeoJSON<input required type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={selectFile} className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>
    {preview && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Đọc được <strong>{preview.features.length}</strong> đối tượng{file ? ` từ ${file.name}` : ''}. Hệ tọa độ đầu vào cần là WGS84/EPSG:4326.</div>}
    {error && <p role="alert" className="mt-3 text-xs text-rose-800">{error}</p>}
    <div className="sticky bottom-0 mt-5 border-t border-slate-100 bg-white pt-3"><button type="submit" disabled={saving || !preview} className="w-full rounded-lg bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Đang nhập và kiểm tra…' : 'Nhập lớp dữ liệu'}</button></div>
  </form>;

  return <main className="min-h-screen bg-canvas"><div className="mx-auto max-w-7xl px-4 pb-12 sm:px-7 lg:px-10"><MainNavigation />
    <header className="mt-6 flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-xl font-semibold text-slate-950">Lớp dữ liệu tham chiếu</h1><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">Các lớp sông, đường và khu vực dùng để đối chiếu trên bản đồ. Ảnh nền chỉ hỗ trợ quan sát.</p></div><div className="flex gap-2"><a href="/gis" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">Mở bản đồ</a><button type="button" onClick={() => { setError(''); setImportOpen(true); }} className="rounded-lg bg-emerald-800 px-3 py-2 text-xs font-semibold text-white">+ Nhập lớp</button></div></header>
    {error && !importOpen && <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}{notice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}
    <section className="mt-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><div><h2 className="text-sm font-semibold text-slate-900">Các lớp đã nạp</h2><p className="mt-1 text-xs text-slate-500">Lớp tham chiếu trong bản đồ</p></div><button type="button" onClick={reload} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Làm mới</button></div>
      {loading ? <p className="p-8 text-center text-sm text-slate-500">Đang tải lớp…</p> : !layers.length ? <div className="p-8 text-center"><p className="text-sm font-semibold text-slate-800">Chưa có lớp tham chiếu</p><p className="mt-2 text-xs leading-5 text-slate-500">Nhập GeoJSON để thêm lớp sông, đường hoặc khu vực nghiên cứu.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[620px] border-collapse text-left"><thead><tr><th className="px-4 py-3">Tên lớp</th><th className="px-4 py-3">Loại</th><th className="px-4 py-3 text-right">Đối tượng</th><th className="px-4 py-3">Nguồn</th><th className="px-4 py-3" /></tr></thead><tbody>{layers.map((layer) => <tr key={layer.id} className="border-t border-slate-100"><td className="px-4 py-3 text-sm font-semibold text-slate-900">{layer.name}{layer.is_synthetic && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-800">Mô phỏng</span>}</td><td className="px-4 py-3 text-sm text-slate-600">{layerLabels[layer.layer_type] || layer.layer_type}</td><td className="px-4 py-3 text-right text-sm tabular-nums text-slate-700">{layer.feature_count}</td><td className="max-w-[220px] truncate px-4 py-3 text-sm text-slate-600">{layer.source}</td><td className="px-4 py-3 text-right"><button type="button" onClick={() => removeLayer(layer)} className="text-xs font-semibold text-rose-700">Xóa</button></td></tr>)}</tbody></table></div>}
    </section>
    <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">Các phép kiểm tra chỉ so sánh với bộ dữ liệu được nạp và nguồn được khai báo. Kết quả không thay thế đo đạc địa chính hoặc xác nhận quyền sử dụng đất.</p>
    {importOpen && <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/35" onMouseDown={(event) => event.target === event.currentTarget && setImportOpen(false)}>{importForm}</div>}
  </div></main>;
}
