import { tr } from '../i18n-gr.js';
import React, { useEffect, useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StoreEquipment, Products, Entries, Destructions, ManufacturerOrders, upload } from '../api.js';
import { contractState, DEFAULT_NOTIFY_MONTHS } from '../contractUtils.js';
import { useLanguage } from '../LanguageContext.jsx';
import { DEJAVU_SANS_BASE64 } from '../dejavu-font.js';
import { QUICKFRESH_LOGO_BASE64 } from '../quickfresh-logo.js';
import DateInput from './DateInput.jsx';

// Κλειδί ομαδοποίησης "σχεδόν ίδιων" ονομάτων καταστήματος: αγνοεί κενά στην αρχή/τέλος,
// πολλαπλά κενά, κεφαλαία/πεζά και τόνους — ώστε "Κοτσοβολος" / "Κοτσόβολος " / "ΚΟΤΣΟΒΟΛΟΣ"
// να αναγνωρίζονται ως το ίδιο κατάστημα.
function normalizeStoreKey(s) {
  return (s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function toArray(v) {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined && String(x).trim() !== '');
  if (v === null || v === undefined || String(v).trim() === '') return [];
  return [String(v).trim()];
}

// Κάθε Ψυγείο "κλειδώνει" με ΕΝΑ συγκεκριμένο PICO (και προαιρετικά ένα Stockwell No και ένα
// Serial No) — δεν είναι ανεξάρτητες λίστες, είναι ζευγάρια/τετράδες
// {fridgeNo, picoNo, stockwellNo, serialNo}. Παλιές εγγραφές (πριν το ζευγάρωμα) είχαν δύο
// χωριστές λίστες fridgeNo[]/picoNo[] (ή ένα απλό string) — εδώ τις μετατρέπουμε αυτόματα
// (ταιριάζοντας κατά σειρά· αν λείπει κάποια πλευρά, μένει κενή).
function toPairs(record) {
  if (Array.isArray(record.equipment)) return record.equipment.map((p) => ({ fridgeNo: '', picoNo: '', stockwellNo: '', serialNo: '', position: '', kind: '', ...p }));
  const fridges = toArray(record.fridgeNo);
  const picos = toArray(record.picoNo);
  const len = Math.max(fridges.length, picos.length);
  const pairs = [];
  for (let i = 0; i < len; i++) pairs.push({ fridgeNo: fridges[i] || '', picoNo: picos[i] || '', stockwellNo: '', serialNo: '', position: '', kind: '' });
  return pairs;
}

const NOTIFY_OPTIONS = [1, 2, 3, 6, 12];
const CONTRACT_COLORS = { expired: '#c0392b', soon: '#e0703a', ok: '#2f8f8a' };
export const INV_UNITS = 'Inventory Units';
const STATUS_PALETTE = ['#27ae60', '#2f80ed', '#e0a500', '#e0703a', '#c0392b', '#8e5cd9', '#16a3a3', '#6b7684', '#2c3e50', '#d6336c'];
const STORE_STATUS_LIST_ID = '__store_statuses__';
function fmtDay(iso) { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : ''; }

export default function StoreEquipmentView({ readOnly = false }) {
  const { t, lang } = useLanguage();
  const [records, setRecords] = useState([]);
  // Δικά μου status καταστημάτων (όνομα + χρώμα). Αποθηκεύονται στον πίνακα ρυθμίσεων.
  const [statusDefs, setStatusDefs] = useState([]);
  const [statusDlg, setStatusDlg] = useState(null); // { storeName, text, color }
  const [confirmDelStatus, setConfirmDelStatus] = useState(null);
  const [products, setProducts] = useState([]);
  const [entries, setEntries] = useState([]);
  const [destructions, setDestructions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sortDir, setSortDir] = useState('asc');

  useEffect(() => {
    ManufacturerOrders.list().then((r) => { const x = r.find((y) => y.id === STORE_STATUS_LIST_ID); if (x && Array.isArray(x.list)) setStatusDefs(x.list); }).catch(() => {});
  }, []);

  useEffect(() => {
    Promise.all([StoreEquipment.list(), Products.list(), Entries.list(), Destructions.list()])
      .then(([se, prods, ent, destr]) => { setRecords(se); setProducts(prods); setEntries(ent); setDestructions(destr); setLoading(false); })
      .catch((err) => { setError(err.message || t('common_load_error')); setLoading(false); });
  }, []);

  // Η βάση/πηγή αλήθειας για τα ονόματα καταστημάτων είναι πλέον η λίστα "Κατάστημα"
  // των Προϊόντων → Cost tab (p.stores) — εκεί προστίθενται νέα καταστήματα, και ανοίγουν
  // παντού αλλού (εδώ, στο Ενεργό Σε Κατάστημα, στην Καταχώρηση/Καταστροφή).
  const storeOptions = useMemo(() => {
    const set = new Set();
    products.forEach((p) => (p.stores || []).forEach((s) => {
      const clean = (s && s.name ? s.name : '').trim();
      if (clean) set.add(clean);
    }));
    return Array.from(set).sort();
  }, [products]);

  // Για τη Μετονομασία θέλουμε να φαίνονται ΟΛΑ τα ονόματα καταστήματος που υπάρχουν
  // ΟΠΟΥΔΗΠΟΤΕ στην εφαρμογή — όχι μόνο στη λίστα Κατάστημα (Cost tab) των Προϊόντων.
  // Παλιές καταχωρήσεις Ληγμένα/Καταστροφών μπορεί να έχουν ένα όνομα (π.χ. "Kryoneri")
  // που πλέον δεν υπάρχει καν στα Προϊόντα (έχει ήδη αλλάξει εκεί σε κάτι άλλο) — τέτοια
  // "ορφανά" ονόματα δεν θα εμφανίζονταν ποτέ στο storeOptions, άρα δεν θα μπορούσες να τα
  // διορθώσεις. Εδώ τα μαζεύουμε από ΟΛΕΣ τις πηγές, ώστε να μπορείς να τα μετονομάσεις όλα.
  const allKnownStoreNames = useMemo(() => {
    const set = new Set(storeOptions);
    records.forEach((r) => { const c = (r.store || '').trim(); if (c) set.add(c); });
    entries.forEach((e) => { const c = (e.store || '').trim(); if (c) set.add(c); });
    destructions.forEach((d) => { const c = (d.store || '').trim(); if (c) set.add(c); });
    return Array.from(set).sort();
  }, [storeOptions, records, entries, destructions]);

  // Ανίχνευση "σχεδόν ίδιων" ονομάτων καταστήματος μέσα στη λίστα Κατάστημα (Cost tab) των
  // Προϊόντων (π.χ. κενό, κεφαλαία/πεζά, τόνος) — για το εργαλείο αυτόματης συγχώνευσης παρακάτω.
  const duplicateGroups = useMemo(() => {
    const byKey = {};
    products.forEach((p) => {
      (p.stores || []).forEach((s) => {
        const clean = (s && s.name ? s.name : '').trim();
        if (!clean) return;
        const key = normalizeStoreKey(clean);
        if (!byKey[key]) byKey[key] = {};
        byKey[key][clean] = (byKey[key][clean] || 0) + 1;
      });
    });
    const groups = [];
    Object.values(byKey).forEach((variantCounts) => {
      const variants = Object.entries(variantCounts).map(([name, count]) => ({ name, count }));
      if (variants.length > 1) {
        variants.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
        groups.push({ variants, canonical: variants[0].name });
      }
    });
    return groups;
  }, [products]);

  const [merging, setMerging] = useState(false);

  async function mergeGroup(group) {
    setMerging(true);
    setError('');
    const canonical = group.canonical;
    const otherNames = group.variants.map((v) => v.name).filter((n) => n !== canonical);
    try {
      const affected = products.filter((p) => (p.stores || []).some((s) => otherNames.includes((s.name || '').trim())));
      const updated = await Promise.all(affected.map((p) => {
        const stores = p.stores || [];
        const canonicalEntry = stores.find((s) => (s.name || '').trim() === canonical);
        const variantEntries = stores.filter((s) => otherNames.includes((s.name || '').trim()));
        let nextStores;
        if (canonicalEntry) {
          // Κρατάμε την εγγραφή του σωστού ονόματος, συμπληρώνοντας τυχόν κενές τιμές από τα διπλότυπα.
          const merged = { ...canonicalEntry };
          variantEntries.forEach((v) => {
            if ((merged.sellingPriceStore === null || merged.sellingPriceStore === undefined) && v.sellingPriceStore != null) merged.sellingPriceStore = v.sellingPriceStore;
            if ((merged.sellingPriceQF === null || merged.sellingPriceQF === undefined) && v.sellingPriceQF != null) merged.sellingPriceQF = v.sellingPriceQF;
          });
          nextStores = stores.filter((s) => s !== canonicalEntry && !variantEntries.includes(s)).concat([merged]);
        } else {
          // Δεν υπάρχει ήδη εγγραφή με το σωστό όνομα — μετονομάζουμε την πρώτη παραλλαγή.
          const [first, ...rest] = variantEntries;
          nextStores = stores.filter((s) => !variantEntries.includes(s)).concat([{ ...first, name: canonical }]);
        }
        const nextActive = Array.from(new Set((p.activeStores || []).map((s) => {
          const clean = (s || '').trim();
          return otherNames.includes(clean) ? canonical : clean;
        })));
        return Products.update(p.id, { ...p, stores: nextStores, activeStores: nextActive });
      }));
      setProducts((prev) => prev.map((p) => updated.find((u) => u.id === p.id) || p));
      if (!records.some((r) => (r.store || '').trim() === canonical)) {
        const rec = await StoreEquipment.create({ store: canonical, equipment: [] });
        setRecords((prev) => [...prev, rec]);
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setMerging(false);
    }
  }

  async function mergeAllGroups() {
    for (const group of duplicateGroups) {
      // eslint-disable-next-line no-await-in-loop
      await mergeGroup(group);
    }
  }

  // Μετονομασία ενός καταστήματος (π.χ. "Kryoneri" -> "Gefsinus Kryoneri Q&F") — αλλάζει
  // το όνομα ΠΑΝΤΟΥ όπου εμφανίζεται: στη λίστα Κατάστημα των Προϊόντων → Cost tab
  // (p.stores), στο "Ενεργό Σε Κατάστημα" (p.activeStores) και στην εγγραφή Ψυγείο/Pico
  // εδώ. Αν το νέο όνομα υπάρχει ήδη ως ξεχωριστό κατάστημα, τα συγχωνεύει (κρατώντας τις
  // τιμές/στοιχεία που λείπουν από το ένα, από το άλλο) αντί να δημιουργήσει διπλότυπο.
  async function renameStore(oldName, newName) {
    const trimmed = (newName || '').trim();
    if (!trimmed || trimmed === oldName) return;
    setMerging(true);
    setError('');
    try {
      const affected = products.filter((p) =>
        (p.stores || []).some((s) => (s.name || '').trim() === oldName) ||
        (p.activeStores || []).includes(oldName)
      );
      const updated = await Promise.all(affected.map((p) => {
        const stores = p.stores || [];
        const oldEntry = stores.find((s) => (s.name || '').trim() === oldName);
        const targetEntry = stores.find((s) => (s.name || '').trim() === trimmed);
        let nextStores = stores;
        if (oldEntry && targetEntry) {
          const merged = { ...targetEntry };
          if ((merged.sellingPriceStore === null || merged.sellingPriceStore === undefined) && oldEntry.sellingPriceStore != null) merged.sellingPriceStore = oldEntry.sellingPriceStore;
          if ((merged.sellingPriceQF === null || merged.sellingPriceQF === undefined) && oldEntry.sellingPriceQF != null) merged.sellingPriceQF = oldEntry.sellingPriceQF;
          nextStores = stores.filter((s) => s !== oldEntry && s !== targetEntry).concat([merged]);
        } else if (oldEntry) {
          nextStores = stores.map((s) => (s === oldEntry ? { ...s, name: trimmed } : s));
        }
        const nextActive = Array.from(new Set((p.activeStores || []).map((s) => ((s || '').trim() === oldName ? trimmed : s))));
        return Products.update(p.id, { ...p, stores: nextStores, activeStores: nextActive });
      }));
      setProducts((prev) => prev.map((p) => updated.find((u) => u.id === p.id) || p));

      const seOld = records.find((r) => (r.store || '').trim() === oldName);
      const seTarget = records.find((r) => (r.store || '').trim() === trimmed);
      if (seOld && seTarget) {
        const mergedFields = { equipment: [...toPairs(seTarget), ...toPairs(seOld)] };
        const updatedTarget = await StoreEquipment.update(seTarget.id, { ...seTarget, ...mergedFields });
        await StoreEquipment.remove(seOld.id);
        setRecords((prev) => prev.filter((r) => r.id !== seOld.id).map((r) => (r.id === updatedTarget.id ? updatedTarget : r)));
      } else if (seOld) {
        const updatedRec = await StoreEquipment.update(seOld.id, { ...seOld, store: trimmed });
        setRecords((prev) => prev.map((r) => (r.id === seOld.id ? updatedRec : r)));
      }

      // Το Report Ληγμένα και οι Καταστροφές κρατάνε δικό τους αντίγραφο του ονόματος
      // καταστήματος (δεν διαβάζουν από τη λίστα Κατάστημα σε πραγματικό χρόνο) — γι' αυτό
      // η μετονομασία πρέπει να ενημερώσει και τις ήδη υπάρχουσες καταχωρήσεις τους, αλλιώς
      // θα συνέχιζαν να δείχνουν το παλιό όνομα.
      const affectedEntries = entries.filter((e) => (e.store || '').trim() === oldName);
      const updatedEntries = await Promise.all(affectedEntries.map((e) => Entries.update(e.id, { ...e, store: trimmed })));
      if (updatedEntries.length) {
        setEntries((prev) => prev.map((e) => updatedEntries.find((u) => u.id === e.id) || e));
      }

      const affectedDestructions = destructions.filter((d) => (d.store || '').trim() === oldName);
      const updatedDestructions = await Promise.all(affectedDestructions.map((d) => Destructions.update(d.id, { ...d, store: trimmed })));
      if (updatedDestructions.length) {
        setDestructions((prev) => prev.map((d) => updatedDestructions.find((u) => u.id === d.id) || d));
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setMerging(false);
    }
  }

  // Προσθήκη ΝΕΟΥ καταστήματος από εδώ (χωρίς να χρειάζεται να ανοίξεις κάποιο προϊόν) —
  // το προσθέτει στη λίστα Κατάστημα (Cost tab) ΟΛΩΝ των προϊόντων (με κενές τιμές,
  // συμπληρώνονται μετά ανά προϊόν) ώστε να εμφανιστεί αμέσως παντού, και δημιουργεί
  // και εγγραφή Ψυγείο/Pico για αυτό.
  const [newStoreName, setNewStoreName] = useState('');

  // Εγγραφή «Inventory Units»: ψυγεία/εξοπλισμός που δεν βρίσκονται ακόμα σε κάποιο σημείο (χωρίς να προστίθεται σε προϊόντα).
  async function addInventoryUnits() {
    setError('');
    try {
      const rec = await StoreEquipment.create({ store: INV_UNITS, equipment: [] });
      setRecords((prev) => [...prev, rec]);
    } catch (err) { setError(err.message || String(err)); }
  }

  async function addNewStore() {
    const trimmed = newStoreName.trim();
    if (!trimmed) return;
    if (allKnownStoreNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      setError(t('se_new_store_exists'));
      return;
    }
    setMerging(true);
    setError('');
    try {
      const updated = await Promise.all(
        products.map(async (p) => {
          if ((p.stores || []).some((s) => (s.name || '').trim() === trimmed)) return p;
          const nextStores = [...(p.stores || []), { name: trimmed, sellingPriceStore: null, sellingPriceQF: null }];
          return Products.update(p.id, { ...p, stores: nextStores });
        })
      );
      if (updated.length) setProducts((prev) => prev.map((p) => updated.find((u) => u.id === p.id) || p));
      if (!records.some((r) => (r.store || '').trim() === trimmed)) {
        const rec = await StoreEquipment.create({ store: trimmed, equipment: [] });
        setRecords((prev) => [...prev, rec]);
      }
      setNewStoreName('');
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setMerging(false);
    }
  }

  // Διαγραφή καταστήματος: το αφαιρεί από τη λίστα Κατάστημα (Cost tab) και το Ενεργό Σε
  // Κατάστημα ΟΛΩΝ των προϊόντων, καθώς και την εγγραφή Ψυγείο/Pico. Τα ήδη υπάρχοντα Ληγμένα/
  // Καταστροφές με αυτό το όνομα ΔΕΝ πειράζονται — μένουν ως ιστορικό.
  async function deleteStore(name) {
    if (!window.confirm(`${t('se_delete_store_confirm_prefix')} "${name}" ${t('se_delete_store_confirm_suffix')}`)) return;
    setMerging(true);
    setError('');
    try {
      const affected = products.filter((p) =>
        (p.stores || []).some((s) => (s.name || '').trim() === name) ||
        (p.activeStores || []).includes(name)
      );
      const updated = await Promise.all(affected.map((p) => {
        const nextStores = (p.stores || []).filter((s) => (s.name || '').trim() !== name);
        const nextActive = (p.activeStores || []).filter((s) => (s || '').trim() !== name);
        return Products.update(p.id, { ...p, stores: nextStores, activeStores: nextActive });
      }));
      if (updated.length) setProducts((prev) => prev.map((p) => updated.find((u) => u.id === p.id) || p));

      const seRec = records.find((r) => (r.store || '').trim() === name);
      if (seRec) {
        await StoreEquipment.remove(seRec.id);
        setRecords((prev) => prev.filter((r) => r.id !== seRec.id));
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setMerging(false);
    }
  }

  // Πρόσθετα "στοιχεία" ανά κατάστημα (μετρητές, διεύθυνση, αρχεία σύμβασης/υγειονομικού/
  // άδειας λειτουργίας) — αποθηκεύονται στο ίδιο store_equipment jsonb record (χωρίς
  // χρειάζεται SQL migration, απλά νέα πεδία στο ήδη υπάρχον record). Τα κείμενα/ημερομηνίες
  // μένουν σε τοπικό draft μέχρι το "Αποθήκευση στοιχείων" — τα αρχεία αποθηκεύονται αμέσως
  // μόλις ολοκληρωθεί το upload (ίδια λογική με τις εικόνες προϊόντων).
  // Κάθε κατηγορία εγγράφου (Σύμβαση/Υγειονομικό/Άδεια Λειτουργίας/Ασφαλιστήριο/Υπεύθυνη
  // Δήλωση) δέχεται πλέον ΠΟΛΛΑ αρχεία — λίστα από { url, name, uploadedAt } αντί για ένα
  // μόνο xFileUrl string. Τα "Ισχύς από/έως" παραμένουν ένα ζευγάρι ημερομηνιών για ΟΛΗ την
  // κατηγορία Σύμβαση (όχι ανά αρχείο), όπως ήταν και πριν.
  const DOC_CATEGORIES = [
    { key: 'contract', labelKey: 'se_field_contract_file', hasDates: true },
    { key: 'health', labelKey: 'se_field_health_file', hasDates: false },
    { key: 'license', labelKey: 'se_field_license_file', hasDates: false },
    { key: 'insurance', labelKey: 'se_field_insurance_file', hasDates: false },
    { key: 'declaration', labelKey: 'se_field_declaration_file', hasDates: false },
    { key: 'assetTransfer', labelKey: 'se_field_asset_transfer_file', hasDates: false },
    { key: 'priceList', labelKey: 'se_field_pricelist_file', hasDates: false }
  ];
  const emptyDetails = {
    electricityMeterNo: '', waterMeterNo: '', address: '',
    contractFiles: [], contractFrom: '', contractTo: '', contractNotifyMonths: '',
    healthFiles: [], licenseFiles: [], insuranceFiles: [], declarationFiles: [], assetTransferFiles: [], priceListFiles: [],
    ecommerceUsername: '', ecommercePassword: ''
  };
  // Μετατρέπει ένα παλιό μοναδικό xFileUrl σε λίστα ενός αρχείου (για records που
  // αποθηκεύτηκαν πριν την αλλαγή σε πολλαπλά αρχεία) — έτσι δεν χάνεται τίποτα.
  function filesFor(rec, arrayField, legacyUrlField) {
    if (Array.isArray(rec[arrayField]) && rec[arrayField].length) return rec[arrayField];
    if (rec[legacyUrlField]) return [{ url: rec[legacyUrlField], name: '', uploadedAt: null }];
    return [];
  }
  const [expandedStore, setExpandedStore] = useState(null);
  const [detailsDraft, setDetailsDraft] = useState({});
  const [uploadingField, setUploadingField] = useState(null);
  const [detailsSavedFlash, setDetailsSavedFlash] = useState(null);
  // Ποιου record το πεδίο Password δείχνεται προσωρινά ξεκρυμμένο (👁) — προεπιλογή
  // κρυμμένο (type="password") ώστε να μην είναι ορατό σε κάποιον που απλά κοιτάζει
  // πάνω από τον ώμο σου.
  const [revealedPassword, setRevealedPassword] = useState(null);

  async function ensureRecordForStore(name) {
    let rec = records.find((r) => (r.store || '').trim() === name);
    if (!rec) {
      rec = await StoreEquipment.create({ store: name, equipment: [] });
      setRecords((prev) => [...prev, rec]);
    }
    return rec;
  }

  // Lazy draft: αν δεν υπάρχει ακόμα τοπικό draft για αυτό το record, το παράγουμε από τις
  // ήδη αποθηκευμένες τιμές του record — έτσι δουλεύει το ίδιο είτε ανοίγεις "Στοιχεία" στον
  // πίνακα είτε βλέπεις το ίδιο κατάστημα στην Κάρτα, χωρίς να χρειάζεται ξεχωριστό seeding.
  function getDetailsDraft(id) {
    if (detailsDraft[id]) return detailsDraft[id];
    const rec = records.find((r) => r.id === id);
    if (!rec) return emptyDetails;
    return {
      electricityMeterNo: rec.electricityMeterNo || '',
      waterMeterNo: rec.waterMeterNo || '',
      address: rec.address || '',
      contractFiles: filesFor(rec, 'contractFiles', 'contractFileUrl'),
      contractFrom: rec.contractFrom || '',
      contractTo: rec.contractTo || '',
      contractNotifyMonths: rec.contractNotifyMonths || '',
      healthFiles: filesFor(rec, 'healthFiles', 'healthCertFileUrl'),
      licenseFiles: filesFor(rec, 'licenseFiles', 'operatingLicenseFileUrl'),
      insuranceFiles: rec.insuranceFiles || [],
      declarationFiles: rec.declarationFiles || [],
      assetTransferFiles: rec.assetTransferFiles || [],
      priceListFiles: rec.priceListFiles || [],
      ecommerceUsername: rec.ecommerceUsername || '',
      ecommercePassword: rec.ecommercePassword || ''
    };
  }
  function setDetailsField(id, field, value) {
    setDetailsDraft((d) => ({ ...d, [id]: { ...getDetailsDraft(id), [field]: value } }));
  }

  async function setStoreStatus(name, value) {
    if (value === '__new__') { setStatusDlg({ storeName: name, text: '', color: STATUS_PALETTE[0] }); return; }
    setError('');
    try {
      const rec = await ensureRecordForStore(name);
      const updated = await StoreEquipment.update(rec.id, { ...rec, status: value });
      setRecords((prev) => prev.map((r) => (r.id === rec.id ? updated : r)));
    } catch (err) {
      setError(err.message || String(err));
    }
  }
  async function deleteStoreStatus(name) {
    const next = statusDefs.filter((d) => d.name !== name);
    setStatusDefs(next);
    setConfirmDelStatus(null);
    try { await ManufacturerOrders.saveRecord(STORE_STATUS_LIST_ID, { supplier: 'stores', kind: 'statuses', list: next }); } catch (e) { /* ignore */ }
    for (const r of records.filter((x) => x.status === name)) {
      try {
        const updated = await StoreEquipment.update(r.id, { ...r, status: '' });
        setRecords((prev) => prev.map((x) => (x.id === r.id ? updated : x)));
      } catch (err) { setError(err.message || String(err)); }
    }
  }
  async function confirmStatusDlg() {
    const txt = ((statusDlg && statusDlg.text) || '').trim();
    if (!txt) { setStatusDlg(null); return; }
    const next = [...statusDefs.filter((d) => d.name !== txt), { name: txt, color: statusDlg.color }];
    setStatusDefs(next);
    const target = statusDlg.storeName;
    setStatusDlg(null);
    try { await ManufacturerOrders.saveRecord(STORE_STATUS_LIST_ID, { supplier: 'stores', kind: 'statuses', list: next }); } catch (e) { /* ignore */ }
    await setStoreStatus(target, txt);
  }

  async function toggleDetails(name) {
    if (expandedStore === name) {
      setExpandedStore(null);
      return;
    }
    setError('');
    await ensureRecordForStore(name);
    setExpandedStore(name);
  }

  async function saveDetails(record) {
    const draft = getDetailsDraft(record.id);
    try {
      const updated = await StoreEquipment.update(record.id, { ...record, ...draft });
      setRecords((prev) => prev.map((r) => (r.id === record.id ? updated : r)));
      setDetailsSavedFlash(record.id);
      setTimeout(() => setDetailsSavedFlash((cur) => (cur === record.id ? null : cur)), 1500);
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  // Κάθε upload ΠΡΟΣΘΕΤΕΙ ένα αρχείο στη λίστα της κατηγορίας (field = π.χ. 'contractFiles'),
  // δεν αντικαθιστά πια το προηγούμενο — έτσι μπορεί να υπάρχουν όσα αρχεία χρειάζονται ανά
  // κατηγορία (π.χ. πολλές σελίδες σύμβασης, ή σύμβαση + τροποποίηση).
  async function handleDocUpload(record, field, file) {
    if (!file) return;
    const key = `${record.id}:${field}`;
    setUploadingField(key);
    setError('');
    try {
      const { url } = await upload(file);
      const newFile = { url, name: file.name || '', uploadedAt: new Date().toISOString() };
      const nextFiles = [...(getDetailsDraft(record.id)[field] || []), newFile];
      setDetailsField(record.id, field, nextFiles);
      const draft = { ...getDetailsDraft(record.id), [field]: nextFiles };
      const updated = await StoreEquipment.update(record.id, { ...record, ...draft });
      setRecords((prev) => prev.map((r) => (r.id === record.id ? updated : r)));
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setUploadingField((cur) => (cur === key ? null : cur));
    }
  }

  async function handleDocRemove(record, field, index) {
    setError('');
    try {
      const nextFiles = (getDetailsDraft(record.id)[field] || []).filter((_, i) => i !== index);
      setDetailsField(record.id, field, nextFiles);
      const draft = { ...getDetailsDraft(record.id), [field]: nextFiles };
      const updated = await StoreEquipment.update(record.id, { ...record, ...draft });
      setRecords((prev) => prev.map((r) => (r.id === record.id ? updated : r)));
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  // Inline επεξεργασία ονόματος αντί για window.prompt() — σε κάποιες συσκευές/browsers
  // (π.χ. μέσα σε webview) το native prompt() μπορεί να μην ανοίγει καθόλου, οπότε το ✎
  // έμοιαζε να "μην κάνει τίποτα". Έτσι ο χρήστης βλέπει και επεξεργάζεται το όνομα μέσα
  // στην ίδια τη σελίδα.
  const [renamingName, setRenamingName] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  function startRename(oldName) {
    setRenamingName(oldName);
    setRenameValue(oldName);
  }

  function cancelRename() {
    setRenamingName(null);
    setRenameValue('');
  }

  async function confirmRename() {
    const oldName = renamingName;
    const next = renameValue;
    setRenamingName(null);
    setRenameValue('');
    await renameStore(oldName, next);
  }

  function toggleSortDir() {
    setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
  }

  // Ενιαία λίστα πλέον: ΚΑΘΕ γνωστό όνομα καταστήματος είναι μία γραμμή, ό,τι κι αν έχει
  // (ή δεν έχει ακόμα) record εξοπλισμού. Αν λείπει record, το δημιουργούμε αυτόματα στο
  // παρασκήνιο ώστε κάθε κατάστημα να έχει πάντα ένα μέρος να αποθηκεύσει equipment/στοιχεία.
  // Η βάση έχει unique index στο (trimmed) όνομα καταστήματος — αν δύο tabs/χρήστες
  // προσπαθήσουν να δημιουργήσουν ΤΑΥΤΟΧΡΟΝΑ εγγραφή για το ίδιο κατάστημα, ο δεύτερος θα πάρει
  // σφάλμα διπλότυπου κλειδιού (23505). Το αγνοούμε σιωπηλά (η εγγραφή υπάρχει ήδη από τον
  // άλλον) αντί να δείχνουμε ένα τρομακτικό μήνυμα σφάλματος — απλά ξαναφορτώνουμε τη λίστα.
  useEffect(() => {
    const missing = allKnownStoreNames.filter((name) => !records.some((r) => (r.store || '').trim() === name));
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const created = await Promise.all(missing.map((name) => StoreEquipment.create({ store: name, equipment: [] })));
        if (!cancelled) setRecords((prev) => [...prev, ...created]);
      } catch (err) {
        if (cancelled) return;
        if (err && err.code === '23505') {
          // Διπλότυπο όνομα καταστήματος — κάποιος άλλος (ή άλλο tab) το δημιούργησε ήδη.
          // Ξαναφέρνουμε τη λίστα ώστε να εμφανιστεί η σωστή/υπάρχουσα εγγραφή, χωρίς error.
          try {
            const fresh = await StoreEquipment.list();
            if (!cancelled) setRecords(fresh);
          } catch (_) { /* αγνοείται — θα ξαναδοκιμάσει σε επόμενο refresh */ }
        } else {
          setError(err.message || String(err));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [allKnownStoreNames, records]);

  const filtered = useMemo(() => {
    let names = allKnownStoreNames;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      names = names.filter((name) => {
        const rec = records.find((r) => (r.store || '').trim() === name);
        return (
          name.toLowerCase().includes(q) ||
          (rec && (rec.address || '').toLowerCase().includes(q)) ||
          (rec && toPairs(rec).some((p) =>
            (p.fridgeNo || '').toLowerCase().includes(q) ||
            (p.picoNo || '').toLowerCase().includes(q) ||
            (p.stockwellNo || '').toLowerCase().includes(q) ||
            (p.serialNo || '').toLowerCase().includes(q)
          ))
        );
      });
    }
    return [...names].sort((a, b) => {
      // Το «Inventory Units» (αδιάθετος εξοπλισμός) μένει πάντα στο τέλος της λίστας
      if (a === INV_UNITS) return 1;
      if (b === INV_UNITS) return -1;
      const av = a.toLowerCase();
      const bv = b.toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [allKnownStoreNames, records, search, sortDir]);

  async function handleFieldChange(id, field, value) {
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    const current = records.find((r) => r.id === id);
    if (!current) return;
    try {
      await StoreEquipment.update(id, { ...current, [field]: value });
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  async function handleDelete(id) {
    try {
      await StoreEquipment.remove(id);
      setRecords((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  // Πολλά ζευγάρια Ψυγείο+PICO(+Stockwell) ανά κατάστημα — κάθε ζευγάρι προστίθεται/
  // διαγράφεται/επεξεργάζεται μαζί (δεν είναι ανεξάρτητες λίστες).
  // "pairDrafts" κρατάει το κείμενο πριν προστεθεί ένα νέο ζευγάρι.
  // "editingPair"/"editDraft" κρατάνε ποιο ήδη-καταχωρημένο ζευγάρι επεξεργαζόμαστε.
  const emptyPair = { fridgeNo: '', picoNo: '', stockwellNo: '', serialNo: '', position: '', kind: '' };
  const [pairDrafts, setPairDrafts] = useState({});
  const [editingPair, setEditingPair] = useState(null); // { id, idx }
  const [editDraft, setEditDraft] = useState(emptyPair);
  // Ποιας γραμμής (store id) δείχνουμε αυτή τη στιγμή τα 3 πεδία προσθήκης νέου ζευγαριού —
  // κρυμμένα πίσω από ένα μικρό "+ Προσθήκη" ώστε ο πίνακας να μη γεμίζει άδεια πεδία εισαγωγής
  // σε κάθε γραμμή, ακόμα και όταν δεν προσθέτει κανείς τίποτα εκείνη τη στιγμή.
  const [addingPairFor, setAddingPairFor] = useState(null);

  function getPairDraft(id) {
    return pairDrafts[id] || emptyPair;
  }
  function setPairDraftField(id, field, value) {
    setPairDrafts((d) => ({ ...d, [id]: { ...getPairDraft(id), [field]: value } }));
  }

  async function addEquipmentPair(id) {
    const draft = getPairDraft(id);
    const fridgeNo = (draft.fridgeNo || '').trim();
    const picoNo = (draft.picoNo || '').trim();
    const stockwellNo = (draft.stockwellNo || '').trim();
    const serialNo = (draft.serialNo || '').trim();
    const position = draft.position || '';
    const kind = draft.kind || '';
    if (!fridgeNo && !picoNo && !stockwellNo && !serialNo) return;
    const current = records.find((r) => r.id === id);
    if (!current) return;
    const nextPairs = [...toPairs(current), { fridgeNo, picoNo, stockwellNo, serialNo, position, kind }];
    setPairDrafts((d) => ({ ...d, [id]: emptyPair }));
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, equipment: nextPairs } : r)));
    try {
      await StoreEquipment.update(id, { ...current, equipment: nextPairs });
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  async function removeEquipmentPair(id, idx) {
    const current = records.find((r) => r.id === id);
    if (!current) return;
    const nextPairs = toPairs(current).filter((_, i) => i !== idx);
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, equipment: nextPairs } : r)));
    try {
      await StoreEquipment.update(id, { ...current, equipment: nextPairs });
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  // Μεταφορά μηχανήματος (drag & drop) από ένα σημείο/Αποθήκη σε άλλο.
  const [dragOver, setDragOver] = useState('');
  // Απόκρυψη/εμφάνιση στηλών του πίνακα (για εξοικονόμηση χώρου) — θυμάται την επιλογή
  const [hid, setHid] = useState(() => { try { return JSON.parse(localStorage.getItem('qf_se_hidden_cols') || '{}') || {}; } catch (e) { return {}; } });
  const toggleCol = (k) => setHid((h) => { const n = { ...h, [k]: !h[k] }; try { localStorage.setItem('qf_se_hidden_cols', JSON.stringify(n)); } catch (e) { /* ignore */ } return n; });
  async function movePair(srcId, idx, dstKey) {
    const src = records.find((r) => r.id === srcId);
    let dst = records.find((r) => r.id === dstKey || (r.store || '').trim() === dstKey);
    if (!src) return;
    try {
      if (!dst) { dst = await StoreEquipment.create({ store: dstKey, equipment: [] }); setRecords((prev) => [...prev, dst]); }
      if (dst.id === src.id) return;
      const pair = toPairs(src)[idx];
      if (!pair) return;
      const srcPairs = toPairs(src).filter((_, i) => i !== idx);
      const dstPairs = [...toPairs(dst), pair];
      setRecords((prev) => prev.map((r) => (r.id === src.id ? { ...r, equipment: srcPairs } : r.id === dst.id ? { ...r, equipment: dstPairs } : r)));
      await Promise.all([StoreEquipment.update(src.id, { ...src, equipment: srcPairs }), StoreEquipment.update(dst.id, { ...dst, equipment: dstPairs })]);
    } catch (err) { setError(err.message || String(err)); }
  }
  const dropHandlers = (dstKey) => (readOnly ? {} : {
    onDragOver: (e) => { if (e.dataTransfer.types.includes('text/qf-pair')) { e.preventDefault(); if (dragOver !== dstKey) setDragOver(dstKey); } },
    onDragLeave: () => setDragOver((d) => (d === dstKey ? '' : d)),
    onDrop: (e) => {
      const raw = e.dataTransfer.getData('text/qf-pair'); setDragOver('');
      if (!raw) return; e.preventDefault();
      const [srcId, idx] = JSON.parse(raw); movePair(srcId, Number(idx), dstKey);
    }
  });

  function startEditPair(id, idx, pair) {
    setEditingPair({ id, idx });
    setEditDraft({ fridgeNo: pair.fridgeNo || '', picoNo: pair.picoNo || '', stockwellNo: pair.stockwellNo || '', serialNo: pair.serialNo || '', position: pair.position || '', kind: pair.kind || '' });
  }
  function cancelEditPair() {
    setEditingPair(null);
    setEditDraft(emptyPair);
  }
  async function saveEditPair() {
    if (!editingPair) return;
    const { id, idx } = editingPair;
    const current = records.find((r) => r.id === id);
    if (!current) { cancelEditPair(); return; }
    const nextPairs = toPairs(current).map((p, i) => (i === idx ? { ...editDraft } : p));
    setEditingPair(null);
    setEditDraft(emptyPair);
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, equipment: nextPairs } : r)));
    try {
      await StoreEquipment.update(id, { ...current, equipment: nextPairs });
    } catch (err) {
      setError(err.message || String(err));
    }
  }

  function positionLabel(v) {
    if (v === 'left') return t('se_position_left');
    if (v === 'center') return t('se_position_center');
    if (v === 'right') return t('se_position_right');
    return '—';
  }

  // Τύπος συσκευής: Ψυγείο ή Καφές. Αν δεν έχει επιλεγεί, το μαντεύουμε (π.χ. "Coffee" στο
  // πεδίο Ψυγείο No. = καφές), αλλιώς θεωρείται Ψυγείο.
  function kindOf(p) {
    if (['coffee', 'fridge', 'cabinet4', 'freezer', 'freezer4', 'stockwell2'].includes(p.kind)) return p.kind;
    return /coffee|καφ/i.test(p.fridgeNo || '') ? 'coffee' : 'fridge';
  }
  const KIND_COLORS = { fridge: '#2f80ed', cabinet4: '#16a3a3', freezer: '#8e5cd9', freezer4: '#d6336c', stockwell2: '#e0a500', coffee: '#8a5a3d' };
  function kindLabel(p) { const k = kindOf(p); return k === 'coffee' ? t('se_kind_coffee') : k === 'cabinet4' ? t('se_kind_cabinet4') : k === 'freezer4' ? t('se_kind_freezer4') : k === 'freezer' ? t('se_kind_freezer') : k === 'stockwell2' ? t('se_kind_stockwell2') : t('se_kind_fridge'); }

  function renderEquipmentPairs(r, inputWidth) {
    const pairs = toPairs(r);
    if (readOnly) {
      return pairs.length ? pairs.map((p) => `${p.fridgeNo || '—'} / ${p.picoNo || '—'} / ${p.stockwellNo || '—'} / ${p.serialNo || '—'} / ${kindLabel(p)} / ${positionLabel(p.position)}`).join(', ') : '—';
    }
    const draft = getPairDraft(r.id);
    // Πραγματικός πίνακας (thead/tbody) αντί για "pills" σε σειρά — πιο καθαρή, ευθυγραμμισμένη
    // εμφάνιση όταν ένα κατάστημα έχει πολλά ψυγεία. Κλικ σε μία γραμμή ανοίγει επεξεργασία και
    // των 4 πεδίων της.
    const thStyle = { padding: '4px 10px', fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.3, color: '#97a2b0', textAlign: 'left', borderBottom: '1px solid #e4e8ec', whiteSpace: 'nowrap', fontWeight: 700 };
    const tdStyle = { padding: '5px 10px', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', borderBottom: '1px solid #f1f3f5', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', color: '#2b3444' };
    const cellInputStyle = { border: '1px solid #d7dce2', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: '100%', boxSizing: 'border-box' };
    return (
      <div>
        {pairs.length > 0 && (
          <table style={{ borderCollapse: 'collapse', background: '#fff', border: '1px solid #e4e8ec', borderRadius: 8, overflow: 'hidden', marginBottom: 6, tableLayout: 'fixed', width: 720 }}>
            <colgroup>
              <col style={{ width: 70 }} /><col style={{ width: 100 }} /><col style={{ width: 95 }} /><col style={{ width: 150 }} /><col style={{ width: 190 }} /><col style={{ width: 80 }} /><col style={{ width: 35 }} />
            </colgroup>
            <thead>
              <tr style={{ background: '#f7f9fa' }}>
                <th style={thStyle}>{t('se_col_fridgeNo')}</th>
                <th style={thStyle}>{t('se_col_picoNo')}</th>
                <th style={thStyle}>{t('se_col_stockwellNo')}</th>
                <th style={thStyle}>{t('se_col_serialNo')}</th>
                <th style={thStyle}>{t('se_col_kind')}</th>
                <th style={thStyle}>{t('se_col_position')}</th>
                <th style={thStyle}></th>
              </tr>
            </thead>
            <tbody>
              {pairs.map((p, i) => {
                const isEditing = editingPair && editingPair.id === r.id && editingPair.idx === i;
                if (isEditing) {
                  return (
                    <tr key={i} style={{ background: '#eef7f6' }}>
                      <td style={tdStyle}>
                        <input
                          autoFocus
                          value={editDraft.fridgeNo}
                          onChange={(e) => setEditDraft((d) => ({ ...d, fridgeNo: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveEditPair(); if (e.key === 'Escape') cancelEditPair(); }}
                          placeholder={t('se_add_fridge_placeholder')}
                          style={cellInputStyle}
                        />
                      </td>
                      <td style={tdStyle}>
                        <input
                          value={editDraft.picoNo}
                          onChange={(e) => setEditDraft((d) => ({ ...d, picoNo: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveEditPair(); if (e.key === 'Escape') cancelEditPair(); }}
                          placeholder={t('se_add_pico_placeholder')}
                          style={cellInputStyle}
                        />
                      </td>
                      <td style={tdStyle}>
                        <input
                          value={editDraft.stockwellNo}
                          onChange={(e) => setEditDraft((d) => ({ ...d, stockwellNo: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveEditPair(); if (e.key === 'Escape') cancelEditPair(); }}
                          placeholder={t('se_add_stockwell_placeholder')}
                          style={cellInputStyle}
                        />
                      </td>
                      <td style={tdStyle}>
                        <input
                          value={editDraft.serialNo}
                          onChange={(e) => setEditDraft((d) => ({ ...d, serialNo: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveEditPair(); if (e.key === 'Escape') cancelEditPair(); }}
                          placeholder={t('se_add_serial_placeholder')}
                          style={cellInputStyle}
                        />
                      </td>
                      <td style={tdStyle}>
                        <select
                          value={editDraft.kind || kindOf(editDraft)}
                          onChange={(e) => setEditDraft((d) => ({ ...d, kind: e.target.value }))}
                          style={cellInputStyle}
                        >
                          <option value="fridge">{t('se_kind_fridge')}</option>
                          <option value="coffee">{t('se_kind_coffee')}</option>
<option value="cabinet4">{t('se_kind_cabinet4')}</option>
<option value="freezer">{t('se_kind_freezer')}</option>
<option value="freezer4">{t('se_kind_freezer4')}</option>
<option value="stockwell2">{t('se_kind_stockwell2')}</option>
                        </select>
                      </td>
                      <td style={tdStyle}>
                        <select
                          value={editDraft.position}
                          onChange={(e) => setEditDraft((d) => ({ ...d, position: e.target.value }))}
                          style={cellInputStyle}
                        >
                          <option value="">—</option>
                          <option value="left">{t('se_position_left')}</option>
                          <option value="center">{t('se_position_center')}</option>
                          <option value="right">{t('se_position_right')}</option>
                        </select>
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                        <button type="button" onClick={saveEditPair} title={t('se_rename_button')} style={{ border: 'none', background: '#2f8f8a', color: '#fff', borderRadius: 5, cursor: 'pointer', fontSize: 12, padding: '3px 7px', lineHeight: 1, marginRight: 3 }}>✓</button>
                        <button type="button" onClick={cancelEditPair} title={t('common_cancel')} style={{ border: 'none', background: 'transparent', color: '#6b7684', cursor: 'pointer', fontSize: 12, padding: '3px 5px' }}>✕</button>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={i} draggable={!readOnly} onDragStart={(e) => { e.dataTransfer.setData('text/qf-pair', JSON.stringify([r.id, i])); e.dataTransfer.effectAllowed = 'move'; }} onClick={() => startEditPair(r.id, i, p)} style={{ cursor: readOnly ? 'pointer' : 'grab' }} title={readOnly ? undefined : tr('Σύρε το μηχάνημα σε άλλο κατάστημα ή στην Αποθήκη')}>
                    <td style={tdStyle}>{p.fridgeNo || '—'}</td>
                    <td style={tdStyle}>{p.picoNo || '—'}</td>
                    <td style={tdStyle}>{p.stockwellNo || '—'}</td>
                    <td style={tdStyle}>{p.serialNo || '—'}</td>
                    <td style={{ ...tdStyle, fontFamily: 'inherit' }}><span style={{ background: KIND_COLORS[kindOf(p)] || '#6b7684', color: '#fff', borderRadius: 10, padding: '2px 9px', fontSize: 11.5, fontWeight: 600 }}>{kindLabel(p)}</span></td>
                    <td style={tdStyle}>{positionLabel(p.position)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); removeEquipmentPair(r.id, i); }}
                        title={t('common_delete')}
                        style={{ border: 'none', background: 'transparent', color: '#c4cbd3', cursor: 'pointer', fontSize: 12, padding: '2px 5px', lineHeight: 1, borderRadius: 4 }}
                      >✕</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {addingPairFor === r.id ? (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input
              autoFocus
              value={draft.fridgeNo}
              onChange={(e) => setPairDraftField(r.id, 'fridgeNo', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEquipmentPair(r.id); } if (e.key === 'Escape') setAddingPairFor(null); }}
              placeholder={t('se_add_fridge_placeholder')}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: inputWidth || 60 }}
            />
            <input
              value={draft.picoNo}
              onChange={(e) => setPairDraftField(r.id, 'picoNo', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEquipmentPair(r.id); } if (e.key === 'Escape') setAddingPairFor(null); }}
              placeholder={t('se_add_pico_placeholder')}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: inputWidth || 60 }}
            />
            <input
              value={draft.stockwellNo}
              onChange={(e) => setPairDraftField(r.id, 'stockwellNo', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEquipmentPair(r.id); } if (e.key === 'Escape') setAddingPairFor(null); }}
              placeholder={t('se_add_stockwell_placeholder')}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: inputWidth || 60 }}
            />
            <input
              value={draft.serialNo}
              onChange={(e) => setPairDraftField(r.id, 'serialNo', e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEquipmentPair(r.id); } if (e.key === 'Escape') setAddingPairFor(null); }}
              placeholder={t('se_add_serial_placeholder')}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: inputWidth || 60 }}
            />
            <select
              value={draft.kind || kindOf(draft)}
              onChange={(e) => setPairDraftField(r.id, 'kind', e.target.value)}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: 160 }}
            >
              <option value="fridge">{t('se_kind_fridge')}</option>
              <option value="coffee">{t('se_kind_coffee')}</option>
<option value="cabinet4">{t('se_kind_cabinet4')}</option>
<option value="freezer">{t('se_kind_freezer')}</option>
<option value="freezer4">{t('se_kind_freezer4')}</option>
<option value="stockwell2">{t('se_kind_stockwell2')}</option>
            </select>
            <select
              value={draft.position}
              onChange={(e) => setPairDraftField(r.id, 'position', e.target.value)}
              style={{ border: '1px solid #e1e5ea', borderRadius: 5, padding: '3px 6px', fontSize: 12.5, width: inputWidth || 80 }}
            >
              <option value="">—</option>
              <option value="left">{t('se_position_left')}</option>
              <option value="center">{t('se_position_center')}</option>
              <option value="right">{t('se_position_right')}</option>
            </select>
            <button
              type="button"
              onClick={() => addEquipmentPair(r.id)}
              title={t('se_add_pair_button')}
              style={{ border: 'none', background: '#2f8f8a', color: '#fff', borderRadius: 5, cursor: 'pointer', fontSize: 13, padding: '4px 8px', lineHeight: 1 }}
            >+</button>
            <button
              type="button"
              onClick={() => setAddingPairFor(null)}
              title={t('common_cancel')}
              style={{ border: 'none', background: 'transparent', color: '#97a2b0', cursor: 'pointer', fontSize: 12, padding: '4px 3px', lineHeight: 1 }}
            >✕</button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAddingPairFor(r.id)}
            style={{ border: '1px dashed #cfe3e1', background: 'transparent', color: '#2f8f8a', cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '4px 10px', borderRadius: 8 }}
          >
            + {t('se_add_pair_button')}
          </button>
        )}
      </div>
    );
  }

  // Κοινή φόρμα "στοιχείων" καταστήματος (μετρητές/διεύθυνση/αρχεία) — επαναχρησιμοποιείται
  // και στην αναδιπλούμενη γραμμή του πίνακα ΚΑΙ στην Κάρτα, ώστε να μην υπάρχει διπλός κώδικας.
  function renderDetailsForm(rec) {
    const draft = getDetailsDraft(rec.id);
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div>
          <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 3 }}>{t('se_field_electricity_meter')}</label>
          <input
            disabled={readOnly}
            value={draft.electricityMeterNo}
            onChange={(e) => setDetailsField(rec.id, 'electricityMeterNo', e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #d7dce2', borderRadius: 6, padding: '6px 8px', fontSize: 13 }}
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 3 }}>{t('se_field_address')}</label>
          <input
            disabled={readOnly}
            value={draft.address}
            onChange={(e) => setDetailsField(rec.id, 'address', e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #d7dce2', borderRadius: 6, padding: '6px 8px', fontSize: 13 }}
          />
        </div>

        {DOC_CATEGORIES.map((cat) => {
          const field = `${cat.key}Files`;
          const files = draft[field] || [];
          return (
            <div key={cat.key} style={cat.hasDates ? { gridColumn: '1 / -1', borderTop: '1px solid #eef1f4', paddingTop: 10 } : undefined}>
              <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 5 }}>{t(cat.labelKey)}</label>
              {files.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 6 }}>
                  {files.map((f, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <a href={f.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                        {t('se_file_view')}{f.name ? ` — ${f.name}` : ''}
                      </a>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleDocRemove(rec, field, i)}
                          title={t('common_delete')}
                          style={{ border: 'none', background: 'transparent', color: '#c0392b', cursor: 'pointer', fontSize: 12, padding: 0, lineHeight: 1 }}
                        >✕</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                {!readOnly && (
                  <label className="btn-secondary" style={{ padding: '5px 10px', fontSize: 12, cursor: 'pointer' }}>
                    {t('se_file_add')}
                    <input type="file" style={{ display: 'none' }} onChange={(e) => handleDocUpload(rec, field, e.target.files[0])} />
                  </label>
                )}
                {uploadingField === `${rec.id}:${field}` && <span style={{ fontSize: 12, color: '#97a2b0' }}>{t('se_file_uploading')}</span>}
                {files.length === 0 && readOnly && <span style={{ fontSize: 12, color: '#97a2b0' }}>{t('se_file_none')}</span>}
                {cat.hasDates && (
                  <>
                    <span style={{ fontSize: 11, color: '#97a2b0' }}>{t('se_field_contract_from')}</span>
                    <DateInput disabled={readOnly}  value={draft.contractFrom} onChange={(e) => setDetailsField(rec.id, 'contractFrom', e.target.value)} style={{ border: '1px solid #d7dce2', borderRadius: 6, padding: '5px 7px', fontSize: 12.5 }} />
                    <span style={{ fontSize: 11, color: '#97a2b0' }}>{t('se_field_contract_to')}</span>
                    <DateInput disabled={readOnly}  value={draft.contractTo} onChange={(e) => setDetailsField(rec.id, 'contractTo', e.target.value)} style={{ border: '1px solid #d7dce2', borderRadius: 6, padding: '5px 7px', fontSize: 12.5 }} />
                    <span style={{ fontSize: 11, color: '#97a2b0' }}>{t('se_notify_before')}</span>
                    <select disabled={readOnly} value={draft.contractNotifyMonths} onChange={(e) => setDetailsField(rec.id, 'contractNotifyMonths', e.target.value ? Number(e.target.value) : '')} style={{ border: '1px solid #d7dce2', borderRadius: 6, padding: '5px 7px', fontSize: 12.5 }}>
                      <option value="">{`${DEFAULT_NOTIFY_MONTHS} ${t('se_notify_months_unit')} (${t('se_default_suffix')})`}</option>
                      {NOTIFY_OPTIONS.map((n) => <option key={n} value={n}>{`${n} ${n === 1 ? t('se_notify_months_one') : t('se_notify_months_unit')}`}</option>)}
                    </select>
                  </>
                )}
              </div>
            </div>
          );
        })}

        <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #eef1f4', paddingTop: 10 }}>
          <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 5, fontWeight: 600 }}>{t('se_field_ecommerce_section')}</label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 3 }}>{t('se_field_ecommerce_username')}</label>
              <input
                disabled={readOnly}
                value={draft.ecommerceUsername}
                onChange={(e) => setDetailsField(rec.id, 'ecommerceUsername', e.target.value)}
                autoComplete="off"
                style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #d7dce2', borderRadius: 6, padding: '6px 8px', fontSize: 13 }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, color: '#97a2b0', display: 'block', marginBottom: 3 }}>{t('se_field_ecommerce_password')}</label>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  disabled={readOnly}
                  type={revealedPassword === rec.id ? 'text' : 'password'}
                  value={draft.ecommercePassword}
                  onChange={(e) => setDetailsField(rec.id, 'ecommercePassword', e.target.value)}
                  autoComplete="new-password"
                  style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', border: '1px solid #d7dce2', borderRadius: 6, padding: '6px 8px', fontSize: 13 }}
                />
                <button
                  type="button"
                  onClick={() => setRevealedPassword((cur) => (cur === rec.id ? null : rec.id))}
                  title={revealedPassword === rec.id ? t('se_password_hide') : t('se_password_show')}
                  style={{ border: '1px solid #d7dce2', background: '#fff', borderRadius: 6, padding: '5px 8px', fontSize: 12, cursor: 'pointer', color: '#6b7684' }}
                >
                  {revealedPassword === rec.id ? <Icon name="eyeOff" /> : <Icon name="eye" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {!readOnly && (
          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 10, borderTop: '1px solid #eef1f4', paddingTop: 10 }}>
            <button type="button" className="btn-primary" onClick={() => saveDetails(rec)} style={{ padding: '6px 14px', fontSize: 12.5 }}>
              {t('se_details_save_button')}
            </button>
            {detailsSavedFlash === rec.id && <span style={{ fontSize: 12, color: '#1f8f5f' }}>{t('se_details_saved_flash')}</span>}
          </div>
        )}
      </div>
    );
  }

  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  // Στοιχεία σύνοψης εξοπλισμού (ίδια με τον πίνακα της οθόνης)
  function equipmentSummary() {
    const kinds = ['fridge', 'cabinet4', 'freezer', 'freezer4', 'stockwell2', 'coffee'];
    const rows = kinds.map((k) => ({ key: k, label: kindLabel({ kind: k }), placed: 0, inv: 0 }));
    records.forEach((r) => {
      const inv = (r.store || '').trim() === INV_UNITS;
      toPairs(r).forEach((p) => {
        const k = kindOf(p); const row = rows.find((x) => x.key === k);
        if (row) { if (inv) row.inv += 1; else row.placed += 1; }
      });
    });
    const tot = rows.reduce((a2, x) => ({ placed: a2.placed + x.placed, inv: a2.inv + x.inv }), { placed: 0, inv: 0 });
    return { all: rows.filter((x) => x.placed + x.inv > 0), tot };
  }
  // Χρωματισμός στήλης «Τύπος» στα PDF (ίδια χρώματα με την οθόνη)
  const kindCellHook = (colIdx, kindsArr) => (data) => {
    if (data.section === 'body' && data.column.index === colIdx && kindsArr[data.row.index]) {
      data.cell.styles.fillColor = hexRgb(KIND_COLORS[kindsArr[data.row.index]] || '#6b7684');
      data.cell.styles.textColor = [255, 255, 255];
    }
  };

  // Εξαγωγή PDF με όλα τα γνωστά καταστήματα + τον εξοπλισμό τους (Ψυγείο/Pico/Stockwell/
  // Serial) — μία γραμμή ανά ψυγείο (αν ένα κατάστημα έχει πολλά, επαναλαμβάνεται το όνομά
  // του), ώστε να είναι έτοιμο για εκτύπωση/αποστολή. Χρησιμοποιεί ΟΛΗ τη γνωστή λίστα
  // καταστημάτων (όχι μόνο το τρέχον φιλτραρισμένο υποσύνολο), landscape για άνεση χώρου.
  function exportPDF() {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_BASE64);
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.setFont('DejaVuSans', 'normal');

    const logoSize = 22;
    doc.addImage(QUICKFRESH_LOGO_BASE64, 'PNG', 14, 10, logoSize, logoSize);
    doc.setFontSize(14);
    doc.setTextColor(22, 35, 63);
    doc.text(t('title_store_equipment'), 14 + logoSize + 8, 22);
    doc.setFontSize(9);
    doc.setTextColor(107, 118, 132);
    doc.text(new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' }), 14 + logoSize + 8, 29);

    const rows = [];
    const rowKinds = [];
    allKnownStoreNames.filter((n) => n !== INV_UNITS).forEach((name) => {
      const rec = records.find((r) => (r.store || '').trim() === name);
      const address = (rec && rec.address) || '—';
      const pairs = rec ? toPairs(rec) : [];
      if (!pairs.length) {
        rows.push([name, address, '—', '—', '—', '—', '—', '—']); rowKinds.push('');
      } else {
        pairs.forEach((p, i) => {
          rowKinds.push(kindOf(p));
          rows.push([i === 0 ? name : '', i === 0 ? address : '', p.fridgeNo || '—', p.picoNo || '—', p.stockwellNo || '—', p.serialNo || '—', kindLabel(p), positionLabel(p.position)]);
        });
      }
    });

    autoTable(doc, {
      startY: logoSize + 20,
      head: [[t('se_col_store_name'), t('se_col_address_preview'), t('se_col_fridgeNo'), t('se_col_picoNo'), t('se_col_stockwellNo'), t('se_col_serialNo'), t('se_col_kind'), t('se_col_position')]],
      body: rows,
      styles: { fontSize: 9, cellPadding: 3, font: 'DejaVuSans' },
      headStyles: { fillColor: [47, 143, 138], font: 'DejaVuSans' },
      didParseCell: kindCellHook(6, rowKinds),
      didDrawPage: () => {
        doc.setFont('DejaVuSans', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(151, 162, 176);
        doc.text('Quick & Fresh smart store by gefsinus', 14, doc.internal.pageSize.getHeight() - 8);
      }
    });

    // Αποθήκη (Inventory Units)
    const invRec = records.find((r) => (r.store || '').trim() === INV_UNITS);
    const invPairs = invRec ? toPairs(invRec) : [];
    const pageH = doc.internal.pageSize.getHeight();
    let y = doc.lastAutoTable.finalY + 12;
    if (invPairs.length) {
      if (y > pageH - 50) { doc.addPage(); y = 20; }
      doc.setFontSize(11); doc.setTextColor(22, 35, 63);
      doc.text(tr('Αποθήκη — Inventory Units'), 14, y);
      const invKinds = invPairs.map((p) => kindOf(p));
      autoTable(doc, {
        startY: y + 3,
        head: [[t('se_col_fridgeNo'), t('se_col_picoNo'), t('se_col_stockwellNo'), t('se_col_serialNo'), t('se_col_kind'), t('se_col_position')]],
        body: invPairs.map((p) => [p.fridgeNo || '—', p.picoNo || '—', p.stockwellNo || '—', p.serialNo || '—', kindLabel(p), positionLabel(p.position)]),
        styles: { fontSize: 9, cellPadding: 3, font: 'DejaVuSans', fillColor: [234, 241, 251] },
        headStyles: { fillColor: [74, 111, 165], font: 'DejaVuSans' },
        didParseCell: kindCellHook(4, invKinds),
      });
      y = doc.lastAutoTable.finalY + 12;
    }
    // Σύνοψη εξοπλισμού
    const sm = equipmentSummary();
    if (sm.all.length) {
      if (y > pageH - 60) { doc.addPage(); y = 20; }
      doc.setFontSize(11); doc.setTextColor(22, 35, 63);
      doc.text(tr('Σύνοψη εξοπλισμού'), 14, y);
      autoTable(doc, {
        startY: y + 3,
        tableWidth: 170,
        head: [[tr('Τύπος'), tr('Σε καταστήματα'), 'Inventory Units', tr('Σύνολο')]],
        body: [...sm.all.map((x) => [x.label, x.placed, x.inv, x.placed + x.inv]), [tr('Σύνολο συσκευών'), sm.tot.placed, sm.tot.inv, sm.tot.placed + sm.tot.inv]],
        styles: { fontSize: 9, cellPadding: 3, font: 'DejaVuSans', halign: 'right' },
        headStyles: { fillColor: [47, 143, 138], font: 'DejaVuSans', halign: 'right' },
        columnStyles: { 0: { halign: 'left' }, 3: { fillColor: [230, 244, 236], textColor: [29, 122, 76], fontStyle: 'bold' } },
        didParseCell: (d) => {
          if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'left';
          if (d.section === 'head' && d.column.index === 3) d.cell.styles.fillColor = [29, 122, 76];
          if (d.section === 'body' && d.row.index === sm.all.length) { d.cell.styles.fontStyle = 'bold'; if (d.column.index === 3) d.cell.styles.fillColor = [207, 233, 218]; }
          if (d.section === 'body' && d.column.index === 0 && d.row.index < sm.all.length) {
            const hx = (KIND_COLORS[sm.all[d.row.index].key] || '#6b7684');
            d.cell.styles.fillColor = hexRgb(hx); d.cell.styles.textColor = [255, 255, 255];
          }
        },
      });
    }

    doc.save(`quick-fresh-katastimata-eksoplismos-${new Date().toISOString().slice(0, 10)}.pdf`);
  }


  // Όμορφο PDF εξοπλισμού (χωρίς Διεύθυνση / Λήξη σύμβασης / Αρ. μετρητή): σελίδα(ες) καταστημάτων, ξεχωριστό φύλλο Αποθήκης και ξεχωριστό φύλλο Σύνοψης.
  function exportNicePDF() {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_BASE64);
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.setFont('DejaVuSans', 'normal');
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const dateStr = new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const sm = equipmentSummary();
    const storeNames = allKnownStoreNames.filter((n) => n !== INV_UNITS);
    const NAVY = [22, 35, 63]; const TEAL = [47, 143, 138]; const INK = [40, 50, 65];
    const baseStyles = { fontSize: 9.5, cellPadding: { top: 3.4, bottom: 3.4, left: 3.6, right: 3.6 }, font: 'DejaVuSans', textColor: INK, lineColor: [228, 233, 239], lineWidth: 0.2 };

    // Banner πρώτης σελίδας
    const bigBanner = () => {
      doc.setFillColor(...NAVY); doc.rect(0, 0, W, 34, 'F');
      doc.setFillColor(...TEAL); doc.rect(0, 34, W, 1.8, 'F');
      doc.setFillColor(255, 255, 255); doc.roundedRect(12, 6, 22, 22, 3, 3, 'F');
      doc.addImage(QUICKFRESH_LOGO_BASE64, 'PNG', 13, 7, 20, 20);
      doc.setTextColor(255, 255, 255); doc.setFontSize(18); doc.text(t('title_store_equipment'), 42, 17);
      doc.setFontSize(9.5); doc.setTextColor(190, 205, 225);
      doc.text(`${storeNames.length} ${tr('καταστήματα')}  ·  ${sm.tot.placed + sm.tot.inv} ${tr('συσκευές')}`, 42, 25);
      doc.setFontSize(10); doc.setTextColor(255, 255, 255); doc.text(dateStr, W - 14, 17, { align: 'right' });
    };
    // Μικρό banner των υπόλοιπων σελίδων + υποσέλιδο (σχεδιάζονται στο τέλος, με αρίθμηση σελίδων)
    const smallBanner = () => {
      doc.setFillColor(...NAVY); doc.rect(0, 0, W, 16, 'F');
      doc.setFillColor(...TEAL); doc.rect(0, 16, W, 1.2, 'F');
      doc.setFillColor(255, 255, 255); doc.roundedRect(12, 3, 10, 10, 1.5, 1.5, 'F');
      doc.addImage(QUICKFRESH_LOGO_BASE64, 'PNG', 12.6, 3.6, 8.8, 8.8);
      doc.setTextColor(255, 255, 255); doc.setFontSize(11); doc.text(t('title_store_equipment'), 27, 10);
      doc.setFontSize(9); doc.setTextColor(190, 205, 225); doc.text(dateStr, W - 14, 10, { align: 'right' });
    };
    const heading = (title, sub, color, y) => {
      doc.setFillColor(...color); doc.roundedRect(14, y - 6, 3.2, 9, 1, 1, 'F');
      doc.setFontSize(15); doc.setTextColor(...NAVY); doc.text(title, 21, y + 1);
      if (sub) { doc.setFontSize(9.5); doc.setTextColor(107, 118, 132); doc.text(sub, 21, y + 8); }
    };
    const kindFill = (d, kind) => { d.cell.styles.fillColor = hexRgb(KIND_COLORS[kind] || '#6b7684'); d.cell.styles.textColor = [255, 255, 255]; };

    // ── Φύλλο 1+: Καταστήματα ──
    bigBanner();
    const body = []; const rowKinds = []; const rowGroup = [];
    storeNames.forEach((name, si) => {
      const rec = records.find((r) => (r.store || '').trim() === name);
      const pairs = rec ? toPairs(rec) : [];
      if (!pairs.length) { body.push([{ content: name, styles: { valign: 'middle' } }, '—', '—', '—', '—', '—', '—']); rowKinds.push(''); rowGroup.push(si); return; }
      pairs.forEach((p, i) => {
        const row = [];
        if (i === 0) row.push({ content: name, rowSpan: pairs.length, styles: { valign: 'middle', fontSize: 10.5 } });
        row.push(p.fridgeNo || '—', p.picoNo || '—', p.stockwellNo || '—', p.serialNo || '—', kindLabel(p), positionLabel(p.position));
        body.push(row); rowKinds.push(kindOf(p)); rowGroup.push(si);
      });
    });
    autoTable(doc, {
      startY: 44,
      theme: 'plain',
      margin: { top: 24, left: 14, right: 14, bottom: 16 },
      head: [[t('se_col_store_name'), t('se_col_fridgeNo'), t('se_col_picoNo'), t('se_col_stockwellNo'), t('se_col_serialNo'), t('se_col_kind'), t('se_col_position')]],
      body,
      styles: baseStyles,
      headStyles: { fillColor: TEAL, textColor: [255, 255, 255], font: 'DejaVuSans', fontSize: 9, lineWidth: 0, cellPadding: { top: 4, bottom: 4, left: 3.6, right: 3.6 } },
      columnStyles: { 0: { cellWidth: 50 }, 1: { cellWidth: 22 }, 2: { cellWidth: 30 }, 3: { cellWidth: 30 }, 4: { cellWidth: 44 }, 5: { cellWidth: 60 }, 6: { cellWidth: 30 } },
      rowPageBreak: 'avoid',
      didParseCell: (d) => {
        if (d.section !== 'body') return;
        const g = rowGroup[d.row.index];
        d.cell.styles.fillColor = g % 2 === 0 ? [255, 255, 255] : [243, 247, 250];
        if (d.column.index === 0) d.cell.styles.fillColor = g % 2 === 0 ? [238, 244, 248] : [229, 237, 244];
        if (d.column.index === 5 && rowKinds[d.row.index]) kindFill(d, rowKinds[d.row.index]);
      },
      didDrawCell: (d) => {
        // λεπτή πράσινη γραμμή στην αρχή κάθε καταστήματος
        if (d.section === 'body' && d.column.index === 0) { doc.setFillColor(...TEAL); doc.rect(d.cell.x, d.cell.y, 1.2, d.cell.height, 'F'); }
      },
    });

    // ── Φύλλο: Αποθήκη (ξεχωριστή σελίδα) ──
    const invRec = records.find((r) => (r.store || '').trim() === INV_UNITS);
    const invPairs = invRec ? toPairs(invRec) : [];
    if (invPairs.length) {
      doc.addPage();
      heading(tr('Αποθήκη — Inventory Units'), `${invPairs.length} ${tr('συσκευές')} ${tr('σε αναμονή τοποθέτησης')}`, [74, 111, 165], 34);
      const invKinds = invPairs.map((p) => kindOf(p));
      autoTable(doc, {
        startY: 50, theme: 'plain', margin: { top: 24, left: 14, right: 14, bottom: 16 },
        head: [[t('se_col_fridgeNo'), t('se_col_picoNo'), t('se_col_stockwellNo'), t('se_col_serialNo'), t('se_col_kind'), t('se_col_position')]],
        body: invPairs.map((p) => [p.fridgeNo || '—', p.picoNo || '—', p.stockwellNo || '—', p.serialNo || '—', kindLabel(p), positionLabel(p.position)]),
        styles: { ...baseStyles, lineColor: [210, 222, 240] },
        headStyles: { fillColor: [74, 111, 165], textColor: [255, 255, 255], font: 'DejaVuSans', fontSize: 9, lineWidth: 0, cellPadding: { top: 4, bottom: 4, left: 4.5, right: 4.5 } },
        columnStyles: { 4: { cellWidth: 56 } },
        didParseCell: (d) => {
          if (d.section !== 'body') return;
          d.cell.styles.fillColor = d.row.index % 2 === 0 ? [234, 241, 251] : [244, 248, 253];
          if (d.column.index === 4) kindFill(d, invKinds[d.row.index]);
        },
      });
    }

    // ── Φύλλο: Σύνοψη εξοπλισμού (ξεχωριστή σελίδα) ──
    if (sm.all.length) {
      doc.addPage();
      heading(tr('Σύνοψη εξοπλισμού'), `${tr('Σύνολο συσκευών')}: ${sm.tot.placed + sm.tot.inv}`, [29, 122, 76], 34);
      const cards = [[tr('Σε καταστήματα'), sm.tot.placed, [47, 128, 237]], ['Inventory Units', sm.tot.inv, [74, 111, 165]], [tr('Σύνολο συσκευών'), sm.tot.placed + sm.tot.inv, [29, 122, 76]]];
      cards.forEach((c, i) => {
        const x = 14 + i * 62;
        doc.setFillColor(...c[2]); doc.roundedRect(x, 50, 56, 24, 3, 3, 'F');
        doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.text(String(c[1]), x + 6, 64);
        doc.setFontSize(9); doc.text(String(c[0]), x + 6, 70.5);
      });
      autoTable(doc, {
        startY: 84, theme: 'plain', tableWidth: 200, margin: { top: 24, left: 14, right: 14, bottom: 16 },
        head: [[tr('Τύπος'), tr('Σε καταστήματα'), 'Inventory Units', tr('Σύνολο')]],
        body: [...sm.all.map((x) => [x.label, x.placed, x.inv, x.placed + x.inv]), [tr('Σύνολο συσκευών'), sm.tot.placed, sm.tot.inv, sm.tot.placed + sm.tot.inv]],
        styles: { ...baseStyles, fontSize: 10.5, cellPadding: 4, halign: 'right' },
        headStyles: { fillColor: TEAL, textColor: [255, 255, 255], font: 'DejaVuSans', halign: 'right', lineWidth: 0 },
        columnStyles: { 0: { halign: 'left', cellWidth: 80 } },
        didParseCell: (d) => {
          const last = d.section === 'body' && d.row.index === sm.all.length;
          if (d.section === 'head') { if (d.column.index === 0) d.cell.styles.halign = 'left'; if (d.column.index === 3) d.cell.styles.fillColor = [29, 122, 76]; return; }
          d.cell.styles.fillColor = d.row.index % 2 === 0 ? [255, 255, 255] : [246, 248, 250];
          if (d.column.index === 3) { d.cell.styles.fillColor = last ? [207, 233, 218] : [230, 244, 236]; d.cell.styles.textColor = last ? [20, 90, 54] : [29, 122, 76]; }
          if (last && d.column.index !== 3) d.cell.styles.fillColor = [236, 240, 244];
          if (d.column.index === 0 && !last) kindFill(d, sm.all[d.row.index].key);
        },
      });
    }

    // Banner υπόλοιπων σελίδων + υποσέλιδο με αρίθμηση
    const N = doc.internal.getNumberOfPages();
    for (let i = 1; i <= N; i++) {
      doc.setPage(i);
      if (i > 1) smallBanner();
      doc.setFont('DejaVuSans', 'normal'); doc.setFontSize(8); doc.setTextColor(151, 162, 176);
      doc.text('Quick & Fresh smart store by gefsinus', 14, H - 8);
      doc.text(`${i} / ${N}`, W - 14, H - 8, { align: 'right' });
    }
    doc.save(`quick-fresh-eksoplismos-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  // PDF για τον υπεύθυνο των αδειών: ανά κατάστημα Status, Διεύθυνση, Αρ. μετρητή ρεύματος
  // και μία γραμμή ανά συσκευή (Serial No + Τύπος: Ψυγείο ή Καφές). Όλα τα καταστήματα (όσα δεν έχουν συσκευή, με παύλες).
  function exportLicensePDF() {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_BASE64);
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.setFont('DejaVuSans', 'normal');
    const logoSize = 22;
    doc.addImage(QUICKFRESH_LOGO_BASE64, 'PNG', 14, 10, logoSize, logoSize);
    doc.setFontSize(14);
    doc.setTextColor(22, 35, 63);
    doc.text(t('se_license_pdf_title'), 14 + logoSize + 8, 22);
    doc.setFontSize(9);
    doc.setTextColor(107, 118, 132);
    doc.text(new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' }), 14 + logoSize + 8, 29);

    const rows = [];
    const rowKinds = [];
    allKnownStoreNames.filter((n) => n !== INV_UNITS).forEach((name) => {
      const rec = records.find((r) => (r.store || '').trim() === name);
      const pairs = rec ? toPairs(rec) : [];
      if (!pairs.length) {
        rows.push([name, (rec && rec.status ? tr(rec.status) : '—'), (rec && rec.address) || '—', (rec && rec.electricityMeterNo) || '—', '—', '—']); rowKinds.push('');
        return;
      }
      const span = pairs.length;
      pairs.forEach((p, i) => {
        const row = [];
        if (i === 0) {
          row.push({ content: name, rowSpan: span, styles: { valign: 'middle', fontStyle: 'normal' } });
          row.push({ content: (rec && rec.status ? tr(rec.status) : '—'), rowSpan: span, styles: { valign: 'middle' } });
          row.push({ content: (rec && rec.address) || '—', rowSpan: span, styles: { valign: 'middle' } });
          row.push({ content: (rec && rec.electricityMeterNo) || '—', rowSpan: span, styles: { valign: 'middle' } });
        }
        row.push(p.serialNo || '—');
        row.push(kindLabel(p));
        rowKinds.push(kindOf(p));
        rows.push(row);
      });
    });

    autoTable(doc, {
      startY: logoSize + 20,
      head: [[t('se_col_store_name'), t('se_col_status'), t('se_col_address_preview'), t('se_field_electricity_meter'), t('se_col_serialNo'), t('se_col_kind')]],
      body: rows,
      styles: { fontSize: 9, cellPadding: 3, font: 'DejaVuSans', lineColor: [225, 229, 234], lineWidth: 0.2 },
      headStyles: { fillColor: [47, 143, 138], font: 'DejaVuSans' },
      didParseCell: kindCellHook(rowKinds.length ? 5 : 5, rowKinds),
      didDrawPage: () => {
        doc.setFont('DejaVuSans', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(151, 162, 176);
        doc.text('Quick & Fresh smart store by gefsinus', 14, doc.internal.pageSize.getHeight() - 8);
      }
    });
    doc.save(`quick-fresh-adeies-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #e1e5ea', background: '#fff', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15 }}>{t('title_store_equipment')}</strong>
        <button
          type="button"
          className="btn-secondary"
          onClick={exportPDF}
          style={{ marginLeft: 'auto' }}
        >
          {t('se_export_pdf_button')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={exportNicePDF}
        >
          {tr('PDF εξοπλισμού')}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={exportLicensePDF}
        >
          {t('se_export_license_button')}
        </button>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('common_filter_placeholder')}
          style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #d7dce2', fontSize: 13, width: 200 }}
        />
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#f9fafb' }}>
        {!readOnly && (
          <p style={{ fontSize: 12, color: '#97a2b0', margin: '0 0 12px' }}>{t('se_source_hint')}</p>
        )}
        {error && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#fdecea', color: '#c0392b', border: '1px solid #f3c1bb', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 12 }}>
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} style={{ border: 'none', background: 'transparent', color: '#c0392b', cursor: 'pointer', fontWeight: 700 }}>✕</button>
          </div>
        )}
        {(() => {
          const alerts = records.map((rc) => ({ rc, s: contractState(rc) })).filter((x) => x.s && x.s.state !== 'ok').sort((a, b) => a.s.days - b.s.days);
          if (!alerts.length) return null;
          return (
            <div style={{ background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 10, padding: '10px 14px', marginBottom: 14 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#8a6116', marginBottom: 6 }}>{t('se_contract_banner_title')} ({alerts.length})</div>
              {alerts.map(({ rc, s }) => (
                <div key={rc.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '3px 0', color: '#3a4353', flexWrap: 'wrap' }}>
                  <strong style={{ minWidth: 220 }}>{rc.store}</strong>
                  <span style={{ color: CONTRACT_COLORS[s.state], fontWeight: 700 }}>
                    {s.state === 'expired' ? t('se_contract_banner_expired').replace('{d}', fmtDay(rc.contractTo)) : t('se_contract_banner_soon').replace('{d}', fmtDay(rc.contractTo)).replace('{n}', String(s.days))}
                  </span>
                </div>
              ))}
            </div>
          );
        })()}
        {allKnownStoreNames.length > 0 && (
          <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
            <strong style={{ fontSize: 13, color: '#16233f', display: 'block', marginBottom: 4 }}>{t('se_store_list_title')}</strong>
            <p style={{ fontSize: 12, color: '#97a2b0', margin: '0 0 10px' }}>{t('se_store_list_desc')}</p>
            {statusDlg && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => { setStatusDlg(null); setConfirmDelStatus(null); }}>
                <div style={{ background: '#fff', borderRadius: 10, padding: 20, width: 380, maxWidth: '90vw', boxShadow: '0 10px 30px rgba(0,0,0,0.25)' }} onClick={(e) => e.stopPropagation()}>
                  <div style={{ fontWeight: 700, marginBottom: 10 }}>{t('se_status_new_title')}</div>
                  <input
                    autoFocus
                    value={statusDlg.text}
                    onChange={(e) => setStatusDlg({ ...statusDlg, text: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmStatusDlg(); if (e.key === 'Escape') setStatusDlg(null); }}
                    style={{ width: '100%', boxSizing: 'border-box', border: '1px solid #d7dce2', borderRadius: 6, padding: '8px 10px', fontSize: 14 }}
                  />
                  <div style={{ fontSize: 11, color: '#97a2b0', margin: '12px 0 6px' }}>{t('se_status_color')}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {STATUS_PALETTE.map((c) => (
                      <button key={c} type="button" onClick={() => setStatusDlg({ ...statusDlg, color: c })} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: statusDlg.color === c ? '3px solid #1f2a37' : '2px solid #fff', boxShadow: '0 0 0 1px #d7dce2', cursor: 'pointer' }} />
                    ))}
                  </div>
                  <div style={{ marginTop: 12 }}>
                    <span style={{ background: statusDlg.color, color: '#fff', borderRadius: 10, padding: '3px 10px', fontSize: 12, fontWeight: 700 }}>{statusDlg.text.trim() || '…'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                    <button type="button" onClick={() => setStatusDlg(null)} style={{ border: '1px solid #d7dce2', background: '#fff', borderRadius: 6, padding: '6px 14px', cursor: 'pointer' }}>{t('common_cancel')}</button>
                    <button type="button" onClick={confirmStatusDlg} className="btn-primary" style={{ padding: '6px 14px' }}>{t('se_status_add')}</button>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    {statusDefs.length > 0 && <div style={{ fontSize: 11, color: '#97a2b0', marginBottom: 6 }}>{t('c_status_existing')}</div>}
                    {statusDefs.map((d) => (
                      <div key={d.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', borderTop: '1px solid #eef1f4' }}>
                        <span style={{ background: d.color, color: '#fff', borderRadius: 10, padding: '2px 9px', fontSize: 12, fontWeight: 700 }}>{tr(d.name)}</span>
                        {confirmDelStatus === d.name ? (
                          <button type="button" onClick={() => deleteStoreStatus(d.name)} style={{ border: 'none', background: '#c0392b', color: '#fff', borderRadius: 5, padding: '3px 9px', fontSize: 12, cursor: 'pointer' }}>{t('c_status_delete_confirm')}</button>
                        ) : (
                          <button type="button" onClick={() => setConfirmDelStatus(d.name)} title={t('c_status_delete')} style={{ border: 'none', background: 'transparent', color: '#c0392b', cursor: 'pointer', fontSize: 14 }}>✕</button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0 8px' }}>
              <span style={{ fontSize: 12, color: '#6b7684' }}>{tr('Στήλες')}:</span>
              {[['address', t('se_col_address_preview')], ['contract', t('se_col_contract_end')], ['meter', t('se_field_electricity_meter')]].map(([k, label]) => (
                <button key={k} type="button" onClick={() => toggleCol(k)} style={{ border: '1px solid ' + (hid[k] ? '#d7dce2' : '#2f8f8a'), background: hid[k] ? '#fff' : '#e3f1f0', color: hid[k] ? '#97a2b0' : '#1f6f6a', borderRadius: 14, padding: '3px 11px', fontSize: 12, cursor: 'pointer', textDecoration: hid[k] ? 'line-through' : 'none' }}>
                  {hid[k] ? '＋' : '✓'} {label}
                </button>
              ))}
            </div>
            <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#6b7684', fontSize: 11, textTransform: 'uppercase', background: '#f4f6f8' }}>
                  <th style={{ padding: '7px 10px' }}>{t('se_col_store_name')}</th>
                  <th style={{ padding: '7px 10px' }}>{t('se_col_status')}</th>
                  {!hid.address && <th style={{ padding: '7px 10px' }}>{t('se_col_address_preview')}</th>}
                  {!hid.contract && <th style={{ padding: '7px 10px' }}>{t('se_col_contract_end')}</th>}
                  {!hid.meter && <th style={{ padding: '7px 10px' }}>{t('se_field_electricity_meter')}</th>}
                  <th style={{ padding: '7px 10px' }}>{t('se_col_fridgeNo')} / {t('se_col_picoNo')} / {t('se_col_stockwellNo')} / {t('se_col_serialNo')}</th>
                  <th style={{ padding: '7px 10px' }}></th>
                </tr>
              </thead>
              <tbody>
                {allKnownStoreNames.filter((n) => n !== INV_UNITS).map((name) => {
                  const rec = records.find((r) => (r.store || '').trim() === name);
                  const isExpanded = expandedStore === name;
                  const draft = rec ? getDetailsDraft(rec.id) : emptyDetails;
                  return (
                    <React.Fragment key={name}>
                      <tr {...dropHandlers(name)} style={{ borderTop: '1px solid #eef1f4', background: dragOver === name ? '#e3f5ee' : undefined, outline: dragOver === name ? '2px dashed #2f8f8a' : undefined }}>
                        <td style={{ padding: '7px 10px' }}>
                          {renamingName === name ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <input
                                autoFocus
                                list="qf-rename-datalist"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') confirmRename(); if (e.key === 'Escape') cancelRename(); }}
                                style={{ border: '1px solid #d7dce2', borderRadius: 5, padding: '4px 6px', fontSize: 13, width: 200 }}
                              />
                              <button type="button" disabled={merging} onClick={confirmRename} title={t('se_rename_button')} style={{ border: 'none', background: '#2f8f8a', color: '#fff', borderRadius: 5, cursor: merging ? 'default' : 'pointer', fontSize: 13, padding: '5px 9px' }}>✓</button>
                              <button type="button" onClick={cancelRename} title={t('common_cancel')} style={{ border: 'none', background: 'transparent', color: '#6b7684', cursor: 'pointer', fontSize: 13, padding: '5px 6px' }}>✕</button>
                            </div>
                          ) : (
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {name}
                              {!storeOptions.includes(name) && (
                                <span title={t('se_legacy_name_hint')} style={{ fontSize: 10, color: '#c98a1f', fontWeight: 700, background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 4, padding: '1px 5px' }}>
                                  {t('se_legacy_name_badge')}
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                          {(() => {
                            const cur = (rec && rec.status) || '';
                            const def = statusDefs.find((d) => d.name === cur);
                            const color = def ? def.color : (cur ? '#6b7684' : null);
                            const names = Array.from(new Set([...statusDefs.map((d) => d.name), ...(cur ? [cur] : [])]));
                            return (
                              <select
                                disabled={readOnly}
                                value={cur}
                                onChange={(e) => setStoreStatus(name, e.target.value)}
                                style={{ border: '1px solid ' + (color || '#d7dce2'), background: color || '#fff', color: color ? '#fff' : '#6b7684', fontWeight: color ? 700 : 400, borderRadius: 10, padding: '3px 6px', fontSize: 12, width: 'auto', minWidth: 120, cursor: readOnly ? 'default' : 'pointer' }}
                              >
                                <option value="" style={{ color: '#000', background: '#fff' }}>—</option>
                                {names.map((n) => <option key={n} value={n} style={{ color: '#000', background: '#fff' }}>{tr(n)}</option>)}
                                {!readOnly && <option value="__new__" style={{ color: '#000', background: '#fff' }}>{t('se_status_new_option')}</option>}
                              </select>
                            );
                          })()}
                        </td>
                        {!hid.address && (<td style={{ padding: '7px 10px', color: '#6b7684', fontSize: 12.5 }}>{(rec && rec.address) || '—'}</td>)}
                        {!hid.contract && (
                        <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                          {(() => {
                            const cs = rec ? contractState(rec) : null;
                            if (!cs) return <span style={{ color: '#c7cdd6' }}>—</span>;
                            const color = CONTRACT_COLORS[cs.state];
                            const hint = cs.state === 'expired' ? t('se_contract_expired') : cs.state === 'soon' ? t('se_contract_in_days').replace('{n}', String(cs.days)) : '';
                            return (
                              <span>
                                <span style={{ color: cs.state === 'ok' ? '#1f2a37' : color, fontWeight: 800, fontSize: 14 }}>{fmtDay(rec.contractTo)}</span>
                                {hint && <span style={{ marginLeft: 6, background: color, color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>{hint}</span>}
                              </span>
                            );
                          })()}
                        </td>
                        )}
                        {!hid.meter && (<td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12.5 }}>{(rec && rec.electricityMeterNo) || <span style={{ color: '#c7cdd6' }}>—</span>}</td>)}
                        <td style={{ padding: '7px 10px' }}>{rec ? renderEquipmentPairs(rec, 60) : '—'}</td>
                        <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', textAlign: 'right' }}>
                          <button type="button" onClick={() => toggleDetails(name)} title={t('se_details_button')} style={{ border: '1px solid #d7dce2', background: isExpanded ? '#eef7f6' : '#fff', cursor: 'pointer', fontSize: 12, color: '#2f8f8a', padding: '4px 9px', borderRadius: 5, marginRight: 4 }}>
                            <Icon name="file" /> {isExpanded ? t('se_details_hide_button') : t('se_details_button')}
                          </button>
                          {!readOnly && (
                            <>
                              <button type="button" disabled={merging} onClick={() => startRename(name)} title={t('se_rename_button')} style={{ border: 'none', background: 'transparent', cursor: merging ? 'default' : 'pointer', fontSize: 13, color: '#6b7684', padding: '4px 8px' }}><Icon name="edit" /></button>
                              <button type="button" disabled={merging} onClick={() => deleteStore(name)} title={t('se_delete_store_button')} style={{ border: 'none', background: 'transparent', cursor: merging ? 'default' : 'pointer', fontSize: 13, color: '#c0392b', padding: '4px 8px' }}><Icon name="trash" /></button>
                            </>
                          )}
                        </td>
                      </tr>
                      {isExpanded && rec && (
                        <tr>
                          <td colSpan={7 - (hid.address ? 1 : 0) - (hid.contract ? 1 : 0) - (hid.meter ? 1 : 0)} style={{ padding: '4px 10px 18px', background: '#fafbfc' }}>
                            {renderDetailsForm(rec)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            </div>
            {!readOnly && renamingName && (
              <>
                <datalist id="qf-rename-datalist">
                  {allKnownStoreNames.filter((n) => n !== renamingName).map((n) => <option key={n} value={n} />)}
                </datalist>
                <p style={{ fontSize: 11, color: '#97a2b0', margin: '8px 0 0' }}>{t('se_rename_datalist_hint')}</p>
              </>
            )}
            {!readOnly && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, paddingTop: 12, borderTop: '1px solid #eef1f4' }}>
                <input
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addNewStore(); }}
                  placeholder={t('se_new_store_placeholder')}
                  style={{ border: '1px solid #d7dce2', borderRadius: 6, padding: '6px 8px', fontSize: 13, width: 240 }}
                />
                <button
                  type="button"
                  className="btn-primary"
                  disabled={merging || !newStoreName.trim()}
                  onClick={addNewStore}
                  style={{ padding: '6px 14px', fontSize: 12.5 }}
                >
                  {t('se_new_store_button')}
                </button>
              </div>
            )}
          </div>
        )}
        {!readOnly && duplicateGroups.length > 0 && (
          <div style={{ background: '#fff8e8', border: '1px solid #eddca6', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <strong style={{ fontSize: 13, color: '#8a6116' }}>{t('se_merge_title')}</strong>
              {duplicateGroups.length > 1 && (
                <button className="btn-primary" disabled={merging} onClick={mergeAllGroups} style={{ padding: '5px 12px', fontSize: 12 }}>
                  {t('se_merge_apply_all')}
                </button>
              )}
            </div>
            <p style={{ fontSize: 12, color: '#8a6116', margin: '0 0 12px' }}>{t('se_merge_desc')}</p>
            {duplicateGroups.map((group) => (
              <div key={group.canonical} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid #f0e3bb' }}>
                <div style={{ fontSize: 13 }}>
                  {group.variants.map((v, i) => (
                    <span key={v.name}>
                      {i > 0 && ' / '}
                      <span style={{ fontWeight: v.name === group.canonical ? 700 : 400 }}>{v.name}</span>
                      <span style={{ color: '#97a2b0', fontSize: 11 }}> ({v.count})</span>
                    </span>
                  ))}
                  <span style={{ color: '#6b7684', fontSize: 12 }}> → <strong>{group.canonical}</strong></span>
                </div>
                <button className="btn-primary" disabled={merging} onClick={() => mergeGroup(group)} style={{ padding: '5px 12px', fontSize: 12 }}>
                  {t('se_merge_button')}
                </button>
              </div>
            ))}
          </div>
        )}
        {!loading && (() => {
          const inv = records.find((r) => (r.store || '').trim() === INV_UNITS);
          return (
            <div {...dropHandlers(INV_UNITS)} style={{ background: dragOver === INV_UNITS ? '#dbeafe' : '#eaf1fb', border: '2px solid #b9cce6', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14 }}>{tr('Αποθήκη — Inventory Units')}</strong>
                <span style={{ fontSize: 12, color: '#6b7684' }}>{tr('Ό,τι παραλαμβάνεις το περνάς εδώ· σύρε το σε κατάστημα όταν τοποθετείται (ή πίσω εδώ).')}</span>
                {!inv && !readOnly && <button type="button" className="btn-primary" onClick={addInventoryUnits} style={{ padding: '5px 12px', fontSize: 12.5 }}>{tr('Δημιουργία Αποθήκης')}</button>}
              </div>
              {inv ? renderEquipmentPairs(inv, 60) : null}
            </div>
          );
        })()}
        {!loading && (() => {
          const kinds = ['fridge', 'cabinet4', 'freezer', 'freezer4', 'stockwell2', 'coffee'];
          const rows = kinds.map((k) => ({ key: k, label: kindLabel({ kind: k }), color: KIND_COLORS[k], placed: 0, inv: 0 }));
          records.forEach((r) => {
            const inv = (r.store || '').trim() === INV_UNITS;
            toPairs(r).forEach((p) => {
              const k = kindOf(p);
              const row = rows.find((x) => x.key === k);
              if (row) { if (inv) row.inv += 1; else row.placed += 1; }
            });
          });
          const all = rows.filter((x) => x.placed + x.inv > 0);
          const tot = rows.reduce((a2, x) => ({ placed: a2.placed + x.placed, inv: a2.inv + x.inv }), { placed: 0, inv: 0 });
          const cell = { padding: '6px 12px', fontSize: 13, borderBottom: '1px solid #eef1f4', textAlign: 'right' };
          return (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 10, padding: '14px 16px', marginBottom: 16, maxWidth: 620 }}>
              <strong style={{ fontSize: 14 }}>{tr('Σύνοψη εξοπλισμού')}</strong>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
                <thead>
                  <tr style={{ color: '#6b7684', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ ...cell, textAlign: 'left' }}>{tr('Τύπος')}</th>
                    <th style={cell}>{tr('Σε καταστήματα')}</th>
                    <th style={cell}>Inventory Units</th>
                    <th style={{ ...cell, background: '#e6f4ec', color: '#1d7a4c' }}>{tr('Σύνολο')}</th>
                  </tr>
                </thead>
                <tbody>
                  {all.map((x) => (
                    <tr key={x.key}>
                      <td style={{ ...cell, textAlign: 'left' }}><span style={{ background: x.color, color: '#fff', borderRadius: 10, padding: '2px 9px', fontSize: 11.5, fontWeight: 600 }}>{x.label}</span></td>
                      <td style={cell}>{x.placed}</td>
                      <td style={cell}>{x.inv}</td>
                      <td style={{ ...cell, fontWeight: 700, background: '#e6f4ec', color: '#1d7a4c' }}>{x.placed + x.inv}</td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ ...cell, textAlign: 'left', fontWeight: 700 }}>{tr('Σύνολο συσκευών')}</td>
                    <td style={{ ...cell, fontWeight: 700 }}>{tot.placed}</td>
                    <td style={{ ...cell, fontWeight: 700 }}>{tot.inv}</td>
                    <td style={{ ...cell, fontWeight: 700, background: '#cfe9da', color: '#145a36' }}>{tot.placed + tot.inv}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}
        {loading && (
          <p style={{ color: '#97a2b0' }}>{t('d_loading')}</p>
        )}
      </div>
    </div>
  );
}
