import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Listing } from '../api';
import { priceText } from '../format';

// Карта: Leaflet + плитки OpenStreetMap (бесплатно, без ключа; для высокой нагрузки подключите
// собственного провайдера плиток — MapTiler / Stadia / Mapbox — достаточно сменить URL ниже).
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const short = (l: Listing) => {
  const p = l.currency === 'BYN' ? `${Math.round(l.price)} BYN` : `${l.currency === 'USD' ? '$' : '€'}${l.price >= 10000 ? Math.round(l.price / 1000) + 'k' : l.price}`;
  return p;
};

export function ListingsMap({ items, onSelect, hoverId, onBounds, fit = true }: {
  items: Listing[]; onSelect?: (id: number) => void; hoverId?: number | null; onBounds?: (b: string) => void; fit?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<number, L.Marker>());
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([53.7, 27.9], 7);
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTR }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    if (onBounds) m.on('moveend', () => { const b = m.getBounds(); onBounds(`${b.getSouth().toFixed(5)},${b.getWest().toFixed(5)},${b.getNorth().toFixed(5)},${b.getEast().toFixed(5)}`); });
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current; if (!m || !g) return;
    g.clearLayers(); markers.current.clear();
    const pts: L.LatLngTuple[] = [];
    for (const l of items) {
      if (l.lat == null || l.lng == null) continue;
      const icon = L.divIcon({ className: '', html: `<div class="pin ${l.promoted ? 'hot' : ''}" data-id="${l.id}">${short(l)}</div>`, iconSize: [0, 0] });
      const mk = L.marker([l.lat, l.lng], { icon }).addTo(g);
      mk.on('click', () => onSelect?.(l.id));
      markers.current.set(l.id, mk); pts.push([l.lat, l.lng]);
    }
    if (fit && pts.length && !fitted.current) { m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 15 }); fitted.current = true; }
    if (items.length === 1 && items[0].lat != null) m.setView([items[0].lat, items[0].lng!], 15);
  }, [items, onSelect, fit]);

  useEffect(() => {
    document.querySelectorAll('.pin.sel').forEach((n) => n.classList.remove('sel'));
    if (hoverId != null) document.querySelector(`.pin[data-id="${hoverId}"]`)?.classList.add('sel');
  }, [hoverId, items]);

  return <div ref={el} style={{ width: '100%', height: '100%' }} aria-label="Карта объявлений" />;
}

/** Выбор точки на карте кликом (форма объявления) */
export function PointPicker({ lat, lng, center, onPick }: { lat: number | null; lng: number | null; center: [number, number]; onPick: (lat: number, lng: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const mk = useRef<L.Marker | null>(null);
  const cb = useRef(onPick); cb.current = onPick;
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current).setView(lat != null && lng != null ? [lat, lng] : center, lat != null ? 16 : 12);
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTR }).addTo(m);
    m.on('click', (e) => cb.current(+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)));
    map.current = m;
    return () => { m.remove(); map.current = null; mk.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (lat == null || lng == null) { mk.current?.remove(); mk.current = null; return; }
    const icon = L.divIcon({ className: '', html: '<div class="pin sel" style="transform:translate(-50%,-100%)">Здесь</div>', iconSize: [0, 0] });
    if (!mk.current) mk.current = L.marker([lat, lng], { icon }).addTo(m); else mk.current.setLatLng([lat, lng]);
    m.setView([lat, lng], Math.max(m.getZoom(), 15));
  }, [lat, lng]);
  useEffect(() => { map.current?.setView(center, 12); }, [center[0], center[1]]); // eslint-disable-line
  return <div ref={el} style={{ width: '100%', height: '100%' }} />;
}
export { priceText };
