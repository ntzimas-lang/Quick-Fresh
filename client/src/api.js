import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  // eslint-disable-next-line no-console
  console.error(
    'Λείπουν τα VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. ' +
      'Βάλε τα σε client/.env (τοπικά) ή στα Environment variables του Netlify site (production).'
  );
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Το Supabase/PostgREST επιστρέφει ΤΟ ΠΟΛΥ 1000 γραμμές ανά request από προεπιλογή —
// ένα απλό `.select('*')` χωρίς pagination "κόβει" σιωπηλά ό,τι είναι πάνω από 1000
// (χωρίς error, απλά λείπουν γραμμές, συχνά οι πιο πρόσφατες, αφού δεν υπάρχει
// εγγυημένη σειρά χωρίς explicit .order()). Πίνακες σαν sales_products/
// sales_time_buckets μεγαλώνουν συνεχώς με κάθε νέο upload και τελικά ξεπερνούν το
// όριο — το σύμπτωμα είναι ότι νέα δεδομένα "δεν φαίνονται" στην εφαρμογή ό,τι
// refresh/cache-clear κι αν κάνει ο χρήστης, γιατί το API call τα αγνοεί εξ αρχής.
// Αυτό το helper διαβάζει ΟΛΕΣ τις γραμμές ενός πίνακα σε διαδοχικές σελίδες των
// 1000, ώστε να μη χαθεί ποτέ τίποτα όσο κι αν μεγαλώσει ο πίνακας.
async function fetchAllRows(table, { orderBy, ascending = true } = {}) {
  const pageSize = 1000;
  let from = 0;
  let all = [];
  for (;;) {
    let q = supabase.from(table).select('*').range(from, from + pageSize - 1);
    if (orderBy) q = q.order(orderBy, { ascending });
    const { data, error } = await q;
    if (error) throw error;
    all = all.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) || 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}

function rowToRecord(row) {
  return { ...row.data, id: row.id };
}

// Παλιά προϊόντα είχαν ένα μόνο barcode (πεδίο "barcode"). Μερικά προϊόντα
// έχουν παραπάνω από ένα, οπότε το μοντέλο δεδομένων χρησιμοποιεί πλέον λίστα
// "barcodes". Εδώ μετατρέπουμε αυτόματα τα παλιά δεδομένα την πρώτη φορά που
// φορτώνονται, ώστε να μη χαθεί τίποτα.
function normalizeProduct(p) {
  if (Array.isArray(p.barcodes)) return p;
  return { ...p, barcodes: p.barcode ? [p.barcode] : [] };
}

function defaultProduct(overrides) {
  const id = newId();
  return {
    id,
    categoryGr: '',
    categoryEn: '',
    itemCode: '',
    barcodes: [],
    descriptionErp: '',
    minStock: null,
    maxStock: null,
    descriptionGr: '',
    descriptionEn: '',
    detailedDescriptionGr: '',
    detailedDescriptionEn: '',
    status: 'ΕΝΤΟΣ',
    region: '',
    activeOnMachine: 'YES',
    activeStores: [],
    images365: [],
    imagesPromo: [],
    cost: { sellingPrice: 0, ptk: 0, quantity: 0, vatPercent: 13 },
    // ΣΗΜΕΙΩΣΗ: ΔΕΝ βάζουμε πια σταθερή λίστα καταστημάτων εδώ (παλιό υπόλειμμα πριν την
    // κεντρική λίστα καταστημάτων) — αλλιώς κάθε νέο προϊόν "ξανάφερνε" αυτά τα ονόματα στη
    // λίστα Καταστήματα, ακόμα κι αν τα είχες σβήσει από εκεί. Το Cost tab ξεκινάει άδειο· τα
    // καταστήματα προστίθενται ελεύθερα ανά προϊόν μέσω του datalist της κεντρικής λίστας.
    stores: [],
    ...overrides,
    id
  };
}

function defaultContact(overrides) {
  const id = newId();
  return {
    id,
    company: '',
    department: '',
    phone: '',
    emailInfo: '',
    status: '',
    autoSeller: '',
    interest: '',
    people: [],
    responsible: '',
    email: '',
    phone2: '',
    // Λίστες ημερομηνιών (όχι πια σταθερός αριθμός "1η/2η") — μπορεί να έχει όσες
    // χρειάζεται, καμία, ή πολλές.
    callDates: [],
    mailDates: [],
    visitDates: [],
    notes: '',
    ...overrides,
    id
  };
}

