import React from 'react';
import AccountMenu from './AccountMenu.jsx';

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
  onSearchKeyDown,
  type,
  typeLabels,
  onTypeChange,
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
  return <header className="map-explorer-toolbar">
    <div className="map-toolbar-part map-toolbar-brand-part">
      <a className="map-explorer-brand" href="/" aria-label="GIS Chain - Bản đồ"><span className="map-brand-mark">GIS</span><strong>GIS·CHAIN</strong></a>
    </div>

    <div className="map-toolbar-part map-toolbar-search-part">
      <div className="map-search-box">
        <form className="map-address-search" onSubmit={onAddressSubmit}>
          <input
            value={addressSearch}
            onChange={(event) => onAddressSearchChange(event.target.value)}
            onFocus={onSearchFocus}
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
