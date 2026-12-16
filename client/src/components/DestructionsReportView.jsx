import React, { useEffect, useMemo, useState } from 'react';
import { Destructions } from '../api.js';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DEJAVU_SANS_BASE64 } from '../dejavu-font.js';
import { useLanguage } from '../LanguageContext.jsx';

function formatDate(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  return d.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Τύπος αφαίρεσης — ίδιες κατηγορίες με το DestructionView.jsx, ώστε να ξεχωρίζει η
// πραγματική καταστροφή (χαλασμένο/ληγμένο) από δειγματισμό σε πελάτη ή αφαίρεση
// κατόπιν ζήτησης της διοίκησης κ.λπ. Δεν επηρεάζει το πώς μετράει στο F&B — είναι
// μόνο για ενημέρωση/αναφορά.
const REASON_TYPES = [
  { key: 'waste', labelKey: 'x_reason_type_waste' },
  { key: 'sample', labelKey: 'x_reason_type_sample' },
  { key: 'management', labelKey: 'x_reason_type_management' },
  { key: 'other', labelKey: 'x_reason_type_other' }
];

const ALL_REPORT_COLUMNS = [
  { key: 'itemCode', labelKey: 'r_col_itemCode' },
  { key: 'description', labelKey: 'r_col_description' },
  { key: 'store', labelKey: 'r_col_store' },
  { key: 'quantity', labelKey: 'r_col_quantity' },
  { key: 'reasonType', labelKey: 'x_reason_type_label' },
  { key: 'reason', labelKey: 'x_col_reason' },
  { key: 'date', labelKey: 'x_col_date' },
  { key: 'createdBy', labelKey: 'r_col_createdBy' }
];

function getRowValue(d, key) {
  if (key === 'itemCode') return d.productItemCode || '';
  if (key === 'description') return d.productDescription || '';
  if (key === 'store') return d.store || '';
  if (key === 'quantity') return d.quantity ?? null;
  if (key === 'reasonType') return d.reasonType || 'waste';
  if (key === 'reason') return d.reason || '';
  if (key === 'date') return d.date || d.createdAt || '';
  if (key === 'createdBy') return d.destroyedByEmail || '';
  return '';
}

import SamplingEntryModal from './SamplingEntryModal.jsx';
import { PendingDestructionsPanel } from './PendingDestructions.jsx';
import DateInput from './DateInput.jsx';

export default function DestructionsReportView({ canDelete = false, canEdit = false, onNewDestruction, jumpToSearch = null, onConsumeJump, mode = 'store', active = true, onChanged }) {
  const { t } = useLanguage();
  const [allDestructions, setDestructions] = useState([]);
  // Δύο σελίδες: 'store' = καταστροφές καταστημάτων (ό,τι δεν είναι δειγματισμός), 'sample' = δειγματισμός.
  const showReason = mode === 'sample';
  const REPORT_COLUMNS = useMemo(() => ALL_REPORT_COLUMNS.filter((c) => showReason || c.key !== 'reason'), [showReason]);
  const destructions = useMemo(() => allDestructions.filter((d) => (mode === 'sample' ? ['sample', 'management', 'other'].includes(d.reasonType) : !['sample', 'management', 'other'].includes(d.reasonType))), [allDestructions, mode]);
  const pageTitle = mode === 'sample' ? t('nav_destructions_sample') : t('nav_destructions_store');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [storeFilter, setStoreFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [showSampling, setShowSampling] = useState(false);
  const [search, setSearch] = useState('');

  // Άφιξη από την καθολική αναζήτηση (sidebar) — γεμίζει το πεδίο αναζήτησης εδώ.
  useEffect(() => {
    if (jumpToSearch === null) return;
    setSearch(jumpToSearch);
    if (onConsumeJump) onConsumeJump();
  }, [jumpToSearch]);
  const [columnFilters, setColumnFilters] = useState({});
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('desc');

  // Επεξεργασία γραμμής (Κατάστημα/Ποσότητα/Τύπος/Λόγος/Ημερομηνία) — το προϊόν (κωδικός/
  // περιγραφή) παραμένει σταθερό, δεν αλλάζει μετά την καταχώρηση.
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({});
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  function toggleSort(key) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function reasonTypeLabel(key) {
    const found = REASON_TYPES.find((r) => r.key === key);
    return t(found ? found.labelKey : 'x_reason_type_waste');
  }

  function getRowFilterText(d, key) {
    if (key === 'date') return formatDate(d.date || d.createdAt);
    if (key === 'reasonType') return reasonTypeLabel(d.reasonType || 'waste');
    const v = getRowValue(d, key);
    return v === null || v === undefined ? '' : String(v);
  }

  useEffect(() => {
    load();
  }, [active]);

  function load() {
    setLoading(true);
    Destructions.list()
      .then((rows) => { setDestructions(rows); setLoading(false); })
      .catch((err) => { setError(err.message || t('common_load_error')); setLoading(false); });
  }

  async function handleDelete(id) {
    setDeleteError('');
    try {
      await Destructions.remove(id);
      setDestructions((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setDeleteError(t('r_delete_error_prefix') + ' ' + (err.message || err));
    }
  }

  function startEdit(d) {
    setEditError('');
    setEditingId(d.id);
    setEditDraft({
      store: d.store || '',
      quantity: d.quantity === null || d.quantity === undefined ? '' : String(d.quantity),
      reasonType: REASON_TYPES.some((r) => r.key === d.reasonType) ? d.reasonType : 'waste',
      reason: d.reason || '',
      date: d.date || (d.createdAt ? String(d.createdAt).slice(0, 10) : '')
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft({});
    setEditError('');
  }

  async function saveEdit(d) {
    setEditSaving(true);
    setEditError('');
    try {
      const body = {
        ...d,
        store: editDraft.store,
        quantity: editDraft.quantity === '' ? null : Number(editDraft.quantity),
        reasonType: REASON_TYPES.some((r) => r.key === editDraft.reasonType) ? editDraft.reasonType : 'waste',
        reason: editDraft.reason,
        date: editDraft.date
      };
      const updated = await Destructions.update(d.id, body);
      setDestructions((prev) => prev.map((x) => (x.id === d.id ? updated : x)));
      cancelEdit();
    } catch (err) {
      setEditError(t('x_edit_error_prefix') + ' ' + (err.message || err));
    } finally {
      setEditSaving(false);
    }
  }

  const storeOptions = useMemo(() => {
    const set = new Set();
    destructions.forEach((d) => d.store && set.add(d.store));
    return Array.from(set).sort();
  }, [destructions]);

  const summary = useMemo(() => {
    let totalQty = 0;
    let events = destructions.length;
    const byType = { waste: 0, sample: 0, management: 0, other: 0 };
    destructions.forEach((d) => {
      const q = Number(d.quantity);
      const qty = Number.isFinite(q) && q > 0 ? q : 0;
      totalQty += qty;
      const rt = REASON_TYPES.some((r) => r.key === d.reasonType) ? d.reasonType : 'waste';
      byType[rt] += qty;
    });
    return { totalQty, events, byType };
  }, [destructions]);

  const filtered = useMemo(() => {
    let rows = destructions;
    if (storeFilter !== 'all') rows = rows.filter((d) => d.store === storeFilter);
    if (typeFilter !== 'all') rows = rows.filter((d) => (d.reasonType || 'waste') === typeFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter((d) =>
        (d.productItemCode || '').toLowerCase().includes(q) ||
        (d.productDescription || '').toLowerCase().includes(q)
      );
    }
    rows = rows.filter((d) =>
      REPORT_COLUMNS.every((col) => {
        const f = (columnFilters[col.key] || '').trim().toLowerCase();
        if (!f) return true;
        return getRowFilterText(d, col.key).toLowerCase().includes(f);
      })
    );
    const sorted = [...rows];
    if (sortKey) {
      sorted.sort((a, b) => {
        let av = getRowValue(a, sortKey);
        let bv = getRowValue(b, sortKey);
        const aEmpty = av === null || av === undefined || av === '';
        const bEmpty = bv === null || bv === undefined || bv === '';
        if (aEmpty && bEmpty) return 0;
        if (aEmpty) return 1;
        if (bEmpty) return -1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        av = String(av).toLowerCase();
        bv = String(bv).toLowerCase();
        if (av < bv) return sortDir === 'asc' ? -1 : 1;
        if (av > bv) return sortDir === 'asc' ? 1 : -1;
        return 0;
      });
    } else {
      sorted.sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));
    }
    return sorted;
  }, [destructions, storeFilter, typeFilter, search, columnFilters, sortKey, sortDir]);

  function exportPDF() {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_BASE64);
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(12);
    doc.text(`Quick & Fresh — ${pageTitle}`, 14, 12);
    autoTable(doc, {
      startY: 18,
      head: [[t('r_col_itemCode'), t('r_col_description'), t('r_col_store'), t('r_col_quantity'), t('x_reason_type_label'), ...(showReason ? [t('x_col_reason')] : []),t('x_col_date'), t('r_col_createdBy')]],
      body: filtered.map((d) => [
        d.productItemCode || '',
        d.productDescription || '',
        d.store || '',
        d.quantity ?? '',
        reasonTypeLabel(d.reasonType || 'waste'),
        ...(showReason ? [d.reason || ''] : []),
        formatDate(d.date || d.createdAt),
        d.destroyedByEmail || ''
      ]),
      styles: { fontSize: 8, cellPadding: 2, font: 'DejaVuSans' },
      headStyles: { fillColor: [192, 57, 43], font: 'DejaVuSans' }
    });
    doc.save(`quick-fresh-${mode === 'sample' ? 'deigmatismos' : 'katastrofes'}-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {showSampling && <SamplingEntryModal onClose={() => setShowSampling(false)} onSaved={load} />}
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #e1e5ea', background: '#fff', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15 }}>{pageTitle}</strong>
        {onNewDestruction && (
          <button className="btn-primary" style={{ background: '#c0392b' }} onClick={mode === 'sample' ? () => setShowSampling(true) : onNewDestruction}>
            + {t('x_new_destruction_button')}
          </button>
        )}
        <button className="btn-primary" style={{ background: '#b23b2e' }} onClick={exportPDF} title={t('common_export_pdf')}>
          PDF
        </button>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('r_search_placeholder_specific')}
          style={{ marginLeft: 'auto', padding: '6px 10px', borderRadius: 6, border: '1px solid #d7dce2', fontSize: 13, width: 220 }}
        />
        {mode === 'sample' && (
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #d7dce2', fontSize: 13 }}>
            <option value="all">{t('x_all_types')}</option>
            {REASON_TYPES.filter((r) => r.key !== 'waste').map((r) => <option key={r.key} value={r.key}>{t(r.labelKey)}</option>)}
          </select>
        )}
        <select value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #d7dce2', fontSize: 13 }}>
          <option value="all">{t('r_all_stores')}</option>
          {storeOptions.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {!loading && !error && (
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', padding: '14px 20px', background: '#fff', borderBottom: '1px solid #e1e5ea', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#c0392b' }}>{summary.totalQty}</div>
            <div style={{ fontSize: 11.5, color: '#6b7684' }}>{t('x_total_qty')}</div>
          </div>
          <div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#16233f' }}>{summary.events}</div>
            <div style={{ fontSize: 11.5, color: '#6b7684' }}>{t('x_total_events')}</div>
          </div>
          {REASON_TYPES.filter((r) => (mode === 'sample' ? r.key !== 'waste' : r.key === 'waste')).map((r) => (
            <div key={r.key}>
              <div style={{ fontSize: 24, fontWeight: 700, color: r.key === 'waste' ? '#16233f' : '#e0a500' }}>{summary.byType[r.key]}</div>
              <div style={{ fontSize: 11.5, color: '#6b7684' }}>{t(r.labelKey)}</div>
            </div>
          ))}
        </div>
      )}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', background: '#f9fafb' }}>
        {deleteError && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#fdecea', color: '#c0392b', border: '1px solid #f3c1bb', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
            <span>{deleteError}</span>
            <button type="button" onClick={() => setDeleteError('')} style={{ border: 'none', background: 'transparent', color: '#c0392b', cursor: 'pointer', fontWeight: 700 }}>✕</button>
          </div>
        )}
        {editError && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#fdecea', color: '#c0392b', border: '1px solid #f3c1bb', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
            <span>{editError}</span>
            <button type="button" onClick={() => setEditError('')} style={{ border: 'none', background: 'transparent', color: '#c0392b', cursor: 'pointer', fontWeight: 700 }}>✕</button>
          </div>
        )}
        {mode === 'store' && !loading && !error && (
          <PendingDestructionsPanel
            list={allDestructions}
            canDelete={canDelete}
            onMarked={(upd) => { setDestructions((prev) => prev.map((d) => upd.find((u) => u.id === d.id) || d)); if (onChanged) onChanged(); }}
          />
        )}
        {loading ? (
          <p style={{ color: '#97a2b0' }}>{t('d_loading')}</p>
        ) : error ? (
          <p style={{ color: '#c0392b' }}>{error}</p>
        ) : filtered.length === 0 ? (
          <p style={{ color: '#97a2b0' }}>{t('r_no_results')}</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, background: '#fff', borderRadius: 8, overflow: 'hidden' }}>
            <thead>
              <tr style={{ textAlign: 'left', color: '#6b7684', fontSize: 11.5, textTransform: 'uppercase', background: '#f4f6f8' }}>
                {REPORT_COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => toggleSort(col.key)}
                    title={t('common_sort_hint')}
                    style={{ padding: '10px 12px', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                  >
                    {t(col.labelKey)}
                    {sortKey === col.key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}
                  </th>
                ))}
                {(canDelete || canEdit) && <th style={{ padding: '10px 12px' }}></th>}
              </tr>
              <tr style={{ background: '#fff', borderBottom: '1px solid #eef1f4' }}>
                {REPORT_COLUMNS.map((col) => (
                  <th key={col.key} style={{ padding: '4px 12px', fontWeight: 400 }}>
                    <input
                      value={columnFilters[col.key] || ''}
                      onChange={(e) => setColumnFilters((prev) => ({ ...prev, [col.key]: e.target.value }))}
                      placeholder={t('common_filter_placeholder')}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '4px 6px', borderRadius: 4, border: '1px solid #e1e5ea', fontSize: 12 }}
                    />
                  </th>
                ))}
                {(canDelete || canEdit) && <th style={{ padding: '4px 12px' }}></th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => {
                const isEditing = editingId === d.id;
                return (
                  <tr key={d.id} style={{ borderTop: '1px solid #eef1f4', background: isEditing ? '#fffbf0' : 'transparent' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 600 }}>{d.productItemCode}</td>
                    <td style={{ padding: '10px 12px', color: '#3a4353' }}>{d.productDescription}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {isEditing ? (
                        <input
                          value={editDraft.store}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, store: e.target.value }))}
                          style={{ width: '100%', padding: '5px 6px', borderRadius: 5, border: '1px solid #d7dce3', fontSize: 12.5 }}
                        />
                      ) : d.store}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      {isEditing ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editDraft.quantity}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, quantity: e.target.value }))}
                          style={{ width: 70, padding: '5px 6px', borderRadius: 5, border: '1px solid #d7dce3', fontSize: 12.5, textAlign: 'center' }}
                        />
                      ) : (d.quantity ?? '—')}
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: (d.reasonType || 'waste') !== 'waste' ? 700 : 400, color: (d.reasonType || 'waste') !== 'waste' ? '#e0a500' : '#3a4353' }}>
                      {isEditing ? (
                        <select
                          value={editDraft.reasonType}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, reasonType: e.target.value }))}
                          style={{ padding: '5px 6px', borderRadius: 5, border: '1px solid #d7dce3', fontSize: 12.5 }}
                        >
                          {REASON_TYPES.map((r) => <option key={r.key} value={r.key}>{t(r.labelKey)}</option>)}
                        </select>
                      ) : reasonTypeLabel(d.reasonType || 'waste')}
                    </td>
                    {showReason && <td style={{ padding: '10px 12px', color: '#6b7684' }}>
                      {isEditing ? (
                        <input
                          value={editDraft.reason}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, reason: e.target.value }))}
                          style={{ width: '100%', padding: '5px 6px', borderRadius: 5, border: '1px solid #d7dce3', fontSize: 12.5 }}
                        />
                      ) : (d.reason || '—')}
                    </td>}
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      {isEditing ? (
                        <DateInput
                          
                          value={editDraft.date}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, date: e.target.value }))}
                          style={{ padding: '5px 6px', borderRadius: 5, border: '1px solid #d7dce3', fontSize: 12.5 }}
                        />
                      ) : formatDate(d.date || d.createdAt)}
                    </td>
                    <td style={{ padding: '10px 12px', color: '#6b7684' }}>{d.destroyedByEmail || '—'}</td>
                    {(canDelete || canEdit) && (
                      <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                        {isEditing ? (
                          <>
                            <button className="btn-primary" style={{ padding: '4px 10px', fontSize: 11.5, marginRight: 6 }} onClick={() => saveEdit(d)} disabled={editSaving}>
                              {editSaving ? '...' : t('common_save')}
                            </button>
                            <button
                              type="button"
                              style={{ padding: '4px 10px', fontSize: 11.5, border: '1px solid #d7dce3', background: '#f9fafb', color: '#6b7684', borderRadius: 6, cursor: 'pointer' }}
                              onClick={cancelEdit}
                              disabled={editSaving}
                            >
                              {t('common_cancel')}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              style={{ padding: '4px 10px', fontSize: 11.5, border: '1px solid #d7dce3', background: '#f9fafb', color: '#16233f', borderRadius: 6, cursor: 'pointer', marginRight: 6, fontWeight: 600 }}
                              onClick={() => startEdit(d)}
                            >
                              {t('common_edit')}
                            </button>
                            {canDelete && <button className="btn-danger" style={{ padding: '4px 10px', fontSize: 11.5 }} onClick={() => handleDelete(d.id)}>{t('common_delete')}</button>}
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