export const Products = {
  async list() {
    const data = await fetchAllRows('products', { orderBy: 'updated_at', ascending: true });
    return data.map(rowToRecord).map(normalizeProduct);
  },
  async get(id) {
    const { data, error } = await supabase.from('products').select('*').eq('id', id).single();
    if (error) throw error;
    return normalizeProduct(rowToRecord(data));
  },
  async create(body) {
    const record = defaultProduct(body);
    const { data, error } = await supabase
      .from('products')
      .insert({ id: record.id, data: record })
      .select()
      .single();
    if (error) throw error;
    return normalizeProduct(rowToRecord(data));
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('products')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return normalizeProduct(rowToRecord(data));
  },
  async remove(id) {
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) throw error;
  }
};

export const Contacts = {
  async list() {
    const data = await fetchAllRows('contacts', { orderBy: 'updated_at', ascending: true });
    return data.map(rowToRecord);
  },
  async get(id) {
    const { data, error } = await supabase.from('contacts').select('*').eq('id', id).single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async create(body) {
    const record = defaultContact(body);
    const { data, error } = await supabase
      .from('contacts')
      .insert({ id: record.id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('contacts')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('contacts').delete().eq('id', id);
    if (error) throw error;
  }
};

export const Entries = {
  async list() {
    const data = await fetchAllRows('product_entries', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create({ productId, productItemCode, productDescription, store, expiryDate, quantity }) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = {
      id,
      productId,
      productItemCode: productItemCode || '',
      productDescription: productDescription || '',
      store,
      expiryDate,
      quantity: quantity === '' || quantity === undefined || quantity === null ? null : Number(quantity),
      enteredBy: user?.id || null,
      enteredByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('product_entries')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('product_entries').delete().eq('id', id);
    if (error) throw error;
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('product_entries')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  }
};

export const SalesDaily = {
  async list() {
    const data = await fetchAllRows('sales_daily');
    return data.map(rowToRecord);
  },
  // rows: [{ id, ...fields }] — id = `${date}|${store}` ώστε το ξαναανέβασμα μιας
  // περιόδου που επικαλύπτεται να κάνει update, όχι διπλή καταχώρηση.
  async upsertMany(rows) {
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: r.id, data: r, updated_at: new Date().toISOString() }));
    const { data, error } = await supabase.from('sales_daily').upsert(payload, { onConflict: 'id' }).select();
    if (error) throw error;
    return data.map(rowToRecord);
  }
};

// "Sales Summary and Cost": ανά κατάστημα, ΑΘΡΟΙΣΤΙΚΑ για την περίοδο του report (π.χ. 01/05 έως
// 27/10) — Sales, Taxes, Discounts, Costs, Transactions. id = `${start}|${end}|${store}`.
export const SalesCost = {
  async list() {
    const data = await fetchAllRows('sales_cost');
    return data.map(rowToRecord);
  },
  async upsertMany(rows) {
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: r.id, data: r, updated_at: new Date().toISOString() }));
    const { data, error } = await supabase.from('sales_cost').upsert(payload, { onConflict: 'id' }).select();
    if (error) throw error;
    return data.map(rowToRecord);
  }
};

export const SalesProducts = {
  async list() {
    const data = await fetchAllRows('sales_products');
    return data.map(rowToRecord);
  },
  // Κάθε upload είναι μία "παρτίδα" (batchId) — κρατάμε το ιστορικό, το Dashboard
  // χρησιμοποιεί μόνο την πιο πρόσφατη παρτίδα ανά κατάστημα.
  async insertBatch(rows) {
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: newId(), data: r }));
    const { data, error } = await supabase.from('sales_products').insert(payload).select();
    if (error) throw error;
    return data.map(rowToRecord);
  },
  async removeBatch(batchId) {
    const { error } = await supabase.from('sales_products').delete().eq('data->>batchId', batchId);
    if (error) throw error;
  },
  // Διόρθωση καταστήματος σε ήδη ανεβασμένη παρτίδα (π.χ. όταν η αυτόματη αναγνώριση
  // απέτυχε και αποθηκεύτηκε ως "—") — ξαναγράφει το πεδίο store σε όλες τις γραμμές
  // της παρτίδας χωρίς να πειράξει τίποτα άλλο.
  async updateBatchStore(batchId, store) {
    const { data: rows, error: selErr } = await supabase.from('sales_products').select('*').eq('data->>batchId', batchId);
    if (selErr) throw selErr;
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: r.id, data: { ...r.data, store }, updated_at: new Date().toISOString() }));
    const { data, error } = await supabase.from('sales_products').upsert(payload, { onConflict: 'id' }).select();
    if (error) throw error;
    return data.map(rowToRecord);
  }
};

