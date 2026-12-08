import React, { useEffect, useMemo, useState } from 'react';
import { Planogram, Products } from '../api.js';
import { tr } from '../i18n-gr.js';
import { SURVEY_LOGO } from '../surveyLogo.js';

const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Τιμή πώλησης του προϊόντος στο κατάστημα: «Τιμή Πώλησης Q&F» του σημείου, αλλιώς η βασική τιμή
function priceFor(prod, storeName) {
  const row = (prod.stores || []).find((x) => x.name === storeName);
  const qf = Number(row && row.sellingPriceQF); if (qf > 0) return qf;
  const base = Number(prod.cost && prod.cost.sellingPrice); return base > 0 ? base : null;
}
const byNameGr = (a, b) => String(a.categoryGr || '').localeCompare(String(b.categoryGr || ''), 'el') || String(a.descriptionGr || a.descriptionEn || '').localeCompare(String(b.descriptionGr || b.descriptionEn || ''), 'el');

function LabelsPanel({ sales, products, configs, canEdit, soldProducts, onSaved }) {
  const [store, setStore] = useState((sales.find((x) => /Kryoneri/i.test(x.store) && !/Demo/i.test(x.store)) || sales[0] || {}).store || '');
  const [all, setAll] = useState(false);
  const [logoMode, setLogoMode] = useState('none');
  const [off, setOff] = useState({}); // αποκλεισμένα προϊόντα: { [storeName]: {id:true} }
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const cfgId = (s) => 'labels:' + s;
  const extraIds = (s) => (configs[cfgId(s)] && configs[cfgId(s)].extra) || [];
  const byId = useMemo(() => { const m = {}; products.forEach((p) => { m[p.id] = p; }); return m; }, [products]);
  const sold = useMemo(() => soldProducts(store), [store, sales, products]); // eslint-disable-line
  const extras = extraIds(store).map((id) => byId[id]).filter((p) => p && !sold.list.some((x) => x.id === p.id));
  const used = (s) => { const so = soldProducts(s).list; const ex = extraIds(s).map((id) => byId[id]).filter((p) => p && !so.some((x) => x.id === p.id)); return [...so, ...ex].filter((p) => !(off[s] || {})[p.id]).sort(byNameGr); };
  const cand = q.trim().length < 2 ? [] : products.filter((p) => p.status !== 'ΕΚΤΟΣ' && !sold.list.some((x) => x.id === p.id) && !extraIds(store).includes(p.id)
    && (String(p.itemCode || '') + ' ' + (p.descriptionGr || '') + ' ' + (p.descriptionEn || '') + ' ' + (p.descriptionErp || '') + ' ' + (p.barcodes || []).join(' ')).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12);

  async function saveExtra(ids) {
    try { await Planogram.saveConfig(cfgId(store), { extra: ids }); onSaved(cfgId(store), { extra: ids }); } catch (e) { setMsg(tr('Σφάλμα αποθήκευσης: ') + (e.message || e)); }
  }
  const fmtPrice = (v) => (v === null ? '—' : v.toFixed(2).replace('.', ','));
  const COLS = 5; const ROWS = 11; const PER = COLS * ROWS;
  function print() {
    const stores = all ? sales.filter((x) => !/demo|κεντρικ|central/i.test(x.store)).map((x) => x.store) : [store];
    let missing = 0; let total = 0;
    const pages = [];
    stores.forEach((s) => {
      const items = used(s); if (!items.length) return;
      const cells = items.map((p) => {
        const v = priceFor(p, s); total++; if (v === null) missing++;
        const [e, c] = v === null ? ['—', ''] : v.toFixed(2).replace('.', ',').split(',');
        return '<div class="l">' + (logoMode === 'top' ? '<img class="lg" src="' + SURVEY_LOGO + '">' : '') + '<div class="n">' + esc(p.descriptionGr || p.descriptionEn) + '</div><div class="p">' + esc(e) + (c ? '<small>,' + esc(c) + ' €</small>' : '') + '</div></div>';
      });
      for (let k = 0; k < cells.length; k += PER) {
        const chunk = cells.slice(k, k + PER);
        const cap = esc(s) + ' · ' + (Math.floor(k / PER) + 1) + '/' + Math.ceil(cells.length / PER);
        pages.push('<div class="pg"><div class="cap">' + cap + '</div><div class="gr">' + chunk.join('') + '</div></div>');
      }
    });
    const css = '@page{size:A4;margin:8mm}body{margin:0;font-family:Arial,sans-serif}.pg{width:194mm;height:281mm;position:relative;display:flex;align-items:center;justify-content:center;break-after:page;overflow:hidden}.pg:last-child{break-after:auto}.cap{position:absolute;top:0;left:0;font-size:8pt;color:#777}.gr{display:grid;grid-template-columns:repeat(' + COLS + ',30mm);grid-template-rows:repeat(' + ROWS + ',19mm);gap:5mm}.l{width:30mm;height:19mm;border:1px dashed #aaa;box-sizing:border-box;padding:1mm 1.5mm;text-align:center;display:flex;flex-direction:column;justify-content:center;align-items:center}.n{font-size:6pt;line-height:1.15;color:#444;height:2.3em;overflow:hidden;width:100%}.p{font-size:13pt;font-weight:700;line-height:1.1;color:#111}.p small{font-size:7pt;font-weight:700}.lg{height:3.2mm;margin-bottom:.5mm}';
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(tr('Ετικέτες τιμών')) + '</title><style>' + css + '</style></head><body>' + pages.join('') + '</body></html>';
    const w = window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank');
    if (!w) setMsg(tr('Επέτρεψε τα αναδυόμενα παράθυρα για να ανοίξουν οι ετικέτες.'));
    else if (missing) setMsg(missing + ' ' + tr('από') + ' ' + total + ' ' + tr('προϊόντα δεν έχουν τιμή πώλησης για αυτό το κατάστημα.'));
  }

  const shown = used(store); const offHere = off[store] || {};
  const rowS = { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 8px', borderTop: '1px solid #eef1f4', fontSize: 12.5 };
  const all2 = [...sold.list, ...extras].sort(byNameGr);
  return (
    <div>
      <div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <select style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 13 }} value={store} onChange={(e) => setStore(e.target.value)}>{sales.map((s) => <option key={s.store} value={s.store}>{s.store}</option>)}</select>
          <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {tr('Όλα τα καταστήματα (μία σελίδα ανά κατάστημα)')}</label>
          <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}>{tr('Λογότυπο')}
            <select style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 13 }} value={logoMode} onChange={(e) => setLogoMode(e.target.value)}>
              <option value="none">{tr('Χωρίς')}</option><option value="top">{tr('Πάνω, πριν την περιγραφή')}</option>
            </select>
          </label>
        </div>
        <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 6 }}>{tr('Όλα τα προϊόντα που έχουν πωλήσεις στο κατάστημα, με την τιμή του καταστήματος. Ξε-τσέκαρε όσα δεν θες. Για νέους κωδικούς χωρίς πωλήσεις, πρόσθεσέ τους παρακάτω.')} {tr('Οι ετικέτες μπαίνουν στη μέση της σελίδας, με κενό 5 mm ανάμεσά τους για πλαστικοποίηση και κόψιμο (5 × 11 ανά σελίδα, ετικέτα 30 × 19 mm).')}</div>
        <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid #eef1f4', borderRadius: 6 }}>
          {all2.map((p) => {
            const isExtra = !sold.list.some((x) => x.id === p.id);
            return (
              <div key={p.id} style={rowS}>
                <input type="checkbox" checked={!offHere[p.id]} onChange={(e) => setOff({ ...off, [store]: { ...offHere, [p.id]: !e.target.checked } })} />
                <span style={{ flex: 1 }}>{p.descriptionGr || p.descriptionEn} <span style={{ color: '#97a2b0' }}>{p.itemCode}</span>{isExtra && <span style={{ color: '#7a4e9c', marginLeft: 6, fontSize: 11 }}>{tr('προστέθηκε')}</span>}</span>
                <b>{fmtPrice(priceFor(p, store))}{priceFor(p, store) === null ? '' : ' €'}</b>
                {isExtra && canEdit && <button className="btn-secondary" style={{ minHeight: 24, padding: '0 8px' }} onClick={() => saveExtra(extraIds(store).filter((id) => id !== p.id))}>✕</button>}
              </div>
            );
          })}
          {!all2.length && <div style={{ padding: 10, color: '#97a2b0', fontSize: 12.5 }}>{tr('Δεν βρέθηκαν προϊόντα με πωλήσεις.')}</div>}
        </div>
        {sold.unmatched > 0 && <div style={{ fontSize: 11.5, color: '#c77a2b', marginTop: 4 }}>{sold.unmatched} {tr('προϊόντα με πωλήσεις δεν έχουν καρτέλα στα Προϊόντα και δεν συμπεριλήφθηκαν.')}</div>}
        {canEdit && (
          <>
            <div style={{ fontWeight: 600, fontSize: 13, margin: '10px 0 4px' }}>{tr('Προσθήκη προϊόντος (νέος κωδικός)')}</div>
            <input placeholder={tr('Κωδικός, περιγραφή ή barcode')} value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 13, width: '100%', boxSizing: 'border-box' }} />
            {cand.map((p) => (
              <div key={p.id} style={rowS}>
                <span style={{ flex: 1 }}>{p.descriptionGr || p.descriptionEn} <span style={{ color: '#97a2b0' }}>{p.itemCode}</span></span>
                <b>{fmtPrice(priceFor(p, store))}{priceFor(p, store) === null ? '' : ' €'}</b>
                <button className="btn-secondary" style={{ minHeight: 24, padding: '0 8px' }} onClick={() => { saveExtra([...extraIds(store), p.id]); setQ(''); }}>+ {tr('Προσθήκη')}</button>
              </div>
            ))}
          </>
        )}
        {msg && <div style={{ fontSize: 12.5, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px', marginTop: 8 }}>{msg}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center' }}>
          <button className="btn-primary" onClick={print}>{tr('Εκτύπωση')} ({all ? tr('όλα τα καταστήματα') : shown.length})</button>
        </div>
      </div>
    </div>
  );
}


