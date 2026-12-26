import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import BoundaryMap from '../components/BoundaryMap.jsx';
import { getAuthToken, getCachedUser } from '../lib/authSession.js';

const typeLabels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
const typeIcons = { house: '⌂', apartment: '▦', land: '◇', commercial: '⌂' };
const documentStatuses = ['Chưa cung cấp', 'Đã tiếp nhận', 'Cần bổ sung'];
const moneyFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const areaFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function newCode() {
  const date = new Date();
  const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `HS-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function emptyForm() {
  return { code: newCode(), address: '', type: 'house', area: '', price: '', owner_name: '', document_status: 'Chưa cung cấp', listing_status: 'open', description: '', location: null, boundary: null, images: [], document: null };
}

function displayPrice(price) {
  const amount = Number(price);
  if (!Number.isFinite(amount) || amount <= 0) return 'Chưa có giá';
  if (amount >= 1_000_000_000) return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(amount / 1_000_000_000)} tỷ đồng`;
  if (amount >= 1_000_000) return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(amount / 1_000_000)} triệu đồng`;
  return `${moneyFormat.format(amount)} đồng`;
}

async function apiRequest(path, { method = 'GET', body, rawFile, signal } = {}) {
  const token = getAuthToken();
  const response = await fetch(path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(rawFile ? { 'Content-Type': rawFile.type } : body ? { 'Content-Type': 'application/json' } : {}),
    },
    signal,
    body: rawFile || (body ? JSON.stringify(body) : undefined),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || data?.message || `Yêu cầu thất bại (HTTP ${response.status}).`);
  return data;
}

function normalizeDocumentStatus(value) {
  if (documentStatuses.includes(value)) return value;
  if (value === 'verified') return 'Đã tiếp nhận';
  return documentStatuses[0];
}

function PropertyEditor({ property, onClose, onSaved }) {
  const [form, setForm] = useState(() => property ? {
    code: property.code || '', address: property.address || '', type: property.type || 'house',
    area: property.area ?? '', price: property.price ?? '', owner_name: property.owner_name || '',
    document_status: normalizeDocumentStatus(property.document_status), listing_status: property.listing_status || 'closed', description: property.description || '',
    location: property.location?.type === 'Point' ? property.location : null, boundary: property.boundary || null, images: [], document: null,
  } : emptyForm());
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [downloadingDocument, setDownloadingDocument] = useState(false);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [addressResults, setAddressResults] = useState([]);
  const [locationSearch, setLocationSearch] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [wardOptions, setWardOptions] = useState([]);
  const [wardLoading, setWardLoading] = useState(true);
  const [wardCode, setWardCode] = useState('');
  const [focusPoint, setFocusPoint] = useState(null);
  const [focusFeature, setFocusFeature] = useState(null);
  const [selectedRoad, setSelectedRoad] = useState(null);
  const [existingImages, setExistingImages] = useState([]);
  const [galleryLoading, setGalleryLoading] = useState(Boolean(property?.id));
  const [imagePreviews, setImagePreviews] = useState([]);
  const [error, setError] = useState('');
  const [boundaryCheck, setBoundaryCheck] = useState(null);
  const imageInput = useRef(null);
  const documentInput = useRef(null);

  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  useEffect(() => {
    const urls = form.images.map((file) => URL.createObjectURL(file));
    setImagePreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [form.images]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const layers = await apiRequest('/api/gis/layers', { signal: controller.signal });
        const layer = (layers.data || []).find((item) => item.layer_type === 'study_area' && /hà\s*nội/i.test(item.name))
          || (layers.data || []).find((item) => item.layer_type === 'study_area');
        if (!layer) { if (!controller.signal.aborted) setWardOptions([]); return; }
        const response = await apiRequest(`/api/gis/layers/${layer.id}/features`, { signal: controller.signal });
        const options = (response.data?.features || []).map((feature) => {
          const props = feature.properties || {};
          return { value: String(props.code || props.region_code || props.name || props.region_name || '').trim(), label: String(props.name || props.region_name || props.code || '').trim(), feature };
        }).filter((option) => option.value && option.label).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
        if (!controller.signal.aborted) setWardOptions(options);
      } catch (wardError) {
        if (!controller.signal.aborted) setError(wardError.message || 'Không tải được danh sách xã/phường.');
      } finally { if (!controller.signal.aborted) setWardLoading(false); }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!property?.id) return undefined;
    const controller = new AbortController();
    fetch(`/api/properties/${property.id}/attachments/images`, { signal: controller.signal })
      .then((response) => response.json().then((data) => ({ response, data })))
      .then(({ response, data }) => {
        if (!response.ok) throw new Error(data?.error?.message || 'Không tải được ảnh hiện có.');
        if (!controller.signal.aborted) setExistingImages(Array.isArray(data.data) ? data.data : []);
      })
      .catch((imageError) => { if (!controller.signal.aborted) setError(imageError.message || 'Không tải được ảnh hiện có.'); })
      .finally(() => { if (!controller.signal.aborted) setGalleryLoading(false); });
    return () => controller.abort();
  }, [property?.id]);

  useEffect(() => {
    if (!form.boundary) { setBoundaryCheck(null); return undefined; }
    const controller = new AbortController();
    setBoundaryCheck({ pending: true });
    const timer = window.setTimeout(() => {
      apiRequest('/api/gis/validate-boundary', {
        method: 'POST', signal: controller.signal,
        body: { geometry: form.boundary, ...(property?.id ? { property_id: property.id } : {}) },
      }).then(response => { if (!controller.signal.aborted) setBoundaryCheck(response.data); })
        .catch(checkError => { if (!controller.signal.aborted) setBoundaryCheck({ error: checkError.message }); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [form.boundary, property?.id]);

  function setField(name, value) { setForm((current) => ({ ...current, [name]: value })); }

  function chooseAttachment(kind, event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const isImage = kind === 'images';
    const allowed = isImage ? ['image/png', 'image/jpeg', 'image/webp'] : ['application/pdf'];
    const maxBytes = (isImage ? 10 : 20) * 1024 * 1024;
    if (files.some((file) => !allowed.includes(file.type))) {
      setError(isImage ? 'Ảnh cần ở định dạng PNG, JPG hoặc WebP.' : 'Tài liệu cần ở định dạng PDF.');
      return;
    }
    if (files.some((file) => file.size > maxBytes)) {
      setError(`Mỗi ${isImage ? 'ảnh' : 'tài liệu'} tối đa ${isImage ? 10 : 20} MB.`);
      return;
    }
    setError('');
    if (isImage) {
      if (existingImages.length + form.images.length + files.length > 10) {
        setError('Mỗi hồ sơ có thể có tối đa 10 ảnh. Hãy bỏ bớt ảnh rồi thử lại.');
        return;
      }
      setField('images', [...form.images, ...files]);
    } else setField('document', files[0]);
  }

  const selectedWard = wardOptions.find((ward) => ward.value === wardCode);

  function chooseWard(value) {
    const ward = wardOptions.find((option) => option.value === value);
    setWardCode(value);
    setLocationSearch('');
    setAddressResults([]);
    setError('');
    setSelectedRoad(null);
    setLocationMessage(ward ? `Đã đưa bản đồ đến ${ward.label}. Nhập tên đường để thu hẹp vị trí.` : '');
    setField('location', null);
    setFocusPoint(null);
    setFocusFeature(ward?.feature || null);
  }

  async function searchStreet(query) {
    if (!selectedWard) {
      setLocationMessage('Trước tiên hãy chọn xã/phường.');
      return [];
    }
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setLocationMessage('Nhập ít nhất 3 ký tự tên đường hoặc địa điểm trong xã/phường đã chọn.');
      return [];
    }
    setSearchingAddress(true);
    setSelectedRoad(null);
    setAddressResults([]);
    setLocationMessage('Đang tìm đường trong xã/phường đã chọn…');
    setError('');
    try {
      const bounds = L.geoJSON(selectedWard.feature).getBounds();
      const viewbox = [bounds.getWest(), bounds.getNorth(), bounds.getEast(), bounds.getSouth()].join(',');
      const searchQuery = `${trimmed}, ${selectedWard.label}, Hà Nội, Việt Nam`;
      const response = await apiRequest(`/api/geocode?q=${encodeURIComponent(searchQuery)}&viewbox=${encodeURIComponent(viewbox)}&bounded=1`);
      const results = Array.isArray(response.data) ? response.data : [];
      setAddressResults(results);
      if (!results.length) {
        setLocationMessage(`Chưa tìm thấy “${trimmed}” trong ${selectedWard.label}. Thử tên đường ngắn hơn hoặc kiểm tra xã/phường.`);
        return [];
      }
      setLocationMessage(`Tìm thấy ${results.length} kết quả. Chọn tên đường để đến khu vực cần vẽ.`);
      return results;
    } catch (lookupError) {
      setAddressResults([]);
      setLocationMessage(lookupError.message || 'Không tìm được địa chỉ lúc này. Bạn vẫn có thể chọn điểm trực tiếp trên bản đồ.');
      return [];
    } finally { setSearchingAddress(false); }
  }

  function chooseAddressResult(result) {
    setField('location', null);
    setFocusFeature(null);
    setFocusPoint({ type: 'Point', coordinates: [result.lon, result.lat] });
    setSelectedRoad(result);
    setLocationMessage(`Bản đồ đã đến: ${result.display_name}. Vẽ từng góc thửa trên bản đồ.`);
    setAddressResults([]);
  }

  async function removeExistingImage(image) {
    if (!property?.id) return;
    setError('');
    try {
      const path = image.legacy
        ? `/api/properties/${property.id}/attachments/image`
        : `/api/properties/${property.id}/attachments/images/${image.id}`;
      await apiRequest(path, { method: 'DELETE' });
      setExistingImages((current) => current.filter((item) => item.id !== image.id || item.legacy !== image.legacy));
    } catch (removeError) { setError(removeError.message || 'Không xóa được ảnh.'); }
  }

  async function downloadExistingDocument() {
    if (!property?.id) return;
    setDownloadingDocument(true);
    setError('');
    try {
      const response = await fetch(`/api/properties/${property.id}/attachments/document`, {
        headers: { Accept: 'application/pdf', Authorization: `Bearer ${getAuthToken()}` },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.error?.message || data?.message || `Không tải được tài liệu (HTTP ${response.status}).`);
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${property.code}-giay-to.pdf`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(downloadError.message || 'Không tải được tài liệu.');
    } finally { setDownloadingDocument(false); }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (step === 1) {
      if (!form.code.trim() || !form.address.trim()) {
        setError('Hãy nhập mã hồ sơ và địa chỉ.');
        return;
      }
      setAddressResults([]);
      setLocationMessage('Tìm khu vực hoặc di chuyển bản đồ đến thửa đất, sau đó vẽ các góc thửa.');
      setStep(2);
      return;
    }
    if (!form.boundary) { setError('Hãy vẽ và hoàn tất ranh giới thửa đất trước khi lưu.'); return; }
    if (boundaryCheck?.pending || boundaryCheck?.valid === false) { setError('Hãy chờ kiểm tra hoặc điều chỉnh ranh giới chưa hợp lệ.'); return; }
    setSaving(true);
    try {
      const body = {
        code: form.code.trim(), address: form.address.trim(), type: form.type,
        area: null, price: form.price === '' ? null : Number(form.price),
        owner_name: form.owner_name.trim() || null, document_status: form.document_status,
        listing_status: form.listing_status, description: form.description.trim() || null, boundary: form.boundary,
      };
      const response = property
        ? await apiRequest(`/api/properties/${property.id}`, { method: 'PUT', body })
        : await apiRequest('/api/properties', { method: 'POST', body });
      const savedProperty = response?.data?.data || response?.data || response?.property || {};
      const blockchain = savedProperty.blockchain;
      const chainNotice = blockchain?.status === 'failed'
        ? ' Hồ sơ đã lưu, nhưng chưa ghi được lên Blockchain; có thể thử lại từ Xác minh.'
        : blockchain?.status === 'sync_required'
          ? ' Giao dịch đã lên chain, metadata cần được đồng bộ trong mục Xác minh.' : '';
      const propertyId = savedProperty.id || property?.id;
      const uploadErrors = [];
      for (const file of form.images) {
        if (!propertyId) { uploadErrors.push('không xác định được mã hồ sơ để gắn tệp'); break; }
        try {
          await apiRequest(`/api/properties/${propertyId}/attachments/images`, { method: 'POST', rawFile: file });
        } catch (uploadError) { uploadErrors.push(`ảnh ${file.name}: ${uploadError.message}`); }
      }
      if (form.document) {
        if (!propertyId) uploadErrors.push('không xác định được mã hồ sơ để gắn tài liệu');
        else try {
          await apiRequest(`/api/properties/${propertyId}/attachments/document`, { method: 'PUT', rawFile: form.document });
        } catch (uploadError) { uploadErrors.push(`tài liệu: ${uploadError.message}`); }
      }
      onSaved((uploadErrors.length ? `Đã lưu hồ sơ. Tệp đính kèm chưa tải lên được (${uploadErrors.join('; ')}). Bạn có thể chỉnh sửa và thử lại.` : property ? 'Đã cập nhật hồ sơ bất động sản.' : 'Đã đăng hồ sơ bất động sản.') + chainNotice);
    } catch (saveError) {
      setError(saveError.message || 'Chưa lưu được hồ sơ. Hãy kiểm tra thông tin và thử lại.');
      setSaving(false);
    }
  }

  return <div className="listing-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="listing-editor" role="dialog" aria-modal="true" aria-labelledby="listing-editor-title">
      <header className="listing-editor-head">
        <div><span className="listing-kicker">{property ? 'CHỈNH SỬA HỒ SƠ' : 'ĐĂNG BẤT ĐỘNG SẢN'}</span><h2 id="listing-editor-title">{property ? 'Cập nhật thông tin' : 'Tạo hồ sơ mới'}</h2><p>Thông tin rõ ràng giúp hồ sơ dễ tìm và dễ quản lý hơn.</p></div>
        <button type="button" className="listing-close" onClick={onClose} aria-label="Đóng">×</button>
      </header>
      <div className="listing-steps" aria-label={`Bước ${step} trên 2`}><span className={step === 1 ? 'active' : 'complete'}><b>1</b> Thông tin bất động sản</span><i /><span className={step === 2 ? 'active' : ''}><b>2</b> Ranh giới & tài liệu</span></div>
      <form onSubmit={submit}>
        {step === 1 ? <div className="listing-form-grid listing-form-clean">
          <div className="listing-form-section wide"><strong>Thông tin đăng bán</strong><small>Nhập thông tin cơ bản. Diện tích sẽ được tính từ ranh giới ở bước tiếp theo.</small></div>
          <label>Loại bất động sản<select value={form.type} onChange={event => setField('type', event.target.value)}>{Object.entries(typeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label>Giá bán <span>Không bắt buộc</span><div className="listing-input-suffix"><input type="number" min="0" step="1" value={form.price} onChange={event => setField('price', event.target.value)} placeholder="Nhập giá bằng đồng" /><b>₫</b></div></label>
          <label className="wide">Địa chỉ<input required maxLength={255} value={form.address} onChange={event => setField('address', event.target.value)} placeholder="Số nhà, đường, phường/xã, tỉnh/thành" /></label>
          <label className="wide">Mô tả <span>Không bắt buộc</span><textarea maxLength={1000} rows={3} value={form.description} onChange={event => setField('description', event.target.value)} placeholder="Đặc điểm thửa đất, tiện ích, thông tin cần lưu ý…" /></label>
          <details className="wide listing-extra-fields"><summary>Thông tin bổ sung</summary><div className="listing-form-grid">
            <label>Mã hồ sơ<input required maxLength={20} value={form.code} onChange={event => setField('code', event.target.value)} /></label>
            <label>Trạng thái đăng<select value={form.listing_status} onChange={event => setField('listing_status', event.target.value)}><option value="open">Mở bán</option><option value="closed">Không bán</option>{property?.listing_status === 'sold' && <option value="sold">Đã bán</option>}</select></label>
            <label>Tình trạng giấy tờ<select value={form.document_status} onChange={event => setField('document_status', event.target.value)}>{documentStatuses.map(status => <option key={status}>{status}</option>)}</select></label>
            <label>Tên chủ sở hữu <span>Không bắt buộc</span><input maxLength={100} value={form.owner_name} onChange={event => setField('owner_name', event.target.value)} placeholder="Cá nhân hoặc tổ chức" /></label>
          </div></details>
        </div> : <div className="listing-location-step">
          <div className="listing-address-search"><label htmlFor="listing-ward-select">Xã/phường</label><select id="listing-ward-select" value={wardCode} disabled={wardLoading || !wardOptions.length} onChange={(event) => chooseWard(event.target.value)}><option value="">{wardLoading ? 'Đang tải xã/phường…' : 'Chọn xã/phường'}</option>{wardOptions.map((ward) => <option key={ward.value} value={ward.value}>{ward.label}</option>)}</select><label htmlFor="listing-location-search">Tên đường trong xã/phường</label><div><span>⌕</span><input id="listing-location-search" value={locationSearch} disabled={!selectedWard} onChange={(event) => setLocationSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); searchStreet(locationSearch); } }} placeholder={selectedWard ? 'Nhập tên đường, phố, ngõ…' : 'Chọn xã/phường trước'} /><button type="button" disabled={!selectedWard || searchingAddress} onClick={() => searchStreet(locationSearch)}>{searchingAddress ? 'Đang tìm…' : 'Tìm đường'}</button></div><small>{locationMessage || (selectedWard ? `Nhập tên đường để tìm trong ${selectedWard.label}. Chọn kết quả để đưa bản đồ đến gần thửa đất.` : 'Chọn xã/phường để giới hạn việc tìm đường.')}</small>{addressResults.length > 0 && <div className="listing-address-results" role="listbox" aria-label="Các kết quả đường phố">{addressResults.map((result, index) => <button type="button" role="option" aria-selected={false} key={`${result.lat}-${result.lon}-${index}`} onClick={() => chooseAddressResult(result)}><span>{index + 1}</span><strong>{result.display_name}</strong><i>Đến đường</i></button>)}</div>}</div>
          <BoundaryMap boundary={form.boundary} initialPoint={form.location} focusPoint={focusPoint} focusFeature={focusFeature} highlightRoad={selectedRoad}
            onChange={boundary => { setField('boundary', boundary); setLocationMessage(boundary ? 'Đã khép kín ranh giới.' : 'Vẽ lại ranh giới trên bản đồ.'); }} />
          {form.boundary && <div className="listing-boundary-check" role="status">
            {boundaryCheck?.pending ? 'Đang kiểm tra ranh giới…' : boundaryCheck?.error ? 'Chưa kiểm tra được ranh giới. Máy chủ sẽ kiểm tra khi lưu.' : boundaryCheck && <>
              <strong>Diện tích tính từ ranh giới · {areaFormat.format(boundaryCheck.calculated_area_m2)} m²</strong>
              {(boundaryCheck.checks || []).filter(check => check.status === 'fail' || check.status === 'warning').map(check => <small key={check.id}>{check.message}</small>)}
            </>}
          </div>}
          <div className="listing-attachments">
            <section className="listing-photo-section"><div className="listing-photo-heading"><div><strong>Ảnh bất động sản <span>{galleryLoading ? '…' : `${existingImages.length + form.images.length}/10`}</span></strong><small>Chọn nhiều ảnh cùng lúc · tối đa 10 ảnh · PNG, JPG hoặc WebP (10 MB/ảnh)</small></div><button type="button" disabled={galleryLoading || existingImages.length + form.images.length >= 10} onClick={() => imageInput.current?.click()}>＋ Thêm ảnh</button><input ref={imageInput} hidden type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseAttachment('images', event)} /></div>
            {(existingImages.length || form.images.length) ? <div className="listing-photo-grid">{existingImages.map((image) => <figure key={image.legacy ? 'legacy' : `existing-${image.id}`}><img src={image.url} alt="Ảnh bất động sản đã tải lên" /><button type="button" onClick={() => removeExistingImage(image)} aria-label="Xóa ảnh" title="Xóa ảnh">×</button><figcaption>Đã tải lên</figcaption></figure>)}{form.images.map((file, index) => <figure key={`new-${file.name}-${file.lastModified}-${index}`}><img src={imagePreviews[index]} alt={`Ảnh được chọn: ${file.name}`} /><button type="button" onClick={() => setField('images', form.images.filter((_, fileIndex) => fileIndex !== index))} aria-label={`Bỏ ảnh ${file.name}`} title="Bỏ ảnh">×</button><figcaption>{file.name}</figcaption></figure>)}</div> : <p className="listing-photo-empty">Chưa có ảnh nào. Thêm ảnh để người xem hình dung bất động sản rõ hơn.</p>}
            </section>
            <div className="listing-attachment-card"><span className="listing-attachment-icon pdf">PDF</span><div><strong>Giấy tờ liên quan</strong><small>PDF · tối đa 20 MB · chỉ người có quyền mới xem</small>{property?.doc_path && <button type="button" className="listing-inline-link" onClick={downloadExistingDocument} disabled={downloadingDocument}>{downloadingDocument ? 'Đang tải…' : 'Tải tài liệu hiện tại'}</button>}</div><button type="button" onClick={() => documentInput.current?.click()}>{form.document ? 'Đổi tệp' : property?.doc_path ? 'Thay tệp' : 'Chọn PDF'}</button><input ref={documentInput} hidden type="file" accept="application/pdf" onChange={(event) => chooseAttachment('document', event)} /></div>
            {form.document && <p className="listing-file-selected">Đã chọn: {form.document.name}</p>}
          </div>
        </div>}
        {error && <p className="listing-form-error" role="alert">{error}</p>}
        <footer className="listing-editor-footer"><span>{step === 1 ? 'Thông tin cá nhân của chủ đăng được lấy từ tài khoản hiện tại.' : 'Ranh giới được hiển thị trên bản đồ sau khi lưu.'}</span><div>{step === 2 && <button type="button" className="listing-secondary-button" disabled={saving} onClick={() => { setError(''); setStep(1); }}>Quay lại</button>}<button type="submit" className="listing-primary-button" disabled={saving || searchingAddress || (step === 2 && Boolean(boundaryCheck?.pending || boundaryCheck?.valid === false))}>{saving ? 'Đang lưu hồ sơ…' : searchingAddress ? 'Đang tìm vị trí…' : step === 1 ? 'Tiếp tục' : property ? 'Lưu cập nhật' : 'Đăng hồ sơ'}</button></div></footer>
      </form>
    </section>
  </div>;
}

