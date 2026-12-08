import React, { useEffect, useMemo, useState } from 'react';
import { Inventory } from '../inventoryApi.js';
import { monthKey, cmpCode } from '../inventoryUtils.js';
import { tr } from '../i18n-gr.js';

const eur = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });
const inpS = { padding: '6px 8px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 13.5 };
const norm = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9Α-Ω]/g, '');

function Section({ title, children, open }) {
  return (
    <details open={open} style={{ border: '1px solid #e4e9e6', borderRadius: 8, marginBottom: 10, background: '#fff' }}>
      <summary style={{ cursor: 'pointer', padding: '8px 12px', fontWeight: 700, fontSize: 14 }}>{title}</summary>
      <div style={{ padding: '4px 12px 12px' }}>{children}</div>
    </details>
  );
}

async function readSheet(file) {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
}
const findCol = (head, ...keys) => head.findIndex((h) => keys.some((k) => norm(h).includes(norm(k))));
const num = (v) => { if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

function ConsRow({ item, onSave, onDelete, onAll }) {
  const [cd, setCd] = useState(item.code);
  const [d, setD] = useState(item.description); const [u, setU] = useState(item.unit || 'ΤΕΜ'); const [p, setP] = useState(String(item.price || '').replace('.', ','));
  const price = parseFloat(String(p).replace(',', '.')) || 0;
  const dirty = cd.trim() !== item.code || d !== item.description || u !== (item.unit || 'ΤΕΜ') || price !== Number(item.price || 0);
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '4px 0', borderTop: '1px solid #eef1f4' }}>
      <input value={cd} onChange={(e) => setCd(e.target.value)} style={{ ...inpS, width: 100 }} />
      <input value={d} onChange={(e) => setD(e.target.value)} style={{ ...inpS, flex: '1 1 180px' }} />
      <select style={inpS} value={u} onChange={(e) => setU(e.target.value)}>{['ΤΕΜ', 'ΚΙΛ', 'ΛΙΤ', 'ΠΑΚ'].map((x) => <option key={x} value={x}>{x}</option>)}</select>
      <input inputMode="decimal" placeholder="€" value={p} onChange={(e) => setP(e.target.value)} style={{ ...inpS, width: 80 }} />
      {dirty && <button className="btn-primary" style={{ minHeight: 28 }} disabled={!d.trim() || !cd.trim()} onClick={() => onSave(item.code, { description: d.trim(), unit: u, price }, cd.trim())}>{tr('Αποθήκευση')}</button>}
      <button className="btn-secondary" style={{ minHeight: 28 }} onClick={() => onAll(item.code)}>{tr('Σε όλα τα σημεία')}</button>
      <button className="btn-secondary" style={{ minHeight: 28 }} onClick={() => onDelete(item)}>✕</button>
    </div>
  );
}

