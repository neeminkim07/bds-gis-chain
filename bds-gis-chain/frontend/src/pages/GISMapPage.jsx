import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import MapExplorerHeader from '../components/MapExplorerHeader.jsx';
import AuthPage from './AuthPage.jsx';
import { AUTH_CHANGED_EVENT, getAuthToken, getCachedUser } from '../lib/authSession.js';

const typeLabels = { house: 'Nhà ở', apartment: 'Căn hộ', land: 'Đất nền', commercial: 'Thương mại' };
const typeColors = { house: '#f43f5e', apartment: '#0ea5e9', land: '#22c55e', commercial: '#f59e0b' };
const referenceStyle = { water: { color: '#1877bf', fillColor: '#42a5df' }, restricted: { color: '#a13737', fillColor: '#e96969' }, study_area: { color: '#687c27', fillColor: '#a6c74a' }, road: { color: '#d57a21', fillColor: '#d57a21' } };
const referenceLabels = { water: 'Sông, hồ', restricted: 'Khu vực hạn chế', study_area: 'Khu nghiên cứu', road: 'Đường' };
const areaFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const distanceFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const spatialSqlGuide = [
  { title: 'Bán kính', sql: 'ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, $3)', explanation: 'Đo khoảng cách trên bề mặt Trái Đất theo mét; chỉ trả về điểm nằm trong bán kính.' },
  { title: 'Giao polygon', sql: 'ST_Intersects(property.boundary, query.geom)', explanation: 'Kiểm tra hai hình học có giao nhau, kể cả chạm biên hay nằm chồng lên nhau.' },
  { title: 'Diện tích', sql: 'ST_Area(polygon::geography)', explanation: 'Tính diện tích theo mét vuông trên ellipsoid; phù hợp dữ liệu kinh độ/vĩ độ EPSG:4326.' },
  { title: 'Thống kê vùng', sql: 'ST_Covers(region.geom, property.location)', explanation: 'Gán điểm tâm hồ sơ vào polygon khu vực; Covers tính cả điểm nằm trên đường biên.' },
];
const vietnameseIslandLabels = [
  { name: 'Quần đảo Hoàng Sa', position: [16.5, 112.0] },
  { name: 'Quần đảo Trường Sa', position: [9.5, 114.0] },
];
const mapInfoTopics = {
  terms: { icon: '§', title: 'Điều khoản & dịch vụ', eyebrow: 'SỬ DỤNG GIS·CHAIN', intro: 'GIS·CHAIN cung cấp công cụ tra cứu và quản lý thông tin bất động sản trên bản đồ.', points: ['Thông tin và vị trí do người dùng đăng cần được cung cấp trung thực, chính xác.', 'Dữ liệu trên hệ thống có tính chất tham khảo, không thay thế hồ sơ pháp lý hoặc xác minh quyền sở hữu.', 'Hash Blockchain hỗ trợ đối chiếu thay đổi dữ liệu; không phải chứng nhận pháp lý.'] },
  privacy: { icon: '◈', title: 'Chính sách & bảo mật', eyebrow: 'THÔNG TIN TÀI KHOẢN', intro: 'Hệ thống dùng thông tin tài khoản để đăng nhập, phân quyền và cung cấp các chức năng cá nhân hóa.', points: ['Hồ sơ đã đăng, lịch sử xem và danh sách đã lưu gắn với tài khoản của bạn.', 'Thông tin bất động sản có thể hiển thị trên bản đồ; tài liệu PDF giới hạn cho người có quyền truy cập.', 'Bạn có thể cập nhật thông tin tài khoản trong mục Trang cá nhân.'] },
  guide: { icon: '?', title: 'Hướng dẫn sử dụng', eyebrow: 'BẮT ĐẦU NHANH', intro: 'Các thao tác chính có thể thực hiện ngay trên bản đồ.', points: ['Tìm theo địa chỉ hoặc mã hồ sơ ở thanh tìm kiếm phía trên.', 'Lọc loại hình, xã/phường hoặc chọn tâm và bán kính để thu hẹp kết quả.', 'Bấm một hồ sơ trên bản đồ để xem chi tiết; đăng nhập để lưu hồ sơ.', 'Mở menu tài khoản → Hồ sơ của tôi để đăng bất động sản và tự ghim vị trí.'] },
  contact: { icon: '✉', title: 'Liên hệ', eyebrow: 'HỖ TRỢ NGƯỜI DÙNG', intro: 'Nếu cần hỗ trợ về tài khoản hoặc dữ liệu trên bản đồ, vui lòng liên hệ quản trị viên hệ thống.', points: ['Khi gửi yêu cầu, hãy nêu mã hồ sơ hoặc tên tài khoản liên quan để quản trị viên tra cứu nhanh.', 'Không gửi mật khẩu hoặc thông tin đăng nhập trong nội dung hỗ trợ.', 'Thông tin email hoặc số điện thoại hỗ trợ công khai chưa được cấu hình trên hệ thống này.'] },
};

function listingStatusLabel(properties) {
  if (properties.is_purchased && properties.listing_status === 'sold') return 'Đã mua';
  if (properties.listing_status === 'open') return 'Mở bán';
  if (properties.listing_status === 'sold') return 'Đã bán';
  return 'Không bán';
}

function makePopup(properties) {
  const root = document.createElement('div');
  root.className = 'gis-popup';
  const title = document.createElement('strong');
  title.textContent = properties.code || 'Hồ sơ bất động sản';
  root.append(title);
  const fields = [
    ['Trạng thái', listingStatusLabel(properties)],
    ['Giấy tờ', properties.document_status || 'Chưa cung cấp'],
    ['Địa chỉ', properties.address || 'Chưa cập nhật'],
    ['Chủ hồ sơ', properties.owner_name || 'Chưa cập nhật'],
    ['Loại hình', typeLabels[properties.type] || properties.type || 'Chưa cập nhật'],
    ['Diện tích', properties.area ? `${areaFormat.format(properties.area)} m²` : 'Chưa cập nhật'],
  ];
  fields.forEach(([label, value]) => {
    const row = document.createElement('div');
    const caption = document.createElement('span');
    const text = document.createElement('span');
    caption.textContent = `${label}: `;
    text.textContent = value;
    row.append(caption, text);
    root.append(row);
  });
  const details = document.createElement('a');
  details.href = `/properties/${encodeURIComponent(properties.code || '')}`;
  details.textContent = 'Mở chi tiết hồ sơ';
  details.className = 'gis-popup-link';
  root.append(details);
  return root;
}

function featureCenter(feature) {
  const layer = L.geoJSON(feature);
  return layer.getBounds().getCenter();
}

function normalizeSearchText(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi').trim();
}

