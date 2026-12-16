import React, { useEffect, useState } from 'react';
import { Destructions, Entries, supabase } from '../api.js';
import { pendingByDay, movementRows } from '../destructionsPending.js';
import AlertBox from './AlertBox.jsx';
import { tr } from '../i18n-gr.js';

const WD = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
const fmtDay = (iso) => `${tr(WD[new Date(iso + 'T00:00:00Z').getUTCDay()])} ${iso.split('-').reverse().join('/')}`;
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const qtyFmt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');

function useOpen(key) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== 'closed'; } catch (e) { return true; } });
  const toggle = () => setOpen((v) => { const n = !v; try { localStorage.setItem(key, n ? 'open' : 'closed'); } catch (e) { /* χωρίς αποθήκευση */ } return n; });
  return [open, toggle];
}

// Πλαίσιο μέσα στη σελίδα «Καταστροφές Καταστήματα»: ενοποιημένη λίστα κινήσεων προς πέρασμα στην 365
// («Μπαίνουν» = καταχωρήσεις λήξης, «Βγαίνουν» = καταστροφές). Μετά το πέρασμα η γραμμή σημειώνεται
// «περάστηκε» και μένει ως ιστορικό (δεν διαγράφεται).
const dm = (iso) => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; };
const dmy = (iso) => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; };
export function PendingDestructionsPanel({ list, canDelete, onMarked }) {
  const [open, toggle] = useOpen('qf_banner_destr_panel');
  const [entries, setEntries] = useState([]);
  const [view, setView] = useState('pending');
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { Entries.list().then(setEntries).catch(() => {}); }, []);
  const rows = movementRows(list, entries);
  const pending = rows.filter((r) => !r.done).sort((a, b) => a.day.localeCompare(b.day) || a.store.localeCompare(b.store, 'el') || a.description.localeCompare(b.description, 'el'));
  const passed = rows.filter((r) => r.done).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  if (!rows.length) return null;
  const shown = view === 'pending' ? pending : passed;
  const chosen = shown.filter((r) => sel[r.key]);
  const allOn = shown.length > 0 && chosen.length === shown.length;

  async function mark(done) {
    if (!chosen.length) return;
    setBusy(true); setErr('');
    try {
      const { data: u } = await supabase.auth.getUser();
      const email = (u && u.user && u.user.email) || '';
      const updDestr = []; const updEntries = [];
      for (const r of chosen) {
        const body = { ...r.raw, in365Done: done, in365At: done ? new Date().toISOString() : '', in365By: done ? email : '' };
        if (r.source === 'destruction') updDestr.push(await Destructions.update(r.id, body));
        else updEntries.push(await Entries.update(r.id, body));
      }
      if (updEntries.length) setEntries((prev) => prev.map((e) => updEntries.find((x) => x.id === e.id) || e));
      if (updDestr.length && onMarked) onMarked(updDestr);
      setSel({});
    } catch (e) { setErr(tr('Σφάλμα αποθήκευσης: ') + (e.message || e)); }
    setBusy(false);
  }

  const th = { padding: '6px 8px', textAlign: 'left', color: '#6b7684', fontWeight: 400, fontSize: 12 };
  const td = { padding: '6px 8px' };
  const chip = (active, label, onClick, bg, fg) => (
    <button onClick={onClick} style={{ border: 'none', cursor: 'pointer', fontSize: 12.5, padding: '4px 12px', borderRadius: 8, fontWeight: active ? 700 : 500, background: active ? bg : '#f1f3f5', color: active ? fg : '#6b7684' }}>{label}</button>
  );
  return (
    <div style={{ marginBottom: 16, background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: '12px 14px', fontSize: 13 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <strong style={{ fontSize: 15, color: '#16233f' }}>{tr('Εκκρεμότητες για την 365')}</strong>
        <button onClick={toggle} style={{ border: 'none', background: 'transparent', color: '#2f8f8a', fontWeight: 700, cursor: 'pointer', fontSize: 13 }}>{open ? tr('Απόκρυψη ▴') : tr('Εμφάνιση ▾')}</button>
      </div>
      {open && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '8px 0 10px' }}>
            {chip(view === 'pending', tr('Εκκρεμούν') + ' ' + pending.length, () => { setView('pending'); setSel({}); }, '#fff3df', '#a35f12')}
            {chip(view === 'passed', tr('Περάστηκαν') + ' ' + passed.length, () => { setView('passed'); setSel({}); }, '#e4f4ea', '#1d7a4c')}
            <span style={{ flex: 1 }} />
            {canDelete && (view === 'pending'
              ? <button className="btn-primary" disabled={busy || !chosen.length} style={{ fontSize: 12.5, padding: '5px 12px' }} onClick={() => mark(true)}>{busy ? tr('Αποθήκευση…') : tr('Σημείωση ως περασμένων') + ' (' + chosen.length + ')'}</button>
              : <button className="btn-secondary" disabled={busy || !chosen.length} style={{ fontSize: 12.5, padding: '5px 12px' }} onClick={() => mark(false)}>{tr('Επαναφορά σε εκκρεμότητα') + ' (' + chosen.length + ')'}</button>)}
          </div>
          <div style={{ color: '#6b7a72', marginBottom: 8 }}>{tr('Πέρασε τις κινήσεις στην 365 και μετά τσέκαρέ τες. Οι γραμμές που περάστηκαν μένουν στο ιστορικό.')}</div>
          {err && <div style={{ color: '#c0392b', marginBottom: 8 }}>{err}</div>}
          <div style={{ maxHeight: 380, overflow: 'auto', border: '1px solid #eef1f4', borderRadius: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead style={{ position: 'sticky', top: 0, background: '#fff' }}>
                <tr style={{ borderBottom: '1px solid #e1e5ea' }}>
                  <th style={{ ...th, width: 26 }}>{canDelete && <input type="checkbox" checked={allOn} onChange={(e) => { const n = {}; if (e.target.checked) shown.forEach((r) => { n[r.key] = true; }); setSel(n); }} />}</th>
                  <th style={th}>{tr('Ημέρα')}</th><th style={th}>{tr('Κατάστημα')}</th><th style={th}>{tr('Κίνηση')}</th><th style={th}>{tr('Προϊόν')}</th>
                  <th style={{ ...th, textAlign: 'right' }}>{tr('Τεμ.')}</th><th style={{ ...th, textAlign: 'right' }}>{view === 'pending' ? tr('Λήξη / λόγος') : tr('Πέρασε')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={7} style={{ ...td, color: '#97a2b0' }}>{view === 'pending' ? tr('Δεν υπάρχουν εκκρεμότητες.') : tr('Καμία κίνηση δεν έχει περαστεί ακόμα.')}</td></tr>}
                {shown.map((r) => (
                  <tr key={r.key} style={{ borderTop: '1px solid #f1f3f5' }}>
                    <td style={td}>{canDelete && <input type="checkbox" checked={!!sel[r.key]} onChange={(e) => setSel({ ...sel, [r.key]: e.target.checked })} />}</td>
                    <td style={td}>{dm(r.day)}</td>
                    <td style={{ ...td, color: '#6b7a72' }}>{r.store}</td>
                    <td style={{ ...td, fontWeight: 600, color: r.kind === 'in' ? '#1d7a4c' : '#c0392b' }}>{r.kind === 'in' ? tr('Μπαίνει') : tr('Βγαίνει')}</td>
                    <td style={td}>{r.description || r.code}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{qtyFmt(r.qty)}</td>
                    <td style={{ ...td, textAlign: 'right', color: '#6b7a72' }}>{view === 'pending' ? (r.kind === 'in' ? dmy(r.expiry) : tr('Καταστροφή')) : dm(r.doneAt) + (r.doneBy ? ' · ' + String(r.doneBy).split('@')[0] : '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// Πίνακας Ελέγχου: ίδιο μήνυμα (μόνο ενημέρωση — η διαγραφή γίνεται στη σελίδα Καταστροφές Καταστήματα)
export default function PendingDestructionsBanner() {
  const [days, setDays] = useState([]);
  useEffect(() => { Destructions.list().then((l) => setDays(pendingByDay(l))).catch(() => {}); }, []);
  if (!days.length) return null;
  const lines = days.reduce((a, g) => a + g.lines.length, 0);
  const groups = days.map((g) => {
    const byStore = {};
    g.lines.forEach((l) => { const k = l.store || '—'; (byStore[k] = byStore[k] || []).push({ left: l.description || l.code, right: '× ' + qtyFmt(l.qty) }); });
    return { key: g.day, title: tr('{p0} — {p1} τεμ. ({length})', { p0: fmtDay(g.day), p1: qtyFmt(g.totalQty), length: g.lines.length }), color: '#c0392b', columns: Object.entries(byStore).map(([head, rows]) => ({ head, rows })) };
  });
  return <AlertBox storageKey="qf_banner_destr_dash" title={tr('Καταστροφές προς πέρασμα στο άλλο σύστημα')} chips={[{ label: tr('{length} {p1} · {lines} γραμμές', { length: days.length, p1: days.length === 1 ? tr('ημέρα') : tr('ημέρες'), lines }), color: '#c0392b' }]} groups={groups} footer={tr('Άνοιξε «Καταστροφές Καταστήματα» για να τις περάσεις και να σβηστούν.')} />;
}