export default function InventoryAdmin({ role, locs, setLocs, settings, setSettings }) {
  const isSuper = role === 'super_user';
  const [msg, setMsg] = useState('');
  const [month, setMonth] = useState(monthKey());
  const [status, setStatus] = useState(null);
  const [bcs, setBcs] = useState([]);
  const [erpN, setErpN] = useState(null);
  const [listCounts, setListCounts] = useState({});
  const [busy, setBusy] = useState('');
  const [newLoc, setNewLoc] = useState({ name: '', kind: 'store' });
  // λίστα ειδών
  const [listLoc, setListLoc] = useState('');
  const [listItems, setListItems] = useState([]);
  const [q, setQ] = useState(''); const [res, setRes] = useState([]);
  // εισαγωγή λιστών καταστημάτων
  const [lp, setLp] = useState(null);
  // αναλώσιμα / μη πωλούμενα
  const [consList, setConsList] = useState([]);
  const [cons, setCons] = useState({ code: '', description: '', unit: 'ΤΕΜ', price: '', target: '__all__' });

  const say = (m) => setMsg(m);
  const lname = (id) => (locs.find((l) => l.id === id) || {}).name || id;

  async function refreshStatus() {
    try { setStatus(await Inventory.status(month)); } catch (e) { say(tr('Σφάλμα φόρτωσης: ') + (e.message || e)); }
  }
  useEffect(() => { refreshStatus(); }, [month]); // eslint-disable-line
  const loadCons = () => Inventory.listConsumables().then(setConsList).catch(() => {});
  useEffect(() => { loadCons(); }, []); // eslint-disable-line
  useEffect(() => { Inventory.barcodes().then(setBcs).catch(() => {}); Inventory.erpCount().then(setErpN).catch(() => {}); Inventory.countStoreItems().then(setListCounts).catch(() => {}); }, []);
  useEffect(() => { if (!listLoc && locs[0]) setListLoc(locs[0].id); }, [locs]); // eslint-disable-line
  useEffect(() => { if (listLoc) Inventory.storeItems(listLoc).then((x) => setListItems(x.sort((a, b) => cmpCode(a.code, b.code)))).catch(() => {}); }, [listLoc]);
  useEffect(() => { const h = setTimeout(async () => { if (q.trim().length < 2) { setRes([]); return; } try { setRes(await Inventory.searchErp(q)); } catch (e) { setRes([]); } }, 300); return () => clearTimeout(h); }, [q]);

  const statRows = useMemo(() => locs.map((l) => {
    const h = status && status.hdr.find((x) => x.location_id === l.id); const v = status && status.vals.find((x) => x.location_id === l.id);
    return { l, done: h && h.done_at, items: v ? Number(v.items) : 0, value: v ? Number(v.value) : 0 };
  }), [locs, status]);

  async function reopen(id) {
    if (!window.confirm(tr('Να ανοίξει ξανά η απογραφή;'))) return;
    try { await Inventory.reopen(id, month); await refreshStatus(); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function bcAct(b, ok) {
    try { if (ok) await Inventory.verifyBarcode(b.barcode); else await Inventory.deleteBarcode(b.barcode); setBcs(await Inventory.barcodes()); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function addItem(x) {
    try { await Inventory.setStoreItems(listLoc, [x.code], 'merge'); setListItems([...listItems.filter((i) => i.code !== x.code), x].sort((a, b) => cmpCode(a.code, b.code))); Inventory.countStoreItems().then(setListCounts); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function delItem(x) {
    try { await Inventory.removeStoreItem(listLoc, x.code); setListItems(listItems.filter((i) => i.code !== x.code)); Inventory.countStoreItems().then(setListCounts); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function copyList(fromId) {
    if (!fromId || !window.confirm(tr('Αντιγραφή της λίστας από το επιλεγμένο κατάστημα; Τα υπάρχοντα είδη διατηρούνται.'))) return;
    try { const src = await Inventory.storeItems(fromId); await Inventory.setStoreItems(listLoc, src.map((x) => x.code), 'merge'); setListItems((await Inventory.storeItems(listLoc)).sort((a, b) => cmpCode(a.code, b.code))); Inventory.countStoreItems().then(setListCounts); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }

  async function importErp(file) {
    if (!file) return;
    setBusy(tr('Ανάγνωση αρχείου…'));
    try {
      const rows = await readSheet(file); const head = rows[0] || [];
      const c = { code: findCol(head, 'Κωδικός'), desc: findCol(head, 'Περιγραφή'), unit: findCol(head, 'ΜΜ'), price: findCol(head, 'Τιμή'), cat: findCol(head, 'Κατηγορία'), sub: findCol(head, 'Υποκατηγορία') };
      if (c.code < 0 || c.desc < 0) throw new Error(tr('Δεν βρέθηκαν οι στήλες Κωδικός και Περιγραφή.'));
      const seen = new Set(); const out = [];
      rows.slice(1).forEach((r) => {
        const code = String(r[c.code]).trim(); if (!code || seen.has(code)) return; seen.add(code);
        out.push({ code, description: String(r[c.desc]).trim(), unit: c.unit >= 0 ? String(r[c.unit]).trim() : '', price: c.price >= 0 ? num(r[c.price]) : 0, category: c.cat >= 0 ? String(r[c.cat]).trim() : '', subcategory: c.sub >= 0 ? String(r[c.sub]).trim() : '', updated_at: new Date().toISOString() });
      });
      await Inventory.importErp(out, (n) => setBusy(tr('Εισαγωγή…') + ' ' + n + '/' + out.length));
      setErpN(await Inventory.erpCount()); say(out.length + ' ' + tr('είδη ERP ενημερώθηκαν.'));
    } catch (e) { say(tr('Σφάλμα: ') + (e.message || e)); }
    setBusy('');
  }
  async function importBarcodes(file) {
    if (!file) return;
    setBusy(tr('Ανάγνωση αρχείου…'));
    try {
      const rows = await readSheet(file); const head = rows[0] || [];
      const cc = findCol(head, 'Κωδικός', 'ERP', 'Code'); const cb = findCol(head, 'Barcode');
      if (cc < 0 || cb < 0) throw new Error(tr('Δεν βρέθηκαν οι στήλες Κωδικός ERP και Barcode.'));
      const m = new Map(); rows.slice(1).forEach((r) => { const b = String(r[cb]).trim(); const code = String(r[cc]).trim(); if (b && code) m.set(b, code); });
      await Inventory.importBarcodes([...m.entries()].map(([barcode, code]) => ({ barcode, code })));
      setBcs(await Inventory.barcodes()); say(m.size + ' barcodes.');
    } catch (e) { say(tr('Σφάλμα: ') + (e.message || e)); }
    setBusy('');
  }
  async function parseLists(file) {
    if (!file) return;
    setBusy(tr('Ανάγνωση αρχείου…'));
    try {
      const rows = await readSheet(file); const head = rows[0] || [];
      const cs = findCol(head, 'Κατάστημα', 'Store'); const cc = findCol(head, 'Κωδ', 'Κωδικός', 'Code');
      if (cs < 0 || cc < 0) throw new Error(tr('Δεν βρέθηκαν οι στήλες Κατάστημα και Κωδ.Είδους.'));
      const m = new Map(); rows.slice(1).forEach((r) => { const s = String(r[cs]).trim(); const code = String(r[cc]).trim(); if (s && code) { if (!m.has(s)) m.set(s, new Set()); m.get(s).add(code); } });
      const items = [...m.entries()].map(([name, set]) => {
        const hit = locs.find((l) => norm(l.name) === norm(name) || norm(l.name).includes(norm(name)) || norm(name).includes(norm(l.name)));
        return { name, codes: [...set], target: hit && norm(name).length > 3 ? hit.id : '' };
      }).sort((a, b) => (b.target ? 1 : 0) - (a.target ? 1 : 0) || a.name.localeCompare(b.name, 'el'));
      setLp(items);
    } catch (e) { say(tr('Σφάλμα: ') + (e.message || e)); }
    setBusy('');
  }
  async function applyLists() {
    const jobs = {}; // loc -> codes
    lp.forEach((it) => {
      if (!it.target) return;
      const targets = it.target === '__all__' ? locs.filter((l) => l.kind === 'store').map((l) => l.id) : it.target === '__allc__' ? locs.map((l) => l.id) : [it.target];
      targets.forEach((t) => { jobs[t] = [...new Set([...(jobs[t] || []), ...it.codes])]; });
    });
    const ids = Object.keys(jobs);
    if (!ids.length) { say(tr('Δεν επιλέχθηκε προορισμός.')); return; }
    if (!window.confirm(tr('Αντικατάσταση της λίστας ειδών σε {n} σημεία;', { n: ids.length }))) return;
    try {
      for (let i = 0; i < ids.length; i++) { setBusy(tr('Εισαγωγή…') + ' ' + (i + 1) + '/' + ids.length); await Inventory.setStoreItems(ids[i], jobs[ids[i]], 'replace'); }
      setLp(null); setListCounts(await Inventory.countStoreItems()); say(tr('Οι λίστες ενημερώθηκαν.'));
      if (listLoc) setListItems((await Inventory.storeItems(listLoc)).sort((a, b) => cmpCode(a.code, b.code)));
    } catch (e) { say(tr('Σφάλμα: ') + (e.message || e)); }
    setBusy('');
  }
  async function addConsumable() {
    if (!cons.description.trim() || !cons.code.trim()) return;
    const ids = cons.target === '__all__' ? locs.map((l) => l.id) : [cons.target];
    try {
      const code = await Inventory.createConsumable({ code: cons.code.trim(), description: cons.description.trim(), unit: cons.unit, price: parseFloat(String(cons.price).replace(',', '.')) || 0 }, ids);
      say(tr('Το είδος δημιουργήθηκε:') + ' ' + code); setCons({ ...cons, code: '', description: '', price: '' });
      setListCounts(await Inventory.countStoreItems()); loadCons();
      if (listLoc) setListItems((await Inventory.storeItems(listLoc)).sort((a, b) => cmpCode(a.code, b.code)));
    } catch (e) { say(/code_exists|duplicate/.test(String(e.message || e)) ? tr('Ο κωδικός υπάρχει ήδη.') : tr('Σφάλμα: ') + (e.message || e)); }
  }
  async function saveCons(code, patch, newCode) {
    try { await Inventory.updateConsumable(code, patch); if (newCode && newCode !== code) await Inventory.renameConsumable(code, newCode); await loadCons(); say(tr('Αποθηκεύτηκε.')); } catch (e) { say(/code_exists/.test(String(e.message || e)) ? tr('Ο κωδικός υπάρχει ήδη.') : tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function allCons(code) {
    try { await Inventory.addToLocations(code, locs.map((l) => l.id)); setListCounts(await Inventory.countStoreItems()); say(tr('Προστέθηκε σε όλα τα σημεία.')); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function delCons(item) {
    if (!window.confirm(tr('Διαγραφή του είδους «{n}»;', { n: item.description }))) return;
    try {
      const r = await Inventory.deleteConsumable(item.code); await loadCons(); setListCounts(await Inventory.countStoreItems());
      if (listLoc) setListItems((await Inventory.storeItems(listLoc)).sort((a, b) => cmpCode(a.code, b.code)));
      say(r === 'lists' ? tr('Το είδος έχει μετρηθεί σε προηγούμενο μήνα: αφαιρέθηκε μόνο από τις λίστες, το ιστορικό μένει.') : tr('Το είδος διαγράφηκε.'));
    } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function togglePrev(id, on) {
    const cur = settings.prevLocs || []; const next = { ...settings, prevLocs: on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id) };
    try { await Inventory.saveSettings(next); setSettings(next); } catch (e) { say(tr('Δεν αποθηκεύτηκε: ') + (e.message || e)); }
  }
  async function addLoc() {
    if (!newLoc.name.trim()) return;
    try { await Inventory.addLocation(newLoc.name.trim(), newLoc.kind); setLocs(await Inventory.locations()); setNewLoc({ name: '', kind: 'store' }); } catch (e) { say(tr('Σφάλμα: ') + (e.message || e)); }
  }

  const unverified = bcs.filter((b) => !b.verified).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return (
    <div>
      {msg && <div style={{ fontSize: 13, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>{msg} <button className="btn-secondary" style={{ minHeight: 24, padding: '0 8px' }} onClick={() => say('')}>✕</button></div>}
      {busy && <div style={{ fontSize: 13, color: '#2f8f8a', marginBottom: 8 }}>{busy}</div>}

      <Section title={tr('Κατάσταση και αξία απογραφής')} open>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <input type="month" style={inpS} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <span style={{ fontSize: 12.5, color: '#6b7a72' }}>{tr('Σύνολο αξίας')}: <b>{eur.format(statRows.reduce((a, r) => a + r.value, 0))}</b></span>
        </div>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
          <thead><tr style={{ background: '#eef1f4', textAlign: 'left' }}><th style={{ padding: '4px 8px' }}>{tr('Κατάστημα')}</th><th>{tr('Κατάσταση')}</th><th style={{ textAlign: 'right' }}>{tr('Μετρημένα είδη')}</th><th style={{ textAlign: 'right', paddingRight: 8 }}>{tr('Αξία')}</th><th /></tr></thead>
          <tbody>
            {statRows.map(({ l, done, items, value }) => (
              <tr key={l.id} style={{ borderTop: '1px solid #eef1f4' }}>
                <td style={{ padding: '4px 8px' }}>{l.kind === 'warehouse' ? '▣ ' : ''}{l.name}</td>
                <td>{done ? <span style={{ color: '#1d7a4c' }}>✓ {tr('Ολοκληρώθηκε')} {new Date(done).toLocaleDateString(tr('el-GR'))}</span> : (items ? <span style={{ color: '#c77a2b' }}>{tr('Σε εξέλιξη')}</span> : <span style={{ color: '#97a2b0' }}>—</span>)}</td>
                <td style={{ textAlign: 'right' }}>{items || ''}</td>
                <td style={{ textAlign: 'right', paddingRight: 8 }}>{value ? eur.format(value) : ''}</td>
                <td style={{ textAlign: 'right' }}>{isSuper && done && <button className="btn-secondary" style={{ minHeight: 26 }} onClick={() => reopen(l.id)}>{tr('Άνοιγμα ξανά')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={tr('Έλεγχος barcodes από τη σάρωση') + ' (' + unverified.length + ')'}>
        {!unverified.length && <div style={{ color: '#97a2b0', fontSize: 13 }}>{tr('Δεν υπάρχουν νέες συνδέσεις προς έλεγχο.')}</div>}
        {unverified.slice(0, 100).map((b) => (
          <div key={b.barcode} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', borderTop: '1px solid #eef1f4', fontSize: 13 }}>
            <span style={{ flex: 1 }}><b>{b.barcode}</b> → {b.code} <span style={{ color: '#6b7a72' }}>({b.location_id ? lname(b.location_id) : ''} · {String(b.created_at).slice(0, 10)})</span></span>
            <button className="btn-primary" style={{ minHeight: 28 }} onClick={() => bcAct(b, true)}>{tr('Σωστό')}</button>
            <button className="btn-danger" style={{ minHeight: 28 }} onClick={() => bcAct(b, false)}>{tr('Διαγραφή')}</button>
          </div>
        ))}
      </Section>

      <Section title={tr('Λίστα ειδών ανά κατάστημα')}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <select style={inpS} value={listLoc} onChange={(e) => setListLoc(e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name} ({listCounts[l.id] || 0})</option>)}</select>
          <select style={inpS} value="" onChange={(e) => copyList(e.target.value)}>
            <option value="">{tr('Αντιγραφή λίστας από…')}</option>{locs.filter((l) => l.id !== listLoc).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </div>
        <input placeholder={tr('Προσθήκη είδους: κωδικός ή περιγραφή ERP')} value={q} onChange={(e) => setQ(e.target.value)} style={{ ...inpS, width: '100%', boxSizing: 'border-box' }} />
        {res.map((x) => (
          <div key={x.code} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', borderTop: '1px solid #eef1f4', fontSize: 13 }}>
            <span style={{ flex: 1 }}><b>{x.code}</b> · {x.description} ({x.unit})</span>
            <button className="btn-secondary" style={{ minHeight: 26 }} onClick={() => addItem(x)}>+ {tr('Προσθήκη')}</button>
          </div>
        ))}
        <div style={{ maxHeight: 300, overflow: 'auto', border: '1px solid #eef1f4', borderRadius: 6, marginTop: 8 }}>
          {listItems.map((x) => (
            <div key={x.code} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 8px', borderTop: '1px solid #eef1f4', fontSize: 12.5 }}>
              <span style={{ flex: 1 }}>{x.code} · {x.description} <span style={{ color: '#6b7a72' }}>({x.unit})</span></span>
              <button className="btn-secondary" style={{ minHeight: 24, padding: '0 8px' }} onClick={() => delItem(x)}>✕</button>
            </div>
          ))}
          {!listItems.length && <div style={{ padding: 8, color: '#97a2b0', fontSize: 12.5 }}>{tr('Η λίστα είναι κενή.')}</div>}
        </div>
      </Section>

      <Section title={tr('Αναλώσιμα και μη πωλούμενα είδη')}>
        <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 6 }}>{tr('Είδη που δεν πωλούνται (π.χ. κουταλάκια, καλαμάκια, καφές χύμα) αλλά μετριούνται στην απογραφή. Γράφεις εσύ τον κωδικό και μπαίνουν στη λίστα των σημείων που διαλέγεις. Η τιμή κόστους είναι προαιρετική.')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input placeholder={tr('Κωδικός')} value={cons.code} onChange={(e) => setCons({ ...cons, code: e.target.value })} style={{ ...inpS, width: 110 }} />
          <input placeholder={tr('Περιγραφή είδους')} value={cons.description} onChange={(e) => setCons({ ...cons, description: e.target.value })} style={{ ...inpS, flex: '1 1 200px' }} />
          <select style={inpS} value={cons.unit} onChange={(e) => setCons({ ...cons, unit: e.target.value })}><option value="ΤΕΜ">ΤΕΜ</option><option value="ΚΙΛ">ΚΙΛ</option><option value="ΛΙΤ">ΛΙΤ</option><option value="ΠΑΚ">ΠΑΚ</option></select>
          <input placeholder={tr('Τιμή κόστους €')} inputMode="decimal" value={cons.price} onChange={(e) => setCons({ ...cons, price: e.target.value })} style={{ ...inpS, width: 120 }} />
          <select style={inpS} value={cons.target} onChange={(e) => setCons({ ...cons, target: e.target.value })}><option value="__all__">{tr('Όλα τα σημεία και η κεντρική αποθήκη')}</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <button className="btn-primary" onClick={addConsumable}>{tr('Δημιουργία')}</button>
        </div>
        <div style={{ marginTop: 10 }}>
          {consList.map((it) => <ConsRow key={it.code + it.updated_at} item={it} onSave={saveCons} onDelete={delCons} onAll={allCons} />)}
        </div>
      </Section>

      {isSuper && (
        <Section title={tr('Εισαγωγές από Excel')}>
          <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 8 }}>{tr('Κατάλογος ERP στη βάση')}: <b>{erpN === null ? '…' : erpN}</b> {tr('είδη')} · barcodes: <b>{bcs.length}</b></div>
          <div style={{ display: 'grid', gap: 10 }}>
            <label style={{ fontSize: 13 }}><b>{tr('Κατάλογος ERP')}</b> <span style={{ color: '#6b7a72' }}>({tr('στήλες: Κωδικός, Περιγραφή, ΜΜ, Τιμή κόστους €, Κατηγορία, Υποκατηγορία')})</span><br />
              <input type="file" accept=".xlsx,.xls" onChange={(e) => { importErp(e.target.files[0]); e.target.value = ''; }} /></label>
            <label style={{ fontSize: 13 }}><b>{tr('Barcodes προμηθευτών')}</b> <span style={{ color: '#6b7a72' }}>({tr('στήλες: Κωδικός ERP, Barcode')})</span><br />
              <input type="file" accept=".xlsx,.xls" onChange={(e) => { importBarcodes(e.target.files[0]); e.target.value = ''; }} /></label>
            <label style={{ fontSize: 13 }}><b>{tr('Λίστες καταστημάτων')}</b> <span style={{ color: '#6b7a72' }}>({tr('στήλες: Κατάστημα, Κωδ.Είδους')})</span><br />
              <input type="file" accept=".xlsx,.xls" onChange={(e) => { parseLists(e.target.files[0]); e.target.value = ''; }} /></label>
          </div>
          {lp && (
            <div style={{ marginTop: 10, border: '1px solid #e4e9e6', borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 13, marginBottom: 6 }}>{tr('Διάλεξε σε ποιο σημείο πάει κάθε λίστα του αρχείου (άδειο = δεν εισάγεται).')}</div>
              <div style={{ maxHeight: 300, overflow: 'auto' }}>
                {lp.slice(0, 200).map((it, i) => (
                  <div key={it.name} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', borderTop: '1px solid #eef1f4', fontSize: 12.5 }}>
                    <span style={{ flex: 1 }}>{it.name} <span style={{ color: '#6b7a72' }}>({it.codes.length})</span></span>
                    <select style={inpS} value={it.target} onChange={(e) => setLp(lp.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))}>
                      <option value="">—</option><option value="__all__">{tr('Όλα τα σημεία Q&F')}</option><option value="__allc__">{tr('Όλα τα σημεία και η κεντρική αποθήκη')}</option>
                      {locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 8 }}><button className="btn-primary" onClick={applyLists}>{tr('Εφαρμογή')}</button><button className="btn-secondary" onClick={() => setLp(null)}>{tr('Ακύρωση')}</button></div>
            </div>
          )}
        </Section>
      )}

      {isSuper && (
        <Section title={tr('Σημεία και ρυθμίσεις')}>
          <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 6 }}>{tr('Υπόδειξη προηγούμενου μήνα: εμφανίζεται δίπλα σε κάθε είδος η ποσότητα του προηγούμενου μήνα για τα επιλεγμένα σημεία.')}</div>
          {locs.map((l) => (
            <label key={l.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, padding: '2px 0' }}>
              <input type="checkbox" checked={(settings.prevLocs || []).includes(l.id)} onChange={(e) => togglePrev(l.id, e.target.checked)} /> {l.kind === 'warehouse' ? '▣ ' : ''}{l.name}
            </label>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input placeholder={tr('Νέο σημείο')} value={newLoc.name} onChange={(e) => setNewLoc({ ...newLoc, name: e.target.value })} style={inpS} />
            <select style={inpS} value={newLoc.kind} onChange={(e) => setNewLoc({ ...newLoc, kind: e.target.value })}><option value="store">{tr('Κατάστημα')}</option><option value="warehouse">{tr('Αποθήκη')}</option></select>
            <button className="btn-secondary" onClick={addLoc}>{tr('Προσθήκη')}</button>
          </div>
        </Section>
      )}
    </div>
  );
}
