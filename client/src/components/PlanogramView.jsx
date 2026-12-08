import React, { useEffect, useMemo, useState } from 'react';
import { Planogram, Products, StoreEquipment } from '../api.js';
import { tr } from '../i18n-gr.js';

// Προεπιλεγμένη διάταξη 2 ψυγείων (ράφια από πάνω προς τα κάτω).
// cats = κατηγορίες Sales Analysis (cat1) που επιτρέπονται στο ράφι, slots = πόσα διαφορετικά προϊόντα χωράνε.
const DEFAULT_FRIDGES = [
  { name: 'Ψυγείο 1 (αριστερά)', shelves: [
    { cats: ['THREPSIS MAIN DISHES'], slots: 4 },
    { cats: ['THREPSIS MAIN DISHES'], slots: 4 },
    { cats: ['SALADS'], slots: 5 },
    { cats: ['SALADS'], slots: 4 },
    { cats: ['SANDWICHES - G.S.'], slots: 5 },
  ] },
  { name: 'Ψυγείο 2 (δεξιά)', shelves: [
    { cats: ['PARMA'], slots: 4 },
    { cats: ['PARMA'], slots: 4 },
    { cats: ['NUTS & SWEETS', 'YOGURTS'], slots: 6 },
    { cats: ['BEVERAGES', 'NUTS & SWEETS'], slots: 8 },
    { cats: ['SODA - WATER'], slots: 8 },
  ] },
];
// Διάταξη καταστήματος με 1 ψυγείο
const DEFAULT_SINGLE = [
  { name: 'Ψυγείο', shelves: [
    { cats: ['THREPSIS MAIN DISHES'], slots: 4 },
    { cats: ['PARMA'], slots: 4 },
    { cats: ['SALADS'], slots: 4 },
    { cats: ['SANDWICHES - G.S.'], slots: 5 },
    { cats: ['SODA - WATER', 'BEVERAGES'], slots: 8 },
  ] },
];
const CAT_LABEL = {
  'THREPSIS MAIN DISHES': 'Γεύματα', SALADS: 'Σαλάτες', 'SANDWICHES - G.S.': 'G.S. S/W', PARMA: 'Parma',
  'NUTS & SWEETS': 'Snacks / Γλυκά', YOGURTS: 'Γιαούρτια', BEVERAGES: 'Χυμοί / Ροφήματα', 'SODA - WATER': 'Αναψυκτικά / Νερά',
  FRUITS: 'Φρούτα', 'SALAD LIMITED EDITION': 'Σαλάτα Limited', 'S/W LIMITED EDITION': 'S/W Limited',
};
const catName = (c) => tr(CAT_LABEL[c] || c);
const fmt1 = (n) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');

function Tile({ p, size = 84 }) {
  return (
    <div title={`${p.label} — ${fmt1(p.ups)} ${tr('τεμ./ημέρα')} · ${p.sold} ${tr('τεμ.')}`} style={{ width: size, flex: '0 0 auto', textAlign: 'center' }}>
      <div style={{ width: size, height: size, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 2, position: 'relative' }}>
        {p.image ? <img src={p.image} alt="" loading="lazy" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 10, color: '#97a2b0', padding: 4 }}>{p.label}</span>}
        {p.fill && <span style={{ position: 'absolute', bottom: 2, left: 2, background: '#c77a2b', color: '#fff', fontSize: 9, borderRadius: 6, padding: '0 4px' }}>{tr('χωρίς πωλήσεις')}</span>}
        {p.dup && <span style={{ position: 'absolute', bottom: 2, left: 2, background: '#7a4e9c', color: '#fff', fontSize: 9, borderRadius: 6, padding: '0 4px' }}>{tr('2η θέση')}</span>}
        {!p.fill && <span style={{ position: 'absolute', top: 2, left: 2, background: '#2f8f8a', color: '#fff', fontSize: 10, fontWeight: 700, borderRadius: 8, padding: '0 5px' }}>#{p.rank}</span>}
      </div>
      <div style={{ fontSize: 10.5, color: '#fff', marginTop: 3, lineHeight: 1.2, height: 26, overflow: 'hidden' }}>{p.label}</div>
      <div style={{ fontSize: 11, color: '#c8e06a', fontWeight: 700 }}>{p.fill ? '—' : fmt1(p.ups) + '/' + tr('ημ.')}</div>
    </div>
  );
}

