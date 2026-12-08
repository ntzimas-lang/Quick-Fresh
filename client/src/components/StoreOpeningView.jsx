import React, { useEffect, useMemo, useState } from 'react';
import { StoreOpenings, StoreEquipment } from '../api.js';
import { currentEmail } from './EditRecordModal.jsx';
import { tr } from '../i18n-gr.js';

const has = (a) => Array.isArray(a) && a.length > 0;
export const OPENING_TEMPLATE = [
  { group: 'Συμβάσεις & έγγραφα', steps: [
    { k: 'contract', t: 'Υπογεγραμμένη σύμβαση συνεργασίας', auto: (e) => has(e?.contractFiles) },
    { k: 'spacecontract', t: 'Σύμβαση παραχώρησης χώρου (εάν απαιτείται)' },
    { k: 'activity', t: 'Έναρξη δραστηριότητας (ΚΑΔ vending)' },
    { k: 'tax', t: 'Φορολογική συμμόρφωση (ΑΑΔΕ)' },
    { k: 'haccp', t: 'Συμμόρφωση με ΕΦΕΤ - HACCP' },
    { k: 'license', t: 'Γνωστοποίηση / άδεια αυτόματων πωλητών (εάν απαιτείται)', auto: (e) => has(e?.licenseFiles) },
    { k: 'insurance', t: 'Ένταξη στο ασφαλιστήριο (εάν απαιτείται κάθε φορά)', auto: (e) => has(e?.insuranceFiles) },
    { k: 'assets', t: 'Παραχώρηση εξοπλισμού / υπεύθυνη δήλωση', auto: (e) => has(e?.assetTransferFiles) || has(e?.declarationFiles) },
  ] },
  { group: 'Υποδομή & εξοπλισμός', steps: [
    { k: 'spacecheck', t: 'Έλεγχος χώρου (αριθμός ρεύματος, νερού, θέση)' },
    { k: 'utilities', t: 'Παροχές ρεύμα – νερό – internet' },
    { k: 'transport', t: 'Προγραμματισμός μεταφοράς εξοπλισμού' },
    { k: 'install', t: 'Εγκατάσταση ψυγείων / Pico / καφέ / μικροκυμάτων / παγομηχανής / frappe' },
    { k: 'payment', t: 'Σύνδεση πληρωμών ενεργή (δοκιμή πληρωμών)' },
    { k: 'trial', t: 'Δοκιμαστική λειτουργία ολοκληρωμένη' },
  ] },
  { group: 'Συστήματα', steps: [
    { k: 'ecom', t: 'Δημιουργία λογαριασμού e-commerce / 365', owner: 'Κωνσταντίνος Ζαχαριουδάκης', auto: (e) => !!(e?.ecommerceUsername) },
    { k: 'mail', t: 'Δημιουργία mail καταστήματος (<Κατάστημα>-QnF@gefsinus.gr)', owner: 'Τμήμα IT' },
    { k: 'appstore', t: 'Καταχώρηση καταστήματος & εξοπλισμού στην εφαρμογή', auto: (e) => !!(e && (e.equipment || []).some((p) => p.fridgeNo || p.stockwellNo)) },
    { k: 'route', t: 'Προσθήκη στο δρομολόγιο οδηγού', owner: 'Γιάννης Φραγκόπουλος' },
  ] },
  { group: 'Προϊόντα', steps: [
    { k: 'pricelist', t: 'Εγκεκριμένος τιμοκατάλογος', auto: (e) => has(e?.priceListFiles) },
    { k: 'planogram', t: 'Πλανόγραμμα ραφιών' },
    { k: 'firstorder', t: 'Πρώτη παραγγελία & παράδοση' },
    { k: 'fill', t: 'Γέμισμα ραφιών & καταχώρηση ημερομηνιών λήξης' },
  ] },
  { group: 'Προώθηση', steps: [
    { k: 'adv', t: 'Παράδοση διαφημιστικού υλικού πριν την έναρξη', owner: 'Άκης Κορωνάκης' },
    { k: 'inform', t: 'Ενημέρωση προσωπικού του πελάτη για την έναρξη λειτουργίας' },
  ] },
  { group: 'Λανσάρισμα', steps: [
    { k: 'prep', t: 'Προετοιμασία μετά την υπογραφή σύμβασης', owner: 'Γιώργος Καλογήρου' },
    { k: 'golive', t: 'Έναρξη λειτουργίας (go-live)', owner: 'Δήμητρα Θεοδωράκη' },
    { k: 'announce', t: 'Ενημέρωση Logistics / Planning / Παραγωγής / Αποθήκης' },
    { k: 'week1', t: 'Έλεγχος πρώτης εβδομάδας (πωλήσεις, ελλείψεις)' },
    { k: 'temps', t: 'Έναρξη καταγραφής θερμοκρασιών' },
    { k: 'survey', t: 'Έρευνα ικανοποίησης στον 1 μήνα' },
  ] },
];
const ALL = OPENING_TEMPLATE.flatMap((g) => g.steps);
const today = () => new Date().toISOString().slice(0, 10);

