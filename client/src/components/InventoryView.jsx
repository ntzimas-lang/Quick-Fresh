import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Inventory } from '../inventoryApi.js';
import { isKg, isLt, r2, r3, monthKey, prevMonth, cmpCode, parseQty, totalOf, allTotals, labelsHtml } from '../inventoryUtils.js';
import jsBarcodeSrc from '../vendor/JsBarcode.all.min.js?raw';
import InventoryAdmin from './InventoryAdmin.jsx';
import { tr } from '../i18n-gr.js';

const eur = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });
const nf = new Intl.NumberFormat('el-GR', { maximumFractionDigits: 3 });
const inpS = { padding: '6px 8px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 14 };
const PAGE = 80;

// Γραμμή είδους: ένα πεδίο ή ΚΙΛ+ΓΡ / ΛΙΤ+ML
function ItemRow({ item, qty, locked, sub, prev, onCommit, inputRef }) {
  const kg = isKg(item.unit); const lt = isLt(item.unit); const two = kg || lt;
  const split = (q) => (q === undefined ? ['', ''] : (two ? [String(Math.floor(q)), String(Math.round((q - Math.floor(q)) * 1000))] : [String(q).replace('.', ','), '']));
  const [a, setA] = useState(split(qty)[0]); const [b, setB] = useState(split(qty)[1]);
  const focus = useRef(false);
  useEffect(() => { if (!focus.current) { const s = split(qty); setA(s[0]); setB(s[1]); } }, [qty]); // eslint-disable-line
  const commit = (av, bv) => {
    if (two) {
      const x = av.trim() === '' ? null : parseQty(av); const y = bv.trim() === '' ? null : parseQty(bv);
      if (x === null && y === null) return onCommit(item.code, null);
      if (Number.isNaN(x) || Number.isNaN(y)) return onCommit(item.code, NaN);
      return onCommit(item.code, r3((x || 0) + (y || 0) / 1000));
    }
    return onCommit(item.code, parseQty(av));
  };
  const done = qty !== undefined;
  const lbl = (u) => <span style={{ fontSize: 11, color: '#6b7a72' }}>{u}</span>;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderTop: '1px solid #eef1f4', background: done ? '#f1f8f3' : '#fff', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 220px', minWidth: 180 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{item.description}</div>
        <div style={{ fontSize: 11.5, color: '#6b7a72' }}>{item.code} · {item.unit}{item.price ? ' · ' + eur.format(item.price) : ''}</div>
        {sub && <div style={{ fontSize: 11.5, color: '#2f8f8a' }}>{sub}</div>}
      </div>
      {prev !== undefined && <div style={{ fontSize: 11.5, color: '#97a2b0' }} title={tr('Προηγούμενος μήνας')}>{tr('Προηγ.')}: {nf.format(prev)}</div>}
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input ref={inputRef} inputMode="decimal" disabled={locked} value={a} placeholder="0" style={{ ...inpS, width: 84, textAlign: 'right' }}
          onFocus={() => { focus.current = true; }} onChange={(e) => setA(e.target.value)}
          onBlur={() => { focus.current = false; commit(a, b); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(a, b); const n = e.currentTarget.closest('[data-row]'); const nx = n && n.nextElementSibling && n.nextElementSibling.querySelector('input'); if (nx) nx.focus(); else e.currentTarget.blur(); } }} />
        {two && lbl(kg ? tr('ΚΙΛ') : tr('ΛΙΤ'))}
        {two && <input inputMode="numeric" disabled={locked} value={b} placeholder="0" style={{ ...inpS, width: 70, textAlign: 'right' }}
          onFocus={() => { focus.current = true; }} onChange={(e) => setB(e.target.value)} onBlur={() => { focus.current = false; commit(a, b); }} />}
        {two && lbl(kg ? tr('ΓΡ') : 'ML')}
      </div>
    </div>
  );
}