export default function PriceLabelsView({ canEdit, active }) {
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [configs, setConfigs] = useState({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!active || loaded) return; setLoaded(true);
    (async () => {
      try {
        const [s, p, c] = await Promise.all([Planogram.sales(), Products.list(), Planogram.configs()]);
        setSales(s); setProducts(p); const m = {}; c.forEach((x) => { m[x.id] = x; }); setConfigs(m);
      } catch (e) { setMsg(tr('Σφάλμα φόρτωσης: ') + (e.message || e)); }
      setLoading(false);
    })();
  }, [active]); // eslint-disable-line

  const byCode = useMemo(() => { const m = {}; products.forEach((p) => { (p.barcodes || []).forEach((b) => { if (b) m[String(b)] = p; }); if (p.barcode) m[String(p.barcode)] = p; }); return m; }, [products]);
  const nn = (x) => String(x || '').toLowerCase().replace(/[^a-zα-ω0-9]/g, '');
  const byName = useMemo(() => { const m = {}; products.forEach((p) => { [p.descriptionEn, p.descriptionGr, p.descriptionErp].forEach((d) => { const k = nn(d); if (k && !m[k]) m[k] = p; }); }); return m; }, [products]);
  const toks = (x) => new Set(String(x || '').toLowerCase().replace(/[^a-zα-ω0-9]+/g, ' ').split(' ').filter(Boolean));
  const catToks = useMemo(() => products.map((p) => ({ p, sets: [p.descriptionEn, p.descriptionGr].map(toks).filter((t) => t.size) })), [products]); // eslint-disable-line
  const fuzzy = (name) => {
    const a = toks(name); if (a.size < 2) return null;
    let best = null; let bestSize = 1e9; let tie = false;
    catToks.forEach(({ p, sets }) => sets.forEach((b) => {
      const [small, big] = a.size <= b.size ? [a, b] : [b, a];
      if (small.size < 2 || ![...small].every((w) => big.has(w))) return;
      if (big.size < bestSize) { best = p; bestSize = big.size; tie = false; } else if (big.size === bestSize && best && best.id !== p.id) tie = true;
    }));
    return tie ? null : best;
  };
  // Προϊόντα με πωλήσεις στο κατάστημα (μοναδικά, με καρτέλα προϊόντος, εκτός ΕΚΤΟΣ και καφέ)
  function soldProducts(storeName) {
    const stx = sales.find((x) => x.store === storeName); if (!stx) return { list: [], unmatched: 0 };
    const m = new Map(); let unmatched = 0;
    (stx.rows || []).forEach((r) => {
      if (!(Number(r.sold) > 0)) return;
      const prod = byCode[String(r.scancode)] || byName[nn(r.name)] || fuzzy(r.name) || null;
      if (!prod) { unmatched++; return; }
      if (prod.status === 'ΕΚΤΟΣ' || prod.categoryEn === 'COFFEE') return;
      m.set(prod.id, prod);
    });
    return { list: [...m.values()], unmatched };
  }
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, paddingBottom: 80, background: '#f9fafb', boxSizing: 'border-box' }}>
      <div className="card" style={{ padding: 16, maxWidth: 820 }}>
        <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>{tr('Ετικέτες τιμών')}</h2>
        {msg && <div style={{ fontSize: 13, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>{msg}</div>}
        {loading && <div style={{ color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}
        {!loading && sales.length > 0 && <LabelsPanel key={sales.length} sales={sales} products={products} configs={configs} canEdit={canEdit} soldProducts={soldProducts} onSaved={(id, data) => setConfigs((c) => ({ ...c, [id]: { id, ...data } }))} />}
      </div>
    </div>
  );
}
