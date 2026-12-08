import React, { useEffect, useMemo, useState } from 'react';
import { Planogram, Products, OrdersSettings } from '../api.js';
import { tr } from '../i18n-gr.js';

// Ημερολόγιο παραγγελιών: παραδόσεις Δευτέρα και Παρασκευή, παραγγελία την προηγούμενη μέρα.
// Οι ποσότητες υπολογίζονται live από τις πωλήσεις κάθε σημείου (τελευταίο Sales Analysis).
const CATS = [
  { k: 'S', gr: 'Σαλάτες', en: ['SALADS'] },
  { k: 'W', gr: 'Sandwich', en: ['SANDWICHES - G.S.'] },
  { k: 'M', gr: 'Γεύματα', en: ['THREPSIS MAIN DISHES'] },
  { k: 'P', gr: 'Πάρμα', en: ['PARMA'] },
];
// Ημέρες πωλήσεων που καλύπτει κάθε παράδοση ανά κατηγορία (A = Δευτέρα με μεγάλο διάστημα ή πριν από αργία, B = Παρασκευή ή σύντομο διάστημα)
const DEFAULT_COV = { A: { S: 2.7, W: 3.8, M: 4, P: 4 }, B: { S: 2.4, W: 2.9, M: 3.1, P: 3.3 } };

const DN = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
const MN = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];

const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dmy = (d) => d.getDate() + '/' + (d.getMonth() + 1);
const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

function orthodoxEaster(y) {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
  return addDays(new Date(y, month - 1, day), 13);
}
const holCache = {};
function holidays(y) {
  if (holCache[y]) return holCache[y];
  const s = new Set(['01-01', '01-06', '03-25', '05-01', '08-15', '10-28', '12-25', '12-26'].map((x) => y + '-' + x));
  const e = orthodoxEaster(y);
  [-48, -2, 1, 50].forEach((n) => s.add(ymd(addDays(e, n))));
  holCache[y] = s; return s;
}
const isHoliday = (d) => holidays(d.getFullYear()).has(ymd(d));
const isWorking = (d) => d.getDay() >= 1 && d.getDay() <= 5 && !isHoliday(d);

// Παραδόσεις μεταξύ δύο ημερομηνιών: κάθε Δευ και Παρ· αν είναι αργία, μετακινείται στην προηγούμενη εργάσιμη (αλλιώς στην επόμενη).
// Προεπιλεγμένες ημέρες επίσκεψης ανά σημείο (κυκλικά, ώστε οι επισκέψεις να σπάνε μέσα στην εβδομάδα). 1=Δευ ... 5=Παρ
const DAY_PATTERNS = [[1, 4], [2, 5], [3, 1], [4, 2]];
const defaultDays = (names) => { const o = {}; [...names].sort().forEach((n, i) => { o[n] = DAY_PATTERNS[i % DAY_PATTERNS.length]; }); return o; };

function deliveriesBetween(from, to, wds) {
  const nominal = [];
  for (let d = new Date(from); d <= to; d = addDays(d, 1)) if (wds.includes(d.getDay())) nominal.push(new Date(d));
  const used = new Set(nominal.filter((d) => !isHoliday(d)).map(ymd));
  const out = nominal.map((d) => {
    if (!isHoliday(d)) return { date: d, shifted: false };
    let p = addDays(d, -1);
    while (!isWorking(p)) p = addDays(p, -1);
    if (used.has(ymd(p))) { p = addDays(d, 1); while (!isWorking(p)) p = addDays(p, 1); }
    used.add(ymd(p)); return { date: p, shifted: true };
  });
  return out.sort((a, b) => a.date - b.date);
}
function workingDaysBetween(a, b) { let n = 0; for (let d = new Date(a); d < b; d = addDays(d, 1)) if (isWorking(d)) n++; return n; }

function alloc(total, items) {
  const n = items.length; if (!n) return [];
  const tot = Math.max(total, n); const rem = tot - n; const w = items.reduce((a, x) => a + x.sold, 0) || 1;
  const raw = items.map((x) => (rem * x.sold) / w); const fl = raw.map((r) => Math.floor(r)); let left = rem - fl.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [i, r - fl[i]]).sort((a, b) => b[1] - a[1]).slice(0, left).forEach(([i]) => { fl[i] += 1; });
  return fl.map((f) => 1 + f);
}
function weekdaysIn(a, b) { let n = 0; for (let d = parseYmd(a); d <= parseYmd(b); d = addDays(d, 1)) if (d.getDay() >= 1 && d.getDay() <= 5) n++; return Math.max(1, n); }
const storeShort = (s) => (/kryoneri/i.test(s) ? 'Κρυονέρι' : /gerakas|tottis/i.test(s) ? 'Tottis' : String(s).split(' ')[0]);