// Πωλήσεις ανά μισάωρο της ημέρας, ΣΥΝΟΛΙΚΑ (χωρίς κατάστημα) — από το report
// "Sales By 30 Minutes" (ή "Sales By 15 Minutes") — τροφοδοτεί το γράφημα "Ώρες Αιχμής".
export const SalesTimeBuckets = {
  async list() {
    const data = await fetchAllRows('sales_time_buckets');
    return data.map(rowToRecord);
  },
  async insertBatch(rows) {
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: newId(), data: r }));
    const { data, error } = await supabase.from('sales_time_buckets').insert(payload).select();
    if (error) throw error;
    return data.map(rowToRecord);
  },
  async removeBatch(batchId) {
    const { error } = await supabase.from('sales_time_buckets').delete().eq('data->>batchId', batchId);
    if (error) throw error;
  }
};

// Πωλήσεις ανά ΚΑΤΑΣΤΗΜΑ, σπασμένες σε 4 βάρδιες της ημέρας — από το report
// "Sales Time Details".
export const SalesShiftBreakdown = {
  async list() {
    const data = await fetchAllRows('sales_shift_breakdown');
    return data.map(rowToRecord);
  },
  async insertBatch(rows) {
    if (!rows.length) return [];
    const payload = rows.map((r) => ({ id: newId(), data: r }));
    const { data, error } = await supabase.from('sales_shift_breakdown').insert(payload).select();
    if (error) throw error;
    return data.map(rowToRecord);
  },
  async removeBatch(batchId) {
    const { error } = await supabase.from('sales_shift_breakdown').delete().eq('data->>batchId', batchId);
    if (error) throw error;
  }
};