function Scanner({ onCode, onClose }) {
  const [err, setErr] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode');
        const q = new Html5Qrcode('inv-scan'); ref.current = q;
        await q.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 260, height: 140 }, formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39] },
          (txt) => { if (!stopped) { stopped = true; onCode(txt); } }, () => {});
      } catch (e) { setErr((e && e.message) || String(e)); }
    })();
    return () => { stopped = true; const q = ref.current; if (q) q.stop().then(() => q.clear()).catch(() => {}); };
  }, []); // eslint-disable-line
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 14, width: 'min(92vw, 420px)' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>{tr('Σάρωση barcode')}</div>
        <div id="inv-scan" style={{ width: '100%', minHeight: 200 }} />
        {err && <div style={{ color: '#c0392b', fontSize: 13, marginTop: 6 }}>{tr('Σφάλμα κάμερας: ')}{err}</div>}
        <div style={{ marginTop: 10, textAlign: 'right' }}><button className="btn-secondary" onClick={onClose}>{tr('Κλείσιμο')}</button></div>
      </div>
    </div>
  );
}

// Σύνδεση άγνωστου barcode με κωδικό ERP
function LinkModal({ barcode, onLink, onClose }) {
  const [q, setQ] = useState(''); const [res, setRes] = useState([]); const [busy, setBusy] = useState(false);
  useEffect(() => { const h = setTimeout(async () => { if (q.trim().length < 2) { setRes([]); return; } setBusy(true); try { setRes(await Inventory.searchErp(q)); } catch (e) { setRes([]); } setBusy(false); }, 300); return () => clearTimeout(h); }, [q]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 14, width: 'min(94vw, 520px)', maxHeight: '86vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 700 }}>{tr('Άγνωστο barcode')}: {barcode}</div>
        <div style={{ fontSize: 12.5, color: '#6b7a72', margin: '4px 0 8px' }}>{tr('Βρες το είδος στον κατάλογο ERP για να συνδεθεί με το barcode. Η σύνδεση ισχύει για όλους και ελέγχεται από τον Super User.')}</div>
        <input autoFocus placeholder={tr('Κωδικός ή περιγραφή')} value={q} onChange={(e) => setQ(e.target.value)} style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} />
        {busy && <div style={{ color: '#97a2b0', fontSize: 12.5, marginTop: 6 }}>{tr('Φόρτωση…')}</div>}
        {res.map((x) => (
          <div key={x.code} style={{ display: 'flex', gap: 8, alignItems: 'center', borderTop: '1px solid #eef1f4', padding: '6px 0' }}>
            <div style={{ flex: 1, fontSize: 13 }}><b>{x.code}</b> · {x.description} <span style={{ color: '#6b7a72' }}>({x.unit})</span></div>
            <button className="btn-primary" onClick={() => onLink(x)}>{tr('Σύνδεση')}</button>
          </div>
        ))}
        <div style={{ marginTop: 10, textAlign: 'right' }}><button className="btn-secondary" onClick={onClose}>{tr('Ακύρωση')}</button></div>
      </div>
    </div>
  );
}

