// Καταστροφές καταστημάτων που περιμένουν να περαστούν στο άλλο σύστημα (ανά ημέρα).
// Μετά το πέρασμα διαγράφονται από την εφαρμογή, άρα ό,τι υπάρχει στη λίστα είναι "προς πέρασμα".
const NON_STORE = ['sample', 'management', 'other'];
export const isStoreDestruction = (d) => !NON_STORE.includes(d.reasonType);
export const destructionDay = (d) => String(d.date || d.createdAt || '').slice(0, 10);

// -> [{ day, ids, lines: [{ code, description, store, qty }], totalQty }] με την παλαιότερη ημέρα πρώτη
export function pendingByDay(list) {
  const days = new Map();
  (list || []).filter((d) => isStoreDestruction(d) && !d.in365Done).forEach((d) => {
    const day = destructionDay(d);
    if (!day) return;
    if (!days.has(day)) days.set(day, { day, ids: [], map: new Map(), totalQty: 0, stores: new Map() });
    const g = days.get(day);
    g.ids.push(d.id);
    const stKey = d.store || '';
    if (!g.stores.has(stKey)) g.stores.set(stKey, { store: stKey, ids: [], totalQty: 0 });
    g.stores.get(stKey).ids.push(d.id);
    const q = Number(d.quantity); const qty = Number.isFinite(q) && q > 0 ? q : 0;
    g.totalQty += qty;
    g.stores.get(stKey).totalQty += qty;
    const key = `${d.productItemCode || ''}|${d.store || ''}`;
    const line = g.map.get(key) || { code: d.productItemCode || '', description: d.productDescription || '', store: d.store || '', qty: 0 };
    line.qty += qty;
    g.map.set(key, line);
  });
  return [...days.values()]
    .map((g) => {
      const lines = [...g.map.values()].sort((a, b) => a.store.localeCompare(b.store, 'el') || a.description.localeCompare(b.description, 'el'));
      const parts = [...g.stores.values()].sort((a, b) => a.store.localeCompare(b.store, 'el')).map((st) => ({ ...st, lines: lines.filter((l) => l.store === st.store) }));
      return { day: g.day, ids: g.ids, totalQty: g.totalQty, lines, parts };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

// Ενοποιημένη λίστα κινήσεων προς πέρασμα στην 365: «Βγαίνουν» (καταστροφές καταστημάτων) και
// «Μπαίνουν» (καταχωρήσεις λήξης). Μετά το πέρασμα σημειώνεται in365Done και η γραμμή μένει ως ιστορικό.
const dayOf = (iso) => String(iso || '').slice(0, 10);
export function movementRows(destructions, entries) {
  const out = (destructions || []).filter(isStoreDestruction).map((d) => ({
    key: 'd:' + d.id, source: 'destruction', kind: 'out', raw: d, id: d.id,
    day: destructionDay(d), store: d.store || '', code: d.productItemCode || '', description: d.productDescription || '',
    qty: Number(d.quantity) > 0 ? Number(d.quantity) : 0, expiry: '', reason: d.reasonType || 'waste',
    done: !!d.in365Done, doneAt: d.in365At || '', doneBy: d.in365By || ''
  }));
  const inn = (entries || []).map((e) => ({
    key: 'e:' + e.id, source: 'entry', kind: 'in', raw: e, id: e.id,
    day: dayOf(e.createdAt), store: e.store || '', code: e.productItemCode || '', description: e.productDescription || '',
    qty: Number(e.quantity) > 0 ? Number(e.quantity) : 0, expiry: e.expiryDate || '', reason: '',
    done: !!e.in365Done, doneAt: e.in365At || '', doneBy: e.in365By || ''
  }));
  return [...out, ...inn].filter((r) => r.day);
}