export const Destructions = {
  async list() {
    const data = await fetchAllRows('destructions', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  // Καταγράφει την καταστροφή ΚΑΙ αφαιρεί αυτόματα τυχόν καταχωρήσεις "Ληγμένα"
  // (product_entries) για το ίδιο προϊόν στο ίδιο κατάστημα — δεν έχει νόημα να
  // συνεχίζει να εμφανίζεται ως "λήγει" κάτι που μόλις καταστράφηκε.
  async create({ productId, productItemCode, productDescription, store, quantity, reason, date, reasonType }) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    // Τύπος αφαίρεσης — για να ξεχωρίζει η πραγματική καταστροφή (χαλασμένο/ληγμένο)
    // από δειγματισμό σε πελάτη ή αφαίρεση κατόπιν ζήτησης της διοίκησης κ.λπ., ώστε να
    // υπάρχει η πληροφορία στο Report Καταστροφών — δεν αλλάζει το πώς μετράει στο F&B.
    const VALID_REASON_TYPES = ['waste', 'sample', 'management', 'other'];
    const record = {
      id,
      productId,
      productItemCode: productItemCode || '',
      productDescription: productDescription || '',
      store,
      quantity: quantity === '' || quantity === undefined || quantity === null ? null : Number(quantity),
      reasonType: VALID_REASON_TYPES.includes(reasonType) ? reasonType : 'waste',
      reason: reason || '',
      // Ημερομηνία καταστροφής (επιλέξιμη από τον χρήστη, προεπιλογή σήμερα) — ξεχωριστή
      // από το createdAt που είναι το πραγματικό timestamp καταχώρησης στο σύστημα.
      date: date || new Date().toISOString().slice(0, 10),
      destroyedBy: user?.id || null,
      destroyedByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('destructions')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;

    // Χρησιμοποιούμε RPC σε συνάρτηση (security definer) αντί για απευθείας delete —
    // το RLS delete policy του product_entries επιτρέπει διαγραφή μόνο σε super_user,
    // οπότε ένα απευθείας delete εδώ αποτύγχανε σιωπηλά (χωρίς error) όταν την
    // καταστροφή την έκανε Οδηγός ή ο ρόλος "Χρήστης" — η καταχώρηση Ληγμένα ποτέ δεν
    // έφευγε. Η συνάρτηση κάνει ΑΚΡΙΒΩΣ την ίδια στοχευμένη διαγραφή (by productId+store)
    // αλλά δουλεύει για όλους τους ρόλους. Βλ. supabase/fix_destruction_removes_entry.sql.
    let removedEntries = 0;
    if (productId && store) {
      const { data: removedCount, error: removeError } = await supabase.rpc('remove_entries_after_destruction', {
        p_product_id: productId,
        p_store: store
      });
      if (!removeError && typeof removedCount === 'number') removedEntries = removedCount;
    }

    return { record: rowToRecord(data), removedEntries };
  },
  async remove(id) {
    const { error } = await supabase.from('destructions').delete().eq('id', id);
    if (error) throw error;
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('destructions')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  }
};

// Γραμμές από Δελτίο Αποστολής (PDF) που παραγγέλθηκαν αλλά ΔΕΝ παραλήφθηκαν
// (checkbox "include" απενεργοποιημένο κατά την ολοκλήρωση μιας μαζικής καταχώρησης)
// — καταγράφονται εδώ αντί να χάνονται σιωπηλά, ώστε να φαίνονται και να μπορούν
// να διαγραφούν αργότερα (Super User ή ρόλος "Χρήστης").
export const DeliveryShortages = {
  async update(id, body) {
    const { data, error } = await supabase
      .from('delivery_shortages')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async list() {
    const data = await fetchAllRows('delivery_shortages', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async insertMany(rows) {
    if (!rows || !rows.length) return [];
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const createdAt = new Date().toISOString();
    const date = createdAt.slice(0, 10);
    const payload = rows.map((r) => {
      const id = newId();
      const record = {
        id,
        sku: r.sku || '',
        pdfName: r.pdfName || '',
        productId: r.productId || null,
        productItemCode: r.productItemCode || '',
        productDescription: r.productDescription || '',
        qty: r.qty === '' || r.qty === undefined || r.qty === null ? null : Number(r.qty),
        store: r.store || '',
        orderNumber: r.orderNumber || '',
        shipDate: r.shipDate || '',
        date,
        createdBy: user?.id || null,
        createdByEmail: user?.email || null,
        createdAt
      };
      return { id, data: record };
    });
    const { data, error } = await supabase.from('delivery_shortages').insert(payload).select();
    if (error) throw error;
    return data.map(rowToRecord);
  },
  async remove(id) {
    const { error } = await supabase.from('delivery_shortages').delete().eq('id', id);
    if (error) throw error;
  }
};

export const NcAttachments = {
  async list() {
    const data = await fetchAllRows('nc_attachments', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = {
      id,
      name: '',
      category: '',
      url: '',
      fileName: '',
      order: 0,
      ...body,
      id,
      createdBy: user?.id || null,
      createdByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('nc_attachments')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('nc_attachments')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('nc_attachments').delete().eq('id', id);
    if (error) throw error;
  }
};

export const DeliveryNotes = {
  async list() {
    const data = await fetchAllRows('delivery_notes', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = { ...body, id, createdBy: user?.id || null, createdByEmail: user?.email || null, createdAt: new Date().toISOString() };
    const { data, error } = await supabase.from('delivery_notes').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const { data, error } = await supabase
      .from('delivery_notes')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('delivery_notes').delete().eq('id', id);
    if (error) throw error;
  }
};

export const CustomerOffers = {
  async list() {
    const data = await fetchAllRows('customer_offers', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = { ...body, id, createdBy: user?.id || null, createdByEmail: user?.email || null, createdAt: new Date().toISOString() };
    const { data, error } = await supabase.from('customer_offers').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const { data, error } = await supabase
      .from('customer_offers')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('customer_offers').delete().eq('id', id);
    if (error) throw error;
  }
};

export const FollowupTasks = {
  async list() {
    const data = await fetchAllRows('followup_tasks', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { ...body, id, createdAt: new Date().toISOString() };
    const { data, error } = await supabase.from('followup_tasks').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const { data, error } = await supabase
      .from('followup_tasks')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('followup_tasks').delete().eq('id', id);
    if (error) throw error;
  }
};

export const Tasks2 = {
  async list() {
    const data = await fetchAllRows('tasks2', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { ...body, id, createdAt: new Date().toISOString() };
    const { data, error } = await supabase.from('tasks2').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const { data, error } = await supabase.from('tasks2').update({ data: { ...body, id }, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async saveConfig(id, body) {
    const { error } = await supabase.from('tasks2').upsert({ id, data: { ...body, id }, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  },
  async remove(id) {
    const { error } = await supabase.from('tasks2').delete().eq('id', id);
    if (error) throw error;
  }
};

// Πλανόγραμμα: πωλήσεις (τελευταία παρτίδα ανά κατάστημα) + αποθηκευμένη διάταξη ραφιών
export const Planogram = {
  async sales() {
    const { data, error } = await supabase.rpc('planogram_sales');
    if (error) throw error;
    return data || [];
  },
  async configs() {
    const data = await fetchAllRows('planogram_config');
    return data.map(rowToRecord);
  },
  async saveConfig(store, config) {
    const { error } = await supabase.from('planogram_config').upsert({ id: store, data: { ...config, id: store }, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  },
  async resetConfig(store) {
    const { error } = await supabase.from('planogram_config').delete().eq('id', store);
    if (error) throw error;
  }
};


// Ρυθμίσεις ημερολογίου παραγγελιών (ημέρες λήξης ανά κατηγορία/κωδικό, ημέρες κάλυψης)
export const OrdersSettings = {
  async get() {
    const { data, error } = await supabase.from('orders_settings').select('data').eq('id', 'main').maybeSingle();
    if (error) throw error;
    return (data && data.data) || null;
  },
  async save(body) {
    const { error } = await supabase.from('orders_settings').upsert({ id: 'main', data: body, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  }
};

export const Surveys = {
  async list() {
    const data = await fetchAllRows('satisfaction_surveys', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { ...body, id, createdAt: new Date().toISOString() };
    const { data, error } = await supabase.from('satisfaction_surveys').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const { data, error } = await supabase
      .from('satisfaction_surveys')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('satisfaction_surveys').delete().eq('id', id);
    if (error) throw error;
  }
};

export const TemperatureLogs = {
  async update(id, body) {
    const { data, error } = await supabase
      .from('temperature_logs')
      .update({ data: { ...body, id }, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async list() {
    const data = await fetchAllRows('temperature_logs', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = { ...body, id, userId: user?.id || null, userEmail: user?.email || null, at: new Date().toISOString() };
    const { data, error } = await supabase.from('temperature_logs').insert({ id, data: record }).select().single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('temperature_logs').delete().eq('id', id);
    if (error) throw error;
  }
};

export const NewCustomers = {
  async list() {
    const data = await fetchAllRows('new_customers', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = {
      id,
      businessName: '',
      phone: '',
      visitDate: new Date().toISOString().slice(0, 10),
      placeType: '',
      outcome: '',
      nextStep: '',
      nextContactDate: '',
      notes: '',
      sketch: '',
      ...body,
      id,
      createdBy: user?.id || null,
      createdByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('new_customers')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('new_customers')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('new_customers').delete().eq('id', id);
    if (error) throw error;
  }
};

export const PricingScenarios = {
  async list() {
    const data = await fetchAllRows('pricing_scenarios', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = {
      id,
      name: '',
      notes: '',
      subsidyAmount: 0,
      volumeGrowthPct: 0,
      destructionPct: 0,
      buildingPeople: 200,
      selectedCategories: [],
      customerCompanyName: '',
      customerMessage: '',
      ...body,
      id,
      createdBy: user?.id || null,
      createdByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('pricing_scenarios')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('pricing_scenarios')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('pricing_scenarios').delete().eq('id', id);
    if (error) throw error;
  }
};

export const PendingDeliveries = {
  async list() {
    const data = await fetchAllRows('pending_deliveries', { orderBy: 'updated_at', ascending: true });
    return data.map(rowToRecord);
  },
  async create(body) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = newId();
    const record = {
      id,
      status: 'pending',
      orderNumber: '',
      shipDate: '',
      storeHint: '',
      store: '',
      rows: [],
      ...body,
      id,
      createdBy: user?.id || null,
      createdByEmail: user?.email || null,
      createdAt: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from('pending_deliveries')
      .insert({ id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('pending_deliveries')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('pending_deliveries').delete().eq('id', id);
    if (error) throw error;
  }
};

export const StoreEquipment = {
  // ascending: false (πιο πρόσφατα πρώτα) — αμυντικά, ώστε αν ποτέ ξαναδημιουργηθεί κατά λάθος
  // διπλότυπη εγγραφή για το ίδιο κατάστημα (π.χ. δύο tabs ταυτόχρονα), το .find() στο
  // StoreEquipmentView.jsx να πιάνει την πιο ΠΡΟΣΦΑΤΗ (με τα σωστά/τελευταία στοιχεία) κι όχι
  // μια παλιά άδεια. Η βάση έχει πλέον και unique index στο όνομα καταστήματος που εμποδίζει
  // νέα διπλότυπα εξ αρχής.
  async list() {
    const data = await fetchAllRows('store_equipment', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { id, store: '', equipment: [], ...body, id };
    const { data, error } = await supabase
      .from('store_equipment')
      .insert({ id: record.id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('store_equipment')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('store_equipment').delete().eq('id', id);
    if (error) throw error;
  }
};

// Λίστα καταστημάτων σε εκκρεμότητα εγκατάστασης — ΑΥΤΟΝΟΜΟ πεδίο, σκόπιμα χωρίς καμία
// σύνδεση με την κεντρική λίστα καταστημάτων ή το Στοιχεία Καταστήματος (το όνομα
// καταστήματος εδώ είναι ελεύθερο κείμενο, όχι από datalist), γιατί αφορά καταστήματα
// που ΔΕΝ έχουν εγκατασταθεί ακόμα — δεν υπάρχουν σε καμία άλλη λίστα της εφαρμογής.
// equipment = πίνακας από κλειδιά εξοπλισμού (βλ. PENDING_INSTALL_EQUIPMENT στο
// PendingInstallationsView.jsx) — τι θα μπει σε κάθε συγκεκριμένη εγκατάσταση.
export const PendingInstallations = {
  async list() {
    const data = await fetchAllRows('pending_installations', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { id, store: '', equipment: [], targetDate: '', notes: '', status: 'pending', ...body, id };
    const { data, error } = await supabase
      .from('pending_installations')
      .insert({ id: record.id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('pending_installations')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('pending_installations').delete().eq('id', id);
    if (error) throw error;
  }
};

// Παραγγελίες εξοπλισμού προς τον κατασκευαστή (ανά κατάστημα: διεύθυνση, τι εξοπλισμός,
// επιθυμητή ημερομηνία). Αυτόνομο πεδίο, ίδια λογική με τις Εκκρεμείς Εγκαταστάσεις.
export const ManufacturerOrders = {
  async list() {
    const data = await fetchAllRows('manufacturer_orders', { orderBy: 'updated_at', ascending: false });
    return data.map(rowToRecord);
  },
  async create(body) {
    const id = newId();
    const record = { id, store: '', address: '', equipment: [], targetDate: '', notes: '', ...body, id };
    const { data, error } = await supabase
      .from('manufacturer_orders')
      .insert({ id: record.id, data: record })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async update(id, body) {
    const record = { ...body, id };
    const { data, error } = await supabase
      .from('manufacturer_orders')
      .update({ data: record, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  },
  async remove(id) {
    const { error } = await supabase.from('manufacturer_orders').delete().eq('id', id);
    if (error) throw error;
  },
  async saveRecord(id, record) {
    const { error } = await supabase
      .from('manufacturer_orders')
      .upsert({ id, data: { ...record, id }, updated_at: new Date().toISOString() });
    if (error) throw error;
  },
  // Τιμοκατάλογος κατασκευαστή: ειδική εγγραφή με id '__prices__' στον ίδιο πίνακα.
  async savePrices(prices, id = '__prices__') {
    const { error } = await supabase
      .from('manufacturer_orders')
      .upsert({ id, data: { id, isPriceList: true, prices }, updated_at: new Date().toISOString() });
    if (error) throw error;
  }
};

// Μηνιαία απογραφή αποθέματος F&B ανά κατάστημα (συνολική αξία σε €, ΟΧΙ ανά προϊόν) —
// Απογραφή Έναρξης / Απογραφή Λήξης καταχωρούνται χειροκίνητα εδώ· οι ενδιάμεσες κινήσεις
// (Παραλαβές, Καταστροφές, Πωλήσεις) υπολογίζονται ΑΥΤΟΜΑΤΑ στο FBInventoryView.jsx από
// ήδη υπάρχοντα δεδομένα (product_entries, destructions, sales_products) — δεν αποθηκεύονται
// εδώ. id = `${monthKey}|${store}` (π.χ. "2026-09|Altex Metamorphosis Q&F") ώστε το
// ξαναπέρασμα της απογραφής του ίδιου μήνα/καταστήματος να κάνει update, όχι διπλή εγγραφή.
// Η Απογραφή Έναρξης/Λήξης έχει ΔΥΟ τρόπους καταχώρησης, επιλέξιμους ανά μήνα/κατάστημα:
// - 'counts': "κανονική" απογραφή ανά προϊόν (πραγματική ποσότητα, όπως θα τη μετρούσες
//   φυσικά στο κατάστημα) — openingCounts/closingCounts = [{ itemCode, quantity }], το
//   FBInventoryView.jsx υπολογίζει το ΠΟΣΟ σε € αυτόματα (Σ ποσότητα × ΠΤΚ προϊόντος).
// - 'amount': ένα χειροκίνητο ΣΥΝΟΛΙΚΟ ποσό σε € (openingValue/closingValue), για όποιον
//   προτιμά να καταχωρεί απευθείας το τελικό ποσό χωρίς ανάλυση ανά προϊόν.
// openingMode/closingMode δείχνει ποιος από τους δύο τρόπους είναι ο "ενεργός" (αυτός που
// μετράει στους υπολογισμούς Κόστους Πωλήσεων/F.C.%) — κρατάμε ΚΑΙ τα δύο σετ δεδομένων
// αποθηκευμένα ταυτόχρονα (δεν σβήνεται το ένα όταν αλλάζεις σε άλλο mode), ώστε να μπορείς
// να εναλλάσσεσαι ελεύθερα χωρίς να χάνεις ό,τι είχες καταχωρήσει με τον άλλο τρόπο.
export const FBInventory = {
  async list() {
    const data = await fetchAllRows('fb_inventory');
    return data.map(rowToRecord);
  },
  async upsert({ store, monthKey, openingMode, openingCounts, openingValue, closingMode, closingCounts, closingValue, manualDestructionsCounts }) {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    const id = `${monthKey}|${store}`;
    const cleanCounts = (arr) =>
      (Array.isArray(arr) ? arr : [])
        .map((c) => ({ itemCode: (c.itemCode || '').trim(), quantity: Number(c.quantity) || 0 }))
        .filter((c) => c.itemCode && c.quantity !== 0);
    const cleanValue = (v) => (v === '' || v === undefined || v === null ? null : Number(v));
    const cleanMode = (m) => (m === 'amount' ? 'amount' : m === 'counts' ? 'counts' : null);
    const record = {
      id,
      store,
      monthKey,
      openingMode: cleanMode(openingMode),
      openingCounts: cleanCounts(openingCounts),
      openingValue: cleanValue(openingValue),
      closingMode: cleanMode(closingMode),
      closingCounts: cleanCounts(closingCounts),
      closingValue: cleanValue(closingValue),
      // Χειροκίνητες καταχωρήσεις Καταστροφών μέσα από το ίδιο το F&B (π.χ. σπάσιμο,
      // αλλοίωση) — προστίθενται πάνω στις αυτόματες Καταστροφές (πίνακας destructions),
      // δεν τις αντικαθιστούν. Ίδια δομή {itemCode, quantity} με τις άλλες μετρήσεις.
      manualDestructionsCounts: cleanCounts(manualDestructionsCounts),
      updatedBy: user?.id || null,
      updatedByEmail: user?.email || null
    };
    const { data, error } = await supabase
      .from('fb_inventory')
      .upsert({ id, data: record, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    return rowToRecord(data);
  }
};

// Ο κατάλογος ERP είναι μεγάλος (20.000+ γραμμές) — δεν τον φορτώνουμε ποτέ ολόκληρο
// στο frontend. Το search() ψάχνει server-side (κωδικός / περιγραφή / barcode) και
// γυρνάει μόνο τα ταιριαστά αποτελέσματα (μέχρι το limit). Το bulkUpsert() ανεβάζει
// σε παρτίδες των 500 γραμμών, ώστε το μηνιαίο upload των 20.000+ προϊόντων να μην
// σκάει σε timeout/μέγεθος request.
export const ErpProducts = {
  async stats() {
    const { count, error: countErr } = await supabase
      .from('erp_products')
      .select('id', { count: 'exact', head: true });
    if (countErr) throw countErr;
    const { data: lastRows, error: lastErr } = await supabase
      .from('erp_products')
      .select('updated_at')
      .order('updated_at', { ascending: false })
      .limit(1);
    if (lastErr) throw lastErr;
    return { count: count || 0, lastUpdated: lastRows && lastRows[0] ? lastRows[0].updated_at : null };
  },
  async search(term, limit = 200) {
    const t = (term || '').trim();
    if (!t) {
      const { data, error } = await supabase
        .from('erp_products')
        .select('*')
        .order('id', { ascending: true })
        .limit(limit);
      if (error) throw error;
      return data.map(rowToRecord);
    }
    const like = `%${t}%`;
    const [byId, byDesc, byBarcode] = await Promise.all([
      supabase.from('erp_products').select('*').ilike('id', like).limit(limit),
      supabase.from('erp_products').select('*').filter('data->>description', 'ilike', like).limit(limit),
      supabase.from('erp_products').select('*').filter('data->>barcode', 'ilike', like).limit(limit)
    ]);
    if (byId.error) throw byId.error;
    if (byDesc.error) throw byDesc.error;
    if (byBarcode.error) throw byBarcode.error;
    const map = new Map();
    [...byId.data, ...byDesc.data, ...byBarcode.data].forEach((row) => map.set(row.id, row));
    return Array.from(map.values())
      .map(rowToRecord)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  },
  // Επιστρέφει ΟΛΟΥΣ τους υπάρχοντες κωδικούς (μόνο id, όχι data) — χρησιμοποιείται
  // πριν από ένα upload για να μετρήσουμε πόσα από τα νέα rows είναι πραγματικά νέα
  // προϊόντα και πόσα είναι ενημέρωση υπαρχόντων.
  async listIds() {
    const pageSize = 1000;
    let from = 0;
    const ids = new Set();
    for (;;) {
      const { data, error } = await supabase.from('erp_products').select('id').range(from, from + pageSize - 1);
      if (error) throw error;
      data.forEach((r) => ids.add(r.id));
      if (data.length < pageSize) break;
      from += pageSize;
    }
    return ids;
  },
  async bulkUpsert(records, onProgress) {
    const chunkSize = 500;
    const now = new Date().toISOString();
    let done = 0;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      const payload = chunk.map((r) => ({ id: r.id, data: r, updated_at: now }));
      const { error } = await supabase.from('erp_products').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      done += chunk.length;
      if (onProgress) onProgress(done, records.length);
    }
    return done;
  }
};

export const History = {
  async list(limit = 300) {
    const { data, error } = await supabase
      .from('audit_log')
      .select('*')
      .order('changed_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data;
  },
  // Επαναφορά μιας διαγραμμένης εγγραφής: ξαναγράφει το old_data (που ήδη κρατάει
  // το audit_log) στον αρχικό πίνακα, με το ίδιο id. Λειτουργεί γενικά για ΟΛΟΥΣ
  // τους πίνακες που ακολουθούν το μοτίβο {id, data jsonb, updated_at} — δηλαδή
  // όλους τους πίνακες που έχουν το audit trigger. Χρησιμοποιεί upsert (όχι insert)
  // ώστε να μην πετάει σφάλμα αν η εγγραφή έχει ήδη επαναφερθεί ξανά.
  async restore(entry) {
    if (!entry || !entry.table_name || !entry.record_id) throw new Error('invalid_entry');
    if (!entry.old_data) throw new Error('no_old_data');
    const { error } = await supabase
      .from(entry.table_name)
      .upsert({ id: entry.record_id, data: entry.old_data, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  }
};

export const Profiles = {
  async list() {
    const data = await fetchAllRows('profiles', { orderBy: 'created_at', ascending: true });
    return data;
  },
  async updateRole(id, role) {
    const { data, error } = await supabase.from('profiles').update({ role }).eq('id', id).select().single();
    if (error) throw error;
    return data;
  }
};

export async function upload(file) {
  const ext = file.name.includes('.') ? file.name.split('.').pop() : 'jpg';
  const path = `${newId()}.${ext}`;
  const { error } = await supabase.storage.from('images').upload(path, file, { upsert: false });
  if (error) throw error;
  const { data } = supabase.storage.from('images').getPublicUrl(path);
  return { url: data.publicUrl };
}

export { supabase };

export const Auth = {
  async signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },
  async signOut() {
    await supabase.auth.signOut();
  },
  async getSession() {
    const { data } = await supabase.auth.getSession();
    return data.session;
  },
  onAuthStateChange(callback) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
    return data.subscription;
  },
  async getMyProfile(userId) {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
    if (error) throw error;
    return data;
  }
};

// Διαδικασία ανοίγματος καταστήματος: μία εγγραφή ανά κατάστημα (id = όνομα καταστήματος)
export const StoreOpenings = {
  async list() {
    const data = await fetchAllRows('store_openings');
    return data.map(rowToRecord);
  },
  async save(store, body) {
    const { error } = await supabase.from('store_openings').upsert({ id: store, data: { ...body, id: store, store }, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  },
  async remove(store) {
    const { error } = await supabase.from('store_openings').delete().eq('id', store);
    if (error) throw error;
  }
};