// Δημιουργία / επεξεργασία δωματίου
function RoomEditor({ room, items, onSave, onDelete, onClose }) {
  const [name, setName] = useState(room.name || '');
  const [neg, setNeg] = useState(!!room.neg);
  const [codes, setCodes] = useState(room.codes || []);
  const [q, setQ] = useState('');
  const byCode = useMemo(() => { const m = {}; items.forEach((i) => { m[i.code] = i; }); return m; }, [items]);
  const sel = new Set(codes);
  const cand = items.filter((i) => !sel.has(i.code) && (!q.trim() || (i.code + ' ' + i.description).toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 60);
  const move = (i, d) => { const c = codes.slice(); const j = i + d; if (j < 0 || j >= c.length) return; [c[i], c[j]] = [c[j], c[i]]; setCodes(c); };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 14, width: 'min(96vw, 640px)', maxHeight: '90vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>{room.isNew ? tr('Νέο δωμάτιο') : tr('Επεξεργασία δωματίου')}</div>
        <input autoFocus placeholder={tr('Όνομα δωματίου')} value={name} onChange={(e) => setName(e.target.value)} style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '8px 0', fontSize: 13 }}>
          <input type="checkbox" checked={neg} onChange={(e) => setNeg(e.target.checked)} /> {tr('Αφαιρετικό δωμάτιο (π.χ. καταστροφές μετά την απογραφή)')}
        </label>
        <div style={{ fontWeight: 600, fontSize: 13, margin: '8px 0 4px' }}>{tr('Είδη στο δωμάτιο (με τη σειρά του ραφιού)')} ({codes.length})</div>
        <div style={{ maxHeight: 190, overflow: 'auto', border: '1px solid #eef1f4', borderRadius: 6 }}>
          {codes.map((c, i) => (
            <div key={c} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '3px 8px', borderTop: i ? '1px solid #eef1f4' : 'none', fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{c} · {byCode[c] ? byCode[c].description : ''}</span>
              <button className="btn-secondary" style={{ padding: '0 8px', minHeight: 26 }} onClick={() => move(i, -1)}>↑</button>
              <button className="btn-secondary" style={{ padding: '0 8px', minHeight: 26 }} onClick={() => move(i, 1)}>↓</button>
              <button className="btn-secondary" style={{ padding: '0 8px', minHeight: 26 }} onClick={() => setCodes(codes.filter((x) => x !== c))}>✕</button>
            </div>
          ))}
          {!codes.length && <div style={{ padding: 8, color: '#97a2b0', fontSize: 12.5 }}>{tr('Δεν υπάρχουν είδη ακόμη.')}</div>}
        </div>
        <div style={{ fontWeight: 600, fontSize: 13, margin: '10px 0 4px' }}>{tr('Προσθήκη ειδών')}</div>
        <input placeholder={tr('Αναζήτηση')} value={q} onChange={(e) => setQ(e.target.value)} style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} />
        <div style={{ maxHeight: 170, overflow: 'auto', border: '1px solid #eef1f4', borderRadius: 6, marginTop: 4 }}>
          {cand.map((i) => (
            <div key={i.code} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '3px 8px', borderTop: '1px solid #eef1f4', fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{i.code} · {i.description}</span>
              <button className="btn-secondary" style={{ padding: '0 8px', minHeight: 26 }} onClick={() => setCodes([...codes, i.code])}>+</button>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
          <button className="btn-primary" disabled={!name.trim()} onClick={() => onSave({ ...room, name: name.trim(), neg, codes })}>{tr('Αποθήκευση')}</button>
          <button className="btn-secondary" onClick={onClose}>{tr('Ακύρωση')}</button>
          {!room.isNew && <button className="btn-danger" style={{ marginLeft: 'auto' }} onClick={onDelete}>{tr('Διαγραφή δωματίου')}</button>}
        </div>
      </div>
    </div>
  );
}

export default function InventoryView({ role, active }) {
  const isAdmin = role === 'super_user' || role === 'user';
  const canCount = isAdmin || role === 'driver';
  const [tab, setTab] = useState('count');
  const [locs, setLocs] = useState([]);
  const [loc, setLoc] = useState('');
  const [month, setMonth] = useState(monthKey());
  const [items, setItems] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [lines, setLines] = useState({});
  const [doneRooms, setDoneRooms] = useState([]);
  const [hdr, setHdr] = useState(null);
  const [prev, setPrev] = useState(null);
  const [bc, setBc] = useState({});
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [roomSel, setRoomSel] = useState(null);
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [scan, setScan] = useState(false);
  const [link, setLink] = useState(null);
  const [editRoom, setEditRoom] = useState(null);
  const [menu, setMenu] = useState(false);
  const loadedRef = useRef(false);
  const toastT = useRef(null);
  const say = (m) => { setToast(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), 3500); };

  const negRooms = useMemo(() => { const m = {}; rooms.forEach((r) => { if (r.neg) m[r.id] = true; }); return m; }, [rooms]);
  const locked = !!(hdr && hdr.done_at);
  const loadCount = useCallback(async () => {
    if (!loc) return;
    const c = await Inventory.count(loc, month);
    const l = {}; c.lines.forEach((x) => { (l[x.room_id] = l[x.room_id] || {})[x.code] = Number(x.qty); });
    setLines(l); setDoneRooms(c.done); setHdr(c.hdr);
  }, [loc, month]);

  // αρχική φόρτωση
  useEffect(() => {
    if (!active || loadedRef.current) return; loadedRef.current = true;
    (async () => {
      try {
        const [ls, st, bcs] = await Promise.all([Inventory.locations(), Inventory.settings().catch(() => ({})), Inventory.barcodes().catch(() => [])]);
        setLocs(ls); setSettings(st);
        const m = {}; bcs.forEach((b) => { m[b.barcode] = b.code; }); setBc(m);
        let last = ''; try { last = localStorage.getItem('qf_inv_loc') || ''; } catch (e) { /* ignore */ }
        setLoc(ls.find((x) => x.id === last) ? last : (ls[0] ? ls[0].id : ''));
      } catch (e) { say(tr('Σφάλμα φόρτωσης: ') + (e.message || e)); }
      setLoading(false);
    })();
  }, [active]); // eslint-disable-line

  // φόρτωση καταστήματος / μήνα
  useEffect(() => {
    if (!loc) return;
    (async () => {
      try {
        setLoading(true); setRoomSel(null); setQ(''); setCat(''); setShown(PAGE);
        try { localStorage.setItem('qf_inv_loc', loc); } catch (e) { /* ignore */ }
        const [it, rs] = await Promise.all([Inventory.storeItems(loc), Inventory.rooms(loc)]);
        it.sort((a, b) => cmpCode(a.code, b.code)); setItems(it); setRooms(rs);
        await loadCount();
        const usePrev = (settings.prevLocs || []).includes(loc);
        if (usePrev) { const rn = {}; rs.forEach((r) => { if (r.neg) rn[r.id] = true; }); setPrev(await Inventory.prevTotals(loc, prevMonth(month), rn)); } else setPrev(null);
      } catch (e) { say(tr('Σφάλμα φόρτωσης: ') + (e.message || e)); }
      setLoading(false);
    })();
  }, [loc, month, settings]); // eslint-disable-line

  // ζωντανός συγχρονισμός
  useEffect(() => {
    if (!loc || !active) return undefined;
    let t = null;
    const un = Inventory.subscribe(loc, month, () => { clearTimeout(t); t = setTimeout(() => { loadCount().catch(() => {}); }, 600); });
    return () => { clearTimeout(t); un(); };
  }, [loc, month, active, loadCount]);

  const totals = useMemo(() => allTotals(lines, negRooms), [lines, negRooms]);
  const byCode = useMemo(() => { const m = {}; items.forEach((i) => { m[i.code] = i; }); return m; }, [items]);
  const counted = useMemo(() => { const s = new Set(); Object.values(lines).forEach((o) => Object.keys(o).forEach((c) => s.add(c))); return s.size; }, [lines]);
  const value = useMemo(() => r2(Object.entries(totals).reduce((a, [c, q]) => a + q * ((byCode[c] && byCode[c].price) || 0), 0)), [totals, byCode]);

  const room = roomSel ? rooms.find((r) => r.id === roomSel) : null;
  const base = useMemo(() => (room ? room.codes.map((c) => byCode[c]).filter(Boolean) : items), [room, items, byCode]);
  const cats = useMemo(() => { const m = new Map(); base.forEach((x) => m.set(x.category || '—', (m.get(x.category || '—') || 0) + 1)); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [base]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return base.filter((x) => (!cat || (x.category || '—') === cat)
      && (!s || (x.code + ' ' + x.description).toLowerCase().includes(s) || bc[q.trim()] === x.code));
  }, [base, q, cat, bc]);

  async function commit(code, qty) {
    if (locked) return;
    const rid = roomSel || '_';
    if (Number.isNaN(qty)) { say(tr('Μη έγκυρη ποσότητα. Γράψε αριθμό ή πράξη, π.χ. 12+6*2.')); return; }
    const cur = (lines[rid] || {})[code];
    if ((qty === null && cur === undefined) || qty === cur) return;
    const nl = { ...lines, [rid]: { ...(lines[rid] || {}) } };
    if (qty === null) delete nl[rid][code]; else nl[rid][code] = qty;
    if (totalOf(code, nl, negRooms) < 0) { say(tr('Το σύνολο του είδους δεν μπορεί να βγει αρνητικό.')); setLines({ ...lines }); return; }
    setLines(nl);
    try { await Inventory.setLine(loc, month, rid, code, qty); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); loadCount().catch(() => {}); }
  }

  async function toggleRoomDone(rid, on) {
    setDoneRooms(on ? [...doneRooms, rid] : doneRooms.filter((x) => x !== rid));
    try { await Inventory.setRoomDone(loc, month, rid, on); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); loadCount().catch(() => {}); }
  }
  async function finish() {
    const pending = rooms.filter((r) => !doneRooms.includes(r.id)).length;
    const msg = tr('Να ολοκληρωθεί η απογραφή του μήνα;') + (pending ? '\n' + tr('Υπάρχουν δωμάτια που δεν έχουν σημειωθεί ως ολοκληρωμένα: ') + pending : '') + '\n' + tr('Μετά το κλείσιμο δεν γίνονται αλλαγές. Μόνο ο Super User μπορεί να το ανοίξει ξανά.');
    if (!window.confirm(msg)) return;
    try { await Inventory.finish(loc, month); await loadCount(); say(tr('Η απογραφή ολοκληρώθηκε.')); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function reopen() {
    if (!window.confirm(tr('Να ανοίξει ξανά η απογραφή;'))) return;
    try { await Inventory.reopen(loc, month); await loadCount(); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }

  async function saveRoom(r) {
    try {
      const id = r.isNew ? Inventory.newId() : r.id;
      const pos = r.isNew ? rooms.length : rooms.findIndex((x) => x.id === r.id);
      await Inventory.saveRoom(loc, { id, name: r.name, neg: r.neg, codes: r.codes }, pos);
      setRooms(await Inventory.rooms(loc)); setEditRoom(null); if (r.isNew) setRoomSel(id);
    } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function delRoom(r) {
    if (!window.confirm(tr('Διαγραφή του δωματίου; Θα σβηστούν οι ποσότητές του στον τρέχοντα μήνα.'))) return;
    try { await Inventory.deleteRoom(loc, r.id, month); setRooms(await Inventory.rooms(loc)); setEditRoom(null); setRoomSel(null); await loadCount(); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }

  function handleCode(raw) {
    const code = String(raw || '').trim(); if (!code) return;
    setScan(false);
    const erpCode = bc[code] || (byCode[code] ? code : null);
    if (erpCode) { setRoomSel(null); setCat(''); setQ(erpCode); say((byCode[erpCode] ? byCode[erpCode].description : erpCode)); return; }
    setLink(code);
  }
  async function doLink(x) {
    try {
      await Inventory.addBarcode(link, x.code, loc, 'scan');
      setBc({ ...bc, [link]: x.code }); setLink(null);
      if (!byCode[x.code]) say(tr('Το είδος δεν είναι στη λίστα του καταστήματος. Ζήτησε από τον Super User να το προσθέσει.'));
      else { setRoomSel(null); setCat(''); setQ(x.code); say(tr('Το barcode συνδέθηκε.')); }
    } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }

  async function exportXlsx() {
    setMenu(false);
    const rows = Object.entries(totals).map(([c, qv]) => [byCode[c], qv]).filter((r) => r[0]).sort((a, b) => cmpCode(a[0].code, b[0].code));
    if (!rows.length) { say(tr('Δεν υπάρχουν μετρήσεις ακόμη')); return; }
    const XLSX = await import('xlsx'); const lname = (locs.find((l) => l.id === loc) || {}).name || '';
    const head = [tr('Κατάστημα'), tr('Κωδικός'), tr('Περιγραφή'), tr('ΜΜ'), tr('Ποσότητα'), tr('Τιμή κόστους (€)'), tr('Αξία (€)'), tr('Κατηγορία')];
    const body = rows.map(([x, qv]) => [lname, x.code, x.description, x.unit, qv, x.price || 0, r2(qv * (x.price || 0)), x.category]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body, [], ['', '', '', '', '', tr('ΣΥΝΟΛΟ ΑΞΙΑ'), r2(body.reduce((a, r) => a + r[6], 0))]]);
    ws['!cols'] = [{ wch: 26 }, { wch: 10 }, { wch: 42 }, { wch: 6 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 26 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, month);
    const rr = [];
    Object.keys(lines).forEach((rid) => {
      const rn = rid === '_' ? tr('Χωρίς δωμάτιο') : ((rooms.find((r) => r.id === rid) || {}).name || tr('Διαγραμμένο δωμάτιο'));
      Object.entries(lines[rid]).forEach(([c, qv]) => { const x = byCode[c]; if (x) { const v = (negRooms[rid] ? -1 : 1) * qv; rr.push([rn, x.code, x.description, x.unit, v, r2(v * (x.price || 0))]); } });
    });
    if (rr.some((r) => r[0] !== tr('Χωρίς δωμάτιο'))) {
      rr.sort((a, b) => a[0].localeCompare(b[0], 'el') || cmpCode(a[1], b[1]));
      const ws2 = XLSX.utils.aoa_to_sheet([[tr('Δωμάτιο'), tr('Κωδικός'), tr('Περιγραφή'), tr('ΜΜ'), tr('Ποσότητα'), tr('Αξία (€)')], ...rr]);
      XLSX.utils.book_append_sheet(wb, ws2, tr('Ανά δωμάτιο').slice(0, 31));
    }
    XLSX.writeFile(wb, 'apografi-' + lname.replace(/[^\p{L}\p{N}]+/gu, '-') + '-' + month + '.xlsx');
    say(rows.length + ' ' + tr('είδη') + ' · ' + eur.format(value));
  }
  function printLabels() {
    setMenu(false);
    let sections = [];
    if (room) sections = [[room.name, list]];
    else if (rooms.length) {
      rooms.forEach((r) => { const xs = r.codes.map((c) => byCode[c]).filter(Boolean); if (xs.length) sections.push([r.name, xs]); });
      const inRoom = new Set(rooms.flatMap((r) => r.codes)); const rest = items.filter((x) => !inRoom.has(x.code)); if (rest.length) sections.push(['', rest]);
    } else sections = [['', list]];
    if (!sections.length) { say(tr('Δεν υπάρχουν είδη για ετικέτες')); return; }
    const html = labelsHtml((locs.find((l) => l.id === loc) || {}).name || '', sections, jsBarcodeSrc, { title: tr('Ετικέτες ραφιού'), labels: tr('ετικέτες') });
    const w = window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank'); if (!w) say(tr('Επέτρεψε τα αναδυόμενα παράθυρα για να ανοίξουν οι ετικέτες.'));
  }

  const usePrev = prev !== null;
  const subText = (code) => {
    const parts = [];
    rooms.forEach((r) => { const v = (lines[r.id] || {})[code]; if (v !== undefined) parts.push((r.neg ? tr('Αφαίρεση') + ' ' : '') + r.name + ' ' + (r.neg ? '−' : '') + nf.format(v)); });
    const u = (lines._ || {})[code]; if (u !== undefined && parts.length) parts.push(tr('Χωρίς δωμάτιο') + ' ' + nf.format(u));
    return parts.length ? tr('Σύνολο') + ' ' + nf.format(totals[code] || 0) + ': ' + parts.join(' · ') : '';
  };
  const nav = (id, label) => <button key={id} className={tab === id ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(id)}>{label}</button>;

  if (!canCount && !isAdmin) {
    return <div style={{ padding: 24, color: '#6b7a72' }}>{tr('Δεν έχεις πρόσβαση στην Απογραφή.')}</div>;
  }
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 16, paddingBottom: 80, background: '#f9fafb', boxSizing: 'border-box' }}>
      <div className="card" style={{ padding: 14 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{tr('Απογραφή')}</h2>
          {isAdmin && <div style={{ display: 'flex', gap: 6 }}>{nav('count', tr('Καταμέτρηση'))}{nav('admin', tr('Διαχείριση'))}</div>}
          {toast && <div style={{ marginLeft: 'auto', background: '#16233f', color: '#fff', fontSize: 12.5, padding: '5px 10px', borderRadius: 8 }}>{toast}</div>}
        </div>

        {tab === 'admin' && isAdmin && <InventoryAdmin role={role} locs={locs} setLocs={setLocs} settings={settings} setSettings={setSettings} onReloadCount={() => { setSettings({ ...settings }); }} />}

        {tab === 'count' && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
              <select style={inpS} value={loc} onChange={(e) => setLoc(e.target.value)}>
                {locs.map((l) => <option key={l.id} value={l.id}>{l.kind === 'warehouse' ? '▣ ' : ''}{l.name}</option>)}
              </select>
              <input type="month" style={inpS} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              <span style={{ fontSize: 12.5, color: '#6b7a72' }}>{tr('Κωδικοί')}: <b>{items.length}</b> · {tr('Μετρημένα')}: <b>{counted}</b> · {tr('Αξία')}: <b>{eur.format(value)}</b></span>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, position: 'relative' }}>
                <button className="btn-secondary" onClick={() => setMenu(!menu)}>{tr('Αρχεία')} ▾</button>
                {menu && (
                  <div style={{ position: 'absolute', right: 0, top: 40, background: '#fff', border: '1px solid #e4e9e6', borderRadius: 8, zIndex: 20, minWidth: 220, boxShadow: '0 4px 14px rgba(0,0,0,.12)' }}>
                    <button className="btn-secondary" style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none' }} onClick={printLabels}>{tr('Ετικέτες ραφιού (barcode)')}</button>
                    <button className="btn-secondary" style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none' }} onClick={exportXlsx}>{tr('Λήψη Excel')}</button>
                  </div>
                )}
                {!locked && <button className="btn-primary" onClick={finish}>{tr('Ολοκλήρωση απογραφής')}</button>}
              </div>
            </div>

            {locked && (
              <div style={{ background: '#eaf5ee', border: '1px solid #bfe0c9', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
                {tr('Η απογραφή είναι ολοκληρωμένη')} ({new Date(hdr.done_at).toLocaleString(tr('el-GR'))}). {tr('Δεν γίνονται αλλαγές.')}
                {role === 'super_user' && <button className="btn-secondary" style={{ marginLeft: 'auto' }} onClick={reopen}>{tr('Άνοιγμα ξανά')}</button>}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <button className={roomSel === null ? 'btn-primary' : 'btn-secondary'} style={roomSel === null ? { background: '#2b2f36' } : {}} onClick={() => setRoomSel(null)}>{tr('Όλα')}</button>
              {rooms.map((r) => {
                const dn = doneRooms.includes(r.id);
                const st = { padding: '6px 12px', borderRadius: 6, fontSize: 13, cursor: 'pointer', border: r.neg ? '1px dashed #2b2f36' : '1px solid ' + (dn ? '#2f8f8a' : '#e6a0b0'), background: roomSel === r.id ? '#2f8f8a' : (dn ? '#e3f3ee' : '#fdecef'), color: roomSel === r.id ? '#fff' : '#2b2f36' };
                return <button key={r.id} style={st} onClick={() => setRoomSel(r.id)}>{r.neg ? '− ' : ''}{r.name}{dn ? ' ✓' : ''}</button>;
              })}
              <button className="btn-secondary" onClick={() => setEditRoom({ isNew: true, name: '', neg: false, codes: [] })}>+ {tr('Δωμάτιο')}</button>
              {rooms.length > 0 && <span style={{ fontSize: 12.5, color: '#6b7a72' }}>{tr('Δωμάτια')} {doneRooms.filter((d) => rooms.some((r) => r.id === d)).length}/{rooms.length}</span>}
              {room && (
                <>
                  <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
                    <input type="checkbox" disabled={locked} checked={doneRooms.includes(room.id)} onChange={(e) => toggleRoomDone(room.id, e.target.checked)} /> {tr('Ολοκληρώθηκε')}
                  </label>
                  <button className="btn-secondary" onClick={() => setEditRoom({ ...room })}>{tr('Επεξεργασία δωματίου')}</button>
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <input placeholder={tr('Κωδικός, περιγραφή ή barcode')} value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && !list.length) handleCode(q); }} style={{ ...inpS, flex: '1 1 220px', minWidth: 180 }} />
              <select style={inpS} value={cat} onChange={(e) => { setCat(e.target.value); setShown(PAGE); }}>
                <option value="">{tr('Όλες οι κατηγορίες')}</option>{cats.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}
              </select>
              <button className="btn-secondary" onClick={() => setScan(true)}>{tr('Σάρωση')}</button>
            </div>

            {loading && <div style={{ color: '#97a2b0', padding: 10 }}>{tr('Φόρτωση…')}</div>}
            {!loading && !items.length && <div style={{ color: '#6b7a72', fontSize: 13, padding: 10, background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 8 }}>{tr('Δεν υπάρχει λίστα ειδών για αυτό το κατάστημα. Ο Super User τη φορτώνει από τη Διαχείριση.')}</div>}
            {!loading && items.length > 0 && (
              <div style={{ border: '1px solid #e4e9e6', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
                {list.slice(0, shown).map((x) => (
                  <div key={x.code} data-row>
                    <ItemRow item={x} qty={(lines[roomSel || '_'] || {})[x.code]} locked={locked} sub={subText(x.code)} prev={usePrev ? (prev[x.code] || 0) : undefined} onCommit={commit} />
                  </div>
                ))}
                {!list.length && <div style={{ padding: 12, color: '#97a2b0', fontSize: 13 }}>{tr('Δεν βρέθηκαν είδη.')}{q.trim() && <> <button className="btn-secondary" onClick={() => handleCode(q)}>{tr('Σύνδεση ως barcode')}</button></>}</div>}
                {list.length > shown && <div style={{ padding: 10, textAlign: 'center' }}><button className="btn-secondary" onClick={() => setShown(shown + PAGE)}>{tr('Εμφάνιση περισσότερων')} ({list.length - shown})</button></div>}
              </div>
            )}
            {roomSel === null && rooms.length > 0 && <div style={{ fontSize: 11.5, color: '#97a2b0', marginTop: 6 }}>{tr('Στην προβολή «Όλα» η ποσότητα που γράφεις αφορά «Χωρίς δωμάτιο». Για μέτρηση ανά δωμάτιο, διάλεξε το δωμάτιο.')}</div>}
          </>
        )}
      </div>
      {scan && <Scanner onCode={handleCode} onClose={() => setScan(false)} />}
      {link && <LinkModal barcode={link} onLink={doLink} onClose={() => setLink(null)} />}
      {editRoom && <RoomEditor room={editRoom} items={items} onSave={saveRoom} onDelete={() => delRoom(editRoom)} onClose={() => setEditRoom(null)} />}
    </div>
  );
}
