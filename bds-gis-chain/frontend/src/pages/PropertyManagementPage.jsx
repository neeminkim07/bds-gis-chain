import React, { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import MainNavigation from '../components/MainNavigation.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const typeLabels = {
  house: 'Nhà ở',
  apartment: 'Căn hộ',
  land: 'Đất nền',
  commercial: 'Thương mại',
};

const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const areaNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function formatPrice(value) {
  if (!value) return 'Chưa có giá';
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`;
  return `${money.format(value)} ₫`;
}

async function propertyApi(path, options = {}) {
  const token = getAuthToken();
  const response = await fetch(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || body?.message || `API trả về HTTP ${response.status}.`);
  return body;
}

function fromApiProperty(property) {
  return {
    ...property,
    area: Number(property.area) || 0,
    price: Number(property.price) || 0,
    geometry: property.boundary || null,
  };
}

function PropertyThumbnail({ property }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!property.image_path) { setSrc(''); return undefined; }
    const controller = new AbortController();
    let objectUrl;
    fetch(`/api/properties/${property.id}/attachments/image`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${getAuthToken()}` },
    }).then((response) => {
      if (!response.ok) throw new Error('Ảnh không sẵn sàng');
      return response.blob();
    }).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) setSrc(''); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [property.id, property.image_path]);
  return src
    ? <img src={src} alt={`Ảnh ${property.code}`} className="h-32 w-full object-cover" />
    : <div className="grid h-32 place-items-center bg-slate-50 text-xs text-slate-500">{property.image_path ? 'Không tải được ảnh' : 'Chưa có ảnh hồ sơ'}</div>;
}

async function loadApiProperties(signal, mine = false) {
  const all = [];
  let page = 1;
  let pages = 1;
  do {
    const params = new URLSearchParams({ page: String(page), limit: '100' });
    if (mine) params.set('mine', '1');
    const response = await propertyApi(`/api/properties?${params}`, { signal });
    all.push(...(Array.isArray(response.data) ? response.data.map(fromApiProperty) : []));
    pages = Number(response.pagination?.pages) || 1;
    page += 1;
  } while (page <= pages && !signal?.aborted);
  return all;
}