function calc(rec, eq) {
  const st = rec?.steps || {};
  const items = [...ALL.map((s) => ({ k: s.k, done: !!st[s.k]?.done || (!st[s.k]?.manualOff && !!s.auto?.(eq)) })),
    ...(rec?.customSteps || []).map((c) => ({ k: c.id, done: !!c.done }))];
  const done = items.filter((i) => i.done).length;
  return { done, total: items.length, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
}

export default function StoreOpeningView({ canEdit, active }) {
  const [recs, setRecs] = useState([]);
  const [eqs, setEqs] = useState([]);
  const [sel, setSel] = useState('');
  const [filter, setFilter] = useState('open');
  const [newStore, setNewStore] = useState('');
  const [custom, setCustom] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    try { const [r, e] = await Promise.all([StoreOpenings.list(), StoreEquipment.list()]); setRecs(r); setEqs(e); } catch (x) { setErr(String(x.message || x)); }
  };
  useEffect(() => { if (active) load(); }, [active]);

  const eqOf = (s) => eqs.find((e) => (e.store || '').trim() === s);
  const rows = useMemo(() => recs.map((r) => ({ r, c: calc(r, eqOf(r.store)) })).filter(({ c }) => filter === 'all' || (filter === 'open' ? c.pct < 100 : c.pct === 100)).sort((a, b) => a.c.pct - b.c.pct), [recs, eqs, filter]);
  const cur = recs.find((r) => r.store === sel);
  const free = eqs.map((e) => (e.store || '').trim()).filter((s) => s && s !== 'Inventory Units' && !recs.some((r) => r.store === s));

  const persist = async (rec) => {
    setRecs((p) => p.map((x) => (x.store === rec.store ? rec : x)));
    try { await StoreOpenings.save(rec.store, rec); } catch (x) { setErr(String(x.message || x)); load(); }
  };
  const setStep = async (k, patch) => {
    const who = await currentEmail();
    const prev = cur.steps?.[k] || {};
    const next = { ...prev, ...patch };
    if ('done' in patch) { next.doneAt = patch.done ? today() : ''; next.doneBy = patch.done ? who : ''; next.manualOff = !patch.done; }
    persist({ ...cur, steps: { ...(cur.steps || {}), [k]: next } });
  };
  const start = async () => {
    const s = newStore.trim(); if (!s) return;
    const rec = { store: s, id: s, targetDate: '', steps: {}, customSteps: [], createdAt: new Date().toISOString() };
    setRecs((p) => [...p, rec]); setSel(s); setNewStore('');
    try { await StoreOpenings.save(s, rec); } catch (x) { setErr(String(x.message || x)); }
  };
  const remove = async () => {
    if (!window.confirm(tr('Διαγραφή της διαδικασίας ανοίγματος για αυτό το κατάστημα;'))) return;
    await StoreOpenings.remove(cur.store); setSel(''); load();
  };

  const chip = { fontSize: 11, padding: '2px 8px', borderRadius: 10, background: '#eef1f5', color: '#4a5666' };
  const inp = { padding: '4px 6px', border: '1px solid #d5dbe3', borderRadius: 6, fontSize: 12 };
  const bar = (pct) => (
    <div style={{ height: 8, background: '#eef1f5', borderRadius: 4, margin: '8px 0' }}>
      <div style={{ width: pct + '%', height: '100%', borderRadius: 4, background: pct === 100 ? '#27ae60' : '#2980b9' }} />
    </div>
  );

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: 16 }}>
      <h2 style={{ margin: '0 0 12px' }}>{tr('Άνοιγμα Καταστήματος')}</h2>
      {err && <div style={{ color: '#c0392b', marginBottom: 8 }}>{err}</div>}
      {!cur && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
            {[['open', 'Σε εξέλιξη'], ['done', 'Ολοκληρωμένα'], ['all', 'Όλα']].map(([k, l]) => (
              <button key={k} className={'btn' + (filter === k ? ' primary' : '')} onClick={() => setFilter(k)}>{tr(l)}</button>
            ))}
            {canEdit && (
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                <input list="opening-stores" style={inp} value={newStore} onChange={(e) => setNewStore(e.target.value)} placeholder={tr('Κατάστημα…')} />
                <datalist id="opening-stores">{free.map((s) => <option key={s} value={s} />)}</datalist>
                <button className="btn primary" onClick={start}>{tr('Νέο άνοιγμα')}</button>
              </span>
            )}
          </div>
          {rows.length === 0 && <div style={{ color: '#97a2b0' }}>{tr('Δεν υπάρχουν καταστήματα σε διαδικασία ανοίγματος.')}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
            {rows.map(({ r, c }) => {
              const late = (r.steps && Object.values(r.steps).some((s) => s.due && s.due < today() && !s.done)) || (r.targetDate && r.targetDate < today() && c.pct < 100);
              return (
                <div key={r.store} onClick={() => setSel(r.store)} style={{ cursor: 'pointer', border: '1px solid #e1e6ec', borderRadius: 10, padding: 12, background: '#fff' }}>
                  <div style={{ fontWeight: 600 }}>{r.store}</div>
                  {bar(c.pct)}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span style={chip}>{c.done}/{c.total} · {c.pct}%</span>
                    {r.targetDate && <span style={chip}>{tr('Στόχος')}: {r.targetDate}</span>}
                    {late && <span style={{ ...chip, background: '#fdecea', color: '#c0392b' }}>{tr('Καθυστέρηση')}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {cur && (() => {
        const eq = eqOf(cur.store); const c = calc(cur, eq);
        return (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
              <button className="btn" onClick={() => setSel('')}>← {tr('Πίσω')}</button>
              <b style={{ fontSize: 16 }}>{cur.store}</b>
              <span style={chip}>{c.done}/{c.total} · {c.pct}%</span>
              <label style={{ fontSize: 12 }}>{tr('Ημερομηνία στόχος')}: <input type="date" style={inp} disabled={!canEdit} value={cur.targetDate || ''} onChange={(e) => persist({ ...cur, targetDate: e.target.value })} /></label>
              {canEdit && <button className="btn" style={{ marginLeft: 'auto' }} onClick={remove}>{tr('Διαγραφή')}</button>}
            </div>
            {bar(c.pct)}
            {OPENING_TEMPLATE.map((g) => (
              <div key={g.group} style={{ marginBottom: 14 }}>
                <div style={{ fontWeight: 600, margin: '6px 0' }}>{tr(g.group)}</div>
                {g.steps.map((s) => {
                  const st = cur.steps?.[s.k] || {};
                  const auto = !st.done && !st.manualOff && !!s.auto?.(eq);
                  const done = !!st.done || auto;
                  const late = !done && st.due && st.due < today();
                  return (
                    <div key={s.k} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 8px', borderBottom: '1px solid #eef1f5' }}>
                      <input type="checkbox" disabled={!canEdit} checked={done} onChange={(e) => setStep(s.k, { done: e.target.checked })} />
                      <span style={{ flex: '1 1 220px', textDecoration: done ? 'line-through' : 'none', color: done ? '#97a2b0' : 'inherit' }}>{tr(s.t)}</span>
                      {auto && <span style={{ ...chip, background: '#e8f6ee', color: '#1e8449' }}>{tr('Αυτόματα από την εφαρμογή')}</span>}
                      {late && <span style={{ ...chip, background: '#fdecea', color: '#c0392b' }}>{tr('Καθυστέρηση')}</span>}
                      <input style={{ ...inp, width: 130 }} disabled={!canEdit} placeholder={tr('Υπεύθυνος')} value={st.owner ?? (s.owner ? tr(s.owner) : '')} onChange={(e) => setStep(s.k, { owner: e.target.value })} />
                      <input type="date" style={inp} disabled={!canEdit} value={st.due || ''} onChange={(e) => setStep(s.k, { due: e.target.value })} />
                      <input style={{ ...inp, width: 160 }} disabled={!canEdit} placeholder={tr('Σημείωση')} value={st.note || ''} onChange={(e) => setStep(s.k, { note: e.target.value })} />
                      {st.done && st.doneAt && <span style={{ fontSize: 11, color: '#97a2b0' }}>{st.doneAt}</span>}
                    </div>
                  );
                })}
              </div>
            ))}
            <div style={{ fontWeight: 600, margin: '6px 0' }}>{tr('Επιπλέον βήματα')}</div>
            {(cur.customSteps || []).map((cs) => (
              <div key={cs.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', borderBottom: '1px solid #eef1f5' }}>
                <input type="checkbox" disabled={!canEdit} checked={!!cs.done} onChange={(e) => persist({ ...cur, customSteps: cur.customSteps.map((x) => (x.id === cs.id ? { ...x, done: e.target.checked } : x)) })} />
                <span style={{ flex: 1, textDecoration: cs.done ? 'line-through' : 'none' }}>{cs.title}</span>
                {canEdit && <button className="btn" onClick={() => persist({ ...cur, customSteps: cur.customSteps.filter((x) => x.id !== cs.id) })}>✕</button>}
              </div>
            ))}
            {canEdit && (
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <input style={{ ...inp, flex: 1 }} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={tr('Νέο βήμα…')} />
                <button className="btn" onClick={() => { if (!custom.trim()) return; persist({ ...cur, customSteps: [...(cur.customSteps || []), { id: 'c' + Date.now(), title: custom.trim(), done: false }] }); setCustom(''); }}>{tr('Προσθήκη')}</button>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