async function gisApi(path, signal, options = {}) {
  const token = getAuthToken();
  const response = await fetch(path, {
    ...options,
    signal,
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

function FeatureBadge({ type }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] px-2 py-1 text-[11px] text-slate-400"><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: typeColors[type] || '#94a3b8' }} />{typeLabels[type] || type}</span>;
}

export default function GISMapPage({ initialAuthMode = null, initialProperty = null }) {
  return <ArcGISMapPage initialAuthMode={initialAuthMode} initialProperty={initialProperty} />;
}

function ArcGISMapPage({ initialAuthMode, initialProperty }) {
  const mapNode = useRef(null);
  const mapRef = useRef(null);
  const searchMarker = useRef(null);
  const layerGroup = useRef(null);
  const analysisGroup = useRef(null);
  const referenceGroup = useRef(null);
  const administrativeOutlineGroup = useRef(null);
  const basemapLayer = useRef(null);
  const [basemapMode, setBasemapMode] = useState('default');
  const [authMode, setAuthMode] = useState(initialAuthMode);
  const [infoTopic, setInfoTopic] = useState('');
  const [type, setType] = useState('all');
  const [listingFilter, setListingFilter] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('ownership') === 'purchased') return 'purchased';
    if (params.get('ownership') === 'posted') return 'posted';
    if (params.get('listing_status') === 'sold') return 'sold';
    return 'default';
  });
  const [documentFilter, setDocumentFilter] = useState('');
  const [areaMin, setAreaMin] = useState('');
  const [areaMax, setAreaMax] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(getAuthToken()));
  const [query, setQuery] = useState('');
  const [addressSearch, setAddressSearch] = useState('');
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [addressError, setAddressError] = useState('');
  const [addressSearchOpen, setAddressSearchOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState([]);
  const [region, setRegion] = useState('');
  const [selectedAdministrativeArea, setSelectedAdministrativeArea] = useState(null);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [inquirySending, setInquirySending] = useState(false);
  const [inquiryError, setInquiryError] = useState('');
  const [inquiryNotice, setInquiryNotice] = useState('');
  const [selectedCode, setSelectedCode] = useState(() => initialProperty || new URLSearchParams(window.location.search).get('property') || '');
  const [selectedImages, setSelectedImages] = useState([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [radiusKm, setRadiusKm] = useState(null);
  const [analysisMode, setAnalysisMode] = useState(false);
  const [intersectsMode, setIntersectsMode] = useState(false);
  const [analysisCenter, setAnalysisCenter] = useState(null);
  const analysisModeRef = useRef(analysisMode);
  const analysisCenterRef = useRef(analysisCenter);
  const intersectsModeRef = useRef(intersectsMode);
  const [intersectsPoints, setIntersectsPoints] = useState([]);
  const [intersectsPolygon, setIntersectsPolygon] = useState(null);
  const [intersectsMatches, setIntersectsMatches] = useState(null);
  const [intersectsLoading, setIntersectsLoading] = useState(false);
  const [intersectsError, setIntersectsError] = useState('');
  const [properties, setProperties] = useState([]);
  const [referenceLayers, setReferenceLayers] = useState([]);
  const [statistics, setStatistics] = useState(null);
  const [hiddenReferenceLayers, setHiddenReferenceLayers] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [radiusMatches, setRadiusMatches] = useState(null);
  const [radiusDistances, setRadiusDistances] = useState(new Map());
  const [radiusLoading, setRadiusLoading] = useState(false);
  const [radiusError, setRadiusError] = useState('');

  function closeAuthModal() {
    setAuthMode(null);
    if (['/login', '/register'].includes(window.location.pathname)) window.history.replaceState(null, '', '/');
  }

  useEffect(() => {
    const refreshForAccount = () => {
      const signedIn = Boolean(getAuthToken());
      setIsAuthenticated(signedIn);
      if (!signedIn) setListingFilter((current) => (current === 'purchased' || current === 'posted' ? 'default' : current));
      setReloadKey((key) => key + 1);
    };
    window.addEventListener(AUTH_CHANGED_EVENT, refreshForAccount);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, refreshForAccount);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setApiError('');
    (async () => {
      try {
        const all = [];
        let page = 1;
        let pages = 1;
        do {
          const params = new URLSearchParams({ page: String(page), limit: '100' });
          if (region) params.set('region', region);
          if (listingFilter === 'purchased' || listingFilter === 'posted') params.set('ownership', listingFilter);
          else if (listingFilter !== 'default') params.set('listing_status', listingFilter);
          const body = await gisApi(`/api/properties?${params}`, controller.signal);
          all.push(...(Array.isArray(body.data) ? body.data : []));
          pages = Number(body.pagination?.pages) || 1;
          page += 1;
        } while (page <= pages && !controller.signal.aborted);
        if (!controller.signal.aborted) setProperties(all.map((property) => ({
          ...property,
          area: Number(property.area) || 0,
          price: Number(property.price) || 0,
          geometry: property.boundary || property.location || null,
        })));
      } catch (error) {
        if (!controller.signal.aborted) setApiError(error.message || 'Không tải được hồ sơ GIS.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [reloadKey, region, listingFilter]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const body = await gisApi('/api/gis/layers', controller.signal);
        const layers = await Promise.all((body.data || []).map(async (layer) => {
          const detail = await gisApi(`/api/gis/layers/${layer.id}/features`, controller.signal);
          return { ...layer, collection: detail.data };
        }));
        if (!controller.signal.aborted) setReferenceLayers(layers);
      } catch {
        if (!controller.signal.aborted) setReferenceLayers([]);
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    gisApi('/api/gis/statistics', controller.signal)
      .then((body) => { if (!controller.signal.aborted) setStatistics(body.data); })
      .catch(() => { if (!controller.signal.aborted) setStatistics(null); });
    return () => controller.abort();
  }, [reloadKey]);

  const features = useMemo(() => properties
    .filter((property) => property.geometry)
    .map(({ geometry, ...property }) => ({ type: 'Feature', geometry, properties: property })), [properties]);

  const filtered = useMemo(() => {
    const minAreaVal = areaMin !== '' && Number.isFinite(Number(areaMin)) ? Number(areaMin) : null;
    const maxAreaVal = areaMax !== '' && Number.isFinite(Number(areaMax)) ? Number(areaMax) : null;
    const minPriceVal = priceMin !== '' && Number.isFinite(Number(priceMin)) ? Number(priceMin) * 1_000_000_000 : null;
    const maxPriceVal = priceMax !== '' && Number.isFinite(Number(priceMax)) ? Number(priceMax) * 1_000_000_000 : null;
    const ownerTerm = normalizeSearchText(ownerFilter);
    return features.filter((feature) => {
      const p = feature.properties;
      const matchesType = type === 'all' || p.type === type;
      const matchesDocument = !documentFilter || (p.document_status || 'Chưa cung cấp') === documentFilter;
      const matchesArea = (minAreaVal === null || p.area >= minAreaVal) && (maxAreaVal === null || p.area <= maxAreaVal);
      const matchesPrice = (minPriceVal === null || p.price >= minPriceVal) && (maxPriceVal === null || p.price <= maxPriceVal);
      const matchesOwner = !ownerTerm || normalizeSearchText(p.owner_name).includes(ownerTerm);
      const searchable = `${p.code} ${p.address} ${p.owner_name}`.toLocaleLowerCase('vi');
      const matchesSpatial = analysisCenter && radiusKm
        ? radiusMatches === null || radiusMatches.has(p.code)
        : intersectsPolygon ? intersectsMatches === null || intersectsMatches.has(p.code) : true;
      return matchesType && matchesDocument && matchesArea && matchesPrice && matchesOwner && matchesSpatial && searchable.includes(query.trim().toLocaleLowerCase('vi'));
    });
  }, [features, type, documentFilter, areaMin, areaMax, priceMin, priceMax, ownerFilter, query, analysisCenter, radiusKm, radiusMatches, intersectsPolygon, intersectsMatches]);

  const activeFilterCount = [
    type !== 'all',
    listingFilter !== 'default',
    documentFilter !== '',
    areaMin !== '',
    areaMax !== '',
    priceMin !== '',
    priceMax !== '',
    ownerFilter.trim() !== '',
  ].filter(Boolean).length;

  function resetMapFilters() {
    setType('all');
    setListingFilter('default');
    setDocumentFilter('');
    setAreaMin('');
    setAreaMax('');
    setPriceMin('');
    setPriceMax('');
    setOwnerFilter('');
    setSelectedCode('');
  }
  const selectedFeature = features.find((feature) => feature.properties.code === selectedCode);

  useEffect(() => {
    if (!selectedFeature) { setSelectedImages([]); setActiveImageIndex(0); return undefined; }
    const controller = new AbortController();
    setSelectedImages([]);
    setActiveImageIndex(0);
    gisApi(`/api/properties/${selectedFeature.properties.id}/attachments/images`, controller.signal)
      .then((response) => {
        const images = Array.isArray(response.data) ? response.data : [];
        if (!controller.signal.aborted) setSelectedImages(images.length ? images : selectedFeature.properties.image_path ? [{ url: `/api/properties/${selectedFeature.properties.id}/attachments/image` }] : []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSelectedImages(selectedFeature.properties.image_path ? [{ url: `/api/properties/${selectedFeature.properties.id}/attachments/image` }] : []);
      });
    return () => controller.abort();
  }, [selectedFeature?.properties.id, selectedFeature?.properties.image_path]);

  const propertySuggestions = useMemo(() => {
    const term = normalizeSearchText(addressSearch);
    if (term.length < 2) return [];
    return properties.map((property) => {
      const code = normalizeSearchText(property.code);
      const address = normalizeSearchText(property.address);
      const owner = normalizeSearchText(property.owner_name);
      const searchable = `${code} ${address} ${owner}`;
      const rank = code === term || address === term ? 0
        : code.startsWith(term) || address.startsWith(term) ? 1
          : searchable.includes(term) ? 2 : -1;
      return { property, rank };
    }).filter((item) => item.rank >= 0)
      .sort((a, b) => a.rank - b.rank || String(a.property.code).localeCompare(String(b.property.code), 'vi'))
      .slice(0, 7)
      .map((item) => item.property);
  }, [properties, addressSearch]);

  const administrativeLayer = referenceLayers.find((layer) => layer.layer_type === 'study_area' && /hà\s*nội/i.test(layer.name))
    || referenceLayers.find((layer) => layer.layer_type === 'study_area');

  const regionOptions = useMemo(() => {
    const options = new Map();
    administrativeLayer?.collection?.features?.forEach((feature) => {
      const props = feature.properties || {};
      const value = String(props.code || props.region_code || props.name || props.region_name || '').trim();
      const label = String(props.name || props.region_name || value).trim();
      if (value) options.set(value, { label, feature });
    });
    return [...options.entries()].map(([value, item]) => [value, item.label, item.feature]).sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [administrativeLayer]);

  async function submitAddress(event, forcePlaceSearch = false) {
    event?.preventDefault();
    const term = normalizeSearchText(addressSearch);
    if (term.length < 2) { setAddressError('Nhập ít nhất 2 ký tự để tìm hồ sơ hoặc địa chỉ.'); return; }
    if (!forcePlaceSearch) {
      const exactProperty = properties.find((property) => normalizeSearchText(property.code) === term || normalizeSearchText(property.address) === term);
      if (exactProperty) {
        selectPropertySuggestion(exactProperty);
        return;
      }
      if (propertySuggestions.length) {
        setAddressSearchOpen(true);
        return;
      }
    }
    setAddressSearchOpen(false);
    setSearchingAddress(true);
    setAddressError('');
    try {
      const body = await gisApi(`/api/geocode?q=${encodeURIComponent(addressSearch.trim())}`);
      const results = Array.isArray(body.data) ? body.data : body.data ? [body.data] : [];
      if (!results.length) { setAddressError('Không tìm thấy địa chỉ. Thử thêm quận, thành phố hoặc quốc gia.'); return; }
      if (results.length === 1) {
        selectPlaceSuggestion(results[0]);
      } else {
        setPlaceSuggestions(results);
        setAddressSearchOpen(true);
      }
    } catch (error) { setAddressError(error.message || 'Không thể tìm địa chỉ lúc này.'); }
    finally { setSearchingAddress(false); }
  }

  useEffect(() => {
    if (!analysisCenter || !radiusKm) {
      setRadiusMatches(null);
      setRadiusDistances(new Map());
      setRadiusError('');
      setRadiusLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      lon: String(analysisCenter.lng),
      lat: String(analysisCenter.lat),
      radius_m: String(Number(radiusKm) * 1000),
    });
    setRadiusLoading(true);
    setRadiusError('');
    setRadiusMatches(new Set());
    setRadiusDistances(new Map());
    gisApi(`/api/gis/radius?${params}`, controller.signal)
      .then((body) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(body.data) ? body.data : [];
        setRadiusMatches(new Set(rows.map((row) => row.code)));
        setRadiusDistances(new Map(rows.map((row) => [row.code, Number(row.distance_m)])));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRadiusMatches(new Set());
        setRadiusDistances(new Map());
        setRadiusError(error.message || 'Không truy vấn được vùng lân cận.');
      })
      .finally(() => { if (!controller.signal.aborted) setRadiusLoading(false); });
    return () => controller.abort();
  }, [analysisCenter, radiusKm]);

  useEffect(() => {
    if (!intersectsPolygon) {
      setIntersectsMatches(null);
      setIntersectsError('');
      setIntersectsLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setIntersectsLoading(true);
    setIntersectsError('');
    setIntersectsMatches(new Set());
    gisApi('/api/gis/intersects', controller.signal, {
      method: 'POST',
      body: JSON.stringify({ geometry: intersectsPolygon }),
    })
      .then((body) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(body.data) ? body.data : [];
        setIntersectsMatches(new Set(rows.map((row) => row.code)));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setIntersectsMatches(new Set());
        setIntersectsError(error.message || 'Không truy vấn được vùng giao cắt.');
      })
      .finally(() => { if (!controller.signal.aborted) setIntersectsLoading(false); });
    return () => controller.abort();
  }, [intersectsPolygon]);

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return undefined;
    const map = L.map(mapNode.current, { zoomControl: false, minZoom: 5, maxZoom: 19, preferCanvas: true });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const homeControl = L.control({ position: 'bottomright' });
    homeControl.onAdd = () => {
      const button = L.DomUtil.create('button', 'map-home-control');
      button.type = 'button';
      button.title = 'Trở về toàn cảnh Hà Nội';
      button.setAttribute('aria-label', 'Trở về toàn cảnh Hà Nội');
      button.textContent = '⌂';
      L.DomEvent.disableClickPropagation(button);
      L.DomEvent.on(button, 'click', () => map.setView([21.0285, 105.8542], 10, { animate: true }));
      return button;
    };
    homeControl.addTo(map);
    map.createPane('vietnameseIslandLabels');
    map.getPane('vietnameseIslandLabels').style.zIndex = '620';
    map.getPane('vietnameseIslandLabels').style.pointerEvents = 'none';
    vietnameseIslandLabels.forEach(({ name, position }) => {
      L.marker(position, {
        pane: 'vietnameseIslandLabels',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'archipelago-label-marker',
          html: `<span>${name}</span>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        }),
      }).addTo(map);
    });
    mapRef.current = map;
    layerGroup.current = L.featureGroup().addTo(map);
    analysisGroup.current = L.featureGroup().addTo(map);
    referenceGroup.current = L.featureGroup().addTo(map);
    administrativeOutlineGroup.current = L.featureGroup().addTo(map);
    map.on('click', (event) => {
      if (analysisModeRef.current) {
        setAnalysisCenter(event.latlng);
        setRadiusKm((current) => current ?? 1);
        setAnalysisMode(false);
      }
      if (intersectsModeRef.current) {
        setIntersectsPoints((points) => [...points, [event.latlng.lat, event.latlng.lng]]);
        setIntersectsPolygon(null);
      }
    });
    map.on('contextmenu', (event) => {
      if (analysisCenterRef.current && !intersectsModeRef.current) {
        L.DomEvent.preventDefault(event);
        setAnalysisCenter(event.latlng);
        setRadiusKm((current) => current ?? 1);
        setAnalysisMode(false);
      }
    });

    map.setView([21.0285, 105.8542], 10);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroup.current = null;
      analysisGroup.current = null;
      referenceGroup.current = null;
      administrativeOutlineGroup.current = null;
    };
  }, []);

  useEffect(() => { analysisModeRef.current = analysisMode; }, [analysisMode]);
  useEffect(() => { analysisCenterRef.current = analysisCenter; }, [analysisCenter]);
  useEffect(() => { intersectsModeRef.current = intersectsMode; }, [intersectsMode]);

  useEffect(() => {
    const group = analysisGroup.current;
    if (!group) return;
    group.clearLayers();
    if (analysisCenter) {
      const circle = radiusKm
        ? L.circle(analysisCenter, {
          radius: Number(radiusKm) * 1000,
          color: '#087151',
          weight: 3,
          dashArray: '8 5',
          fillColor: '#42a878',
          fillOpacity: 0.09,
          interactive: false,
        }).addTo(group)
        : null;
      const centerHandle = L.marker(analysisCenter, {
        draggable: true,
        zIndexOffset: 900,
        icon: L.divIcon({
          className: 'map-radius-center-handle',
          html: '<span title="Kéo để dời tâm tìm kiếm"></span>',
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      }).bindTooltip('Kéo để dời tâm · Chuột phải để đặt nhanh', { direction: 'top', offset: [0, -12] }).addTo(group);
      centerHandle.on('drag', (event) => {
        if (circle) circle.setLatLng(event.target.getLatLng());
      });
      centerHandle.on('dragend', (event) => {
        setAnalysisCenter(event.target.getLatLng());
      });
    }
    if (intersectsPoints.length >= 2) {
      const line = [...intersectsPoints, ...(intersectsPoints.length >= 3 ? [intersectsPoints[0]] : [])];
      L.polyline(line, { color: '#fb7185', weight: 2, dashArray: '6 5' }).addTo(group);
      intersectsPoints.forEach((point, index) => L.circleMarker(point, { radius: 4, color: '#0b0e14', weight: 1.5, fillColor: '#fda4af', fillOpacity: 1 }).bindTooltip(`Điểm ${index + 1}`).addTo(group));
      if (intersectsPoints.length >= 3) L.polygon(intersectsPoints, { color: '#fb7185', weight: 2, fillColor: '#fb7185', fillOpacity: 0.12 }).addTo(group);
    }
  }, [analysisCenter, radiusKm, intersectsPoints]);

  useEffect(() => {
    const group = referenceGroup.current;
    if (!group) return;
    group.clearLayers();
    referenceLayers.filter((layer) => !hiddenReferenceLayers.has(layer.id)).forEach((layer) => {
      const palette = referenceStyle[layer.layer_type] || referenceStyle.study_area;
      L.geoJSON(layer.collection, {
        interactive: layer.layer_type !== 'study_area',
        style: { color: palette.color, fillColor: palette.fillColor, weight: layer.layer_type === 'road' ? 3 : 2, fillOpacity: layer.layer_type === 'water' ? 0.38 : 0.12, dashArray: layer.layer_type === 'study_area' ? '7 5' : undefined },
        onEachFeature: (feature, item) => {
          if (layer.layer_type === 'study_area') return;
          const popup = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = layer.name;
          popup.append(title);
          if (layer.is_synthetic) { const demo = document.createElement('div'); demo.textContent = 'DỮ LIỆU MÔ PHỎNG'; popup.append(demo); }
          const featureName = [feature.properties?.region_name, feature.properties?.name, feature.properties?.region_code]
            .map((value) => value == null ? '' : String(value).trim()).find(Boolean);
          if (featureName) { const label = document.createElement('div'); label.textContent = featureName; popup.append(label); }
          item.bindPopup(popup);
        },
      }).addTo(group);
    });
  }, [referenceLayers, hiddenReferenceLayers]);

  useEffect(() => {
    const group = administrativeOutlineGroup.current;
    if (!group) return;
    group.clearLayers();
    const feature = selectedAdministrativeArea?.feature;
    if (!feature) return;
    L.geoJSON(feature, {
      interactive: false,
      style: { color: '#f97316', weight: 5, opacity: 1, fillColor: '#fb923c', fillOpacity: 0.1, dashArray: undefined },
    }).addTo(group);
  }, [selectedAdministrativeArea]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    basemapLayer.current?.remove();
    const satellite = basemapMode === 'satellite';
    const url = satellite
      ? 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
    const attribution = satellite ? 'Tiles &copy; Esri' : '&copy; OpenStreetMap contributors';
    basemapLayer.current = L.tileLayer(url, { maxZoom: 19, attribution }).addTo(map);
    return () => basemapLayer.current?.remove();
  }, [basemapMode]);

  useEffect(() => {
    const group = layerGroup.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    filtered.forEach((feature) => {
      const p = feature.properties;
      const active = p.code === selectedCode;
      const color = typeColors[p.type] || '#a5b4fc';
      const popup = makePopup(p);
      const casing = L.geoJSON(feature, {
        interactive: false,
        style: { color: active ? '#fff7cc' : '#ffffff', weight: active ? 9 : 7, opacity: 0.96, fillOpacity: 0 },
      });
      casing.addTo(group);
      const polygon = L.geoJSON(feature, {
        bubblingMouseEvents: false,
        style: {
          color: active ? '#facc15' : p.listing_status === 'sold' ? '#475569' : '#111827',
          weight: active ? 5 : 3,
          opacity: 1,
          dashArray: p.listing_status === 'sold' ? '5 4' : undefined,
          fillColor: color,
          fillOpacity: active ? 0.68 : p.listing_status === 'sold' ? 0.34 : 0.5,
        },
        onEachFeature: (_item, layer) => {
          layer.bindPopup(popup);
          layer.on('click', (event) => {
            if (analysisModeRef.current) {
              setAnalysisCenter(event.latlng);
              setAnalysisMode(false);
            } else {
              setSelectedCode(p.code);
            }
          });
          layer.bindTooltip(p.code, {
            permanent: map.getZoom() >= 17,
            direction: 'center',
            className: 'property-code-tooltip',
          });
        },
      });
      polygon.addTo(group);
      const center = featureCenter(feature);
      const parcelCenter = L.circleMarker(center, {
        radius: active ? 9 : 7,
        color: '#ffffff',
        weight: 2.5,
        fillColor: color,
        fillOpacity: 1,
        bubblingMouseEvents: false,
      }).bindPopup(popup);
      parcelCenter.on('click', (event) => {
        if (!analysisModeRef.current) return;
        L.DomEvent.stopPropagation(event);
        setAnalysisCenter(event.latlng);
        setAnalysisMode(false);
      });
      parcelCenter.addTo(group);
    });

    const syncParcelLabels = () => {
      const showLabels = map.getZoom() >= 17;
      group.eachLayer((collection) => {
        if (!collection.eachLayer) return;
        collection.eachLayer((shape) => {
          if (!shape.getTooltip?.()) return;
          if (showLabels) shape.openTooltip();
          else shape.closeTooltip();
        });
      });
    };
    map.on('zoomend', syncParcelLabels);
    syncParcelLabels();

    if (filtered.length) {
      const visibleBounds = group.getBounds();
      if (visibleBounds.isValid() && !selectedCode && !selectedAdministrativeArea && !analysisCenter) map.fitBounds(visibleBounds.pad(0.12), { maxZoom: 17 });
    }

    return () => map.off('zoomend', syncParcelLabels);
  }, [filtered, selectedCode, selectedAdministrativeArea, analysisCenter]);

  useEffect(() => {
    const feature = filtered.find((item) => item.properties.code === selectedCode);
    if (feature) {
      const center = featureCenter(feature);
      mapRef.current?.flyTo(center, Math.max(mapRef.current.getZoom(), 17), { duration: 0.55 });
    } else if (selectedCode && !loading) {
      setSelectedCode('');
    }
  }, [filtered, selectedCode, loading]);

  useEffect(() => {
    setInquiryError('');
    setInquiryNotice('');
    if (!selectedCode) { setSaved(false); return; }
    const token = getAuthToken();
    if (!token) {
      try {
        const codes = JSON.parse(localStorage.getItem('bdsGuestRecent') || '[]');
        localStorage.setItem('bdsGuestRecent', JSON.stringify([selectedCode, ...codes.filter((code) => code !== selectedCode)].slice(0, 100)));
      } catch { localStorage.setItem('bdsGuestRecent', JSON.stringify([selectedCode])); }
      setSaved(false);
      return;
    }
    fetch(`/api/account/recent/${encodeURIComponent(selectedCode)}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    fetch(`/api/account/saved`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.json()).then((body) => setSaved((body.data || []).some((item) => item.code === selectedCode))).catch(() => setSaved(false));
  }, [selectedCode]);

  async function toggleSaved() {
    const token = getAuthToken();
    if (!token || !selectedCode) return;
    setSaveError('');
    try {
      const response = await fetch(`/api/account/saved/${encodeURIComponent(selectedCode)}`, { method: saved ? 'DELETE' : 'PUT', headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'Không thể cập nhật danh sách đã lưu.');
      setSaved(!saved);
    } catch (error) { setSaveError(error.message); }
  }

  async function sendInquiry() {
    const token = getAuthToken();
    const feature = features.find((item) => item.properties.code === selectedCode);
    if (!token) { setAuthMode('login'); return; }
    if (!feature?.properties.can_inquire || inquirySending) return;
    const alreadySent = Boolean(feature.properties.has_inquired);
    if (alreadySent && !window.confirm('Bạn muốn huỷ yêu cầu mua hồ sơ này?')) return;
    setInquirySending(true);
    setInquiryError('');
    setInquiryNotice('');
    try {
      if (alreadySent) {
        await gisApi(`/api/properties/${feature.properties.id}/inquiries`, null, { method: 'DELETE' });
        setProperties((current) => current.map((property) => property.id === feature.properties.id ? { ...property, has_inquired: false } : property));
        setInquiryNotice('Đã huỷ yêu cầu mua hồ sơ này.');
      } else {
        const body = await gisApi(`/api/properties/${feature.properties.id}/inquiries`, null, { method: 'POST' });
        setProperties((current) => current.map((property) => property.id === feature.properties.id ? { ...property, has_inquired: true } : property));
        setInquiryNotice(body.data?.alreadySent ? 'Bạn đã gửi yêu cầu mua hồ sơ này.' : 'Đã gửi yêu cầu mua đến người đăng.');
      }
    } catch (error) { setInquiryError(error.message || 'Chưa gửi được yêu cầu. Vui lòng thử lại.'); }
    finally { setInquirySending(false); }
  }

  function selectFeature(feature) {
    const center = featureCenter(feature);
    setSelectedCode(feature.properties.code);
    const map = mapRef.current;
    if (map) map.flyTo(center, Math.max(map.getZoom(), 17), { duration: 0.55 });
  }

  function selectPropertySuggestion(property) {
    setAddressSearch(String(property.code));
    setAddressSearchOpen(false);
    setAddressError('');
    setPlaceSuggestions([]);
    setType('all');
    setRegion('');
    setSelectedAdministrativeArea(null);
    setQuery('');
    setAnalysisMode(false);
    setAnalysisCenter(null);
    setIntersectsMode(false);
    setIntersectsPoints([]);
    setIntersectsPolygon(null);
    setIntersectsMatches(null);
    searchMarker.current?.remove();
    const feature = features.find((item) => item.properties.code === property.code);
    if (feature) selectFeature(feature);
    else window.location.assign(`/properties/${encodeURIComponent(property.code)}`);
  }

  function handleWardChange(value) {
    setRegion(value);
    setSelectedCode('');
    const option = regionOptions.find(([code]) => code === value);
    if (value && option) {
      setSelectedAdministrativeArea({ kind: 'ward', feature: option[2] });
      const bounds = L.geoJSON(option[2]).getBounds();
      if (bounds.isValid()) mapRef.current?.flyTo(bounds.getCenter(), 14, { duration: 1.1 });
    } else {
      setSelectedAdministrativeArea(null);
    }
  }

  function flyToWard() {
    const feature = selectedAdministrativeArea?.feature;
    if (!feature) return;
    const bounds = L.geoJSON(feature).getBounds();
    if (bounds.isValid()) mapRef.current?.flyToBounds(bounds.pad(0.14), { maxZoom: 14, duration: 1.1 });
  }

  function chooseRadiusCenter() {
    setAnalysisMode((current) => !current);
    setIntersectsMode(false);
    setIntersectsPoints([]);
    setIntersectsPolygon(null);
    setIntersectsMatches(null);
    setIntersectsError('');
  }

  function updateRadius(value) {
    setRadiusKm(value);
    if (value && analysisCenter) {
      const bounds = L.circle(analysisCenter, { radius: Number(value) * 1000 }).getBounds();
      if (bounds.isValid()) mapRef.current?.fitBounds(bounds.pad(0.16), { maxZoom: 16, animate: true });
    }
  }

  function moveRadiusCenterToMapCenter() {
    const center = mapRef.current?.getCenter();
    if (!center) return;
    setAnalysisCenter(center);
    setRadiusKm((current) => current ?? 1);
    setAnalysisMode(false);
  }

  function clearRadiusSearch() {
    setAnalysisMode(false);
    setAnalysisCenter(null);
    setRadiusKm(null);
    setRadiusMatches(null);
    setRadiusDistances(new Map());
    setRadiusError('');
  }

  function selectPlaceSuggestion(place) {
    const point = [place.lat, place.lon];
    setSelectedCode('');
    setPlaceSuggestions([]);
    setAddressSearch(place.display_name);
    setAddressSearchOpen(false);
    setAddressError('');
    mapRef.current?.flyTo(point, 16, { duration: 0.7 });
    searchMarker.current?.remove();
    searchMarker.current = L.marker(point).addTo(mapRef.current).bindPopup(place.display_name).openPopup();
  }

  function showArchipelagoRegion() {
    setAnalysisMode(false);
    setAnalysisCenter(null);
    setIntersectsMode(false);
    setIntersectsPoints([]);
    setIntersectsPolygon(null);
    setSelectedCode('');
    mapRef.current?.flyTo([13.2, 112.8], 5, { duration: 0.7 });
  }

  function showPropertyRegion() {
    setAnalysisMode(false);
    setAnalysisCenter(null);
    setIntersectsMode(false);
    setIntersectsPoints([]);
    setIntersectsPolygon(null);
    setSelectedCode('');
    const bounds = L.geoJSON({ type: 'FeatureCollection', features }).getBounds();
    if (bounds.isValid()) mapRef.current?.fitBounds(bounds.pad(0.12), { maxZoom: 17, animate: true });
  }

  return (
    <main className="map-explorer min-h-screen bg-canvas text-slate-100" data-map-picking={analysisMode || intersectsMode ? 'true' : undefined}>
      <MapExplorerHeader
        addressSearch={addressSearch}
        onAddressSearchChange={(value) => { setAddressSearch(value); setAddressSearchOpen(true); setAddressError(''); setPlaceSuggestions([]); if (!value) searchMarker.current?.remove(); }}
        onAddressSubmit={submitAddress}
        searchingAddress={searchingAddress}
        propertySuggestions={propertySuggestions}
        placeSuggestions={placeSuggestions}
        suggestionsOpen={addressSearchOpen}
        onSelectProperty={selectPropertySuggestion}
        onSelectPlace={selectPlaceSuggestion}
        onSearchFocus={() => setAddressSearchOpen(true)}
        onCloseSuggestions={() => setAddressSearchOpen(false)}
        onSearchKeyDown={(event) => { if (event.key === 'Escape') setAddressSearchOpen(false); }}
        type={type}
        typeLabels={typeLabels}
        onTypeChange={setType}
        listingFilter={listingFilter}
        onListingFilterChange={(value) => { setListingFilter(value); setSelectedCode(''); }}
        documentFilter={documentFilter}
        onDocumentFilterChange={(value) => { setDocumentFilter(value); setSelectedCode(''); }}
        areaMin={areaMin}
        areaMax={areaMax}
        onAreaMinChange={(value) => { setAreaMin(value); setSelectedCode(''); }}
        onAreaMaxChange={(value) => { setAreaMax(value); setSelectedCode(''); }}
        priceMin={priceMin}
        priceMax={priceMax}
        onPriceMinChange={(value) => { setPriceMin(value); setSelectedCode(''); }}
        onPriceMaxChange={(value) => { setPriceMax(value); setSelectedCode(''); }}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={(value) => { setOwnerFilter(value); setSelectedCode(''); }}
        activeFilterCount={activeFilterCount}
        onResetFilters={resetMapFilters}
        isAuthenticated={isAuthenticated}
        resultCount={filtered.length}
        radiusKm={radiusKm}
        onRadiusChange={updateRadius}
        analysisCenter={analysisCenter}
        analysisMode={analysisMode}
        onChooseRadiusCenter={chooseRadiusCenter}
        onClearRadiusSearch={clearRadiusSearch}
        region={region}
        regionOptions={regionOptions}
        onRegionChange={handleWardChange}
        onCommitWard={flyToWard}
        onLogin={() => setAuthMode('login')}
        onRegister={() => setAuthMode('register')}
      />
      {addressError && <div className="map-search-error" role="status">{addressError}<button onClick={() => setAddressError('')} aria-label="Đóng">×</button></div>}
      {analysisMode && <div className="map-radius-hint" role="status"><span><strong>{analysisCenter ? 'Chọn tâm mới' : 'Chọn tâm tìm kiếm'}</strong><small>Bấm một điểm trên bản đồ để đặt tâm, sau đó có thể kéo chấm xanh hoặc chuột phải để dời.</small></span><button type="button" onClick={() => setAnalysisMode(false)} aria-label="Hủy chọn tâm">Hủy</button></div>}
      {analysisCenter && !analysisMode && <div className="map-radius-status" role="status"><i />{radiusKm ? <><strong>{distanceFormat.format(radiusKm)} km</strong><span>· {radiusLoading ? 'Đang tìm hồ sơ…' : radiusError || `${filtered.length} hồ sơ khớp (${radiusMatches?.size || 0} trong vùng)`}</span></> : <span>Đã chọn tâm · Chọn bán kính để tìm</span>}<span className="map-radius-tip">Kéo chấm xanh hoặc chuột phải</span><button type="button" className="map-radius-recenter" onClick={moveRadiusCenterToMapCenter} title="Đưa tâm vào chính giữa màn hình hiện tại">Đặt ở giữa</button></div>}
      {apiError && <div className="map-search-error" role="status">{apiError}<a href="/login">Đăng nhập</a><button type="button" onClick={() => setReloadKey((key) => key + 1)}>Thử lại</button></div>}

        <section className="gis-workbench grid gap-4 lg:grid-cols-[330px_minmax(0,1fr)]">
          <aside className="order-2 overflow-hidden rounded-2xl border border-white/[0.08] bg-panel/70 lg:order-1">
            <div className="border-b border-white/[0.07] p-4">
              <div className="flex items-center justify-between"><div><h2 className="text-sm font-medium">Thửa đất</h2><p className="mt-1 text-xs text-slate-500">{filtered.length} kết quả trên bản đồ</p></div><span className="rounded-md bg-white/[0.04] px-2 py-1 font-mono text-[11px] text-slate-500">EPSG:4326</span></div>
              <div className="mt-3 rounded-lg border border-indigo-300/10 bg-indigo-300/[0.035] p-3">
                <p className="text-xs font-medium text-slate-200">Truy vấn không gian</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={analysisMode} onClick={() => { const next = !analysisMode; setAnalysisMode(next); setIntersectsMode(false); setAnalysisCenter(null); setIntersectsPoints([]); setIntersectsPolygon(null); setIntersectsMatches(null); }} className={`rounded-md px-2 py-2 text-[11px] ${analysisMode ? 'bg-indigo-300 text-slate-950' : 'border border-white/10 text-slate-300 hover:text-white'}`}>{analysisMode ? 'Chọn tâm trên bản đồ…' : 'Tìm theo bán kính'}</button>
                  <button type="button" aria-pressed={intersectsMode} onClick={() => { const next = !intersectsMode; setIntersectsMode(next); setAnalysisMode(false); setAnalysisCenter(null); setIntersectsPoints([]); setIntersectsPolygon(null); setIntersectsMatches(null); setIntersectsError(''); }} className={`rounded-md px-2 py-2 text-[11px] ${intersectsMode ? 'bg-cyan-200 text-slate-950' : 'border border-white/10 text-slate-300 hover:text-white'}`}>{intersectsMode ? 'Đang vẽ vùng…' : 'Vẽ vùng tìm thửa'}</button>
                </div>
                {analysisMode && <label className="mt-3 flex items-center justify-between gap-3 text-[11px] text-slate-500">Bán kính<select value={radiusKm ?? ''} onChange={(event) => updateRadius(event.target.value ? Number(event.target.value) : null)} className="rounded-md border border-white/[0.09] bg-[#0b0e14] px-2 py-1.5 text-xs text-slate-200"><option value="">Chọn tâm trước</option><option value={0.5}>500 m</option><option value={1}>1 km</option><option value={2}>2 km</option><option value={5}>5 km</option></select></label>}
                {analysisMode && (analysisCenter && radiusKm ? <p className="mt-2 text-[10px] leading-4 text-slate-500">{radiusLoading ? 'Đang truy vấn PostGIS…' : radiusError || `${radiusMatches?.size || 0} hồ sơ trong bán kính ${distanceFormat.format(radiusKm)} km từ PostGIS; ${filtered.length} hồ sơ khớp bộ lọc.`}</p> : <p className="mt-2 text-[10px] leading-4 text-slate-500">Bấm lên bản đồ để chọn tâm tìm kiếm.</p>)}
                {intersectsMode && <><p className="mt-2 text-[10px] leading-4 text-slate-500">Bấm ít nhất 3 điểm để vẽ polygon, sau đó tìm các thửa giao với vùng đó ({intersectsPoints.length} điểm).</p><div className="mt-2 flex gap-2"><button type="button" disabled={!intersectsPoints.length || intersectsPolygon} onClick={() => setIntersectsPoints((points) => points.slice(0, -1))} className="rounded-md border border-white/10 px-2 py-1.5 text-[10px] text-slate-300 disabled:opacity-40">Lùi 1 điểm</button><button type="button" disabled={intersectsPoints.length === 0} onClick={() => { setIntersectsPoints([]); setIntersectsPolygon(null); setIntersectsMatches(null); setIntersectsError(''); }} className="rounded-md border border-white/10 px-2 py-1.5 text-[10px] text-slate-300 disabled:opacity-40">Xóa vùng</button><button type="button" disabled={intersectsPoints.length < 3 || intersectsLoading} onClick={() => { const ring = intersectsPoints.map(([lat, lng]) => [lng, lat]); ring.push(ring[0]); setIntersectsPolygon({ type: 'Polygon', coordinates: [ring] }); setSelectedCode(''); }} className="ml-auto rounded-md bg-cyan-200 px-2 py-1.5 text-[10px] font-medium text-slate-950 disabled:opacity-40">{intersectsLoading ? 'Đang tìm…' : 'Tìm thửa giao vùng'}</button></div>{intersectsPolygon && <p className="mt-2 text-[10px] leading-4 text-slate-500">{intersectsLoading ? 'Đang truy vấn PostGIS…' : intersectsError || `${intersectsMatches?.size || 0} thửa giao với vùng; ${filtered.length} thửa khớp bộ lọc.`}</p>}</>}
              </div>
              <input value={query} onChange={(event) => { setQuery(event.target.value); setSelectedCode(''); }} placeholder="Tìm mã, địa chỉ, chủ hồ sơ..." className="mt-4 w-full rounded-lg border border-white/[0.09] bg-[#0b0e14] px-3 py-2.5 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-300/40" aria-label="Tìm thửa đất" />
              <select value={type} onChange={(event) => { setType(event.target.value); setSelectedCode(''); }} className="mt-2 w-full rounded-lg border border-white/[0.09] bg-[#0b0e14] px-3 py-2.5 text-sm text-slate-300 outline-none focus:border-indigo-300/40" aria-label="Lọc loại bất động sản"><option value="all">Tất cả loại hình</option>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
              <div className="mt-4 border-t border-white/[0.07] pt-3"><div className="flex items-center justify-between"><p className="text-xs font-semibold text-slate-700">Lớp tham chiếu</p>{getCachedUser()?.role === 'Admin' && <a href="/layers" className="text-[10px] font-semibold text-emerald-800">Quản lý</a>}</div>{referenceLayers.length ? <div className="mt-2 space-y-2">{referenceLayers.map((layer) => <label key={layer.id} className="flex items-center gap-2 text-[11px] text-slate-600"><input type="checkbox" checked={!hiddenReferenceLayers.has(layer.id)} onChange={() => setHiddenReferenceLayers((current) => { const next = new Set(current); if (next.has(layer.id)) next.delete(layer.id); else next.add(layer.id); return next; })} /><span className="h-2 w-2 rounded-full" style={{ background: referenceStyle[layer.layer_type]?.color }} /><span className="min-w-0 flex-1 truncate">{layer.name}</span>{layer.is_synthetic && <span className="text-[9px] font-bold text-amber-700">DEMO</span>}</label>)}</div> : <p className="mt-2 text-[10px] leading-4 text-slate-500">Chưa có lớp nước/đường/khu vực để đối chiếu. Nền bản đồ chỉ để xem.</p>}</div>
              <div className="mt-4 border-t border-white/[0.07] pt-3"><h3 className="text-xs font-semibold text-slate-700">Thống kê theo khu vực</h3>{statistics?.by_region?.length ? <div className="mt-2 space-y-1.5">{statistics.by_region.map((region) => <div key={region.region_id} className="flex justify-between gap-2 text-[10px] text-slate-500"><span className="truncate">{region.region_name}</span><strong className="text-slate-700">{region.property_count} hồ sơ</strong></div>)}</div> : <p className="mt-2 text-[10px] leading-4 text-slate-500">Nạp polygon vùng vào lớp study_area; tên vùng lấy từ region_name, name hoặc region_code.</p>}</div>
              <details className="mt-4 border-t border-white/[0.07] pt-3"><summary className="cursor-pointer text-xs font-semibold text-slate-700">SQL và hàm PostGIS</summary><div className="mt-2 space-y-3">{spatialSqlGuide.map((item) => <div key={item.title}><strong className="text-[10px] text-slate-600">{item.title}</strong><code className="mt-1 block overflow-x-auto rounded bg-slate-50 p-2 font-mono text-[9px] text-slate-700">{item.sql}</code><p className="mt-1 text-[9px] leading-4 text-slate-500">{item.explanation}</p></div>)}</div></details>
            </div>
            <div className="max-h-[360px] divide-y divide-white/[0.05] overflow-y-auto lg:max-h-[calc(100vh-350px)]">
              {loading ? <div className="px-4 py-12 text-center text-sm text-slate-500">Đang tải ranh giới từ PostGIS…</div> : filtered.map((feature) => {
                const p = feature.properties;
                const selected = p.code === selectedCode;
                const distance = analysisCenter ? radiusDistances.get(p.code) : null;
                return <button type="button" key={p.code} onClick={() => selectFeature(feature)} className={`block w-full px-4 py-3.5 text-left transition ${selected ? 'bg-indigo-300/[0.09]' : 'hover:bg-white/[0.025]'}`}><div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-slate-200">{p.code}</span><FeatureBadge type={p.type} /></div><p className="mt-1.5 truncate text-xs text-slate-400">{p.address}</p><p className="mt-1 text-[11px] text-slate-600">{areaFormat.format(p.area)} m² · {p.owner_name}{distance !== null && distance !== undefined && <span className="text-indigo-200"> · {distanceFormat.format(distance / 1000)} km</span>}</p></button>;
              })}
              {!loading && !filtered.length && <div className="px-4 py-12 text-center text-sm text-slate-500">{analysisCenter && radiusLoading || intersectsPolygon && intersectsLoading ? 'Đang truy vấn khu vực…' : analysisCenter && radiusError || intersectsPolygon && intersectsError ? 'Không tải được kết quả truy vấn.' : 'Không tìm thấy thửa phù hợp.'}</div>}
            </div>
              <div className="border-t border-white/[0.07] px-4 py-2 text-[10px] leading-4 text-slate-500">Phóng to để xem mã thửa.</div>
          </aside>

          <div className="order-1 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0e14] lg:order-2">
            <div className="map-map-controls" aria-label="Công cụ bản đồ">
              <div className="map-map-legend" aria-label="Chú giải bản đồ">
                <span><i className="map-legend-parcel" />Ranh giới thửa</span>
                <span><i className="map-legend-center" />Tâm ước tính</span>
              </div>
              <div className="map-controls-divider" />
              <div className="map-basemap-switch" role="group" aria-label="Chế độ bản đồ">
                <button type="button" aria-pressed={basemapMode === 'default'} onClick={() => setBasemapMode('default')}>Mặc định</button>
                <button type="button" aria-pressed={basemapMode === 'satellite'} onClick={() => setBasemapMode('satellite')}>Vệ tinh</button>
              </div>
            </div>
            <div ref={mapNode} className="h-[55vh] min-h-[420px] w-full bg-[#171b24] sm:h-[62vh] lg:h-[calc(100vh-250px)] lg:min-h-[560px]" aria-label="Bản đồ GIS các bất động sản" />
          </div>

          {selectedFeature && <aside className="gis-detail-panel" aria-label={`Chi tiết hồ sơ ${selectedFeature.properties.code}`}>
            <div className="detail-panel-heading"><div><p className="text-[9px] font-semibold uppercase tracking-[.12em] text-slate-500">Chi tiết hồ sơ</p><h2 className="mt-1 text-lg font-semibold text-slate-900">{selectedFeature.properties.code}</h2></div><button type="button" onClick={() => setSelectedCode('')} aria-label="Đóng chi tiết" className="grid h-7 w-7 place-items-center rounded-md text-lg text-slate-500 hover:bg-slate-100">×</button></div>
            <div className="detail-panel-content">
              <div className="property-photo-frame">{selectedImages.length ? <><img src={selectedImages[activeImageIndex]?.url} alt={`Ảnh ${activeImageIndex + 1} của hồ sơ ${selectedFeature.properties.code}`} onError={(event) => event.currentTarget.remove()} />{selectedImages.length > 1 && <><button type="button" className="property-photo-arrow previous" aria-label="Ảnh trước" onClick={() => setActiveImageIndex((index) => (index - 1 + selectedImages.length) % selectedImages.length)}>‹</button><button type="button" className="property-photo-arrow next" aria-label="Ảnh tiếp theo" onClick={() => setActiveImageIndex((index) => (index + 1) % selectedImages.length)}>›</button><span className="property-photo-count">{activeImageIndex + 1} / {selectedImages.length}</span></>}</> : <div className="property-photo-empty"><span>▧</span><small>Chưa có ảnh bất động sản</small></div>}</div>
              <div className="mb-2 flex flex-wrap gap-1.5"><span className={`inline-flex rounded-full border px-2 py-1 text-[9px] font-medium ${selectedFeature.properties.is_purchased && selectedFeature.properties.listing_status === 'sold' ? 'border-indigo-200 bg-indigo-50 text-indigo-800' : selectedFeature.properties.listing_status === 'open' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : selectedFeature.properties.listing_status === 'sold' ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{listingStatusLabel(selectedFeature.properties)}</span>{selectedFeature.properties.is_purchased && selectedFeature.properties.listing_status !== 'sold' && <span className="inline-flex rounded-full border border-indigo-200 bg-indigo-50 px-2 py-1 text-[9px] font-medium text-indigo-800">Đã mua</span>}<span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[9px] font-medium text-emerald-800">{selectedFeature.properties.document_status || 'Chưa cung cấp giấy tờ'}</span></div>
              <div className="detail-field"><small>Số thửa / Mã hồ sơ</small><strong>{selectedFeature.properties.code}</strong></div>
              <div className="detail-field"><small>Địa chỉ</small><strong>{selectedFeature.properties.address || 'Chưa cập nhật'}</strong></div>
              <div className="grid grid-cols-2 gap-x-3">
                <div className="detail-field"><small>Diện tích</small><strong>{areaFormat.format(selectedFeature.properties.area || 0)} m²</strong></div>
                <div className="detail-field"><small>Loại hình</small><strong>{typeLabels[selectedFeature.properties.type] || selectedFeature.properties.type || 'Chưa phân loại'}</strong></div>
              </div>
              <div className="detail-field"><small>Giá tham khảo</small><strong>{selectedFeature.properties.price ? `${Number(selectedFeature.properties.price).toLocaleString('vi-VN')} ₫` : 'Chưa có giá'}</strong></div>
              <div className="detail-field"><small>Chủ hồ sơ</small><strong>{selectedFeature.properties.owner_name || 'Chưa cập nhật'}</strong></div>
              {selectedFeature.properties.description && <div className="detail-field"><small>Mô tả</small><strong>{selectedFeature.properties.description}</strong></div>}
              <div className="mt-4 rounded-md border border-emerald-100 bg-emerald-50/70 p-3"><p className="text-[10px] font-semibold text-emerald-900">Ranh giới trên bản đồ</p><p className="mt-1 text-[9px] leading-4 text-emerald-800">Đang chọn polygon của hồ sơ này. Mở trang hồ sơ để xem thêm lịch sử và thông tin xác minh.</p></div>
            </div>
            {getAuthToken() ? <button type="button" className="detail-action secondary" onClick={toggleSaved}>{saved ? 'Đã lưu · Bỏ lưu' : 'Lưu hồ sơ'}</button> : <a className="detail-action secondary" href="/login">Đăng nhập để lưu hồ sơ</a>}
            {saveError && <p className="px-4 pb-2 text-xs text-rose-700">{saveError}</p>}
            {selectedFeature.properties.listing_status === 'open' && !getAuthToken() && <button type="button" className="detail-action" onClick={() => setAuthMode('login')}>Đăng nhập để yêu cầu mua</button>}
            {selectedFeature.properties.listing_status === 'open' && getAuthToken() && selectedFeature.properties.can_inquire && <button type="button" className="detail-action" disabled={inquirySending} onClick={sendInquiry}>{inquirySending ? 'Đang xử lý yêu cầu…' : selectedFeature.properties.has_inquired ? 'Đã gửi yêu cầu mua' : 'Yêu cầu mua'}</button>}
            {selectedFeature.properties.listing_status === 'open' && getAuthToken() && !selectedFeature.properties.can_inquire && <div className="detail-action secondary" aria-disabled="true">Bạn là người đăng hồ sơ này</div>}
            {selectedFeature.properties.listing_status !== 'open' && <div className="detail-action secondary" aria-disabled="true">{selectedFeature.properties.is_purchased ? 'Bạn đang sở hữu hồ sơ này (đã mua)' : selectedFeature.properties.listing_status === 'sold' ? 'Hồ sơ đã hoàn tất giao dịch' : 'Hồ sơ hiện không mở bán'}</div>}
            {inquiryError && <p className="px-4 pb-2 text-xs text-rose-700" role="alert">{inquiryError}</p>}
            {inquiryNotice && <p className="px-4 pb-2 text-xs text-emerald-700" role="status">{inquiryNotice}</p>}
            <a className="detail-action" href={`/properties/${encodeURIComponent(selectedFeature.properties.code)}`}>Mở hồ sơ đầy đủ <span aria-hidden="true">›</span></a>
          </aside>}
        </section>
      <div className="map-info-dock" role="group" aria-label="Thông tin và trợ giúp">{Object.entries(mapInfoTopics).map(([key, topic]) => <button key={key} type="button" aria-label={topic.title} title={topic.title} onClick={() => setInfoTopic(key)}><span aria-hidden="true">{topic.icon}</span><i>{topic.title}</i></button>)}</div>
      <span className="map-geocoder-credit">Tìm địa chỉ: Nominatim</span>
      {infoTopic && <MapInfoDialog topic={mapInfoTopics[infoTopic]} onClose={() => setInfoTopic('')} />}
      {authMode && <AuthPage key={authMode} initialMode={authMode} onClose={closeAuthModal} />}
    </main>
  );
}

function MapInfoDialog({ topic, onClose }) {
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return <div className="map-info-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="map-info-dialog" role="dialog" aria-modal="true" aria-labelledby="map-info-title">
      <div className="map-info-dialog-head"><span>{topic.icon}</span><button type="button" onClick={onClose} aria-label="Đóng">×</button></div>
      <p className="map-info-eyebrow">{topic.eyebrow}</p><h2 id="map-info-title">{topic.title}</h2><p className="map-info-intro">{topic.intro}</p>
      <ul>{topic.points.map((point) => <li key={point}><span>✓</span>{point}</li>)}</ul>
      <footer><span>GIS·CHAIN</span><button type="button" onClick={onClose}>Đã hiểu</button></footer>
    </section>
  </div>;
}