export default function OrdersCalendarView({ active, canEdit }) {
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [cov, setCov] = useState(DEFAULT_COV);
  const [loaded, setLoaded] = useState(false);

  const [life, setLife] = useState({ S: '', W: '', M: '', P: '' });
  const [prodLife, setProdLife] = useState({});
  const [dirty, setDirty] = useState(false);
  const [filter, setFilter] = useState('');
  const [storeDays, setStoreDays] = useState({});
  const saveCov = (c) => { setCov(c); setDirty(true); };
  async function saveSettings() {
    try { await OrdersSettings.save({ cov, life, prodLife, storeDays }); setDirty(false); setMsg(tr('Αποθηκεύτηκε.')); }
    catch (e) { setMsg(tr('Σφάλμα αποθήκευσης: ') + (e.message || e)); }
  }

  useEffect(() => {
    if (!active || loaded) return;
    setLoaded(true);
    (async () => {
      try {
        const [s, p, cfg] = await Promise.all([Planogram.sales(), Products.list(), OrdersSettings.get().catch(() => null)]);
        setSales(s); setProducts(p);
        if (cfg) { if (cfg.cov && cfg.cov.A && cfg.cov.B) setCov(cfg.cov); if (cfg.life) setLife((l) => ({ ...l, ...cfg.life })); if (cfg.prodLife) setProdLife(cfg.prodLife); if (cfg.storeDays) setStoreDays(cfg.storeDays); }
      }
      catch (err) { setMsg(tr('Σφάλμα φόρτωσης: ') + (err.message || err)); }
      setLoading(false);
    })();
  }, [active]); // eslint-disable-line

  const byCode = useMemo(() => { const m = {}; products.forEach((p) => { (p.barcodes || []).forEach((b) => { if (b) m[String(b)] = p; }); if (p.barcode) m[String(p.barcode)] = p; }); return m; }, [products]);
  const nn = (x) => String(x || '').toLowerCase().replace(/[^a-zα-ω0-9]/g, '');
  const byName = useMemo(() => { const m = {}; products.forEach((p) => { [p.descriptionEn, p.descriptionGr, p.descriptionErp].forEach((d) => { const k = nn(d); if (k && !m[k]) m[k] = p; }); }); return m; }, [products]);

  // Προϊόντα και ρυθμός πωλήσεων ανά κατάστημα και κατηγορία
  const stores = useMemo(() => sales.filter((s) => !/demo|κεντρικ|central/i.test(s.store)).map((s) => {
    const wd = weekdaysIn(s.start, s.end);
    const cats = {};
    CATS.forEach((c) => { cats[c.k] = {}; });
    (s.rows || []).forEach((r) => {
      const prod = byCode[String(r.scancode)] || byName[nn(r.name)] || null;
      if (prod && prod.status === 'ΕΚΤΟΣ') return;
      const cat = (prod && prod.categoryEn) || r.cat;
      const c = CATS.find((x) => x.en.includes(cat)); if (!c) return;
      const sold = Number(r.sold) || 0; if (sold <= 0) return;
      const label = (prod && (prod.descriptionEn || prod.descriptionGr)) || r.name;
      const k = prod ? 'p:' + prod.id : 'n:' + nn(r.name);
      const o = cats[c.k][k] || (cats[c.k][k] = { key: k, label, sold: 0, code: String(r.scancode || ''), itemCode: (prod && prod.itemCode) || '' }); o.sold += sold;
    });
    const out = {}; CATS.forEach((c) => { const items = Object.values(cats[c.k]); out[c.k] = { items, rate: items.reduce((a, x) => a + x.sold, 0) / wd }; });
    return { name: s.store, short: storeShort(s.store), wd, cats: out };
  }), [sales, byCode, byName]);

  // Ημέρες λήξης: ανά κωδικό (προτεραιότητα) αλλιώς ανά κατηγορία· κενό = χωρίς όριο
  function lifeOf(it, ck) {
    const v = Number(prodLife[it.code]); if (v > 0) return v;
    const c = Number(life[ck]); return c > 0 ? c : Infinity;
  }
  const allProducts = useMemo(() => {
    const m = {};
    stores.forEach((st) => CATS.forEach((c) => st.cats[c.k].items.forEach((it) => { if (!m[it.code || it.key]) m[it.code || it.key] = { code: it.code, itemCode: it.itemCode, label: it.label, cat: c.k }; })));
    return Object.values(m).sort((a, b) => CATS.findIndex((x) => x.k === a.cat) - CATS.findIndex((x) => x.k === b.cat) || a.label.localeCompare(b.label));
  }, [stores]);
  const expiring = (date, gap) => {
    const out = [];
    CATS.forEach((c) => { const v = Number(life[c.k]); if (v > 0 && v < gap) out.push(tr(c.gr) + ': ' + v + ' ' + tr('ημ.') + ' (' + tr('έως') + ' ' + dmy(addDays(date, v)) + ')'); });
    allProducts.forEach((p) => { const v = Number(prodLife[p.code]); if (v > 0 && v < gap) out.push(p.label + ': ' + v + ' ' + tr('ημ.') + ' (' + tr('έως') + ' ' + dmy(addDays(date, v)) + ')'); });
    return out;
  };

  // Πίνακες ποσοτήτων A και B
  // tables[όνομα σημείου][τύπος] = { q: {κατηγορία: [{name,q}]}, catTot: {κατηγορία: n}, grand }
  const tables = useMemo(() => {
    const res = {};
    stores.forEach((st) => {
      res[st.name] = {};
      ['A', 'B'].forEach((t) => {
        const q = {}; const catTot = {}; let grand = 0;
        CATS.forEach((c) => {
          const { items } = st.cats[c.k];
          const eff = items.map((it) => ({ ...it, sold: it.sold * Math.min(cov[t][c.k] || 0, lifeOf(it, c.k)) }));
          const total = items.length ? Math.max(items.length, Math.round(eff.reduce((a, x) => a + x.sold, 0) / st.wd)) : 0;
          const al = alloc(total, eff);
          q[c.k] = items.map((it, i) => ({ name: it.label, q: al[i] }));
          catTot[c.k] = al.reduce((a, b) => a + b, 0); grand += catTot[c.k];
        });
        res[st.name][t] = { q, catTot, grand };
      });
    });
    return res;
  }, [stores, cov, life, prodLife]); // eslint-disable-line

  const effDays = useMemo(() => { const d = defaultDays(stores.map((s) => s.name)); const o = {}; stores.forEach((s) => { o[s.name] = (storeDays[s.name] && storeDays[s.name].length ? storeDays[s.name] : d[s.name]); }); return o; }, [stores, storeDays]);

  // Ημέρες του μήνα
  const days = useMemo(() => {
    const first = month; const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const dMap = {}; const oMap = {};
    stores.forEach((st) => {
      const dl = deliveriesBetween(addDays(first, -14), addDays(last, 21), effDays[st.name] || [1, 5]);
      dl.forEach((x, i) => {
        const next = dl[i + 1] ? dl[i + 1].date : addDays(x.date, 7);
        const gap = workingDaysBetween(x.date, next);
        const type = x.shifted || gap >= 4 ? 'A' : 'B';
        const prev = dl[i - 1] ? dl[i - 1].date : addDays(x.date, -7);
        const e = { store: st, date: x.date, type, cover: next, pull: prev };
        (dMap[ymd(x.date)] = dMap[ymd(x.date)] || []).push(e);
        // Παραγγελία: την εργάσιμη πριν την παράδοση (Σαββατοκύριακα και αργίες δεν γίνονται παραγγελίες)
        let p = addDays(x.date, -1); while (!isWorking(p)) p = addDays(p, -1);
        (oMap[ymd(p)] = oMap[ymd(p)] || []).push(e);
      });
    });
    const arr = [];
    for (let d = new Date(first); d <= last; d = addDays(d, 1)) {
      const og = {}; (oMap[ymd(d)] || []).forEach((e) => { (og[ymd(e.date)] = og[ymd(e.date)] || []).push(e); });
      arr.push({ date: new Date(d), delivery: dMap[ymd(d)], order: Object.keys(og).sort().map((k) => og[k]) });
    }
    return arr;
  }, [month, stores, effDays]);

  const dname = (d) => tr(DN[d.getDay()]) + ' ' + dmy(d);
  const todayKey = ymd(today);

  const tOf = (e) => tables[e.store.name][e.type];
  const grandOf = (es) => es.reduce((a, e) => a + tOf(e).grand, 0);

  function Matrix({ entries }) {
    const th = { padding: '3px 6px', textAlign: 'center', fontSize: 11.5, background: '#d9eee0' };
    const td = { padding: '2px 6px', textAlign: 'center', fontSize: 12, borderTop: '1px solid #eef1f4' };
    const rowsOf = (ck) => {
      const m = {};
      entries.forEach((e, i) => tOf(e).q[ck].forEach((r) => { if (!m[r.name]) m[r.name] = entries.map(() => 0); m[r.name][i] += r.q; }));
      return Object.keys(m).sort((x, y) => m[y].reduce((a, b) => a + b, 0) - m[x].reduce((a, b) => a + b, 0)).map((n) => ({ name: n, q: m[n] }));
    };
    return (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 300 }}>
          <thead><tr><th style={{ ...th, textAlign: 'left' }}>{tr('Προϊόν')}</th>{entries.map((e) => <th key={e.store.name} style={th}>{tr(e.store.short)} ({e.type})</th>)}{entries.length > 1 && <th style={th}>{tr('Σύνολο')}</th>}</tr></thead>
          <tbody>
            {CATS.map((c) => (
              <React.Fragment key={c.k}>
                <tr><td colSpan={entries.length + 2} style={{ background: '#f4e9c8', fontWeight: 700, fontSize: 11.5, padding: '3px 6px' }}>{tr(c.gr).toUpperCase()}</td></tr>
                {rowsOf(c.k).map((r) => (
                  <tr key={r.name}><td style={{ ...td, textAlign: 'left' }}>{r.name}</td>{r.q.map((v, i) => <td key={i} style={td}>{v || '–'}</td>)}{entries.length > 1 && <td style={{ ...td, fontWeight: 700 }}>{r.q.reduce((a, b) => a + b, 0)}</td>}</tr>
                ))}
                <tr style={{ background: '#eef1f4', fontWeight: 700 }}><td style={{ ...td, textAlign: 'left' }}>{tr('Σύνολο')} {tr(c.gr)}</td>{entries.map((e, i) => <td key={i} style={td}>{tOf(e).catTot[c.k]}</td>)}{entries.length > 1 && <td style={td}>{entries.reduce((a, e) => a + tOf(e).catTot[c.k], 0)}</td>}</tr>
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  function Summary({ entries }) {
    const th = { padding: '3px 8px', textAlign: 'center', fontSize: 11.5, background: '#eef1f4' };
    const td = { padding: '3px 8px', textAlign: 'center', fontSize: 12.5, borderTop: '1px solid #eef1f4' };
    return (
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr><th style={{ ...th, textAlign: 'left' }}></th>{entries.map((e) => <th key={e.store.name} style={th}>{tr(e.store.short)} ({e.type})</th>)}{entries.length > 1 && <th style={th}>{tr('Σύνολο')}</th>}</tr></thead>
        <tbody>
          {CATS.map((c) => (<tr key={c.k}><td style={{ ...td, textAlign: 'left' }}>{tr(c.gr)}</td>{entries.map((e, i) => <td key={i} style={td}>{tOf(e).catTot[c.k]}</td>)}{entries.length > 1 && <td style={{ ...td, fontWeight: 700 }}>{entries.reduce((a, e) => a + tOf(e).catTot[c.k], 0)}</td>}</tr>))}
          <tr style={{ fontWeight: 700 }}><td style={{ ...td, textAlign: 'left' }}>{tr('ΣΥΝΟΛΟ')}</td>{entries.map((e, i) => <td key={i} style={td}>{tOf(e).grand}</td>)}{entries.length > 1 && <td style={td}>{grandOf(entries)}</td>}</tr>
        </tbody>
      </table>
    );
  }

  function Banner({ color, children, today: isToday }) {
    return <div style={{ background: color, color: '#fff', padding: '6px 12px', borderRadius: '8px 8px 0 0', fontWeight: 700, fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}>{children}{isToday && <span style={{ marginLeft: 'auto', background: '#fff', color, borderRadius: 10, fontSize: 11, padding: '1px 8px' }}>{tr('Σήμερα')}</span>}</div>;
  }

  function DayCard({ d }) {
    const key = ymd(d.date); const isToday = key === todayKey; const w = d.date.getDay();
    const hol = isHoliday(d.date);
    const box = { border: '1px solid #e4e9e6', borderRadius: 8, marginBottom: 12, background: '#fff', outline: isToday ? '2px solid #1d7a4c' : 'none' };
    const body = { padding: '8px 12px', fontSize: 13, lineHeight: 1.5 };
    const blocks = [];
    if (d.delivery) {
      const es = d.delivery; const names = es.map((e) => tr(e.store.short)).join(', ');
      blocks.push(
        <div key="del">
          <Banner color="#1d7a4c" today={isToday}>{dname(d.date)} · {tr('ΠΑΡΑΔΟΣΗ')} · {names} · {grandOf(es)} {tr('τεμ.')}</Banner>
          <div style={body}>
            <div><b>1.</b> {tr('Αποσύρεις τις σαλάτες και τα sandwich της παρτίδας')} {es.map((e) => tr(e.store.short) + ' ' + dname(e.pull)).join(' · ')}{tr(', και ό,τι άλλο λήγει πριν την επόμενη επίσκεψη (γεύματα/Πάρμα: έλεγχος ημερομηνίας).')}</div>
            <div><b>2.</b> {tr('Τοποθετείς τα παρακάτω προϊόντα, με πλήρη γκάμα (τουλάχιστον 1 τεμ. από κάθε προϊόν).')}</div>
            <div><b>3.</b> {tr('Ελέγχεις θερμοκρασίες. Η παράδοση καλύπτει μέχρι')} {es.map((e) => tr(e.store.short) + ' ' + dname(e.cover)).join(' · ')}.</div>
            {es.map((e) => { const gap = Math.round((e.cover - d.date) / 86400000); const ex = expiring(d.date, gap); return ex.length > 0 && (
              <div key={e.store.name} style={{ marginTop: 6, background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 6, padding: '6px 10px', fontSize: 12.5 }}>
                <b>{tr(e.store.short)}: {tr('Λήγουν πριν την επόμενη παράδοση')}</b> ({gap} {tr('ημέρες')}): {ex.join(' · ')}
              </div>); })}
            <div style={{ marginTop: 6 }}><Summary entries={es} /></div>
            <details style={{ marginTop: 6 }}><summary style={{ cursor: 'pointer', fontSize: 12.5 }}>{tr('Αναλυτικά ανά προϊόν')}</summary><Matrix entries={es} /></details>
          </div>
        </div>
      );
    }
    (d.order || []).forEach((es, oi) => {
      const dd = es[0].date; const names = es.map((e) => tr(e.store.short)).join(', ');
      blocks.push(
        <div key={"ord" + oi}>
          <Banner color="#2f5fb3" today={isToday && !d.delivery && oi === 0}>{dname(d.date)} · {tr('ΠΑΡΑΓΓΕΛΙΑ για')} {dname(dd)} · {names} · {grandOf(es)} {tr('τεμ.')} · {tr('έως 13:00')}</Banner>
          <div style={body}>
            <div><b>1.</b> {tr('Κοίτα πωλήσεις και καταστροφές των τελευταίων ημερών· αν κάτι έμεινε ή τελείωσε, προσάρμοσε.')}</div>
            <div><b>2.</b> {tr('Δίνεις την παρακάτω παραγγελία μέχρι τις 13:00 για την παράδοση της')} {dname(dd)}.</div>
            <div style={{ marginTop: 6 }}><Summary entries={es} /></div>
            <details style={{ marginTop: 6 }}><summary style={{ cursor: 'pointer', fontSize: 12.5 }}>{tr('Αναλυτικά ανά προϊόν')}</summary><Matrix entries={es} /></details>
          </div>
        </div>
      );
    });
    if (!blocks.length) {
      let txt; let col = '#6b7684';
      if (hol) { txt = tr('Αργία, καμία παράδοση. Έλεγχος εφαρμογής: πωλήσεις, θερμοκρασίες, ληγμένα.'); col = '#c0392b'; }
      else if (w === 0 || w === 6) { txt = tr('Σαββατοκύριακο, χωρίς παράδοση. Έλεγχος εφαρμογής (πωλήσεις, θερμοκρασίες).'); col = '#e0703a'; }
      else if (w === 2) txt = tr('Έλεγχος πωλήσεων της Δευτέρας: τι τελείωσε ή έμεινε. Σημειώνεις διορθώσεις για την επόμενη παραγγελία.');
      else if (w === 3) txt = tr('Έλεγχος καταστροφών και ληγμένων της εβδομάδας. Προετοιμασία της επόμενης παραγγελίας.');
      else if (w === 4) txt = tr('Έλεγχος εκκρεμοτήτων θερμοκρασίας. Ενημέρωση οδηγού για την επόμενη παράδοση.');
      else txt = tr('Έλεγχος εφαρμογής: πωλήσεις, θερμοκρασίες, εκκρεμότητες.');
      return (
        <div style={box}>
          <Banner color={col} today={isToday}>{dname(d.date)}</Banner>
          <div style={body}>{txt}</div>
        </div>
      );
    }
    return <div style={box}>{blocks}</div>;
  }

  const inp = { width: 52, padding: '2px 4px', borderRadius: 6, border: '1px solid #cfd6df', fontSize: 12.5 };
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 20, paddingBottom: 80, background: '#f9fafb', boxSizing: 'border-box' }}>
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{tr('Ημερολόγιο παραγγελιών')}</h2>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className="btn-secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
            <strong style={{ minWidth: 150, textAlign: 'center' }}>{tr(MN[month.getMonth()])} {month.getFullYear()}</strong>
            <button className="btn-secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
            <button className="btn-secondary" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>{tr('Σήμερα')}</button>
          </div>
        </div>
        {msg && <div style={{ fontSize: 13, background: '#f2f5f3', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>{msg}</div>}
        {loading && <div style={{ color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}
        {!loading && stores.length === 0 && <div style={{ color: '#6b7a72', fontSize: 13 }}>{tr('Δεν βρέθηκαν δεδομένα πωλήσεων.')}</div>}
        {!loading && stores.length > 0 && (
          <>
            <div style={{ fontSize: 12.5, color: '#6b7a72', marginBottom: 10 }}>
              {tr('Κάθε σημείο έχει δικές του ημέρες επίσκεψης, ώστε οι παραδόσεις να σπάνε μέσα στην εβδομάδα (ρυθμίζονται παρακάτω). Αν η ημέρα είναι αργία, η παράδοση μετακινείται στην προηγούμενη εργάσιμη. Τα Σαββατοκύριακα και τις αργίες δεν γίνονται παραγγελίες: η παραγγελία δίνεται την εργάσιμη πριν την παράδοση, μέχρι τις 13:00. Οι ποσότητες υπολογίζονται live από τις πωλήσεις κάθε σημείου.')}
            </div>
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5 }}>{tr('Ημέρες επίσκεψης ανά σημείο')}</summary>
              <div style={{ fontSize: 12.5, padding: '8px 0', lineHeight: 1.8 }}>
                <div style={{ color: '#6b7a72', marginBottom: 6 }}>{tr('Διάλεξε σε ποιες ημέρες παραδίδεται κάθε σημείο. Η προεπιλογή μοιράζει τις επισκέψεις στην εβδομάδα.')}</div>
                {stores.map((st) => (
                  <div key={st.name} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong style={{ width: 110 }}>{tr(st.short)}</strong>
                    {[1, 2, 3, 4, 5].map((w) => (
                      <label key={w} style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                        <input type="checkbox" disabled={!canEdit} checked={(effDays[st.name] || []).includes(w)}
                          onChange={(e) => { const cur = effDays[st.name] || []; const nx = e.target.checked ? [...cur, w] : cur.filter((x) => x !== w); if (!nx.length) return; setStoreDays({ ...effDays, [st.name]: nx.sort() }); setDirty(true); }} />
                        {tr(DN[w])}
                      </label>
                    ))}
                  </div>
                ))}
                <button className="btn-secondary" style={{ marginTop: 6 }} disabled={!canEdit} onClick={() => { setStoreDays({}); setDirty(true); }}>{tr('Προεπιλογή')}</button>
              </div>
            </details>
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5 }}>{tr('Παραδοχές υπολογισμού')}</summary>
              <div style={{ fontSize: 12.5, padding: '8px 0', lineHeight: 1.6 }}>
                <div style={{ color: '#6b7a72', marginBottom: 6 }}>{tr('Ποσότητα = μέσος όρος πωλήσεων ανά εργάσιμη του σημείου × ημέρες κάλυψης, με τουλάχιστον 1 τεμ. από κάθε προϊόν. Πίνακας A: Δευτέρα με 4+ εργάσιμες μέχρι την επόμενη παράδοση ή παράδοση πριν από αργία. Πίνακας B: οι υπόλοιπες.')}</div>
                {['A', 'B'].map((t) => (
                  <div key={t} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                    <strong style={{ width: 90 }}>{tr('Πίνακας')} {t}</strong>
                    {CATS.map((c) => (
                      <label key={c.k} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{tr(c.gr)}
                        <input type="number" step="0.1" min="0" style={inp} value={cov[t][c.k]} onChange={(e) => saveCov({ ...cov, [t]: { ...cov[t], [c.k]: Number(e.target.value) || 0 } })} />
                      </label>
                    ))}
                  </div>
                ))}
                <button className="btn-secondary" onClick={() => saveCov(DEFAULT_COV)}>{tr('Προεπιλογή')}</button>
                <span style={{ marginLeft: 8, color: '#97a2b0' }}>{tr('ημέρες κάλυψης ανά κατηγορία')}</span>
              </div>
            </details>
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5 }}>{tr('Ημέρες λήξης (διάρκεια ζωής) ανά κατηγορία και κωδικό')}</summary>
              <div style={{ fontSize: 12.5, padding: '8px 0', lineHeight: 1.6 }}>
                <div style={{ color: '#6b7a72', marginBottom: 6 }}>{tr('Πόσες ημέρες μετά την παράδοση λήγει το προϊόν. Ο κωδικός υπερισχύει της κατηγορίας· κενό = χωρίς όριο. Οι ποσότητες δεν καλύπτουν περισσότερες ημέρες από τη λήξη και οι παραδόσεις δείχνουν τι λήγει πριν την επόμενη.')}</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                  <strong>{tr('Ανά κατηγορία')}</strong>
                  {CATS.map((c) => (
                    <label key={c.k} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{tr(c.gr)}
                      <input type="number" min="0" step="1" style={inp} disabled={!canEdit} value={life[c.k]} onChange={(e) => { setLife({ ...life, [c.k]: e.target.value }); setDirty(true); }} />
                    </label>
                  ))}
                </div>
                <input placeholder={tr('Αναζήτηση προϊόντος ή κωδικού')} value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...inp, width: 260, marginBottom: 6 }} />
                <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid #eef1f4', borderRadius: 6 }}>
                  <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                    <thead><tr style={{ background: '#eef1f4', fontSize: 11.5 }}><th style={{ textAlign: 'left', padding: '3px 6px' }}>{tr('Κωδικός')}</th><th style={{ textAlign: 'left', padding: '3px 6px' }}>{tr('Προϊόν')}</th><th style={{ textAlign: 'left', padding: '3px 6px' }}>{tr('Κατηγορία')}</th><th style={{ padding: '3px 6px' }}>{tr('Ημέρες λήξης')}</th></tr></thead>
                    <tbody>
                      {allProducts.filter((p) => { const q = filter.trim().toLowerCase(); return !q || (p.label + ' ' + p.code + ' ' + p.itemCode).toLowerCase().includes(q); }).map((p) => {
                        const ck = p.cat; const def = Number(life[ck]) > 0 ? life[ck] : '';
                        return (
                          <tr key={p.code + p.label} style={{ borderTop: '1px solid #eef1f4' }}>
                            <td style={{ padding: '2px 6px', fontSize: 12 }}>{p.itemCode || p.code}</td>
                            <td style={{ padding: '2px 6px', fontSize: 12 }}>{p.label}</td>
                            <td style={{ padding: '2px 6px', fontSize: 12 }}>{tr(CATS.find((c) => c.k === ck).gr)}</td>
                            <td style={{ padding: '2px 6px', textAlign: 'center' }}>
                              <input type="number" min="0" step="1" style={inp} disabled={!canEdit} placeholder={String(def)} value={prodLife[p.code] || ''}
                                onChange={(e) => { const v = e.target.value; setProdLife((m) => { const n = { ...m }; if (v === '') delete n[p.code]; else n[p.code] = Number(v); return n; }); setDirty(true); }} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
            {canEdit && dirty && (
              <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
                <button className="btn-primary" onClick={saveSettings}>{tr('Αποθήκευση')}</button>
                <span style={{ fontSize: 12.5, color: '#6b7a72' }}>{tr('Οι αλλαγές φαίνονται αμέσως στο ημερολόγιο· αποθήκευσε για να τις δουν και οι υπόλοιποι.')}</span>
              </div>
            )}
            {days.map((d) => <DayCard key={ymd(d.date)} d={d} />)}
          </>
        )}
      </div>
    </div>
  );
}
