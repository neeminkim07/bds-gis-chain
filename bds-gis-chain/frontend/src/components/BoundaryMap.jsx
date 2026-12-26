import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

const coordinatesOf = shape => {
  const rings = shape?.type === 'Polygon' ? shape.coordinates
    : shape?.type === 'MultiPolygon' && shape.coordinates?.length === 1 ? shape.coordinates[0] : [];
  return rings?.length === 1 ? rings[0].slice(0, -1).map(([lng, lat]) => [lat, lng]) : [];
};
const polygonOf = points => ({ type: 'Polygon', coordinates: [[
  ...points.map(([lat, lng]) => [lng, lat]), [points[0][1], points[0][0]],
]] });

export default function BoundaryMap({ boundary, initialPoint, focusPoint, focusFeature, highlightRoad, onChange }) {
  const node = useRef(null), map = useRef(null), drawing = useRef(null), searchLayer = useRef(null);
  const initial = useRef(boundary);
  const [shape, setShape] = useState(boundary || null);
  const [points, setPoints] = useState(() => coordinatesOf(boundary));
  const [mode, setMode] = useState(boundary ? 'view' : 'draw');
  const modeRef = useRef(mode), changeRef = useRef(onChange);
  modeRef.current = mode;
  changeRef.current = onChange;

  useEffect(() => {
    if (!node.current) return undefined;
    const point = initialPoint?.coordinates;
    const instance = L.map(node.current, { scrollWheelZoom: false })
      .setView(point ? [point[1], point[0]] : [21.0285, 105.8542], point ? 17 : 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(instance);
    map.current = instance;
    drawing.current = L.layerGroup().addTo(instance);
    if (initial.current) {
      const bounds = L.geoJSON(initial.current).getBounds();
      if (bounds.isValid()) instance.fitBounds(bounds, { padding: [32, 32], maxZoom: 18 });
    }
    instance.on('click', event => {
      if (modeRef.current === 'draw') setPoints(current => [...current, [event.latlng.lat, event.latlng.lng]]);
    });
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(node.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = drawing.current = searchLayer.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !drawing.current) return;
    const layer = drawing.current;
    layer.clearLayers();
    const style = { color: '#087957', weight: 3, fillColor: '#20a77c', fillOpacity: 0.23 };
    if (mode === 'view' && shape) L.geoJSON(shape, { style, interactive: false }).addTo(layer);
    else if (points.length > 1) {
      (points.length >= 3 ? L.polygon(points, style) : L.polyline(points, style)).addTo(layer);
    }
    if (mode === 'view' && (!shape || !coordinatesOf(shape).length)) return;
    points.forEach((position, index) => {
      const marker = L.marker(position, {
        draggable: true, bubblingMouseEvents: false,
        icon: L.divIcon({ className: 'listing-vertex', html: '<span></span>', iconSize: [20, 20], iconAnchor: [10, 10] }),
      }).addTo(layer);
      marker.on('dragend', event => {
        const p = event.target.getLatLng();
        const next = points.map((v, i) => i === index ? [p.lat, p.lng] : v);
        setPoints(next);
        if (mode === 'view') {
          const updated = polygonOf(next);
          setShape(updated);
          changeRef.current(updated);
        }
      });
    });
  }, [points, shape, mode]);

  useEffect(() => {
    if (!map.current || !focusFeature?.geometry || focusPoint) return;
    const bounds = L.geoJSON(focusFeature).getBounds();
    if (bounds.isValid()) map.current.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
  }, [focusFeature, focusPoint]);

  useEffect(() => {
    if (!map.current) return;
    searchLayer.current?.remove();
    searchLayer.current = null;
    if (!focusPoint?.coordinates) return;
    const [lng, lat] = focusPoint.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    const geometry = highlightRoad?.geometry;
    if (geometry && ['LineString', 'MultiLineString'].includes(geometry.type)) {
      searchLayer.current = L.geoJSON(geometry, { style: { color: '#e8a323', weight: 6 }, interactive: false }).addTo(map.current);
      const bounds = searchLayer.current.getBounds();
      if (bounds.isValid()) map.current.fitBounds(bounds, { padding: [32, 32], maxZoom: 17 });
    } else {
      searchLayer.current = L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#db9620', fillOpacity: 1 }).addTo(map.current);
      map.current.setView([lat, lng], 17);
    }
  }, [focusPoint, highlightRoad]);

  function startOver() {
    setPoints([]); setShape(null); setMode('draw'); changeRef.current(null);
  }
  function finish() {
    if (points.length < 3) return;
    const next = polygonOf(points);
    setShape(next); setMode('view'); changeRef.current(next);
  }
  return <div className="listing-boundary-map">
    <div className="listing-boundary-toolbar">
      <div><strong>Ranh giới thửa đất</strong><small>{mode === 'draw' ? 'Bấm từng góc thửa trên bản đồ, sau đó hoàn tất.' : coordinatesOf(shape).length ? 'Kéo các điểm để điều chỉnh ranh giới.' : 'Ranh giới gồm nhiều phần. Chọn Vẽ lại để thay thế.'}</small></div>
      <div className="listing-boundary-actions">
        {mode === 'draw' ? <>
          <button type="button" disabled={!points.length} onClick={() => setPoints(p => p.slice(0, -1))}>Hoàn tác</button>
          <button type="button" disabled={points.length < 3} onClick={finish}>Hoàn tất</button>
        </> : <button type="button" onClick={startOver}>Vẽ lại</button>}
      </div>
    </div>
    <div ref={node} className="listing-map-picker" aria-label="Bản đồ vẽ ranh giới thửa đất" />
    <small className="listing-boundary-hint">{mode === 'draw' ? `Đã đặt ${points.length} điểm · Cần ít nhất 3 điểm` : 'Ranh giới đã khép kín · Vẽ lại để thay toàn bộ ranh giới'}</small>
  </div>;
}