function Icon({ name, className = 'h-4 w-4' }) {
  const paths = {
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    area: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 4v4H4m16 3h-4v-4m-7 13v-4H4m12 4v-4h4" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>{paths[name]}</svg>;
}

function BoundaryEditor({ geometry, onChange }) {
  const mapNode = React.useRef(null);
  const mapRef = React.useRef(null);
  const layerRef = React.useRef(null);
  const onChangeRef = React.useRef(onChange);
  const initializedRef = React.useRef(false);
  const initialPolygon = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.coordinates?.[0] || [];
  const [points, setPoints] = useState(() => (initialPolygon[0] || []).slice(0, -1).map(([lng, lat]) => [lat, lng]));
  const [holes, setHoles] = useState(() => initialPolygon.slice(1));
  const [extraPolygons, setExtraPolygons] = useState(() => geometry?.type === 'MultiPolygon' ? geometry.coordinates.slice(1) : []);

  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return undefined;
    const map = L.map(mapNode.current, { zoomControl: false, preferCanvas: true }).setView([21.0285, 105.8542], 15);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const layers = L.featureGroup().addTo(map);
    map.on('click', (event) => setPoints((current) => [...current, [event.latlng.lat, event.latlng.lng]]));
    mapRef.current = map;
    layerRef.current = layers;
    const bounds = geometry ? L.geoJSON(geometry).getBounds() : L.latLngBounds(points);
    if (bounds.isValid()) map.fitBounds(bounds.pad(0.25), { maxZoom: 17 });
    return () => { map.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  useEffect(() => {
    const layers = layerRef.current;
    if (!layers) return;
    layers.clearLayers();
    if (points.length >= 3) {
      const coordinates = points.map(([lat, lng]) => [lng, lat]);
      coordinates.push(coordinates[0]);
      const editedPolygon = [coordinates, ...holes];
      const isMulti = geometry?.type === 'MultiPolygon' || extraPolygons.length > 0;
      const nextGeometry = isMulti
        ? { type: 'MultiPolygon', coordinates: [editedPolygon, ...extraPolygons] }
        : { type: 'Polygon', coordinates: editedPolygon };
      L.geoJSON(nextGeometry, { style: { color: '#a5b4fc', weight: 3, fillColor: '#818cf8', fillOpacity: 0.22 } }).addTo(layers);
      if (initializedRef.current) onChangeRef.current(nextGeometry);
    } else {
      points.forEach((point, index) => L.circleMarker(point, { radius: 5, color: '#0b0e14', weight: 2, fillColor: '#c4b5fd', fillOpacity: 1 }).bindTooltip(`Điểm ${index + 1}`).addTo(layers));
      if (points.length > 1) L.polyline(points, { color: '#a5b4fc', dashArray: '5 5' }).addTo(layers);
      if (initializedRef.current) onChangeRef.current(null);
    }
    initializedRef.current = true;
  }, [points, holes, extraPolygons, geometry?.type]);

  return <div className="sm:col-span-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-medium text-slate-300">Ranh giới thửa</p><p className="mt-1 text-[11px] text-slate-500">Bấm bản đồ để thêm đỉnh polygon. Cần ít nhất 3 điểm.</p></div><div className="flex gap-2"><button type="button" disabled={!points.length} onClick={() => setPoints((current) => current.slice(0, -1))} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 disabled:opacity-40">Hoàn tác</button><button type="button" disabled={!points.length} onClick={() => { setPoints([]); setHoles([]); setExtraPolygons([]); }} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-300 disabled:opacity-40">Xóa ranh giới</button></div></div>
    <div ref={mapNode} className="mt-3 h-64 overflow-hidden rounded-xl border border-white/[0.1] bg-[#171b24]" aria-label="Bản đồ vẽ ranh giới hồ sơ" />
    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500"><span>{points.length} điểm đã chọn</span><span>EPSG:4326 · Esri</span></div>
  </div>;
}

function PropertyModal({ mode, property, existingCodes, canManage, onClose, onEdit, onCreate, onUpdate, onDelete, onUploadAttachment, onOpenAttachment }) {
  const [form, setForm] = useState(() => mode === 'edit'
    ? { ...property, area: String(property.area ?? ''), price: String(property.price ?? '') }
    : { code: '', owner_name: '', address: '', area: '', price: '', type: 'house', description: '', document_status: 'Chưa cung cấp' });
  const [geometry, setGeometry] = useState(() => mode === 'edit' ? property.geometry : null);
  const initialGeometryRef = React.useRef(JSON.stringify(mode === 'edit' ? property.geometry : null));
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [areaBusy, setAreaBusy] = useState(false);
  const [areaNotice, setAreaNotice] = useState('');
  const [areaComparison, setAreaComparison] = useState(null);
  const [boundaryChecks, setBoundaryChecks] = useState([]);
  const [attachments, setAttachments] = useState({ image: null, document: null });
  const [persistedProperty, setPersistedProperty] = useState(null);
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  async function uploadSelectedAttachments(savedProperty) {
    for (const kind of ['image', 'document']) {
      const file = attachments[kind];
      if (!file) continue;
      await onUploadAttachment(savedProperty.id, kind, file);
      setAttachments((current) => ({ ...current, [kind]: null }));
    }
  }

  async function calculateArea() {
    if (!geometry) {
      setAreaNotice('Hãy vẽ ranh giới trước khi tính diện tích.');
      return;
    }
    setAreaBusy(true);
    setAreaNotice('Đang tính diện tích bằng PostGIS…');
    setFormError('');
    try {
      const enteredArea = form.area === '' ? null : Number(form.area);
      const body = await propertyApi('/api/gis/area', { method: 'POST', body: JSON.stringify({ geometry, entered_area_m2: enteredArea }) });
      const area = Number(body.data?.calculated_area_m2);
      if (!Number.isFinite(area) || area <= 0) throw new Error('PostGIS không trả về diện tích hợp lệ.');
      setAreaComparison(body.data);
      if (enteredArea == null) setForm((current) => ({ ...current, area: String(area) }));
      setAreaNotice(enteredArea == null ? `Đã điền diện tích ${areaNumber.format(area)} m² từ PostGIS.` : 'Đã tính xong diện tích và độ chênh.');
    } catch (error) {
      setAreaNotice(error.message || 'Không tính được diện tích từ PostGIS.');
    } finally {
      setAreaBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (persistedProperty) {
      setSaving(true);
      setFormError('');
      try { await uploadSelectedAttachments(persistedProperty); window.setTimeout(onClose, 700); }
      catch (error) { setFormError(error.message || 'Tệp chưa tải được. Hãy thử lại.'); }
      finally { setSaving(false); }
      return;
    }
    const code = mode === 'edit' ? property.code : form.code.trim() || `DEMO-${Date.now().toString().slice(-5)}`;
    if (mode === 'create' && existingCodes.includes(code)) {
      setFormError(`Mã ${code} đã tồn tại. Hãy chọn mã khác.`);
      return;
    }
    const ring = geometry?.type === 'Polygon' ? geometry.coordinates?.[0] : geometry?.type === 'MultiPolygon' ? geometry.coordinates?.[0]?.[0] : null;
    if (!ring || ring.length < 4) {
      setFormError('Vẽ ranh giới thửa bằng ít nhất 3 điểm trước khi lưu.');
      return;
    }
    if (mode === 'edit' && JSON.stringify(geometry) !== initialGeometryRef.current && form.area === '') {
      setFormError('Ranh giới đã đổi. Hãy tính lại diện tích bằng PostGIS trước khi lưu.');
      return;
    }
    const nextProperty = { ...property, ...form, code, area: form.area === '' ? null : Number(form.area), price: Number(form.price) || 0, geometry };
    setSaving(true);
    setFormError('');
    try {
      const validation = await propertyApi('/api/gis/validate-boundary', {
        method: 'POST',
        body: JSON.stringify({ geometry, ...(mode === 'edit' ? { property_id: property.id } : {}) }),
      });
      const checks = validation.data?.checks || [];
      setBoundaryChecks(checks);
      const failures = checks.filter((check) => check.status === 'fail');
      if (failures.length) throw new Error(failures.map((check) => check.message).join(' '));
      const savedProperty = mode === 'edit' ? await onUpdate(property.code, nextProperty) : await onCreate(nextProperty);
      setPersistedProperty(savedProperty);
      setSaved(true);
      await uploadSelectedAttachments(savedProperty);
      if (savedProperty.blockchain?.status === 'confirmed') window.setTimeout(onClose, 700);
    } catch (error) {
      setFormError(error.message || 'Không lưu được hồ sơ vào database.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-labelledby="property-dialog-title" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-[#11141c] p-5 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-indigo-200">{mode === 'detail' ? 'Thông tin hồ sơ' : 'Kiểm tra dữ liệu không gian'}</p>
            <h2 id="property-dialog-title" className="mt-2 text-xl font-medium text-white">{mode === 'detail' ? property.code : mode === 'edit' ? `Sửa hồ sơ ${property.code}` : 'Thêm hồ sơ bất động sản'}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Đóng"><Icon name="close" /></button>
        </div>

        {mode === 'detail' ? (
          <>
          <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              ['Chủ hồ sơ', property.owner_name || 'Chưa cập nhật'],
              ['Loại hình', typeLabels[property.type] || property.type],
              ['Địa chỉ', property.address || 'Chưa cập nhật'],
              ['Diện tích', `${areaNumber.format(property.area)} m²`],
              ['Giá tham khảo', formatPrice(property.price)],
              ['Geometry', property.geometry?.type || 'Chưa có'],
              ['Tình trạng giấy tờ', property.document_status || 'Chưa cập nhật'],
              ['Tọa độ tâm ước tính', property.geometry ? (() => { const point = L.geoJSON(property.geometry).getBounds().getCenter(); return `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`; })() : 'Chưa có'],
            ].map(([label, value]) => <div key={label} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-4"><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-2 text-sm text-slate-200">{value}</dd></div>)}
          </dl>
          <div className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-4"><p className="text-xs text-slate-500">Mô tả</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">{property.description || 'Chưa có mô tả.'}</p></div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            {!canManage ? <p className="text-xs text-slate-500">Chỉ tài khoản Admin được sửa hoặc lưu trữ hồ sơ.</p> : confirmDelete ? <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/25 bg-amber-50 p-3"><p className="text-sm text-amber-950">Đưa {property.code} vào lưu trữ? Hash và lịch sử blockchain vẫn được giữ.</p><div className="flex gap-2"><button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:bg-slate-50">Hủy</button><button type="button" disabled={saving} onClick={async () => { try { setSaving(true); await onDelete(property.code); } catch (error) { setFormError(error.message || 'Không lưu trữ được hồ sơ.'); } finally { setSaving(false); } }} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">{saving ? 'Đang lưu trữ…' : 'Xác nhận lưu trữ'}</button></div></div> : <><p className="text-xs text-slate-500">Thay đổi sẽ được lưu vào PostgreSQL.</p><div className="flex gap-2"><button type="button" onClick={() => setConfirmDelete(true)} className="rounded-lg border border-amber-300/40 px-3 py-2 text-sm text-amber-800 hover:bg-amber-50">Lưu trữ</button><button type="button" onClick={onEdit} className="rounded-lg bg-indigo-300 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-indigo-200">Sửa hồ sơ</button></div></>}
            {formError && <p role="alert" className="mt-3 w-full text-xs text-rose-200">{formError}</p>}
          </div>
          </>
        ) : (
          <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
            {mode === 'edit' ? <div className="text-xs text-slate-400">Mã hồ sơ<input value={property.code} readOnly className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-slate-500 outline-none" /></div> : <label className="text-xs text-slate-400">Mã hồ sơ <span className="text-slate-600">(để trống sẽ tự tạo)</span><input name="code" value={form.code} onChange={update} placeholder="VD: DEMO-001" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label>}
            <label className="text-xs text-slate-400">Chủ hồ sơ<input name="owner_name" value={form.owner_name} onChange={update} required placeholder="Tên chủ hồ sơ" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label>
            <label className="text-xs text-slate-400 sm:col-span-2">Địa chỉ<input name="address" value={form.address} onChange={update} required placeholder="Địa chỉ bất động sản" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label>
            <label className="text-xs text-slate-400">Loại hình<select name="type" value={form.type} onChange={update} className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-300/50">{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <div><label className="text-xs text-slate-400">Diện tích nhập tay (m²)<input name="area" value={form.area} onChange={(event) => { update(event); setAreaComparison(null); }} type="number" min="0.1" step="0.01" placeholder="Để trống để backend tính" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label><button type="button" disabled={areaBusy || !geometry} onClick={calculateArea} className="mt-2 rounded-md border border-indigo-200/15 px-2.5 py-1.5 text-[11px] text-indigo-100/80 hover:bg-indigo-200/[0.06] disabled:cursor-not-allowed disabled:opacity-40">{areaBusy ? 'Đang tính…' : 'Tính và so sánh bằng PostGIS'}</button>{areaNotice && <p role="status" className={`mt-2 text-[11px] ${areaNotice.startsWith('Đã điền') || areaNotice.startsWith('Đã tính') ? 'text-emerald-200/80' : areaNotice.startsWith('Đang') ? 'text-slate-500' : 'text-rose-200/80'}`}>{areaNotice}</p>}{areaComparison && <div className="mt-2 rounded-md border border-white/[0.08] bg-white/[0.03] p-2 text-[11px] text-slate-300"><p>Nhập tay: {areaComparison.entered_area_m2 == null ? 'chưa nhập' : `${areaNumber.format(areaComparison.entered_area_m2)} m²`}</p><p>PostGIS: {areaNumber.format(areaComparison.calculated_area_m2)} m²</p>{areaComparison.difference_m2 != null && <p>Chênh lệch: {areaNumber.format(areaComparison.difference_m2)} m²</p>}</div>}</div>
            <label className="text-xs text-slate-400 sm:col-span-2">Giá tham khảo (VND)<input name="price" value={form.price} onChange={update} type="number" min="0" step="1000000" placeholder="Để trống nếu chưa có" className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label>
            <label className="text-xs text-slate-400">Tình trạng giấy tờ<select name="document_status" value={form.document_status || 'Chưa cung cấp'} onChange={update} className="mt-2 w-full rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none"><option>Chưa cung cấp</option><option>Đã tiếp nhận</option><option>Cần bổ sung</option></select></label>
            <label className="text-xs text-slate-400 sm:col-span-2">Mô tả<textarea name="description" value={form.description || ''} onChange={update} rows="3" maxLength="1000" placeholder="Thông tin mô tả thêm về hồ sơ…" className="mt-2 w-full resize-y rounded-lg border border-white/10 bg-[#0b0e14] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-indigo-300/50" /></label>
            <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
              {['image', 'document'].map((kind) => {
                const filename = property?.[kind === 'image' ? 'image_path' : 'doc_path'];
                const selected = attachments[kind];
                return <label key={kind} className="rounded-xl border border-white/[0.08] p-3 text-xs text-slate-400">
                  {kind === 'image' ? 'Ảnh bất động sản' : 'Hồ sơ PDF'}
                  <input type="file" accept={kind === 'image' ? 'image/jpeg,image/png,image/webp' : 'application/pdf'} disabled={Boolean(persistedProperty)} onChange={(event) => setAttachments((current) => ({ ...current, [kind]: event.target.files?.[0] || null }))} className="mt-2 block w-full text-[11px]" />
                  {filename && <button type="button" onClick={async () => { try { await onOpenAttachment(property.id, kind); } catch (error) { setFormError(error.message || 'Không mở được tệp.'); } }} className="mt-2 text-emerald-200 underline">Mở tệp hiện tại</button>}
                  {selected && <span className="mt-1 block truncate text-slate-500">Đã chọn: {selected.name}</span>}
                  <span className="mt-1 block text-[10px] text-slate-600">{kind === 'image' ? 'PNG, JPEG, WebP · tối đa 10 MB' : 'PDF · tối đa 20 MB'}</span>
                </label>;
              })}
            </div>
            <BoundaryEditor key={`${mode}-${property?.code ?? 'new'}`} geometry={geometry} onChange={(nextGeometry) => { setGeometry(nextGeometry); setForm((current) => ({ ...current, area: '' })); setAreaComparison(null); setFormError(''); setAreaNotice(mode === 'edit' ? 'Ranh giới đã đổi; hãy tính lại diện tích trước khi lưu.' : 'Ranh giới đã đổi; có thể để backend tự tính diện tích khi tạo hồ sơ.'); }} />
            {boundaryChecks.length > 0 && <div className="grid gap-2 sm:col-span-2" aria-live="polite"><p className="text-xs font-semibold text-slate-700">Kết quả kiểm tra ranh giới</p>{boundaryChecks.map((check) => <div key={check.id} className={`rounded-lg border px-3 py-2 text-xs ${check.status === 'fail' ? 'border-rose-200 bg-rose-50 text-rose-800' : check.status === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-800' : check.status === 'unknown' ? 'border-slate-200 bg-slate-50 text-slate-600' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}><strong>{check.status === 'fail' ? 'Không đạt' : check.status === 'warning' ? 'Cần xem lại' : check.status === 'unknown' ? 'Chưa kiểm tra' : 'Đạt'} · </strong>{check.message}</div>)}</div>}
            {persistedProperty?.blockchain && <div role="status" className={`rounded-lg border p-3 text-xs leading-5 sm:col-span-2 ${persistedProperty.blockchain.status === 'confirmed' ? 'border-emerald-200/20 bg-emerald-200/[0.05] text-emerald-100' : 'border-amber-200/20 bg-amber-200/[0.05] text-amber-100'}`}>
              {persistedProperty.blockchain.status === 'confirmed' ? `Đã lưu hồ sơ và ghi phiên bản ${persistedProperty.blockchain.version?.chain_version} lên blockchain.` : persistedProperty.blockchain.status === 'sync_required' ? 'Giao dịch đã lên chain; metadata PostgreSQL cần đồng bộ.' : 'Hồ sơ đã lưu; chưa ghi được lên blockchain.'}
              {' '}<a className="font-semibold underline" href={`/verify?code=${encodeURIComponent(persistedProperty.code)}`}>{persistedProperty.blockchain.status === 'confirmed' ? 'Mở trang xác minh' : 'Thử ghi lại hoặc đồng bộ'}</a>
            </div>}
            {formError && <p role="alert" className="text-xs text-rose-300 sm:col-span-2">{formError}</p>}
            <div className="flex items-center justify-between gap-4 pt-2 sm:col-span-2"><p className="text-xs leading-5 text-slate-500">Lưu hồ sơ vào PostgreSQL/PostGIS; ảnh và PDF lưu riêng.</p><button type="submit" disabled={saving || Boolean(persistedProperty)} className="shrink-0 rounded-lg bg-indigo-300 px-4 py-2.5 text-sm font-medium text-slate-950 hover:bg-indigo-200 disabled:opacity-50">{saving ? 'Đang lưu…' : saved ? (mode === 'edit' ? 'Đã cập nhật' : 'Đã thêm') : (mode === 'edit' ? 'Lưu thay đổi' : 'Thêm hồ sơ')}</button></div>
            {persistedProperty && (attachments.image || attachments.document) && <div className="flex items-center justify-between gap-3 sm:col-span-2"><p className="text-xs text-amber-200">Hồ sơ đã lưu. Tệp chưa tải hết.</p><button type="button" disabled={saving} onClick={async () => { setSaving(true); setFormError(''); try { await uploadSelectedAttachments(persistedProperty); onClose(); } catch (error) { setFormError(error.message || 'Tệp chưa tải được. Hãy thử lại.'); } finally { setSaving(false); } }} className="rounded-lg border border-amber-200/20 px-3 py-2 text-xs text-amber-100 disabled:opacity-50">Thử tải lại tệp</button></div>}
          </form>
        )}
      </section>
    </div>
  );
}

export default function PropertyManagementPage({ detailCode = '' }) {
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [operationError, setOperationError] = useState('');
  const [operationNotice, setOperationNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [chainDetail, setChainDetail] = useState(null);
  const [chainDetailError, setChainDetailError] = useState('');
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [types, setTypes] = useState([]);
  const [minArea, setMinArea] = useState('');
  const [maxArea, setMaxArea] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const [sortKey, setSortKey] = useState('code');
  const [sortDirection, setSortDirection] = useState('asc');
  const [page, setPage] = useState(1);
  const requestedProperty = detailCode ? properties.find((property) => property.code === detailCode) : undefined;
  const [dialogProperty, setDialogProperty] = useState(() => requestedProperty);
  const [dialogMode, setDialogMode] = useState(() => detailCode ? 'detail' : undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [importFeatures, setImportFeatures] = useState([]);
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [importWarning, setImportWarning] = useState(false);
  const [importing, setImporting] = useState(false);
  const currentUser = getCachedUser();
  const canManage = currentUser?.role === 'Admin';
  const canCreate = Boolean(currentUser);
  const onlyMine = new URLSearchParams(window.location.search).get('mine') === '1';
  const pageSize = 10;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPageError('');
    loadApiProperties(controller.signal, onlyMine)
      .then((items) => { if (!controller.signal.aborted) setProperties(items); })
      .catch((error) => { if (!controller.signal.aborted) setPageError(error.message || 'Không tải được hồ sơ từ database.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reloadKey, onlyMine]);

  useEffect(() => {
    if (!detailCode) { setChainDetail(null); setChainDetailError(''); return undefined; }
    const controller = new AbortController();
    setChainDetail(null);
    setChainDetailError('');
    const token = getAuthToken();
    fetch(`/api/verify/${encodeURIComponent(detailCode)}`, { signal: controller.signal, headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error?.message || body?.message || 'Không tải được trạng thái blockchain.');
        return body.data;
      })
      .then((data) => { if (!controller.signal.aborted) setChainDetail(data); })
      .catch((error) => { if (!controller.signal.aborted) setChainDetailError(error.message); });
    return () => controller.abort();
  }, [detailCode, reloadKey]);

  useEffect(() => {
    if (!detailCode) return;
    const found = properties.find((property) => property.code === detailCode);
    if (found) setDialogProperty(found);
  }, [detailCode, properties]);

  const filtered = useMemo(() => properties.filter((property) => {
    const matchesType = types.length === 0 || types.includes(property.type);
    const text = `${property.code} ${property.owner_name} ${property.address}`.toLocaleLowerCase('vi');
    const area = Number(property.area) || 0;
    const matchesMinArea = minArea === '' || area >= Number(minArea);
    const matchesMaxArea = maxArea === '' || area <= Number(maxArea);
    return matchesType && matchesMinArea && matchesMaxArea && text.includes(query.trim().toLocaleLowerCase('vi'));
  }), [properties, query, types, minArea, maxArea]);
  const sorted = useMemo(() => [...filtered].sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    const comparison = typeof left === 'number' || typeof right === 'number'
      ? (Number(left) || 0) - (Number(right) || 0)
      : String(left ?? '').localeCompare(String(right ?? ''), 'vi', { numeric: true, sensitivity: 'base' });
    return sortDirection === 'asc' ? comparison : -comparison;
  }), [filtered, sortKey, sortDirection]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const visible = sorted.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  function changeFilter(update) {
    update();
    setPage(1);
  }

  async function addProperty(property) {
    setOperationError('');
    setOperationNotice(null);
    try {
      const body = await propertyApi('/api/properties', { method: 'POST', body: JSON.stringify({ ...property, boundary: property.geometry, geometry: undefined }) });
      const saved = fromApiProperty(body.data);
      setOperationNotice({ code: saved.code, blockchain: saved.blockchain });
      setProperties((current) => [saved, ...current.filter((item) => item.code !== saved.code)]);
      setPage(1);
      return saved;
    } catch (error) {
      setOperationError(error.message || 'Không tạo được hồ sơ trong database.');
      throw error;
    }
  }

  async function updateProperty(code, updated) {
    const existing = properties.find((property) => property.code === code);
    if (!existing?.id) throw new Error('Không xác định được ID database của hồ sơ này. Hãy tải lại danh sách.');
    setOperationError('');
    setOperationNotice(null);
    try {
      const body = await propertyApi(`/api/properties/${existing.id}`, { method: 'PUT', body: JSON.stringify({ ...updated, boundary: updated.geometry, geometry: undefined }) });
      const saved = fromApiProperty(body.data);
      setOperationNotice({ code: saved.code, blockchain: saved.blockchain });
      setProperties((current) => current.map((property) => property.id === saved.id ? saved : property));
      setDialogProperty(saved);
      setReloadKey((key) => key + 1);
      return saved;
    } catch (error) {
      setOperationError(error.message || 'Không cập nhật được hồ sơ trong database.');
      throw error;
    }
  }

  async function uploadPropertyAttachment(id, kind, file) {
    const token = getAuthToken();
    const response = await fetch(`/api/properties/${id}/attachments/${kind}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': file.type },
      body: file,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message || 'Không tải được tệp.');
    const field = kind === 'image' ? 'image_path' : 'doc_path';
    setProperties((current) => current.map((item) => item.id === id ? { ...item, [field]: body.data.filename } : item));
    setDialogProperty((current) => current?.id === id ? { ...current, [field]: body.data.filename } : current);
    return body.data;
  }

  async function openPropertyAttachment(id, kind) {
    const token = getAuthToken();
    const response = await fetch(`/api/properties/${id}/attachments/${kind}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error?.message || 'Không mở được tệp.');
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function deleteProperty(code) {
    const existing = properties.find((property) => property.code === code);
    if (!existing?.id) throw new Error('Không xác định được ID database của hồ sơ này. Hãy tải lại danh sách.');
    setOperationError('');
    try {
      await propertyApi(`/api/properties/${existing.id}`, { method: 'DELETE' });
      setProperties((current) => current.filter((property) => property.id !== existing.id));
      setDialogProperty(undefined);
      setDialogMode(undefined);
      if (detailCode) window.location.assign('/properties');
      return true;
    } catch (error) {
      setOperationError(error.message || 'Không xóa được hồ sơ trong database.');
      throw error;
    }
  }

  async function readPropertyFile(event) {
    const file = event.target.files?.[0];
    setImportFeatures([]); setImportError(''); setImportFileName(file?.name || '');
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { setImportError('Tệp vượt quá 10 MB.'); return; }
    try {
      const collection = JSON.parse(await file.text());
      if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features) || !collection.features.length) throw new Error('Tệp phải là GeoJSON FeatureCollection có dữ liệu.');
      if (collection.features.length > 500) throw new Error('Mỗi lần nhập tối đa 500 hồ sơ.');
      if (collection.features.some((feature) => !feature?.properties || !feature.geometry)) throw new Error('Mỗi feature cần có properties và geometry.');
      setImportFeatures(collection.features);
    } catch (error) { setImportError(error.message || 'Không đọc được GeoJSON.'); }
  }

  async function submitPropertyImport(event) {
    event.preventDefault();
    if (!canManage || !importFeatures.length) return;
    setImporting(true); setImportError(''); setImportNotice(''); setImportWarning(false);
    try {
      const propertiesToImport = importFeatures.map((feature) => ({ ...feature.properties, boundary: feature.geometry }));
      const result = await propertyApi('/api/properties/bulk', { method: 'POST', body: JSON.stringify({ properties: propertiesToImport }) });
      const upserted = result.data?.upserted ?? propertiesToImport.length;
      const blockchain = result.data?.blockchain;
      const incomplete = blockchain && blockchain.confirmed < upserted;
      const pendingCodes = blockchain?.results?.filter((item) => item.status !== 'confirmed').map((item) => item.code) || [];
      const chainNotice = blockchain
        ? ` Blockchain: ${blockchain.confirmed}/${upserted} đã xác nhận, ${blockchain.failed} lỗi, ${blockchain.syncRequired} cần đồng bộ${pendingCodes.length ? ` (${pendingCodes.slice(0, 5).join(', ')}${pendingCodes.length > 5 ? ', …' : ''})` : ''}.`
        : '';
      setImportWarning(Boolean(incomplete));
      setImportNotice(`Đã nhập ${upserted} hồ sơ. Mã trùng được cập nhật trong một giao dịch.${chainNotice}`);
      setImportOpen(false); setImportFeatures([]); setImportFileName(''); setReloadKey((key) => key + 1);
    } catch (error) { setImportError(error.message || 'Không nhập được GeoJSON.'); }
    finally { setImporting(false); }
  }

  function closeDialog() {
    setDialogProperty(undefined);
    setDialogMode(undefined);
  }

  function toggleType(typeKey) {
    changeFilter(() => setTypes((current) => current.includes(typeKey) ? current.filter((item) => item !== typeKey) : [...current, typeKey]));
  }

  function clearFilters() {
    setQuery('');
    setTypes([]);
    setMinArea('');
    setMaxArea('');
    setPage(1);
  }

  function sortBy(key) {
    if (sortKey === key) setSortDirection((current) => current === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection('asc'); }
  }

  if (detailCode) {
    const property = requestedProperty;
    if (loading) return <main className="min-h-screen bg-canvas px-5 pt-20 text-center text-sm text-slate-400">Đang tải hồ sơ từ PostgreSQL…</main>;
    if (pageError) return <main className="min-h-screen bg-canvas px-5 pt-20 text-center"><p className="text-sm text-rose-200">{pageError}</p><a href="/properties" className="mt-4 inline-block text-sm text-indigo-200">Quay lại danh sách</a></main>;
    const center = property?.geometry ? L.geoJSON(property.geometry).getBounds().getCenter() : null;
    const chainLabels = { MATCH: 'Khớp với phiên bản đã ghi', MODIFIED: 'Đã thay đổi · cần ghi phiên bản mới', NOT_REGISTERED: 'Chưa ghi lên blockchain', NODE_OFFLINE: 'Node blockchain chưa kết nối', CONTRACT_NOT_READY: 'Contract chưa sẵn sàng', READ_ERROR: 'Không đọc được lịch sử blockchain' };
    const chainIntegrity = chainDetail?.integrity;
    const chainTone = chainIntegrity === 'MATCH' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : chainIntegrity === 'MODIFIED' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600';
    const canEditProperty = canManage || Boolean(property?.can_edit);
    return <main className="min-h-screen bg-canvas text-slate-100"><div className="mx-auto max-w-5xl px-5 pb-10 pt-6 sm:px-8 lg:px-12"><MainNavigation /><a href="/properties" className="mt-6 inline-flex items-center gap-2 text-sm text-indigo-200 hover:text-white">← Quay lại danh sách hồ sơ</a>{property ? <><section className="mt-5 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-medium uppercase tracking-[0.18em] text-indigo-200/75">Chi tiết hồ sơ · {typeLabels[property.type] || property.type}</p><h1 className="mt-2 text-2xl font-semibold text-white">{property.code}</h1><p className="mt-1 text-sm text-slate-400">{property.address || 'Chưa cập nhật địa chỉ'}</p></div><span className={`rounded-full border px-3 py-1.5 text-xs ${chainTone}`}>{chainDetail ? chainLabels[chainIntegrity] || 'Chưa có trạng thái' : chainDetailError ? 'Chưa xác minh được blockchain' : 'Đang kiểm tra blockchain…'}</span></section>{chainIntegrity === 'MODIFIED' && <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Hồ sơ đã thay đổi kể từ lần ghi hash gần nhất. Hãy ghi phiên bản mới tại <a href={`/verify?code=${encodeURIComponent(property.code)}`} className="font-semibold underline">trang xác minh blockchain</a> để cập nhật dấu vân tay.</p>}{chainDetailError && <p role="status" className="mt-4 text-xs text-slate-500">{chainDetailError}</p>}<div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[['Chủ hồ sơ', property.owner_name || 'Chưa cập nhật'], ['Loại hình', typeLabels[property.type] || property.type], ['Diện tích', `${areaNumber.format(property.area)} m²`], ['Giá tham khảo', formatPrice(property.price)], ['Tình trạng giấy tờ', property.document_status || 'Chưa cung cấp'], ['Tâm ranh giới ước tính', center ? `${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}` : 'Chưa có tọa độ']].map(([label, value]) => <article key={label} className="rounded-xl border border-white/[0.08] bg-panel p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-1.5 text-sm text-slate-200">{value}</p></article>)}</div><section className="mt-3 rounded-xl border border-white/[0.08] bg-panel p-4"><h2 className="text-sm font-medium text-white">Mô tả hồ sơ</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-400">{property.description || 'Chưa có mô tả.'}</p></section><div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/10 bg-amber-200/[0.035] p-4"><p className="max-w-2xl text-xs leading-5 text-amber-100/85">Hash chỉ dùng để đối chiếu nội dung phiên bản, không xác nhận quyền sở hữu pháp lý.</p><div className="flex gap-2">{center && <a href={`/gis?property=${encodeURIComponent(property.code)}`} className="rounded-lg border border-white/[0.1] px-3 py-2.5 text-sm text-slate-200 hover:bg-white/[0.04]">Xem trên bản đồ</a>}{canEditProperty && <><button type="button" onClick={async () => { if (window.confirm(`Lưu trữ hồ sơ ${property.code}? Lịch sử hash blockchain sẽ được giữ nguyên.`)) { try { await deleteProperty(property.code); } catch (error) { window.alert(error.message || 'Không lưu trữ được hồ sơ.'); } } }} className="rounded-lg border border-amber-300/30 px-3 py-2.5 text-sm text-amber-800 hover:bg-amber-50">Lưu trữ</button><button type="button" onClick={() => { setDialogProperty(property); setDialogMode('edit'); }} className="rounded-lg bg-indigo-300 px-4 py-2.5 text-sm font-medium text-slate-950 hover:bg-indigo-200">Chỉnh sửa hồ sơ</button></>}</div></div></> : <section className="mt-8 rounded-2xl border border-white/[0.08] bg-panel p-8"><h1 className="text-xl font-medium text-white">Không tìm thấy hồ sơ</h1><p className="mt-2 text-sm text-slate-400">Mã hồ sơ này không có trong database.</p></section>}</div>{dialogMode === 'edit' && property && <PropertyModal key={`edit-${property.code}`} mode="edit" property={property} existingCodes={properties.map((item) => item.code)} canManage={canEditProperty} onClose={closeDialog} onEdit={() => {}} onCreate={addProperty} onUpdate={updateProperty} onDelete={deleteProperty} onUploadAttachment={uploadPropertyAttachment} onOpenAttachment={openPropertyAttachment} />}</main>;
  }

  return (
    <main className="min-h-screen bg-canvas text-slate-100">
      <div className="mx-auto max-w-7xl px-5 pb-10 pt-6 sm:px-8 lg:px-12">
        <MainNavigation />

        <section className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">Hồ sơ bất động sản</h1>
            <p className="mt-1 text-xs text-slate-400">Tìm kiếm, lọc và xem thông tin hồ sơ.</p>
          </div>
          <div className="flex flex-wrap gap-2">{canManage && <button type="button" onClick={() => { setImportOpen(true); setImportError(''); }} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700">Nhập GeoJSON</button>}{canCreate && <button type="button" onClick={() => { setDialogProperty(null); setDialogMode('create'); }} className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-300 px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-indigo-200"><Icon name="plus" />Thêm hồ sơ</button>}</div>
        </section>

        {(pageError || operationError) && <p role="status" className="mt-4 rounded-lg border border-amber-200/15 bg-amber-200/[0.04] px-4 py-3 text-xs leading-5 text-amber-100/80">{pageError || operationError}</p>}
        {operationNotice && <p role="status" className={`mt-4 rounded-lg border px-4 py-3 text-xs leading-5 ${operationNotice.blockchain?.status === 'confirmed' ? 'border-emerald-200/20 bg-emerald-200/[0.05] text-emerald-100/90' : 'border-amber-200/20 bg-amber-200/[0.05] text-amber-100/90'}`}>
          {operationNotice.blockchain?.status === 'confirmed' ? `Hồ sơ đã lưu và ghi phiên bản ${operationNotice.blockchain.version?.chain_version} lên blockchain.` : operationNotice.blockchain?.status === 'sync_required' ? 'Hồ sơ đã lưu; giao dịch đã lên chain nhưng metadata PostgreSQL cần đồng bộ.' : 'Hồ sơ đã lưu, nhưng chưa ghi được lên blockchain.'}
          {' '}<a className="font-semibold underline" href={`/verify?code=${encodeURIComponent(operationNotice.code)}`}>{operationNotice.blockchain?.status === 'confirmed' ? 'Xem xác minh' : 'Thử lại hoặc đồng bộ'}</a>
        </p>}
        {importNotice && <p role="status" className={`mt-4 rounded-lg border px-4 py-3 text-sm ${importWarning ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{importNotice}</p>}

        <p className="mt-4 text-xs text-slate-500"><strong className="font-semibold text-slate-300">{money.format(filtered.length)}</strong> hồ sơ phù hợp · Tổng diện tích {areaNumber.format(properties.reduce((sum, item) => sum + (Number(item.area) || 0), 0))} m²</p>

        <section className="mt-8 overflow-hidden rounded-2xl border border-white/[0.08] bg-panel/70">
          <div className="border-b border-white/[0.07] p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-medium text-slate-100">Danh sách hồ sơ</h2><p className="mt-1 text-xs text-slate-500">{money.format(filtered.length)} hồ sơ phù hợp</p></div><div className="inline-flex rounded-lg border border-white/[0.1] bg-[#0b0e14] p-0.5" role="group" aria-label="Chế độ hiển thị">{[['table', 'Bảng'], ['cards', 'Thẻ']].map(([key, label]) => <button key={key} type="button" aria-pressed={viewMode === key} onClick={() => setViewMode(key)} className={`rounded-md px-3 py-1.5 text-xs ${viewMode === key ? 'bg-white/[0.12] text-white' : 'text-slate-500 hover:text-slate-300'}`}>{label}</button>)}</div></div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              <label className="relative block"><span className="sr-only">Tìm kiếm hồ sơ</span><Icon name="search" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><input value={query} onChange={(event) => changeFilter(() => setQuery(event.target.value))} placeholder="Tìm mã, chủ hồ sơ, địa chỉ..." className="w-full rounded-lg border border-white/[0.09] bg-[#0b0e14] py-2.5 pl-9 pr-3 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-300/40" /></label>
              <details className="relative rounded-lg border border-white/[0.09] bg-[#0b0e14] text-sm text-slate-300"><summary className="cursor-pointer list-none px-3 py-2.5">Loại hình{types.length ? ` · ${types.length} chọn` : ' · Tất cả'}</summary><div className="grid gap-2 border-t border-white/[0.07] p-3">{Object.entries(typeLabels).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={types.includes(key)} onChange={() => toggleType(key)} className="accent-indigo-300" />{label}</label>)}</div></details>
              <div className="flex gap-2"><label className="min-w-0 flex-1"><span className="sr-only">Diện tích từ mét vuông</span><input type="number" min="0" value={minArea} onChange={(event) => changeFilter(() => setMinArea(event.target.value))} placeholder="m² từ" className="w-full rounded-lg border border-white/[0.09] bg-[#0b0e14] px-3 py-2.5 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-300/40" /></label><label className="min-w-0 flex-1"><span className="sr-only">Diện tích đến mét vuông</span><input type="number" min="0" value={maxArea} onChange={(event) => changeFilter(() => setMaxArea(event.target.value))} placeholder="m² đến" className="w-full rounded-lg border border-white/[0.09] bg-[#0b0e14] px-3 py-2.5 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-300/40" /></label></div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs text-slate-500">Sắp xếp<select value={`${sortKey}:${sortDirection}`} onChange={(event) => { const [key, direction] = event.target.value.split(':'); setSortKey(key); setSortDirection(direction); }} className="rounded-md border border-white/[0.09] bg-[#0b0e14] px-2 py-1.5 text-xs text-slate-300"><option value="code:asc">Mã A–Z</option><option value="area:desc">Diện tích lớn trước</option><option value="area:asc">Diện tích nhỏ trước</option><option value="price:desc">Giá cao trước</option><option value="price:asc">Giá thấp trước</option></select></label><button type="button" onClick={clearFilters} className="rounded-md px-2 py-1.5 text-xs text-indigo-200 hover:bg-indigo-300/[0.08]">Xóa bộ lọc</button></div>
          </div>

          {visible.length && viewMode === 'table' ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] border-collapse text-left">
                <thead><tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-[0.12em] text-slate-500"><th className="px-4 py-3 font-medium"><button onClick={() => sortBy('code')}>Mã / Loại hình</button></th><th className="px-4 py-3 font-medium"><button onClick={() => sortBy('address')}>Địa chỉ</button></th><th className="px-4 py-3 font-medium"><button onClick={() => sortBy('owner_name')}>Chủ hồ sơ</button></th><th className="px-4 py-3 text-right font-medium"><button onClick={() => sortBy('area')}>Diện tích</button></th><th className="px-4 py-3 text-right font-medium"><button onClick={() => sortBy('price')}>Giá tham khảo</button></th><th className="px-4 py-3 font-medium">Trạng thái</th><th className="px-4 py-3 font-medium">Blockchain</th><th className="px-4 py-3" /></tr></thead>
                <tbody>{visible.map((property) => { const documentStatus = property.document_status || 'Chưa cung cấp'; const statusStyle = documentStatus === 'Đã tiếp nhận' ? 'border-emerald-200/20 bg-emerald-200/[0.06] text-emerald-200' : documentStatus === 'Cần bổ sung' ? 'border-amber-200/20 bg-amber-200/[0.06] text-amber-200' : 'border-white/10 bg-white/[0.035] text-slate-400'; return <tr key={property.code} className="border-b border-white/[0.045] last:border-0 hover:bg-white/[0.02]"><td className="px-4 py-3"><div className="text-sm font-medium text-slate-200">{property.code}</div><div className="mt-1 text-xs text-slate-500">{typeLabels[property.type] || property.type}</div></td><td className="max-w-xs px-4 py-3 text-sm text-slate-300"><span className="line-clamp-2">{property.address || 'Chưa cập nhật'}</span></td><td className="px-4 py-3 text-sm text-slate-400">{property.owner_name || 'Chưa cập nhật'}</td><td className="px-4 py-3 text-right text-sm tabular-nums text-slate-300">{areaNumber.format(property.area)} m²</td><td className="px-4 py-3 text-right text-sm tabular-nums text-slate-300">{formatPrice(property.price)}</td><td className="px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-1 text-[10px] ${statusStyle}`}>{documentStatus}</span></td><td className="px-4 py-3"><a href={`/verify?code=${encodeURIComponent(property.code)}`} className="inline-flex whitespace-nowrap rounded-full border border-white/10 px-2 py-1 text-[10px] text-slate-400 hover:text-indigo-200">Xem trạng thái</a></td><td className="px-4 py-3 text-right"><a href={`/properties/${encodeURIComponent(property.code)}`} aria-label={`Xem ${property.code}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-indigo-200 hover:bg-indigo-300/10">Chi tiết <Icon name="arrow" className="h-3.5 w-3.5" /></a></td></tr>; })}</tbody>
              </table>
            </div>
          ) : visible.length ? <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">{visible.map((property) => <article key={property.code} className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#0b0e14]"><PropertyThumbnail property={property} /><div className="p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-medium text-white">{property.code}</h3><p className="mt-1 text-xs text-slate-500">{typeLabels[property.type] || property.type}</p></div><a href={`/verify?code=${encodeURIComponent(property.code)}`} className="rounded-full border border-white/10 px-2 py-1 text-[10px] text-slate-400 hover:text-indigo-200">Xem blockchain</a></div><p className="mt-3 line-clamp-2 text-xs text-slate-400">{property.address || 'Chưa cập nhật'}</p><div className="mt-3 flex items-center justify-between text-xs"><span className="text-slate-400">{areaNumber.format(property.area)} m²</span><span className="text-slate-300">{formatPrice(property.price)}</span></div><a href={`/properties/${encodeURIComponent(property.code)}`} className="mt-4 block w-full rounded-lg border border-white/[0.09] px-3 py-2 text-center text-xs text-indigo-200 hover:bg-indigo-300/[0.08]">Xem chi tiết</a></div></article>)}</div> : <div className="px-5 py-16 text-center"><p className="text-sm text-slate-300">Không có hồ sơ phù hợp</p><p className="mt-1 text-xs text-slate-500">Thử đổi bộ lọc hoặc xóa bộ lọc.</p></div>}

          <div className="flex flex-col gap-3 border-t border-white/[0.07] px-4 py-3.5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span>Trang {page} / {pageCount} · Mỗi trang {pageSize} hồ sơ</span>
            <div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded-md border border-white/[0.09] px-3 py-1.5 text-slate-300 enabled:hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40">Trước</button><button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} className="rounded-md border border-white/[0.09] px-3 py-1.5 text-slate-300 enabled:hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40">Sau</button></div>
          </div>
        </section>
      </div>

      {dialogMode && (dialogMode === 'create' || dialogProperty) && <PropertyModal key={`${dialogMode}-${dialogProperty?.code ?? 'new'}`} mode={dialogMode} property={dialogProperty} existingCodes={properties.map((item) => item.code)} canManage={dialogMode === 'create' || canManage || Boolean(dialogProperty?.can_edit)} onClose={closeDialog} onEdit={() => setDialogMode('edit')} onCreate={addProperty} onUpdate={updateProperty} onDelete={deleteProperty} onUploadAttachment={uploadPropertyAttachment} onOpenAttachment={openPropertyAttachment} />}
      {importOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" onMouseDown={(event) => event.target === event.currentTarget && setImportOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="import-title" className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-4"><div><h2 id="import-title" className="text-lg font-semibold text-slate-950">Nhập hồ sơ từ GeoJSON</h2><p className="mt-1 text-xs leading-5 text-slate-500">GeoJSON được kiểm tra toàn bộ rồi ghi DB trong một giao dịch. Sau đó, mỗi hồ sơ được ghi phiên bản Blockchain riêng; lỗi chain không hủy dữ liệu đã nhập. Tệp tối đa 10 MB, tối đa 500 hồ sơ.</p></div><button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs">Đóng</button></div><form onSubmit={submitPropertyImport}><label className="mt-5 block text-xs font-semibold text-slate-600">FeatureCollection<input type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={readPropertyFile} className="mt-2 w-full border border-slate-200 px-3 py-2.5 text-sm" /></label>{importFileName && !importError && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-700"><strong>{importFileName}</strong><br />{importFeatures.length} hồ sơ chờ nhập. Nếu mã đã tồn tại, hồ sơ tương ứng sẽ được cập nhật.</div>}{importError && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{importError}</p>}<p className="mt-3 text-[11px] leading-5 text-slate-500">Mỗi feature cần `properties.code`, `address`, `type` và `geometry` Polygon/MultiPolygon WGS84. Có thể để trống diện tích nếu có ranh giới.</p><button type="submit" disabled={!importFeatures.length || importing} className="mt-5 w-full rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{importing ? 'Đang kiểm tra, nhập và ghi Blockchain…' : `Nhập ${importFeatures.length || ''} hồ sơ`}</button></form></section></div>}
    </main>
  );
}
