// Απογραφή: πρόσβαση στη βάση (πίνακες inv_*). Κανόνες δικαιωμάτων: RLS στη βάση (supabase/inventory.sql).
import { supabase } from './api.js';

const CH = 400;
const chunks = (a, n = CH) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const ok = (r) => { if (r.error) throw r.error; return r.data; };
const newId = () => 'r' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

async function pagedAll(build) {
  const size = 1000; let from = 0; let all = [];
  for (;;) { const d = ok(await build().range(from, from + size - 1)); all = all.concat(d); if (d.length < size) break; from += size; }
  return all;
}

export const Inventory = {
  newId,
  async locations() { return ok(await supabase.from('inv_locations').select('*').order('position').order('name')); },
  async addLocation(name, kind) {
    const id = 'l' + Math.random().toString(36).slice(2, 9);
    ok(await supabase.from('inv_locations').insert({ id, name, kind, position: 99 })); return id;
  },
  async settings() { const d = ok(await supabase.from('inv_settings').select('data').eq('id', 'main').maybeSingle()); return (d && d.data) || {}; },
  async saveSettings(data) { ok(await supabase.from('inv_settings').upsert({ id: 'main', data, updated_at: new Date().toISOString() }, { onConflict: 'id' })); },

  // Είδη καταστήματος (λίστα) με στοιχεία ERP
  async storeItems(loc) {
    const si = await pagedAll(() => supabase.from('inv_store_items').select('code,position').eq('location_id', loc).order('position').order('code'));
    const codes = si.map((x) => x.code); const erp = {};
    for (const c of chunks(codes)) ok(await supabase.from('inv_erp_items').select('*').in('code', c)).forEach((e) => { erp[e.code] = e; });
    return si.map((x) => erp[x.code] || { code: x.code, description: '(άγνωστο είδος ERP)', unit: '', price: 0, category: '', subcategory: '' });
  },
  async erpByCodes(codes) {
    const erp = {};
    for (const c of chunks([...new Set(codes)])) ok(await supabase.from('inv_erp_items').select('*').in('code', c)).forEach((e) => { erp[e.code] = e; });
    return erp;
  },
  async searchErp(q) {
    const s = String(q || '').trim().replace(/[%,()]/g, ' ');
    if (!s) return [];
    return ok(await supabase.from('inv_erp_items').select('*').or('code.ilike.%' + s + '%,description.ilike.%' + s + '%').order('code').limit(40));
  },
  async setStoreItems(loc, codes, mode) {
    if (mode === 'replace') ok(await supabase.from('inv_store_items').delete().eq('location_id', loc));
    const rows = codes.map((code, i) => ({ location_id: loc, code, position: i }));
    for (const c of chunks(rows, 1000)) ok(await supabase.from('inv_store_items').upsert(c, { onConflict: 'location_id,code' }));
  },
  async removeStoreItem(loc, code) { ok(await supabase.from('inv_store_items').delete().eq('location_id', loc).eq('code', code)); },
  async countStoreItems() {
    const rows = await pagedAll(() => supabase.from('inv_store_items').select('location_id,code'));
    const m = {}; rows.forEach((r) => { m[r.location_id] = (m[r.location_id] || 0) + 1; }); return m;
  },

  // Barcodes
  async barcodes() { return pagedAll(() => supabase.from('inv_barcodes').select('*').order('barcode')); },
  async addBarcode(barcode, code, loc, src) {
    ok(await supabase.from('inv_barcodes').upsert({ barcode, code, src: src || 'scan', location_id: loc || null, verified: false }, { onConflict: 'barcode' }));
  },
  async importBarcodes(rows) { for (const c of chunks(rows, 1000)) ok(await supabase.from('inv_barcodes').upsert(c.map((r) => ({ ...r, verified: true, src: 'file' })), { onConflict: 'barcode' })); },
  async verifyBarcode(barcode) { ok(await supabase.from('inv_barcodes').update({ verified: true }).eq('barcode', barcode)); },
  async deleteBarcode(barcode) { ok(await supabase.from('inv_barcodes').delete().eq('barcode', barcode)); },

  // ERP κατάλογος (μαζική εισαγωγή)
  async importErp(rows, onProgress) {
    let n = 0;
    for (const c of chunks(rows, 1000)) { ok(await supabase.from('inv_erp_items').upsert(c, { onConflict: 'code' })); n += c.length; if (onProgress) onProgress(n); }
  },
  // Μη πωλούμενο είδος (αναλώσιμο): ο κωδικός δίνεται από τον χρήστη· μπαίνει στις λίστες των επιλεγμένων σημείων
  async createConsumable({ code, description, unit, price }, locIds) {
    const ex = ok(await supabase.from('inv_erp_items').select('code').eq('code', code).maybeSingle());
    if (ex) throw new Error('code_exists');
    ok(await supabase.from('inv_erp_items').insert({ code, description, unit, price: price || 0, category: 'ΑΝΑΛΩΣΙΜΑ', subcategory: 'ΜΗ ΠΩΛΟΥΜΕΝΑ' }));
    for (const l of locIds) ok(await supabase.from('inv_store_items').upsert({ location_id: l, code, position: 1000 }, { onConflict: 'location_id,code' }));
    return code;
  },
  async renameConsumable(oldCode, newCode) { ok(await supabase.rpc('inv_rename_item', { p_old: oldCode, p_new: newCode })); },
  async listConsumables() { return ok(await supabase.from('inv_erp_items').select('*').eq('category', 'ΑΝΑΛΩΣΙΜΑ').order('code')); },
  async updateConsumable(code, patch) { ok(await supabase.from('inv_erp_items').update({ ...patch, updated_at: new Date().toISOString() }).eq('code', code)); },
  async addToLocations(code, locIds) { for (const l of locIds) ok(await supabase.from('inv_store_items').upsert({ location_id: l, code, position: 1000 }, { onConflict: 'location_id,code' })); },
  // Διαγραφή: αν έχει μετρηθεί σε κάποιον μήνα, αφαιρείται μόνο από τις λίστες (το ιστορικό μένει)
  async deleteConsumable(code) {
    const r = await supabase.from('inv_count_lines').select('code', { count: 'exact', head: true }).eq('code', code);
    if (r.error) throw r.error;
    ok(await supabase.from('inv_store_items').delete().eq('code', code));
    ok(await supabase.from('inv_room_items').delete().eq('code', code));
    if (r.count > 0) return 'lists';
    ok(await supabase.from('inv_erp_items').delete().eq('code', code)); return 'deleted';
  },
  async erpCount() { const r = await supabase.from('inv_erp_items').select('code', { count: 'exact', head: true }); if (r.error) throw r.error; return r.count || 0; },

  // Δωμάτια
  async rooms(loc) {
    const rs = ok(await supabase.from('inv_rooms').select('*').eq('location_id', loc).order('position').order('name'));
    if (!rs.length) return [];
    const ri = await pagedAll(() => supabase.from('inv_room_items').select('room_id,code,position').in('room_id', rs.map((r) => r.id)).order('position'));
    return rs.map((r) => ({ ...r, codes: ri.filter((x) => x.room_id === r.id).map((x) => x.code) }));
  },
  async saveRoom(loc, room, position) {
    ok(await supabase.from('inv_rooms').upsert({ id: room.id, location_id: loc, name: room.name, neg: !!room.neg, position: position || 0 }, { onConflict: 'id' }));
    ok(await supabase.from('inv_room_items').delete().eq('room_id', room.id));
    const rows = room.codes.map((code, i) => ({ room_id: room.id, code, position: i }));
    for (const c of chunks(rows, 1000)) ok(await supabase.from('inv_room_items').insert(c));
  },
  // Διαγραφή δωματίου: σβήνονται οι ποσότητες του ΑΝΟΙΧΤΟΥ μήνα, οι κλειστοί μήνες μένουν (ως «διαγραμμένο δωμάτιο»)
  async deleteRoom(loc, roomId, month) {
    ok(await supabase.from('inv_count_lines').delete().eq('location_id', loc).eq('month', month).eq('room_id', roomId));
    ok(await supabase.from('inv_rooms_done').delete().eq('location_id', loc).eq('month', month).eq('room_id', roomId));
    ok(await supabase.from('inv_rooms').delete().eq('id', roomId));
  },

  // Μετρήσεις
  async count(loc, month) {
    const hdr = ok(await supabase.from('inv_counts').select('*').eq('location_id', loc).eq('month', month).maybeSingle());
    const lines = await pagedAll(() => supabase.from('inv_count_lines').select('room_id,code,qty').eq('location_id', loc).eq('month', month).order('code'));
    const done = ok(await supabase.from('inv_rooms_done').select('room_id').eq('location_id', loc).eq('month', month));
    return { hdr, lines, done: done.map((d) => d.room_id) };
  },
  async prevTotals(loc, month, roomsNeg) {
    const lines = await pagedAll(() => supabase.from('inv_count_lines').select('room_id,code,qty').eq('location_id', loc).eq('month', month).order('code'));
    const t = {}; lines.forEach((l) => { t[l.code] = (t[l.code] || 0) + (roomsNeg[l.room_id] ? -1 : 1) * Number(l.qty); }); return t;
  },
  async setLine(loc, month, room, code, qty) {
    if (qty === null || qty === undefined) {
      ok(await supabase.from('inv_count_lines').delete().eq('location_id', loc).eq('month', month).eq('room_id', room).eq('code', code));
    } else {
      ok(await supabase.from('inv_count_lines').upsert({ location_id: loc, month, room_id: room, code, qty, updated_at: new Date().toISOString() }, { onConflict: 'location_id,month,room_id,code' }));
    }
  },
  async setRoomDone(loc, month, room, on) {
    if (on) ok(await supabase.from('inv_rooms_done').upsert({ location_id: loc, month, room_id: room }, { onConflict: 'location_id,month,room_id' }));
    else ok(await supabase.from('inv_rooms_done').delete().eq('location_id', loc).eq('month', month).eq('room_id', room));
  },
  async finish(loc, month) {
    const { data: u } = await supabase.auth.getUser();
    ok(await supabase.from('inv_counts').upsert({ location_id: loc, month, done_at: new Date().toISOString(), done_by: u && u.user ? u.user.id : null }, { onConflict: 'location_id,month' }));
  },
  async reopen(loc, month) { ok(await supabase.from('inv_counts').update({ done_at: null, done_by: null }).eq('location_id', loc).eq('month', month)); },
  async status(month) {
    const hdr = ok(await supabase.from('inv_counts').select('location_id,month,done_at').eq('month', month));
    const vals = ok(await supabase.rpc('inv_month_values', { p_month: month }));
    return { hdr, vals };
  },
  async history() { return ok(await supabase.from('inv_counts').select('location_id,month,done_at').not('done_at', 'is', null).order('month', { ascending: false })); },
  // Για εξαγωγή: ολόκληρες οι γραμμές ενός μήνα/καταστήματος
  async linesFull(loc, month) { return pagedAll(() => supabase.from('inv_count_lines').select('room_id,code,qty').eq('location_id', loc).eq('month', month).order('code')); },

  // Ζωντανός συγχρονισμός (αλλαγές από άλλη συσκευή)
  subscribe(loc, month, onChange) {
    const ch = supabase.channel('inv-' + loc + '-' + month + '-' + Math.random().toString(36).slice(2, 6))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inv_count_lines', filter: 'location_id=eq.' + loc }, (p) => { const r = p.new && p.new.month ? p.new : p.old; if (!r || !r.month || r.month === month) onChange(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inv_rooms_done', filter: 'location_id=eq.' + loc }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inv_counts', filter: 'location_id=eq.' + loc }, onChange)
      .subscribe();
    return () => { try { supabase.removeChannel(ch); } catch (e) { /* ignore */ } };
  },
};
