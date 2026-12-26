import React, { useEffect, useRef, useState } from 'react';
import AccountMenu from './AccountMenu.jsx';

const DOCUMENT_STATUSES = ['Chưa cung cấp', 'Đã tiếp nhận', 'Cần bổ sung'];
const PRICE_PRESETS = [
  { label: 'Tất cả', min: '', max: '' },
  { label: '< 5 tỷ', min: '', max: '5' },
  { label: '5–15 tỷ', min: '5', max: '15' },
  { label: '15–30 tỷ', min: '15', max: '30' },
  { label: '> 30 tỷ', min: '30', max: '' },
];

export default function MapExplorerHeader({
  addressSearch,
  onAddressSearchChange,
  onAddressSubmit,
  searchingAddress,
  propertySuggestions,
  placeSuggestions,
  suggestionsOpen,
  onSelectProperty,
  onSelectPlace,
  onSearchFocus,
  onCloseSuggestions,
  onSearchKeyDown,
  type,
  typeLabels,
  onTypeChange,
  listingFilter,
  onListingFilterChange,
  documentFilter,
  onDocumentFilterChange,
  areaMin,
  areaMax,
  onAreaMinChange,
  onAreaMaxChange,
  priceMin,
  priceMax,
  onPriceMinChange,
  onPriceMaxChange,
  ownerFilter,
  onOwnerFilterChange,
  activeFilterCount = 0,
  onResetFilters,
  isAuthenticated = false,
  resultCount = 0,
  radiusKm,
  onRadiusChange,
  analysisCenter,
  analysisMode,
  onChooseRadiusCenter,
  onClearRadiusSearch,
  region,
  regionOptions,
  onRegionChange,
  onCommitWard,
  onLogin,
  onRegister,
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const searchBoxRef = useRef(null);
  const filterBoxRef = useRef(null);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target)) {
        onCloseSuggestions?.();
      }
      if (filterBoxRef.current && !filterBoxRef.current.contains(event.target)) {
        setFilterOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setFilterOpen(false);
        onCloseSuggestions?.();
      }
    };
    const handleClosePopovers = (event) => {
      const source = event.detail?.source;
      if (source !== 'search') onCloseSuggestions?.();
      if (source !== 'filter') setFilterOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('gis:close-popovers', handleClosePopovers);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('gis:close-popovers', handleClosePopovers);
    };
  }, [onCloseSuggestions]);

  function toggleFilterPopover() {
    setFilterOpen((open) => {
      const next = !open;
      if (next) window.dispatchEvent(new CustomEvent('gis:close-popovers', { detail: { source: 'filter' } }));
      return next;
    });
  }

  function handleSearchFocus() {
    window.dispatchEvent(new CustomEvent('gis:close-popovers', { detail: { source: 'search' } }));
    onSearchFocus?.();
  }

  return <header className="map-explorer-toolbar">
    <div className="map-toolbar-part map-toolbar-brand-part">
      <a className="map-explorer-brand" href="/" aria-label="GIS Chain - Bản đồ"><span className="map-brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="m5 21 11 6 11-6M5 17l11 6 11-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" opacity=".65"/><path d="M22 11c0 4.4-6 9-6 9s-6-4.6-6-9a6 6 0 1 1 12 0Z" stroke="currentColor" strokeWidth="1.8"/><circle cx="16" cy="11" r="2" fill="currentColor"/></svg></span><strong>GIS·CHAIN</strong></a>
    </div>

    <div className="map-toolbar-part map-toolbar-search-part" ref={searchBoxRef}>
      <div className="map-search-box">
        <form className="map-address-search" onSubmit={onAddressSubmit}>
          <input
            value={addressSearch}
            onChange={(event) => {
              window.dispatchEvent(new CustomEvent('gis:close-popovers', { detail: { source: 'search' } }));
              onAddressSearchChange(event.target.value);
            }}
            onFocus={handleSearchFocus}
            onKeyDown={onSearchKeyDown}
            placeholder="Nhập địa chỉ hoặc mã hồ sơ…"
            aria-label="Tìm địa chỉ hoặc mã hồ sơ bất động sản"
            aria-autocomplete="list"
            aria-expanded={suggestionsOpen && addressSearch.trim().length >= 2}
            aria-controls="map-property-suggestions"
            role="combobox"
          />
          {addressSearch && <button className="map-search-clear" type="button" onClick={() => onAddressSearchChange('')} aria-label="Xóa nội dung tìm kiếm">×</button>}
          <button type="submit" disabled={searchingAddress}>{searchingAddress ? 'Đang tìm…' : 'Tìm'}</button>
        </form>
        {suggestionsOpen && addressSearch.trim().length >= 2 && <div className="map-property-suggestions" id="map-property-suggestions" role="listbox" aria-label="Hồ sơ phù hợp">
          {propertySuggestions.length ? propertySuggestions.map((property) => <button
            key={property.code}
            type="button"
            role="option"
            aria-selected="false"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelectProperty(property)}
          >
            <span className="map-suggestion-code">{property.code}</span>
            <span className="map-suggestion-address">{property.address || 'Chưa có địa chỉ'}</span>
            <span className="map-suggestion-meta">{property.owner_name ? `Chủ hồ sơ: ${property.owner_name}` : 'Hồ sơ bất động sản'}</span>
          </button>) : placeSuggestions.length ? placeSuggestions.map((place, index) => <button
            key={`${place.lat}:${place.lon}:${index}`}
            type="button"
            role="option"
            aria-selected="false"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelectPlace(place)}
          >
            <span className="map-suggestion-code">Địa điểm {index + 1}</span>
            <span className="map-suggestion-address map-suggestion-place">{place.display_name}</span>
          </button>) : <p className="map-suggestion-fallback">Không thấy mã hoặc địa chỉ hồ sơ khớp. Nhấn <strong>Tìm</strong> để tra địa chỉ trên bản đồ.</p>}
          {propertySuggestions.length > 0 && <button type="button" className="map-suggestion-place-search" onMouseDown={(event) => event.preventDefault()} onClick={() => onAddressSubmit(null, true)}>Tìm địa chỉ này trên bản đồ ↗</button>}
        </div>}
      </div>
    </div>

    <div className="map-toolbar-part map-toolbar-filter-part">
      <select value={type} onChange={(event) => onTypeChange(event.target.value)} aria-label="Lọc loại hình đất">
        <option value="all">Tất cả loại hình</option>
        {Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>

    <div className="map-toolbar-part map-toolbar-advanced-filter-part" ref={filterBoxRef}>
      <button type="button" className={`map-filter-trigger${filterOpen ? ' is-open' : ''}${activeFilterCount > 0 ? ' has-active' : ''}`} aria-expanded={filterOpen} onClick={toggleFilterPopover}>
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5"><path d="M2 3.5h12l-4.5 5.3v3.7l-3 1.2V8.8L2 3.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
        <span>Bộ lọc</span>
        {activeFilterCount > 0 && <b className="map-filter-count">{activeFilterCount}</b>}
      </button>
      {filterOpen && <section className="map-filter-popover" aria-label="Bộ lọc bất động sản nâng cao">
        <header className="map-filter-popover-head">
          <div>
            <strong>Lọc bất động sản</strong>
            <span>Theo tiêu chí đăng bán, giấy tờ, diện tích & giá</span>
          </div>
          <button type="button" onClick={() => setFilterOpen(false)} aria-label="Đóng bộ lọc">×</button>
        </header>

        <div className="map-filter-grid">
          <label>
            <span>Trạng thái rao bán / giao dịch</span>
            <select value={listingFilter} onChange={(event) => onListingFilterChange(event.target.value)}>
              <option value="default">Đang hiển thị (chưa bán)</option>
              <option value="open">Mở bán</option>
              <option value="closed">Không bán</option>
              <option value="sold">Đã bán</option>
              {isAuthenticated && <option value="purchased">BĐS đã mua (của tôi)</option>}
              {isAuthenticated && <option value="posted">BĐS tôi đăng bán</option>}
              <option value="all">Tất cả trạng thái (gồm đã bán)</option>
            </select>
          </label>

          <label>
            <span>Tình trạng giấy tờ</span>
            <select value={documentFilter} onChange={(event) => onDocumentFilterChange(event.target.value)}>
              <option value="">Tất cả tình trạng</option>
              {DOCUMENT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>

          <label>
            <span>Loại bất động sản</span>
            <select value={type} onChange={(event) => onTypeChange(event.target.value)}>
              <option value="all">Tất cả loại hình</option>
              {Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>

          <label>
            <span>Tên chủ sở hữu</span>
            <input value={ownerFilter} onChange={(event) => onOwnerFilterChange(event.target.value)} placeholder="VD: Nguyễn Minh Anh" />
          </label>

          <div className="map-filter-range">
            <span>Diện tích (m²)</span>
            <div>
              <input type="number" min="0" step="1" placeholder="Từ m²" value={areaMin} onChange={(event) => onAreaMinChange(event.target.value)} aria-label="Diện tích tối thiểu" />
              <i>–</i>
              <input type="number" min="0" step="1" placeholder="Đến m²" value={areaMax} onChange={(event) => onAreaMaxChange(event.target.value)} aria-label="Diện tích tối đa" />
            </div>
          </div>

          <div className="map-filter-range">
            <span>Giá tham khảo (tỷ ₫)</span>
            <div>
              <input type="number" min="0" step="0.5" placeholder="Từ tỷ" value={priceMin} onChange={(event) => onPriceMinChange(event.target.value)} aria-label="Giá tối thiểu tỷ đồng" />
              <i>–</i>
              <input type="number" min="0" step="0.5" placeholder="Đến tỷ" value={priceMax} onChange={(event) => onPriceMaxChange(event.target.value)} aria-label="Giá tối đa tỷ đồng" />
            </div>
          </div>

          <div className="map-filter-presets wide">
            <span>Mức giá nhanh</span>
            <div>
              {PRICE_PRESETS.map((preset) => {
                const active = priceMin === preset.min && priceMax === preset.max;
                return <button type="button" key={preset.label} className={active ? 'is-active' : ''} onClick={() => { onPriceMinChange(preset.min); onPriceMaxChange(preset.max); }}>{preset.label}</button>;
              })}
            </div>
          </div>
        </div>

        <footer className="map-filter-popover-foot">
          <span className="map-filter-result-count"><strong>{resultCount}</strong> kết quả khớp</span>
          <div>
            <button type="button" className="map-filter-reset" onClick={onResetFilters} disabled={activeFilterCount === 0}>Đặt lại</button>
            <button type="button" className="map-filter-apply" onClick={() => setFilterOpen(false)}>Xem trên bản đồ</button>
          </div>
        </footer>
      </section>}
    </div>

    <div className="map-toolbar-part map-toolbar-radius-part">
      <div className="map-radius-filter">
        <button type="button" className={analysisMode ? 'is-picking' : ''} aria-pressed={analysisMode} onClick={onChooseRadiusCenter}>
          <span aria-hidden="true">⌖</span>{analysisMode ? 'Chọn điểm…' : analysisCenter ? 'Đổi tâm' : 'Chọn tâm'}
        </button>
        <select value={radiusKm ?? ''} disabled={!analysisCenter} onChange={(event) => onRadiusChange(event.target.value ? Number(event.target.value) : null)} aria-label="Chọn bán kính tìm kiếm" title={analysisCenter ? 'Chọn bán kính tìm kiếm' : 'Hãy chọn tâm trên bản đồ trước'}>
          <option value="">Bán kính</option>
          <option value="0.5">500 m</option>
          <option value="1">1 km</option>
          <option value="2">2 km</option>
          <option value="5">5 km</option>
        </select>
        {analysisCenter && <button type="button" className="map-radius-clear" onClick={onClearRadiusSearch} aria-label="Xóa tâm và bán kính" title="Xóa tâm và bán kính">×</button>}
      </div>
    </div>

    <div className="map-toolbar-part map-toolbar-filter-part">
      <select value={region} onChange={(event) => onRegionChange(event.target.value)} onKeyUp={(event) => { if (event.key === 'Enter') onCommitWard(); }} aria-label="Chọn xã hoặc phường">
        <option value="">Tất cả xã/phường</option>
        {regionOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>

    <div className="map-toolbar-part map-toolbar-profile-part">
      <AccountMenu onLogin={onLogin} onRegister={onRegister} />
    </div>
  </header>;
}
