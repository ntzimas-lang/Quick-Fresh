import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { supabase } from '../api.js';
import { tr } from '../i18n-gr.js';

const icon = (emoji, bg) => L.divIcon({ className: '', html: '<div style="background:' + bg + ';color:#fff;border-radius:50%;width:30px;height:30px;display:flex;align-items:center;justify-content:center;font-size:16px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">' + emoji + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? tr('μόλις τώρα') : m < 60 ? tr('πριν') + ' ' + m + ' ' + tr('λεπτά') : tr('πριν') + ' ' + Math.round(m / 60) + ' ' + tr('ώρες'); };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export default function DriverMapView({ active, canEdit }) {
  const el = useRef(null); const map = useRef(null); const layer = useRef(null);
  const [drivers, setDrivers] = useState([]);
  const [points, setPoints] = useState([]);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState('');
  const fitted = useRef(false);

  const loadD = async () => { const r = await supabase.from('driver_locations').select('*'); if (!r.error) setDrivers(r.data || []); else setMsg(tr('Σφάλμα φόρτωσης: ') + r.error.message); };
  const loadP = async () => { const r = await supabase.from('map_points').select('*').order('name'); if (!r.error) setPoints(r.data || []); };

  useEffect(() => {
    if (!active || map.current) return undefined;
    map.current = L.map(el.current).setView([37.98, 23.73], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    loadD(); loadP();
    const ch = supabase.channel('drv-map-' + Math.random().toString(36).slice(2, 6))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_locations' }, loadD)
      .subscribe();
    const t = setInterval(loadD, 30000);
    return () => { clearInterval(t); try { supabase.removeChannel(ch); } catch (e) { /* ignore */ } };
  }, [active]); // eslint-disable-line
  useEffect(() => { if (active && map.current) setTimeout(() => map.current.invalidateSize(), 100); }, [active]);

  useEffect(() => {
    if (!map.current) return;
    layer.current.clearLayers(); const pts = [];
    points.forEach((p) => {
      const m = L.marker([p.lat, p.lng], { icon: icon('🏬', '#2f5fb3') }).addTo(layer.current);
      const box = document.createElement('div'); box.innerHTML = '<b>' + esc(p.name) + '</b>';
      if (canEdit) { const b = document.createElement('button'); b.textContent = tr('Διαγραφή'); b.style.cssText = 'display:block;margin-top:6px'; b.onclick = async () => { if (window.confirm(tr('Διαγραφή σημείου;'))) { await supabase.from('map_points').delete().eq('id', p.id); loadP(); } }; box.appendChild(b); }
      m.bindPopup(box); pts.push([p.lat, p.lng]);
    });
    drivers.forEach((d) => {
      const stale = Date.now() - new Date(d.updated_at).getTime() > 10 * 60000;
      L.marker([d.lat, d.lng], { icon: icon('🚐', stale ? '#8a949e' : '#1d7a4c'), zIndexOffset: 1000 }).addTo(layer.current)
        .bindPopup('<b>' + esc(d.name || tr('Οδηγός')) + '</b><br>' + esc(ago(d.updated_at)));
      pts.push([d.lat, d.lng]);
    });
    if (!fitted.current && pts.length) { map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); fitted.current = true; }
  }, [drivers, points, canEdit]); // eslint-disable-line

  useEffect(() => {
    if (!map.current || !adding) return undefined;
    const h = async (e) => {
      setAdding(false);
      const name = window.prompt(tr('Όνομα σημείου;'));
      if (!name) return;
      const r = await supabase.from('map_points').insert({ id: 'p' + Date.now().toString(36), name: name.trim(), lat: e.latlng.lat, lng: e.latlng.lng });
      if (r.error) setMsg(tr('Σφάλμα αποθήκευσης: ') + r.error.message); else loadP();
    };
    map.current.once('click', h); map.current.getContainer().style.cursor = 'crosshair';
    return () => { map.current.off('click', h); map.current.getContainer().style.cursor = ''; };
  }, [adding]); // eslint-disable-line

  const focus = (d) => { map.current && map.current.setView([d.lat, d.lng], 15); };
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', padding: 12, boxSizing: 'border-box', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{tr('Χάρτης οδηγού')}</h2>
        {drivers.map((d) => <button key={d.user_id} className="btn-secondary" onClick={() => focus(d)}>🚐 {d.name || tr('Οδηγός')} · {ago(d.updated_at)}</button>)}
        {!drivers.length && <span style={{ fontSize: 12.5, color: '#6b7a72' }}>{tr('Δεν υπάρχει θέση οδηγού ακόμα. Εμφανίζεται όταν ο οδηγός ανοίξει την εφαρμογή και επιτρέψει την τοποθεσία.')}</span>}
        {canEdit && <button className={adding ? 'btn-primary' : 'btn-secondary'} style={{ marginLeft: 'auto' }} onClick={() => setAdding(!adding)}>{adding ? tr('Πάτα στον χάρτη…') : tr('+ Σημείο στον χάρτη')}</button>}
      </div>
      {msg && <div style={{ fontSize: 13, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px' }}>{msg}</div>}
      <div ref={el} style={{ flex: 1, minHeight: 360, borderRadius: 10, border: '1px solid #e4e9e6' }} />
    </div>
  );
}