export default function MyPropertiesPage() {
  const token = getAuthToken();
  const currentUser = getCachedUser();
  const [ownershipScope, setOwnershipScope] = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'purchased' ? 'purchased' : 'posted'));
  const [properties, setProperties] = useState([]);
  const [tabCounts, setTabCounts] = useState({ posted: null, purchased: null });
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 });
  const [editor, setEditor] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => { setPage(1); }, [debouncedQuery, typeFilter, statusFilter, ownershipScope]);

  useEffect(() => {
    if (!token) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    (async () => {
      const params = new URLSearchParams({ ownership: ownershipScope, page: String(page), limit: '20' });
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      if (ownershipScope === 'posted' && statusFilter !== 'all') params.set('listing_status', statusFilter);
      const otherScope = ownershipScope === 'posted' ? 'purchased' : 'posted';
      const [response, otherResponse] = await Promise.all([
        apiRequest(`/api/properties?${params.toString()}`, { signal: controller.signal }),
        apiRequest(`/api/properties?ownership=${otherScope}&limit=1`, { signal: controller.signal }).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      const result = response.pagination || { page, limit: 20, total: 0, pages: 0 };
      const lastPage = Math.max(1, Number(result.pages) || 0);
      if (page > lastPage) { setPage(lastPage); return; }
      setProperties(Array.isArray(response.data) ? response.data : []);
      setPagination(result);
      if (!debouncedQuery && typeFilter === 'all' && (ownershipScope !== 'posted' || statusFilter === 'all')) {
        setTabCounts((prev) => ({
          ...prev,
          [ownershipScope]: Number(result.total) || 0,
          ...(otherResponse?.pagination ? { [otherScope]: Number(otherResponse.pagination.total) || 0 } : {}),
        }));
      } else if (otherResponse?.pagination) {
        setTabCounts((prev) => ({ ...prev, [otherScope]: Number(otherResponse.pagination.total) || 0 }));
      }
    })()
      .catch((loadError) => { if (!controller.signal.aborted) setError(loadError.message || 'Không tải được danh sách hồ sơ.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, reloadKey, page, debouncedQuery, typeFilter, statusFilter, ownershipScope]);

  async function archive(property) {
    if (!window.confirm(`Lưu trữ hồ sơ ${property.code}? Hồ sơ sẽ được ẩn khỏi bản đồ công khai.`)) return;
    setError('');
    try {
      await apiRequest(`/api/properties/${property.id}`, { method: 'DELETE' });
      setProperties((current) => current.filter((item) => item.id !== property.id));
      setPagination((current) => ({ ...current, total: Math.max(0, current.total - 1) }));
      if (properties.length === 1 && page > 1) setPage((current) => current - 1);
      setNotice(`Đã lưu trữ hồ sơ ${property.code}.`);
    } catch (archiveError) { setError(archiveError.message || 'Chưa lưu trữ được hồ sơ.'); }
  }

  function switchScope(nextScope) {
    setOwnershipScope(nextScope);
    setStatusFilter('all');
    const url = new URL(window.location.href);
    if (nextScope === 'purchased') url.searchParams.set('tab', 'purchased');
    else url.searchParams.delete('tab');
    window.history.replaceState(null, '', url.toString());
  }

  if (!token) return <main className="my-properties-page"><section className="listing-access-card"><span>⌂</span><h1>Hồ sơ của tôi</h1><p>Đăng nhập để xem, đăng mới và quản lý các bất động sản của bạn.</p><a href="/login">Đăng nhập</a><a href="/" className="listing-access-back">Quay lại bản đồ</a></section></main>;

  const hasActiveFilters = Boolean(debouncedQuery || typeFilter !== 'all' || (ownershipScope === 'posted' && statusFilter !== 'all'));

  return <main className="my-properties-page"><div className="my-properties-shell">
    <a className="my-properties-back" href="/">← <span>Quay lại bản đồ</span></a>
    <header className="my-properties-heading"><div><span className="listing-kicker">KHÔNG GIAN CỦA BẠN</span><h1>Hồ sơ của tôi</h1><p>Phân tách rõ bất động sản bạn đăng lên để bán và bất động sản bạn đã nhận chuyển nhượng (đã mua).</p></div><button type="button" className="listing-primary-button listing-create-button" onClick={() => { setNotice(''); setEditor({ key: Date.now(), property: null }); }}><span>＋</span> Đăng bất động sản</button></header>

    <nav className="listing-scope-tabs" role="tablist" aria-label="Phân loại hồ sơ bất động sản">
      <button type="button" role="tab" aria-selected={ownershipScope === 'posted'} className={ownershipScope === 'posted' ? 'is-active' : ''} onClick={() => switchScope('posted')}>
        <span>Bất động sản đăng bán</span>
        {tabCounts.posted !== null && <b>{tabCounts.posted}</b>}
      </button>
      <button type="button" role="tab" aria-selected={ownershipScope === 'purchased'} className={ownershipScope === 'purchased' ? 'is-active' : ''} onClick={() => switchScope('purchased')}>
        <span>Bất động sản đã mua</span>
        {tabCounts.purchased !== null && <b>{tabCounts.purchased}</b>}
      </button>
    </nav>

    {notice && <div className="listing-notice" role="status"><span>✓</span>{notice}<button type="button" onClick={() => setNotice('')} aria-label="Đóng thông báo">×</button></div>}
    {error && <div className="listing-error" role="alert"><span>{error}</span><div><button type="button" onClick={() => { setError(''); setReloadKey((key) => key + 1); }}>Thử tải lại</button><button type="button" onClick={() => setError('')}>Đóng</button></div></div>}
    <section className="listing-library">
      <div className="listing-library-heading"><div><span className="listing-kicker">{ownershipScope === 'purchased' ? 'ĐÃ NHẬN CHUYỂN NHƯỢNG' : 'HỒ SƠ BẠN ĐĂNG'}</span><h2>{ownershipScope === 'purchased' ? 'Hồ sơ BĐS đã mua' : 'Hồ sơ đăng lên để bán'} <span>{pagination.total}</span></h2><p>{ownershipScope === 'purchased' ? 'Các bất động sản bạn đã hoàn tất nhận chuyển nhượng qua Blockchain.' : 'Quản lý trạng thái mở bán, không bán và theo dõi các hồ sơ bạn đã bán.'}</p></div><div className="listing-list-controls"><label className="listing-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm theo mã, địa chỉ, chủ hồ sơ" aria-label="Tìm hồ sơ" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Xóa tìm kiếm">×</button>}</label><select aria-label="Lọc theo loại bất động sản" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">Tất cả loại hình</option>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>{ownershipScope === 'posted' && <select aria-label="Lọc theo trạng thái rao bán" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">Tất cả trạng thái</option><option value="open">Mở bán</option><option value="closed">Không bán</option><option value="sold">Đã bán</option></select>}</div></div>
      {loading ? <div className="listing-loading"><span className="listing-spinner" />Đang tải hồ sơ của bạn…</div> : properties.length ? <div className="listing-cards">{properties.map((property) => {
        const isPurchasedView = ownershipScope === 'purchased';
        const isSoldByMe = !isPurchasedView && property.listing_status === 'sold' && currentUser && property.current_owner_id !== currentUser.id;
        const mapHref = isPurchasedView
          ? `/?property=${encodeURIComponent(property.code)}&ownership=purchased`
          : isSoldByMe
            ? `/?property=${encodeURIComponent(property.code)}&listing_status=sold`
            : `/?property=${encodeURIComponent(property.code)}`;
        return <article className="listing-property-card" key={property.id}>
          <div className={`listing-property-symbol ${property.type || 'house'}`}>{typeIcons[property.type] || '⌂'}</div>
          <div className="listing-property-main"><div className="listing-property-title"><div><span className="listing-property-code">{property.code}</span>{isPurchasedView ? <><span className="listing-document-badge purchased">Đã mua</span>{property.listing_status === 'open' && <span className="listing-document-badge received">Đang mở bán lại</span>}{property.listing_status === 'closed' && <span className="listing-document-badge">Không bán</span>}</> : <span className={`listing-document-badge ${property.listing_status === 'open' ? 'received' : property.listing_status === 'sold' ? 'sold' : ''}`}>{property.listing_status === 'open' ? 'Mở bán' : property.listing_status === 'sold' ? 'Đã bán' : 'Không bán'}</span>}<span className={`listing-document-badge ${property.document_status === 'Đã tiếp nhận' ? 'received' : property.document_status === 'Cần bổ sung' ? 'needed' : ''}`}>{property.document_status || 'Chưa cung cấp'}</span></div><span className="listing-property-type">{typeLabels[property.type] || property.type}</span></div><h3>{property.address}</h3><div className="listing-property-meta"><span>{Number(property.area) ? `${areaFormat.format(property.area)} m²` : 'Chưa rõ diện tích'}</span><i /> <span>{displayPrice(property.price)}</span><i /> <span>{property.location ? 'Có ghim bản đồ' : property.boundary ? 'Có ranh giới' : 'Chưa đặt vị trí'}</span>{isPurchasedView && property.transfer_summary?.seller_username && <><i /><span>Mua từ: <strong>{property.transfer_summary.seller_username}</strong></span></>}{isSoldByMe && property.transfer_summary?.buyer_username && <><i /><span>Đã bán cho: <strong>{property.transfer_summary.buyer_username}</strong></span></>}</div>{property.description && <p className="listing-property-description">{property.description}</p>}</div>
          <div className="listing-property-actions"><a href={mapHref} className="listing-map-link">⌖ <span>Xem trên bản đồ</span></a>{isSoldByMe ? <a href={`/properties/${encodeURIComponent(property.code)}`} className="listing-map-link">Chi tiết →</a> : <><button type="button" onClick={() => { setNotice(''); setEditor({ key: Date.now(), property }); }}>Chỉnh sửa</button><button type="button" className="listing-archive-button" onClick={() => archive(property)} aria-label={`Lưu trữ hồ sơ ${property.code}`} title="Lưu trữ hồ sơ">⋯</button></>}</div>
        </article>;
      })}</div> : <div className="listing-empty"><div className="listing-empty-art"><span>⌂</span><i /><i /><i /></div><h3>{hasActiveFilters ? 'Không tìm thấy hồ sơ phù hợp' : ownershipScope === 'purchased' ? 'Chưa có bất động sản đã mua' : 'Bắt đầu với bất động sản đầu tiên'}</h3><p>{hasActiveFilters ? 'Thử đổi từ khóa, loại hình hoặc trạng thái đang lọc.' : ownershipScope === 'purchased' ? 'Các bất động sản bạn xác nhận mua và nhận chuyển giao qua MetaMask sẽ hiển thị tại đây.' : 'Thêm thông tin và ghim vị trí trên bản đồ để hồ sơ xuất hiện trong không gian GIS.'}</p>{hasActiveFilters ? <button type="button" onClick={() => { setQuery(''); setTypeFilter('all'); setStatusFilter('all'); }}>Xóa bộ lọc</button> : ownershipScope === 'purchased' ? <a href="/" className="listing-primary-button">Khám phá bản đồ</a> : <button type="button" className="listing-primary-button" onClick={() => { setEditor({ key: Date.now(), property: null }); }}>＋ Đăng bất động sản đầu tiên</button>}</div>}
      {!loading && pagination.pages > 1 && <nav className="listing-pagination" aria-label="Phân trang hồ sơ"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>← Trước</button><span>Trang <strong>{page}</strong> / {pagination.pages}</span><button type="button" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Tiếp →</button></nav>}
    </section>
    <footer className="my-properties-footer"><span>GIS·CHAIN</span><p>Hồ sơ của bạn được lưu cùng vị trí để dễ dàng tìm lại trên bản đồ.</p><a href="/">Mở bản đồ <b>→</b></a></footer>
  </div>{editor && <PropertyEditor key={editor.key} property={editor.property} onClose={() => setEditor(null)} onSaved={(message) => { setEditor(null); setNotice(message); setReloadKey((key) => key + 1); }} />}</main>;
}