function Fridge({ fridge, result, size = 84 }) {
  return (
    <div style={{ flex: '1 1 ' + (size < 84 ? 320 : 460) + 'px', minWidth: 280 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#16233f', marginBottom: 6 }}>{tr(fridge.name)}</div>
      <div style={{ background: '#2e2e2e', borderTop: '10px solid #c9b8aa', borderBottom: '10px solid #c9b8aa', padding: '14px 12px', borderRadius: 4 }}>
        {fridge.shelves.map((sh, si) => {
          const items = result[si] || [];
          return (
            <div key={si} style={{ background: '#444', marginBottom: 10, padding: '6px 8px 8px', borderRadius: 3 }}>
              <div style={{ fontSize: 10.5, color: '#b9c0c7', marginBottom: 4 }}>{tr('Ράφι')} {si + 1} · {sh.cats.map(catName).join(' + ')} · {items.length}/{sh.slots}</div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', minHeight: 60 }}>
                {items.map((p) => <Tile key={p.key} p={p} size={size} />)}
                {items.length === 0 && <span style={{ color: '#8a949e', fontSize: 12 }}>{tr('Δεν βρέθηκαν προϊόντα με πωλήσεις')}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}


export default function PlanogramView({ canEdit, active }) {
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [equipment, setEquipment] = useState([]);
  const [configs, setConfigs] = useState({});
  const [store, setStore] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(null);
  const [showOut, setShowOut] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [s, p, e, c] = await Promise.all([Planogram.sales(), Products.list(), StoreEquipment.list(), Planogram.configs()]);
      setSales(s); setProducts(p); setEquipment(e);
      const map = {}; c.forEach((x) => { map[x.id] = x; }); setConfigs(map);
      setStore((cur) => cur || (s.find((x) => /Kryoneri/i.test(x.store) && !/Demo/i.test(x.store)) || s[0] || {}).store || '');
    } catch (err) { setMsg(tr('Σφάλμα φόρτωσης: ') + (err.message || err)); }
    setLoading(false);
  }
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (active && !loaded) { setLoaded(true); load(); } }, [active]); // eslint-disable-line

  const byCode = useMemo(() => {
    const m = {};
    products.forEach((p) => { (p.barcodes || []).forEach((b) => { if (b) m[String(b)] = p; }); if (p.barcode) m[String(p.barcode)] = p; });
    return m;
  }, [products]);

  const nn = (x) => String(x || '').toLowerCase().replace(/[^a-zα-ω0-9]/g, '');
  const byName = useMemo(() => {
    const m = {};
    products.forEach((p) => { [p.descriptionEn, p.descriptionGr, p.descriptionErp].forEach((d) => { const k = nn(d); if (k && !m[k]) m[k] = p; }); });
    return m;
  }, [products]);

  const toks = (x) => new Set(String(x || '').toLowerCase().replace(/[^a-zα-ω0-9]+/g, ' ').split(' ').filter(Boolean));
  const catToks = useMemo(() => products.map((p) => ({ p, sets: [p.descriptionEn, p.descriptionGr].map(toks).filter((t) => t.size) })), [products]); // eslint-disable-line
  // Ασαφής αντιστοίχιση ονόματος: όλες οι λέξεις του μικρότερου ονόματος περιέχονται στο μεγαλύτερο (π.χ. «Ntakos salad» ⊂ «Ntakos 4 Levels Salad»)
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

  const st = sales.find((x) => x.store === store);
  const eq = equipment.find((x) => x.store === store);
  const fridgeCount = eq ? (eq.equipment || []).filter((e) => String(e.fridgeNo || '').toLowerCase() !== 'coffee').length : 0;
  const cfg = configs[store] && configs[store].fridges ? configs[store] : { fridges: fridgeCount === 1 ? DEFAULT_SINGLE : DEFAULT_FRIDGES };
  const fridges = (edit && draft) ? draft : cfg.fridges;

  const computePlan = (st) => {
    if (!st) return null;
    const days = Math.max(1, Number(st.days) || 1);
    // Ένωση γραμμών ίδιου προϊόντος
    const agg = {};
    (st.rows || []).forEach((r) => {
      const prod = byCode[String(r.scancode)] || byName[nn(r.name)] || fuzzy(r.name) || null;
      // Η κατηγορία της αναφοράς λείπει συχνά (κενό) — τότε παίρνουμε την κατηγορία από την καρτέλα προϊόντος
      const cat = (prod && prod.categoryEn) || r.cat;
      if (!cat) return;
      const k = prod ? 'p:' + prod.id : 'n:' + nn(r.name);
      const o = agg[k] || (agg[k] = { key: k, prod, name: r.name, cat, sold: 0, profit: 0 });
      o.sold += Number(r.sold) || 0; o.profit += Number(r.profit) || 0;
    });
    const list = Object.values(agg).map((o) => ({ ...o, label: (o.prod && (o.prod.descriptionGr || o.prod.descriptionEn)) || o.name, image: o.prod && (o.prod.images365 || [])[0], ups: o.sold / days, rank: 0 }))
      .filter((o) => o.sold > 0 && (!o.prod || o.prod.status !== 'ΕΚΤΟΣ'));
    // κατάταξη μέσα στην κατηγορία
    const byCat = {};
    list.forEach((o) => { (byCat[o.cat] = byCat[o.cat] || []).push(o); });
    Object.values(byCat).forEach((a) => { a.sort((x, y) => y.ups - x.ups || y.profit - x.profit); a.forEach((o, i) => { o.rank = i + 1; }); });
    const used = new Set();
    const byUps = (x, y) => y.ups - x.ups || y.profit - x.profit;
    const result = fridges.map((f) => f.shelves.map((sh) => {
      const pool = list.filter((o) => sh.cats.includes(o.cat) && !used.has(o.key)).sort(byUps).slice(0, sh.slots);
      pool.forEach((o) => used.add(o.key));
      return pool;
    }));
    // Συμπλήρωση ΜΟΝΟ μέσα στις κατηγορίες του ραφιού (δεν αναμειγνύονται κατηγορίες):
    // 1) προϊόντα της ίδιας κατηγορίας από τον κατάλογο που δεν έχουν πωλήσεις στο κατάστημα, 2) 2η θέση (facing) από τα ήδη επιλεγμένα του ραφιού.
    const soldIds = new Set(list.filter((o) => o.prod).map((o) => o.prod.id));
    fridges.forEach((f, fi) => f.shelves.forEach((sh, si) => {
      const row = result[fi][si];
      if (row.length >= sh.slots) return;
      const cand = products.filter((p) => sh.cats.includes(p.categoryEn) && p.status !== 'ΕΚΤΟΣ' && !used.has('cat:' + p.id) && !soldIds.has(p.id) && (p.images365 || []).length)
        .sort((x, y) => String(x.descriptionGr || '').localeCompare(String(y.descriptionGr || ''))).slice(0, sh.slots - row.length);
      cand.forEach((p) => { used.add('cat:' + p.id); row.push({ key: 'cat:' + p.id, cat: p.categoryEn, label: p.descriptionGr || p.descriptionEn, image: (p.images365 || [])[0], ups: 0, sold: 0, rank: '–', fill: true, prod: p }); });
      const base = row.filter((x) => !x.fill);
      for (let k = 0; row.length < sh.slots && base.length; k++) row.push({ ...base[k % base.length], key: base[k % base.length].key + '#x' + k, dup: true });
    }));
    const cats = new Set(fridges.flatMap((f) => f.shelves.flatMap((s) => s.cats)));
    const out = list.filter((o) => cats.has(o.cat) && !used.has(o.key)).sort((x, y) => y.ups - x.ups);
    const totalUnits = list.reduce((a, o) => a + o.sold, 0);
    const placedUnits = list.filter((o) => used.has(o.key)).reduce((a, o) => a + o.sold, 0);
    return { days, result, out, totalUnits, placedUnits, allCats: [...new Set([...(st.rows || []).map((r) => r.cat), ...products.map((p) => p.categoryEn)].filter((c) => c && c !== 'COFFEE'))].sort() };
  };
  const plan = useMemo(() => computePlan(st), [st, byCode, byName, products, fridges, catToks]); // eslint-disable-line
  // Σύνολο όλων των καταστημάτων (χωρίς Demo και κεντρικό): τεμάχια ανά ημέρα λειτουργίας κάθε καταστήματος
  const allSt = useMemo(() => {
    const list = sales.filter((x) => !/demo|κεντρικ|central/i.test(x.store));
    if (!list.length) return null;
    return {
      store: '*', rows: list.flatMap((x) => x.rows || []), days: list.reduce((a, x) => a + (Number(x.days) || 0), 0),
      start: list.map((x) => x.start).sort()[0], end: list.map((x) => x.end).sort().slice(-1)[0], count: list.length,
    };
  }, [sales]);
  const planAll = useMemo(() => computePlan(allSt), [allSt, byCode, byName, products, fridges, catToks]); // eslint-disable-line

  function startEdit() { setDraft(JSON.parse(JSON.stringify(cfg.fridges))); setEdit(true); }
  async function saveEdit() {
    try { await Planogram.saveConfig(store, { fridges: draft }); setConfigs((c) => ({ ...c, [store]: { id: store, fridges: draft } })); setEdit(false); setMsg(tr('Αποθηκεύτηκε.')); } catch (e) { setMsg(tr('Σφάλμα αποθήκευσης: ') + (e.message || e)); }
  }
  async function resetEdit() {
    if (!window.confirm(tr('Επαναφορά της προεπιλεγμένης διάταξης;'))) return;
    try { await Planogram.resetConfig(store); setConfigs((c) => { const n = { ...c }; delete n[store]; return n; }); setEdit(false); } catch (e) { setMsg(tr('Σφάλμα αποθήκευσης: ') + (e.message || e)); }
  }
  const setShelf = (fi, si, patch) => setDraft((d) => d.map((f, i) => (i !== fi ? f : { ...f, shelves: f.shelves.map((s, j) => (j !== si ? s : { ...s, ...patch })) })));

  const inp = { padding: '4px 6px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 13 };
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, paddingBottom: 80, background: '#f9fafb', boxSizing: 'border-box' }}>
    <div className="card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>{tr('Πλανόγραμμα — πρόταση από πωλήσεις')}</h2>
        <select style={{ ...inp, marginLeft: 'auto' }} value={store} onChange={(e) => { setStore(e.target.value); setEdit(false); }}>
          {sales.map((s) => <option key={s.store} value={s.store}>{s.store}</option>)}
        </select>
        {canEdit && !edit && fridgeCount >= 1 && <button className="btn-secondary" onClick={startEdit}>{tr('Ρύθμιση ραφιών')}</button>}
        {canEdit && edit && <><button className="btn-primary" onClick={saveEdit}>{tr('Αποθήκευση')}</button><button className="btn-secondary" onClick={() => setEdit(false)}>{tr('Ακύρωση')}</button><button className="btn-secondary" onClick={resetEdit}>{tr('Προεπιλογή')}</button></>}
      </div>
      {msg && <div style={{ fontSize: 13, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>{msg}</div>}
      {loading && <div style={{ color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}
      {!loading && st && fridgeCount < 1 && (
        <div style={{ fontSize: 13, color: '#6b7a72', background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 8, padding: '10px 14px' }}>
          {tr('Δεν έχουν καταχωρηθεί ψυγεία για το κατάστημα (Στοιχεία Καταστημάτων).')}
        </div>
      )}
      {!loading && st && fridgeCount >= 1 && plan && (
        <>
          <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 12 }}>
            {tr('Περίοδος')}: {st.start.split('-').reverse().join('/')} – {st.end.split('-').reverse().join('/')} · {plan.days} {tr('ημέρες λειτουργίας')} · {tr('Το πλανόγραμμα καλύπτει το')} <strong>{plan.totalUnits ? Math.round((plan.placedUnits / plan.totalUnits) * 100) : 0}%</strong> {tr('των πωλούμενων τεμαχίων')}
          </div>
          {edit && draft && (
            <div style={{ background: '#f6f8f7', border: '1px solid #e4e9e6', borderRadius: 10, padding: 12, marginBottom: 14 }}>
              {draft.map((f, fi) => (
                <div key={fi} style={{ marginBottom: 10 }}>
                  <strong style={{ fontSize: 13 }}>{tr(f.name)}</strong>
                  {f.shelves.map((s, si) => (
                    <div key={si} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '4px 0', borderTop: '1px solid #eef1f4' }}>
                      <span style={{ fontSize: 12, width: 60 }}>{tr('Ράφι')} {si + 1}</span>
                      <input type="number" min="1" max="20" style={{ ...inp, width: 60 }} value={s.slots} onChange={(e) => setShelf(fi, si, { slots: Math.max(1, Number(e.target.value) || 1) })} />
                      <span style={{ fontSize: 12, color: '#6b7a72' }}>{tr('θέσεις')}</span>
                      {plan.allCats.map((c) => {
                        const on = s.cats.includes(c);
                        return <button key={c} type="button" onClick={() => setShelf(fi, si, { cats: on ? s.cats.filter((x) => x !== c) : [...s.cats, c] })} className={on ? 'btn-primary' : 'btn-secondary'} style={{ padding: '2px 8px', fontSize: 11 }}>{catName(c)}</button>;
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 560px', minWidth: 300 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#16233f', marginBottom: 8 }}>{tr('Πρόταση από τις πωλήσεις του καταστήματος')}</div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                {fridges.map((f, fi) => <Fridge key={fi} fridge={f} result={plan.result[fi]} size={64} />)}
              </div>
            </div>
            {planAll && allSt && (
              <div style={{ flex: '1 1 560px', minWidth: 300 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#16233f', marginBottom: 2 }}>{tr('Πρόταση από τις συνολικές πωλήσεις όλων των καταστημάτων')}</div>
                <div style={{ fontSize: 11.5, color: '#6b7a72', marginBottom: 8 }}>
                  {allSt.count} {tr('καταστήματα')} · {allSt.start.split('-').reverse().join('/')} – {allSt.end.split('-').reverse().join('/')} · {tr('μέσος όρος τεμαχίων ανά κατάστημα ανά ημέρα')} · {tr('Καλύπτει το')} <strong>{planAll.totalUnits ? Math.round((planAll.placedUnits / planAll.totalUnits) * 100) : 0}%</strong> {tr('των πωλούμενων τεμαχίων')}
                </div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                  {fridges.map((f, fi) => <Fridge key={fi} fridge={f} result={planAll.result[fi]} size={64} />)}
                </div>
              </div>
            )}
          </div>
          <div style={{ marginTop: 16 }}>
            <button className="btn-secondary" onClick={() => setShowOut((v) => !v)}>{showOut ? tr('Απόκρυψη') : tr('Εμφάνιση')} — {tr('Εκτός πλανογράμματος')} ({plan.out.length})</button>
            {showOut && (
              <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12.5, color: '#6b7a72', margin: '0 0 8px' }}>{tr('Προϊόντα που πουλάνε αλλά δεν χωράνε στα ράφια — με σειρά πωλήσεων.')}</p>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead><tr style={{ color: '#97a2b0', textAlign: 'left' }}><th>{tr('Προϊόν')}</th><th>{tr('Κατηγορία')}</th><th style={{ textAlign: 'right' }}>{tr('τεμ./ημέρα')}</th><th style={{ textAlign: 'right' }}>{tr('Σύνολο τεμ.')}</th><th style={{ textAlign: 'right' }}>{tr('Θέση στην κατηγορία')}</th></tr></thead>
                  <tbody>
                    {plan.out.map((o) => (
                      <tr key={o.key} style={{ borderTop: '1px solid #eef1f4' }}>
                        <td style={{ padding: '5px 0' }}>{o.label}{!o.prod && <span style={{ color: '#c77a2b', marginLeft: 6, fontSize: 11 }}>{tr('χωρίς καρτέλα προϊόντος')}</span>}</td>
                        <td>{catName(o.cat)}</td>
                        <td style={{ textAlign: 'right' }}>{fmt1(o.ups)}</td>
                        <td style={{ textAlign: 'right' }}>{o.sold}</td>
                        <td style={{ textAlign: 'right' }}>#{o.rank}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p style={{ fontSize: 11.5, color: '#97a2b0', marginTop: 14 }}>{tr('Η πρόταση βασίζεται στα τεμάχια ανά ημέρα λειτουργίας από όλο το ιστορικό του καταστήματος (τελευταίο Sales Analysis). Προϊόντα «ΕΚΤΟΣ» δεν προτείνονται.')}</p>
        </>
      )}
    </div>
    </div>
  );
}
