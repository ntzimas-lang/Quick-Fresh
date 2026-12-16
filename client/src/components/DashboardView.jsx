import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Tasks2Banner } from './Tasks2View.jsx';
import TempReminderBanner from './TempReminderBox.jsx';
import PendingDestructionsBanner from './PendingDestructions.jsx';
import PendingShortagesBanner from './PendingShortages.jsx';
import SurveyDueBanner from './SatisfactionSurveys.jsx';
import SurveysDashboardCard from './SurveysDashboardCard.jsx';
import ExpiryReminder from './ExpiryReminder.jsx';
import MarginCard from './MarginCard.jsx';
import ProductProfitCard from './ProductProfitCard.jsx';
import { Contacts, ManufacturerOrders, Entries, SalesDaily, SalesProducts, SalesTimeBuckets, SalesShiftBreakdown, Products } from '../api.js';
import { useLanguage } from '../LanguageContext.jsx';
import { latestBatchUploadedAtByStore, latestUploadedAtByPeriodEnd } from '../salesBatches.js';
import DateInput from './DateInput.jsx';
import { fmtDMY } from '../dateFmt.js';
import { tr } from '../i18n-gr.js';

const SALES_LINE_COLORS = { net: '#2f8f8a', tx: '#c98a1f' };
// Χρώματα για τις καμπύλες ανά κατάστημα, όταν επιλέγονται 1+ καταστήματα στο φίλτρο
// των γραφημάτων τάσεων — κυκλική χρήση αν υπάρχουν περισσότερα καταστήματα από χρώματα.
const STORE_TREND_COLORS = ['#2f8f8a', '#c98a1f', '#7a4fc9', '#c0392b', '#2f80ed', '#e0a500', '#16a085', '#8e44ad', '#d35400', '#27ae60', '#c2185b', '#00838f'];

function monthKey(dateStr) {
  return String(dateStr).slice(0, 7); // 'yyyy-mm-dd' -> 'yyyy-mm'
}

const MONTH_LABELS_EL = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαϊ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
const MONTH_LABELS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(key, lang) {
  const [y, m] = key.split('-');
  const labels = lang === 'en' ? MONTH_LABELS_EN : MONTH_LABELS_EL;
  return `${labels[Number(m) - 1]} ${y}`;
}

const isWeekendISO = (iso) => { const dw = new Date(String(iso) + 'T00:00:00Z').getUTCDay(); return dw === 0 || dw === 6; };
function dayLabel(iso) {
  const [, m, d] = String(iso).split('-');
  return `${d}/${m}`;
}

// Μετατρέπει μια σειρά τιμών σε συντεταγμένες SVG, κανονικοποιημένες 0-100
// ώστε πολλές καμπύλες με διαφορετική κλίμακα να χωράνε στο ίδιο γράφημα.
// Επιστρέφει και την πραγματική τιμή ανά σημείο, για να δείχνουμε νούμερα πάνω στο γράφημα.
function trendCoords(series, width = 360, height = 100, topPad = 20) {
  if (!series.length) return [];
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const n = series.length;
  return series.map((v, i) => {
    const x = n > 1 ? (i * width) / (n - 1) : width / 2;
    const frac = hi !== lo ? (v - lo) / (hi - lo) : 0.5;
    const y = topPad + (1 - frac) * (height - topPad * 1.5);
    return { x, y, value: v };
  });
}

// Ίδια λογική με trendCoords, αλλά με ΚΟΙΝΟ lo/hi περασμένο απ' έξω — ώστε πολλές
// καμπύλες (μία ανά κατάστημα) να μοιράζονται την ίδια κλίμακα στο ίδιο γράφημα και
// να είναι οπτικά συγκρίσιμες μεταξύ τους (αλλιώς κάθε καμπύλη θα κανονικοποιούνταν
// στο δικό της min/max και θα έχανε το νόημα της σύγκρισης).
function trendCoordsShared(series, lo, hi, width = 360, height = 100, topPad = 20) {
  const n = series.length;
  return series.map((v, i) => {
    const x = n > 1 ? (i * width) / (n - 1) : width / 2;
    const frac = hi !== lo ? (v - lo) / (hi - lo) : 0.5;
    const y = topPad + (1 - frac) * (height - topPad * 1.5);
    return { x, y, value: v };
  });
}

function coordsToPoints(coords) {
  return coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
}

// F.C.: ουδέτερο navy· χρώμα μόνο όταν περνάει όρια (<=45% καλό, <=55% προσοχή, πάνω από 55% κακό).
function fcColor(p) {
  if (p == null || Number.isNaN(p)) return '#16233f';
  if (p <= 45) return '#1d7a4c';
  if (p <= 55) return '#c98a1f';
  return '#c0392b';
}

// Αργίες Ελλάδας (σταθερές + κινητές με βάση το Ορθόδοξο Πάσχα) και Σαββατοκύριακα.
const _holidayCache = {};
function greekHolidays(year) {
  if (_holidayCache[year]) return _holidayCache[year];
  // Ορθόδοξο Πάσχα (Meeus, Ιουλιανό ημερολόγιο + 13 ημέρες)
  const a = year % 4, b = year % 7, c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const easter = new Date(Date.UTC(year, month - 1, day + 13));
  const fmt = (dt) => dt.toISOString().slice(0, 10);
  const shift = (n) => fmt(new Date(easter.getTime() + n * 86400000));
  const p = (m, dd) => `${year}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const set = new Set([
    p(1, 1), p(1, 6), p(3, 25), p(5, 1), p(8, 15), p(10, 28), p(12, 25), p(12, 26),
    shift(-48), shift(-2), shift(0), shift(1), shift(50)
  ]);
  _holidayCache[year] = set;
  return set;
}
function isOffDay(dateStr) {
  const ds = String(dateStr).slice(0, 10);
  const [y, m, d] = ds.split('-').map(Number);
  if (!y) return false;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6 || greekHolidays(y).has(ds);
}

// Καταστήματα που υπάρχουν στα reports αλλά είναι λάθος — δεν εμφανίζονται ποτέ στο Dashboard.
const EXCLUDED_STORES = ['inventory units'];
function excludeBadStores(rows) {
  return (rows || []).filter((r) => !EXCLUDED_STORES.includes(String((r && r.store) || '').trim().toLowerCase()));
}

function formatEuro(v) {
  return '€' + Math.round(v).toLocaleString('el-GR');
}

const CONTACT_STATUS_COLORS = {
  'Έκλεισε': '#27ae60',
  'Σε διαδικασία να κλείσει': '#2f80ed',
  'Έχει σταλεί 1ο mail': '#7cb9f2',
  'Έχει σταλεί 2ο mail': '#4a90d9',
  'Έχει σταλεί 3ο mail': '#2c5fa8',
  'Σε αναμονή τηλεφωνικής επικοινωνίας': '#8e5cd9',
  'Ενδιαφέρεται': '#e0a500',
  'Δεν Ενδιαφέρεται': '#c0392b',
  '': '#c7cdd6'
};

function daysDiff(expiryDateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDateStr + 'T00:00:00');
  return Math.round((expiry.getTime() - today.getTime()) / 86400000);
}

function Bar({ label, value, max, color, suffix, extra }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 13 }}>{label}</span>
        <span><strong style={{ fontSize: 13 }}>{value}{suffix || ''}</strong>{extra ? <span style={{ fontSize: 12, color: '#6b7684', marginLeft: 8 }}>· {extra}</span> : null}</span>
      </div>
      <div style={{ height: 8, background: '#f1f3f5', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: pct + '%', height: '100%', background: color }} />
      </div>
    </div>
  );
}

export default function DashboardView({ isDriver = false, alerts = {}, canWriteSurveys = false } = {}) {
  const { t, lang } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [contacts, setContacts] = useState([]);
  const [contactStatusColors, setContactStatusColors] = useState({});
  const [contactStatusOrder, setContactStatusOrder] = useState([]);
  const [entries, setEntries] = useState([]);
  const [showTomorrow, setShowTomorrow] = useState(false);
  // Ο Πίνακας Ελέγχου δείχνει ΜΙΑ κάρτα τη φορά (καρτέλες) ώστε να μην είναι υπερβολικά μακρύς.
  const [activeCard, setActiveCard] = useState(isDriver ? 'expired' : 'sales');
  const [expBanner, setExpBanner] = useState(() => { try { return localStorage.getItem('qf_banner_expired') !== 'closed'; } catch (e) { return true; } });
  const toggleExpBanner = () => setExpBanner((v) => { const n = !v; try { localStorage.setItem('qf_banner_expired', n ? 'open' : 'closed'); } catch (e) { /* χωρίς αποθήκευση */ } return n; });
  const [salesTab, setSalesTab] = useState('overview');
  const [showCoverage, setShowCoverage] = useState(false);
  const [hiddenCoffeeStores, setHiddenCoffeeStores] = useState({});
  // Εύρος ημερομηνιών για το γράφημα «Τάσεις ανά μέρα» ('' = προεπιλογή: τελευταίες 30 ημέρες δεδομένων).
  const [dayFrom, setDayFrom] = useState('');
  const [dayTo, setDayTo] = useState('');
  const [promoFrom, setPromoFrom] = useState('');
  const [promoTo, setPromoTo] = useState('');
  const [promoStore, setPromoStore] = useState('');
  const [salesDaily, setSalesDaily] = useState([]);
  const [salesProducts, setSalesProducts] = useState([]);
  const [salesTimeBuckets, setSalesTimeBuckets] = useState([]);
  const [salesShiftBreakdown, setSalesShiftBreakdown] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  // Το ανά-κατηγορία breakdown (top20/worst20 μέσα σε ΚΑΘΕ κατηγορία) μπορεί να βγάλει
  // πολλά δεδομένα στην οθόνη (μία κάρτα ανά κατηγορία) — κρυμμένο by default, ο χρήστης
  // το ανοίγει όποτε το χρειάζεται.
  const [showCategoryBreakdown, setShowCategoryBreakdown] = useState(false);
  // Νέο, ξεχωριστό block: ίδια ιδέα με το Top20/Worst20 (Ποσότητα) παραπάνω, αλλά
  // ταξινομημένο με βάση τη ΜΕΣΗ ΗΜΕΡΗΣΙΑ πώληση (σύνολο / ημέρες που είχε πωλήσεις),
  // ώστε προϊόντα που μπήκαν πρόσφατα να συγκρίνονται δίκαια με παλιά. Κρυμμένο by
  // default, ίδιο pattern με το showCategoryBreakdown.
  const [showActiveDaysBreakdown, setShowActiveDaysBreakdown] = useState(false);
  // Πωλήσεις (τεμάχια) ανά κατηγορία, ομαδοποιημένες ανά μήνα — κρυμμένο by default.
  const [showCategoryMonthlyQty, setShowCategoryMonthlyQty] = useState(false);
  // Κέρδος ανά μήνα (γράφημα) — κρυμμένο by default, ίδιο pattern.
  const [showProfitByMonth, setShowProfitByMonth] = useState(false);
  // Επιλογή καταστημάτων (multi-select) για τα γραφήματα "Τάσεις ανά μήνα/μέρα" —
  // άδειο σύνολο = μία αθροιστική καμπύλη όλων των καταστημάτων μαζί (όπως πριν).
  // Επιλέγοντας ένα ή περισσότερα καταστήματα, δείχνουμε ΜΙΑ καμπύλη (Καθαρές
  // πωλήσεις) ΑΝΑ κατάστημα πάνω στο ίδιο γράφημα, με διαφορετικό χρώμα η καθεμία,
  // ώστε να συγκρίνονται οπτικά — αυτό ζήτησε ρητά ο χρήστης ("θέλω να το βλέπω σε
  // καμπύλη"), όχι ένα dropdown που δείχνει ένα κατάστημα τη φορά.
  const [trendSelectedStores, setTrendSelectedStores] = useState(() => new Set());
  function toggleTrendStore(store) {
    setTrendSelectedStores((prev) => {
      const next = new Set(prev);
      if (next.has(store)) next.delete(store); else next.add(store);
      return next;
    });
  }
  // Ποιες κατηγορίες (ανά μήνα) είναι ανοιχτές για να δείχνουν τα προϊόντα τους
  // από μέσα — key: "monthKey|category".
  const [expandedMonthCategories, setExpandedMonthCategories] = useState(() => new Set());
  // Το γράφημα "Τάσεις ανά μήνα" σχεδιάζεται σε πραγματικά pixel (όχι με
  // preserveAspectRatio="none"), ώστε τα γράμματα των ετικετών να μην παραμορφώνονται
  // (μη-ομοιόμορφο scale x/y). Μετράμε το πλάτος του container με ResizeObserver, μέσω
  // callback ref (όχι useEffect+useRef) ώστε να πιάνει σωστά το στοιχείο ακόμα κι αν
  // εμφανίζεται αργότερα (π.χ. μετά το φόρτωμα των δεδομένων πωλήσεων), όχι μόνο στο
  // αρχικό mount.
  const trendResizeObserverRef = useRef(null);
  const [trendChartWidth, setTrendChartWidth] = useState(600);
  const trendChartWrapRef = useCallback((el) => {
    if (trendResizeObserverRef.current) {
      trendResizeObserverRef.current.disconnect();
      trendResizeObserverRef.current = null;
    }
    if (el) {
      const update = () => setTrendChartWidth(el.clientWidth || 600);
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      trendResizeObserverRef.current = ro;
    }
  }, []);
  function toggleMonthCategory(key) {
    setExpandedMonthCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  useEffect(() => {
    // Ο Οδηγός βλέπει μόνο την κάρτα Ληγμένα — δεν χρειάζεται να φορτώσουμε
    // Επαφές/Πωλήσεις γι' αυτόν, ώστε να μην κάνουμε άσκοπα requests.
    const tasks = isDriver
      ? [Entries.list().then(setEntries)]
      : [
          Contacts.list().then(setContacts),
          ManufacturerOrders.list().then((r) => { const x = r.find((y) => y.id === '__contact_statuses__'); if (x && x.colors) setContactStatusColors(x.colors); if (x && Array.isArray(x.order)) setContactStatusOrder(x.order); }).catch(() => {}),
          Entries.list().then(setEntries),
          SalesDaily.list().then((r) => setSalesDaily(excludeBadStores(r))),
          SalesProducts.list().then((r) => setSalesProducts(excludeBadStores(r))),
          SalesTimeBuckets.list().then((r) => setSalesTimeBuckets(excludeBadStores(r))),
          SalesShiftBreakdown.list().then((r) => setSalesShiftBreakdown(excludeBadStores(r))),
          Products.list().then(setAllProducts)
        ];
    Promise.all(tasks)
      .then(() => setLoading(false))
      .catch((err) => { setError(err.message || t('common_load_error')); setLoading(false); });
  }, [isDriver]);

  if (loading) {
    return <div style={{ padding: 20, color: '#97a2b0' }}>{t('d_loading')}</div>;
  }
  if (error) {
    return <div style={{ padding: 20, color: '#c0392b' }}>{error}</div>;
  }

  // Μετράμε τεμάχια (ποσότητα) αντί για αριθμό καταχωρήσεων — μία καταχώρηση
  // μπορεί να αντιπροσωπεύει πολλά τεμάχια. Χωρίς ποσότητα, θεωρούμε 1 τεμάχιο.
  function entryQty(e) {
    const q = Number(e.quantity);
    return Number.isFinite(q) && q > 0 ? q : 1;
  }
  const entryDiffs = entries.map((e) => ({ ...e, diff: daysDiff(e.expiryDate), qty: entryQty(e) }));
  const expiredQty = entryDiffs.filter((e) => e.diff < 0).reduce((sum, e) => sum + e.qty, 0);
  const soonEntries = entryDiffs.filter((e) => e.diff >= 0 && e.diff <= 7);
  const soonQty = soonEntries.reduce((sum, e) => sum + e.qty, 0);
  // Υπενθύμιση: προϊόντα που λήγουν ΑΥΡΙΟ (μία μέρα πριν), ομαδοποιημένα ανά κατάστημα.
  const tomorrowEntries = entryDiffs.filter((e) => e.diff === 1);
  const tomorrowQty = tomorrowEntries.reduce((sum, e) => sum + e.qty, 0);
  const tomorrowByStore = {};
  tomorrowEntries.forEach((e) => {
    const store = e.store || '—';
    if (!tomorrowByStore[store]) tomorrowByStore[store] = [];
    tomorrowByStore[store].push({ description: e.productDescription || e.productItemCode || '—', qty: e.qty });
  });
  const totalQty = entryDiffs.reduce((sum, e) => sum + e.qty, 0);

  // Ανάλυση ειδικά για όσα λήγουν εντός 7 ημερών: ανά ημέρες-απόσταση και ανά κατάστημα.
  const bucketToday = soonEntries.filter((e) => e.diff === 0).reduce((s, e) => s + e.qty, 0);
  const bucket1_3 = soonEntries.filter((e) => e.diff >= 1 && e.diff <= 3).reduce((s, e) => s + e.qty, 0);
  const bucket4_7 = soonEntries.filter((e) => e.diff >= 4 && e.diff <= 7).reduce((s, e) => s + e.qty, 0);
  const maxBucket = Math.max(bucketToday, bucket1_3, bucket4_7, 1);

  // Ανά κατάστημα: ΟΛΑ τα προϊόντα του καταστήματος (όχι μόνο όσα λήγουν σύντομα),
  // με σύνθεση Ληγμένα / Σήμερα / 1-3 / 4-7 ημέρες / >7 ημέρες στην ίδια γραμμή.
  const storeFullMap = {};
  entryDiffs.forEach((e) => {
    const key = e.store || '—';
    if (!storeFullMap[key]) storeFullMap[key] = { expired: 0, today: 0, d1_3: 0, d4_7: 0, rest: 0, total: 0 };
    let bucket;
    if (e.diff < 0) bucket = 'expired';
    else if (e.diff === 0) bucket = 'today';
    else if (e.diff <= 3) bucket = 'd1_3';
    else if (e.diff <= 7) bucket = 'd4_7';
    else bucket = 'rest';
    storeFullMap[key][bucket] += e.qty;
    storeFullMap[key].total += e.qty;
  });
  const storeBreakdown = Object.entries(storeFullMap).sort((a, b) => b[1].total - a[1].total);

  const statusGroups = {};
  contacts.forEach((c) => {
    const key = c.status || '';
    statusGroups[key] = (statusGroups[key] || 0) + 1;
  });
  const baseStatusOrder = [
    tr('Έκλεισε'), tr('Σε διαδικασία να κλείσει'), tr('Έχει σταλεί 1ο mail'), tr('Έχει σταλεί 2ο mail'),
    tr('Έχει σταλεί 3ο mail'), tr('Σε αναμονή τηλεφωνικής επικοινωνίας'), tr('Ενδιαφέρεται'), tr('Δεν Ενδιαφέρεται')
  ];
  // Προσαρμοσμένα status (που γράφει ο χρήστης στις Επαφές) μπαίνουν πριν από το "χωρίς status".
  // Σειρά όπως την όρισε ο χρήστης στο Αρχείο Επικοινωνίας (βελάκια ▲▼)· ό,τι δεν έχει ορισμένη θέση μένει στη default σειρά.
  const statusKeysDefault = [...baseStatusOrder, ...Object.keys(statusGroups).filter((k) => k && !baseStatusOrder.includes(k))];
  const statusOrder = [
    ...statusKeysDefault
      .map((k, idx) => ({ k, pos: contactStatusOrder.indexOf(k) >= 0 ? contactStatusOrder.indexOf(k) : 1000 + idx }))
      .sort((a, b) => a.pos - b.pos)
      .map((o) => o.k),
    ''
  ];
  const peopleByStatus = {};
  contacts.forEach((c) => {
    const key = c.status || '';
    const n = Number(c.peopleCount) || 0;
    peopleByStatus[key] = (peopleByStatus[key] || 0) + n;
  });
  const totalPeople = Object.values(peopleByStatus).reduce((a, b) => a + b, 0);
  const closedCount = statusGroups[tr('Έκλεισε')] || 0;
  const closedPeople = peopleByStatus[tr('Έκλεισε')] || 0;
  const statusLabelKeys = {
    'Έκλεισε': 'c_status_closed',
    'Σε διαδικασία να κλείσει': 'c_status_in_progress',
    'Έχει σταλεί 1ο mail': 'c_status_mail1',
    'Έχει σταλεί 2ο mail': 'c_status_mail2',
    'Έχει σταλεί 3ο mail': 'c_status_mail3',
    'Σε αναμονή τηλεφωνικής επικοινωνίας': 'c_status_awaiting_call',
    'Ενδιαφέρεται': 'c_status_interested',
    'Δεν Ενδιαφέρεται': 'c_status_not_interested'
  };

  // --- Μέχρι ποια μέρα έχουμε δεδομένα, και τι (ανά κατάστημα) ---------------------------
  const periodEndIso = (label) => {
    const m = String(label || '').match(/to\s+(\d{2})\/(\d{2})\/(\d{4})/i);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  };
  const isoToDmy = (iso) => { const q = String(iso || '').slice(0, 10).split('-'); return q.length === 3 ? `${q[2]}/${q[1]}/${q[0]}` : '—'; };
  const coverage = (() => {
    const stores = {};
    const get = (st) => (stores[st] = stores[st] || { from: '', to: '', products: '', shifts: '' });
    salesDaily.forEach((r) => {
      if (!r.store || !r.date) return;
      const o = get(r.store); const d = String(r.date).slice(0, 10);
      if (!o.from || d < o.from) o.from = d;
      if (!o.to || d > o.to) o.to = d;
    });
    salesProducts.forEach((r) => {
      if (!r.store) return; const e = periodEndIso(r.periodLabel);
      const o = get(r.store); if (e && (!o.products || e > o.products)) o.products = e;
    });
    salesShiftBreakdown.forEach((r) => {
      if (!r.store) return; const e = periodEndIso(r.periodLabel);
      const o = get(r.store); if (e && (!o.shifts || e > o.shifts)) o.shifts = e;
    });
    let hours = '';
    salesTimeBuckets.forEach((r) => { const e = periodEndIso(r.periodLabel); if (e && e > hours) hours = e; });
    const list = Object.keys(stores).sort((a, b) => a.localeCompare(b, 'el')).map((st) => ({ store: st, ...stores[st] }));
    return { list, hours };
  })();

  // --- Πωλήσεις ---------------------------------------------------------
  // Η επιλογή καταστημάτων (πάνω στην κάρτα Πωλήσεις) φιλτράρει ΟΛΑ τα KPI/πίνακες, όχι μόνο τα γραφήματα.
  const salesDailyHasSelected = salesDaily.some((r) => trendSelectedStores.has(r.store));
  const salesDailyF = salesDailyHasSelected ? salesDaily.filter((r) => trendSelectedStores.has(r.store)) : salesDaily;
  // KPIs — καθαρά ποσά, χωρίς ΦΠΑ (η στήλη netSales έχει ήδη αφαιρέσει τον φόρο).
  const salesTx = salesDailyF.reduce((s, r) => s + (r.transactions || 0), 0);
  const salesItems = salesDailyF.reduce((s, r) => s + (r.itemCount || 0), 0);
  const salesNet = salesDailyF.reduce((s, r) => s + (r.netSales || 0), 0);
  const avgTicket = salesTx ? salesNet / salesTx : 0;
  const avgBasket = salesTx ? salesItems / salesTx : 0;

  // Ίδια KPIs (Καθαρές πωλήσεις / Συναλλαγές / Μέσο ταλόν / Μέσο καλάθι / F.C.%) αλλά
  // σπασμένα ανά κατάστημα — το salesDaily έχει ήδη πεδίο "store" (id = date|store), και
  // το F.C.% χρησιμοποιεί το currentProducts, που είναι ήδη η πιο πρόσφατη παρτίδα ΑΝΑ
  // κατάστημα (latestBatchByStore παρακάτω) — άρα το group-by-store εδώ είναι ήδη σωστό
  // ανά κατάστημα χωρίς να μπερδεύει διαφορετικές περιόδους μεταξύ καταστημάτων.
  const salesByStoreMap = {};
  salesDailyF.forEach((r) => {
    const store = r.store || '—';
    if (!salesByStoreMap[store]) salesByStoreMap[store] = { tx: 0, net: 0, items: 0, days: new Set() };
    salesByStoreMap[store].tx += r.transactions || 0;
    salesByStoreMap[store].net += r.netSales || 0;
    salesByStoreMap[store].items += r.itemCount || 0;
    if (r.date && (r.transactions || 0) > 0) salesByStoreMap[store].days.add(r.date);
  });

  // Μέσοι όροι: Καθημερινές vs Σαββατοκύριακα & αργίες (ανά ημέρα με πωλήσεις).
  const dayTypeAgg = (rows) => {
    const g = { weekday: { tx: 0, net: 0, items: 0, days: new Set() }, off: { tx: 0, net: 0, items: 0, days: new Set() } };
    rows.forEach((r) => {
      if (!r.date) return;
      const k = isOffDay(r.date) ? 'off' : 'weekday';
      g[k].tx += r.transactions || 0;
      g[k].net += r.netSales || 0;
      g[k].items += r.itemCount || 0;
      if ((r.transactions || 0) > 0) g[k].days.add(r.date);
    });
    return ['weekday', 'off'].map((k) => {
      const x = g[k];
      const n = x.days.size;
      return {
        key: k,
        days: n,
        netPerDay: n ? x.net / n : 0,
        txPerDay: n ? x.tx / n : 0,
        avgTicket: x.tx ? x.net / x.tx : 0,
        avgBasket: x.tx ? x.items / x.tx : 0
      };
    });
  };
  // F.C. ανά τύπο ημέρας: οι αναφορές Sales Analysis είναι αθροιστικές (από την αρχή μέχρι κάθε upload),
  // άρα η διαφορά δύο διαδοχικών αναφορών δίνει κόστος/τζίρο των ημερών ανάμεσά τους. Χρησιμοποιούμε
  // μόνο διαστήματα που καλύπτουν αποκλειστικά καθημερινές ή αποκλειστικά Σαβ/κα & αργίες, και μόνο
  // όταν ο τζίρος τους συμφωνεί με τις ημερήσιες πωλήσεις (προστασία από διπλοεγγραφές).
  const fcDayType = (stores) => {
    const acc = { weekday: { c: 0, r: 0, d: 0 }, off: { c: 0, r: 0, d: 0 } };
    const ymd = (m) => `${m[3]}-${m[2]}-${m[1]}`;
    const nextDay = (iso) => new Date(new Date(iso + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
    stores.forEach((st) => {
      const batches = {};
      salesProducts.forEach((p) => {
        if ((p.store || '—') !== st) return;
        const m = [...String(p.periodLabel || '').matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)];
        if (m.length < 2) return;
        const bk = p.batchId || p.uploadedAt;
        if (!batches[bk]) batches[bk] = { start: ymd(m[0]), end: ymd(m[m.length - 1]), up: p.uploadedAt, c: 0, r: 0 };
        batches[bk].c += p.cost || 0;
        batches[bk].r += p.netRevenue || 0;
      });
      const all = Object.values(batches);
      if (!all.length) return;
      const minStart = all.map((b) => b.start).sort()[0];
      const byEnd = {};
      all.filter((b) => b.start === minStart).forEach((b) => {
        if (!byEnd[b.end] || new Date(b.up) > new Date(byEnd[b.end].up)) byEnd[b.end] = b;
      });
      const ends = Object.keys(byEnd).sort();
      for (let i = 1; i < ends.length; i++) {
        const days = [];
        let d = nextDay(ends[i - 1]);
        while (d <= ends[i] && days.length < 40) { days.push(d); d = nextDay(d); }
        if (!days.length) continue;
        const offs = days.filter((x) => isOffDay(x)).length;
        const key = offs === days.length ? 'off' : offs === 0 ? 'weekday' : null;
        if (!key) continue;
        const dc = byEnd[ends[i]].c - byEnd[ends[i - 1]].c;
        const dr = byEnd[ends[i]].r - byEnd[ends[i - 1]].r;
        const set = new Set(days);
        const dailyNet = salesDaily.filter((r) => (r.store || '—') === st && set.has(String(r.date).slice(0, 10))).reduce((a, r) => a + (r.netSales || 0), 0);
        if (dc < 0 || dr <= 0 || dailyNet <= 0 || dr / dailyNet < 0.6 || dr / dailyNet > 1.6) continue;
        acc[key].c += dc; acc[key].r += dr; acc[key].d += days.length;
      }
    });
    const out = {};
    ['weekday', 'off'].forEach((k) => { out[k] = { pct: acc[k].r ? (acc[k].c / acc[k].r) * 100 : null, days: acc[k].d }; });
    return out;
  };
  const withFc = (rows, stores) => { const f = fcDayType(stores); return rows.map((r) => ({ ...r, fc: f[r.key].pct, fcDays: f[r.key].days })); };
  const dayTypeTotal = withFc(dayTypeAgg(salesDailyF), Array.from(new Set(salesDailyF.map((r) => r.store || '—'))));
  const dayTypeStoreNames = Array.from(new Set(salesDailyF.map((r) => r.store || '—'))).sort((a, b) => a.localeCompare(b, 'el'));
  const dayTypeByStore = dayTypeStoreNames.length > 1
    ? dayTypeStoreNames.map((st) => ({ store: st, rows: withFc(dayTypeAgg(salesDailyF.filter((r) => (r.store || '—') === st)), [st]) }))
    : [];

  // Λίστα καταστημάτων διαθέσιμων στα δεδομένα Ημερήσιων Πωλήσεων, για την επιλογή
  // καταστημάτων στα γραφήματα τάσεων — αλφαβητικά, χωρίς κενά/διπλότυπα. Αυτή η λίστα
  // (και άρα το UI της επιλογής) ΔΕΝ εξαρτάται από το ποιο κατάστημα είναι επιλεγμένο,
  // ώστε να μην εξαφανίζεται μόλις ο χρήστης επιλέξει κάτι.
  const trendStoreOptions = Array.from(new Set(salesDaily.map((r) => r.store).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, 'el')
  );
  // Αν κάποιο επιλεγμένο κατάστημα εξαφανιστεί από τα δεδομένα (π.χ. διαγράφηκε μια
  // λανθασμένη εγγραφή), το αγνοούμε αυτόματα ώστε να μη μείνει "κολλημένη" καμπύλη σε
  // ανύπαρκτο κατάστημα.
  const effectiveTrendSelectedStores = trendStoreOptions.filter((s) => trendSelectedStores.has(s));

  // Τάση ανά μήνα (καθαρές πωλήσεις / συναλλαγές / μέσο καλάθι) — ΠΑΝΤΑ αθροιστικά, σε
  // ΟΛΟ το χρονοδιάγραμμα (monthKeys/dayKeys), ανεξάρτητα από την επιλογή καταστημάτων.
  // Έτσι ο άξονας χρόνου και ο παρακάτω πίνακας KPI παραμένουν σταθεροί, και οι
  // επιμέρους καμπύλες ανά κατάστημα (παρακάτω) ευθυγραμμίζονται πάνω στον ίδιο άξονα.
  const monthMap = {};
  salesDailyF.forEach((r) => {
    if (!r.date) return;
    const mk = monthKey(r.date);
    if (!monthMap[mk]) monthMap[mk] = { tx: 0, net: 0, items: 0, dayKeys: new Set() };
    monthMap[mk].tx += r.transactions || 0;
    monthMap[mk].net += r.netSales || 0;
    monthMap[mk].items += r.itemCount || 0;
    if ((r.transactions || 0) > 0) monthMap[mk].dayKeys.add(r.date);
  });
  const monthKeys = Object.keys(monthMap).sort();
  const monthNet = monthKeys.map((k) => monthMap[k].net);
  const monthTx = monthKeys.map((k) => monthMap[k].tx);
  const monthAvgBasket = monthKeys.map((k) => (monthMap[k].tx ? monthMap[k].items / monthMap[k].tx : 0));
  // Μέσος όρος συναλλαγών ανά ημέρα = συναλλαγές / (ημέρες με πωλήσεις × καταστήματα που πούλησαν) δεν είναι εφικτό εδώ· χρησιμοποιούμε συναλλαγές / διακριτές ημέρες
  const monthAvgTxPerDay = monthKeys.map((k) => (monthMap[k].dayKeys.size ? monthMap[k].tx / monthMap[k].dayKeys.size : 0));
  const monthAvgTicket = monthKeys.map((k) => (monthMap[k].tx ? monthMap[k].net / monthMap[k].tx : 0));
  const netCoords = trendCoords(monthNet, trendChartWidth);
  const txCoords = trendCoords(monthTx, trendChartWidth);

  // Τάση ανά ημέρα (καθαρές πωλήσεις / συναλλαγές) — ίδια λογική με το μηνιαίο γράφημα,
  // αλλά με ένα σημείο ανά ημερομηνία. Το πλάτος του γραφήματος μεγαλώνει ανάλογα με τον
  // αριθμό ημερών ώστε να μη στριμώχνονται οι ετικέτες, μέσα σε οριζόντια scrollable θήκη.
  const dayMap = {};
  salesDailyF.forEach((r) => {
    if (!r.date) return;
    if (!dayMap[r.date]) dayMap[r.date] = { tx: 0, net: 0 };
    dayMap[r.date].tx += r.transactions || 0;
    dayMap[r.date].net += r.netSales || 0;
  });
  const allDayKeys = Object.keys(dayMap).sort();
  const defaultDayFrom = allDayKeys.length > 30 ? allDayKeys[allDayKeys.length - 30] : (allDayKeys[0] || '');
  const defaultDayTo = allDayKeys[allDayKeys.length - 1] || '';
  const effDayFrom = dayFrom || defaultDayFrom;
  const effDayTo = dayTo || defaultDayTo;
  const dayKeys = allDayKeys.filter((k) => k >= effDayFrom && k <= effDayTo);
  const dayNet = dayKeys.map((k) => dayMap[k].net);
  const dayTx = dayKeys.map((k) => dayMap[k].tx);
  // Χωράει στο πλάτος της κάρτας (χωρίς οριζόντιο scroll) εκτός αν οι μέρες είναι πάρα πολλές.
  const dayChartWidth = Math.max(360, Math.max(trendChartWidth - 4, dayKeys.length * 22));
  const dayLabelStep = Math.max(1, Math.ceil(dayKeys.length / Math.max(1, Math.floor(dayChartWidth / 48))));
  const dayNetCoords = trendCoords(dayNet, dayChartWidth);
  const dayTxCoords = trendCoords(dayTx, dayChartWidth);

  // --- Καμπύλες ανά κατάστημα (όταν ο χρήστης έχει επιλέξει 1+ καταστήματα) ---------
  // Μία καμπύλη Καθαρών Πωλήσεων ΑΝΑ επιλεγμένο κατάστημα, πάνω στον ΙΔΙΟ άξονα χρόνου
  // (monthKeys/dayKeys) και με ΚΟΙΝΗ κλίμακα (trendCoordsShared) ώστε να συγκρίνονται
  // οπτικά μεταξύ τους σωστά (χωρίς κάθε καμπύλη να κανονικοποιείται ξεχωριστά).
  const storeMonthNetMap = {}; // store -> { mk: net }
  const storeDayNetMap = {}; // store -> { date: net }
  const storeDayTxMap = {}; // store -> { date: συναλλαγές }
  salesDaily.forEach((r) => {
    if (!r.date || !r.store) return;
    if (!effectiveTrendSelectedStores.includes(r.store)) return;
    const mk = monthKey(r.date);
    if (!storeMonthNetMap[r.store]) storeMonthNetMap[r.store] = {};
    storeMonthNetMap[r.store][mk] = (storeMonthNetMap[r.store][mk] || 0) + (r.netSales || 0);
    if (!storeDayNetMap[r.store]) storeDayNetMap[r.store] = {};
    storeDayNetMap[r.store][r.date] = (storeDayNetMap[r.store][r.date] || 0) + (r.netSales || 0);
    if (!storeDayTxMap[r.store]) storeDayTxMap[r.store] = {};
    storeDayTxMap[r.store][r.date] = (storeDayTxMap[r.store][r.date] || 0) + (r.transactions || 0);
  });
  const storeMonthSeries = effectiveTrendSelectedStores.map((store, i) => ({
    store,
    color: STORE_TREND_COLORS[i % STORE_TREND_COLORS.length],
    values: monthKeys.map((mk) => (storeMonthNetMap[store] && storeMonthNetMap[store][mk]) || 0)
  }));
  const storeDaySeries = effectiveTrendSelectedStores.map((store, i) => ({
    store,
    color: STORE_TREND_COLORS[i % STORE_TREND_COLORS.length],
    values: dayKeys.map((dk) => (storeDayNetMap[store] && storeDayNetMap[store][dk]) || 0)
  }));
  const storeMonthAllValues = storeMonthSeries.flatMap((s) => s.values);
  const storeMonthLo = storeMonthAllValues.length ? Math.min(0, ...storeMonthAllValues) : 0;
  const storeMonthHi = storeMonthAllValues.length ? Math.max(...storeMonthAllValues) : 0;
  const storeMonthCoords = storeMonthSeries.map((s) => ({
    ...s,
    coords: trendCoordsShared(s.values, storeMonthLo, storeMonthHi, trendChartWidth)
  }));
  const storeDayAllValues = storeDaySeries.flatMap((s) => s.values);
  const storeDayLo = storeDayAllValues.length ? Math.min(0, ...storeDayAllValues) : 0;
  const storeDayHi = storeDayAllValues.length ? Math.max(...storeDayAllValues) : 0;
  const storeDayCoords = storeDaySeries.map((s) => ({
    ...s,
    coords: trendCoordsShared(s.values, storeDayLo, storeDayHi, dayChartWidth)
  }));
  const storeDayTxSeries = effectiveTrendSelectedStores.map((store, i) => ({
    store,
    color: STORE_TREND_COLORS[i % STORE_TREND_COLORS.length],
    values: dayKeys.map((dk) => (storeDayTxMap[store] && storeDayTxMap[store][dk]) || 0)
  }));
  const storeDayTxAll = storeDayTxSeries.flatMap((s) => s.values);
  const storeDayTxLo = storeDayTxAll.length ? Math.min(0, ...storeDayTxAll) : 0;
  const storeDayTxHi = storeDayTxAll.length ? Math.max(...storeDayTxAll) : 0;
  // Συναλλαγές: ΠΑΝΤΑ πορτοκαλί (ίδιο χρώμα με το aggregate)· τα καταστήματα ξεχωρίζουν με διαφορετικό στυλ γραμμής.
  const TX_DASHES = ['', '6,3', '2,3', '8,3,2,3', '1,3'];
  const storeDayTxCoords = storeDayTxSeries.map((s, i) => ({
    ...s,
    color: SALES_LINE_COLORS.tx,
    dash: TX_DASHES[i % TX_DASHES.length],
    coords: trendCoordsShared(s.values, storeDayTxLo, storeDayTxHi, dayChartWidth)
  }));

  // Top 5 προϊόντα + κατηγορίες: το Sales Analysis Report δίνει ΕΝΑ συγκεντρωτικό
  // σύνολο ανά προϊόν για ΟΛΗ την περίοδο που ζητήθηκε κατά την εξαγωγή (δεν έχει
  // per-row ημερομηνία μέσα στο αρχείο) — άρα δεν μπορεί να "σπάσει" σε ξεχωριστούς
  // ημερολογιακούς μήνες με αξιοπιστία. Δείχνουμε λοιπόν την πιο πρόσφατη παρτίδα ανά
  // κατάστημα ως ΕΝΑ ενιαίο μπλοκ, με τίτλο ακριβώς την περίοδο που δηλώνει το ίδιο το
  // αρχείο (π.χ. "01/05/2026 – 25/07/2026") — τίμιο ως προς το τι πραγματικά ξέρουμε.
  const latestBatchByStore = latestBatchUploadedAtByStore(salesProducts);
  const currentProducts = salesProducts.filter((p) => p.uploadedAt === latestBatchByStore[p.store]);
  // Ίδιο φίλτρο καταστημάτων (effectiveTrendSelectedStores, από την επιλογή πάνω-πάνω
  // στην κάρτα Πωλήσεις) εφαρμόζεται και σε όλα τα breakdown blocks παρακάτω — Πωλήσεις
  // ανά Κατηγορία, Top20/Worst20 (απλό + ανά κατηγορία + μέση ημερήσια πώληση), Πωλήσεις
  // Τεμάχια ανά Κατηγορία/Μήνα. Όταν είναι επιλεγμένα 1+ καταστήματα, αυτά τα blocks
  // δείχνουν δεδομένα ΜΟΝΟ για αυτά· χωρίς επιλογή, παραμένουν αθροιστικά όπως πριν.
  const currentProductsForBreakdown = effectiveTrendSelectedStores.length
    ? currentProducts.filter((p) => effectiveTrendSelectedStores.includes(p.store))
    : currentProducts;

  // Μερικές φορές το Sales Analysis Report περιέχει το ΙΔΙΟ προϊόν δύο φορές με το ίδιο
  // όνομα — μία με τη σωστή κατηγορία (Cat1) και μία "φάντασμα" γραμμή χωρίς κατηγορία
  // (π.χ. λόγω ασυμφωνίας ονόματος ανάμεσα στα φύλλα "Summary"/"Details" του αρχείου).
  // Χωρίς διόρθωση, το ίδιο προϊόν θα εμφανιζόταν σε ΔΥΟ διαφορετικές κατηγορίες στο
  // "Top 20 ανά Κατηγορία" (η μία "Χωρίς κατηγορία"), κόβοντας τεχνητά την ποσότητά του
  // σε δύο κομμάτια. Φτιάχνουμε ένα "όνομα -> πραγματική κατηγορία" ευρετήριο (η πρώτη
  // μη-κενή κατηγορία που βρίσκουμε για κάθε όνομα) και το χρησιμοποιούμε παντού
  // αντί να διαβάζουμε το p.cat1 απευθείας.
  const canonicalCat1ByName = {};
  currentProducts.forEach((p) => {
    const name = p.productName || '—';
    if (p.cat1 && !canonicalCat1ByName[name]) canonicalCat1ByName[name] = p.cat1;
  });
  // Αν το τελευταίο αρχείο ήρθε χωρίς κατηγορία, παίρνουμε την κατηγορία από
  // προηγούμενα αρχεία (το πιο πρόσφατο που την είχε), με αντιστοίχιση ονόματος.
  [...salesProducts]
    .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
    .forEach((p) => {
      const name = p.productName || '—';
      if (p.cat1 && !canonicalCat1ByName[name]) canonicalCat1ByName[name] = p.cat1;
    });
  // Τελευταίο fallback: η κατηγορία από τη λίστα Προϊόντων (αντιστοίχιση με όνομα / barcode / item code).
  const productCatLookup = {};
  const normKey = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  allProducts.forEach((pr) => {
    const cat = pr.categoryEn || pr.categoryGr || '';
    if (!cat) return;
    [pr.descriptionGr, pr.descriptionEn, pr.descriptionErp, pr.itemCode, pr.barcode, ...(pr.barcodes || [])]
      .map(normKey)
      .filter(Boolean)
      .forEach((k) => { if (!productCatLookup[k]) productCatLookup[k] = cat; });
  });
  function resolvedCat1(p) {
    return (
      canonicalCat1ByName[p.productName || '—'] ||
      p.cat1 ||
      productCatLookup[normKey(p.productName)] ||
      productCatLookup[normKey(p.itemCode)] ||
      productCatLookup[normKey(p.scancode)] ||
      ''
    );
  }

  // F.C. % (Food Cost) = Κόστος / Καθ. Τζίρος × 100, από το ίδιο Sales Analysis Report
  // (στήλες Cost / netRevenue, ήδη σε αθροίσματα — ο λόγος τους ισούται με τον λόγο
  // κόστους/τιμής ανά μονάδα, ίδιος τύπος με το computeFC() του ProductsView.jsx).
  const fcTotalCost = currentProductsForBreakdown.reduce((s, p) => s + (p.cost || 0), 0);
  const fcTotalRevenue = currentProductsForBreakdown.reduce((s, p) => s + (p.netRevenue || 0), 0);
  const fcPct = fcTotalRevenue ? (fcTotalCost / fcTotalRevenue) * 100 : 0;

  const fcByStoreMap = {};
  currentProductsForBreakdown.forEach((p) => {
    const store = p.store || '—';
    if (!fcByStoreMap[store]) fcByStoreMap[store] = { cost: 0, revenue: 0 };
    fcByStoreMap[store].cost += p.cost || 0;
    fcByStoreMap[store].revenue += p.netRevenue || 0;
  });
  // Ημέρες λειτουργίας: ημερολογιακές ημέρες από την ΠΡΩΤΗ ημέρα πώλησης του σημείου (πρώτη
  // ημερομηνία με συναλλαγές) έως την τελευταία ημερομηνία δεδομένων του (συμπεριλαμβανομένων).
  const operatingByStore = {};
  salesDaily.forEach((r) => {
    if (!r.store || !r.date) return;
    const d = String(r.date).slice(0, 10);
    const o = operatingByStore[r.store] || (operatingByStore[r.store] = { first: '', last: '' });
    if (!o.last || d > o.last) o.last = d;
    if ((r.transactions || 0) > 0 && (!o.first || d < o.first)) o.first = d;
  });
  const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000) + 1;
  // Μ.Ο. τζίρου ανά ημέρα: καθημερινές vs Σαββατοκύριακα & αργίες, ανά κατάστημα.
  const splitByStore = {};
  salesDailyF.forEach((r) => {
    if (!r.date || !((r.transactions || 0) > 0)) return;
    const st = r.store || '—';
    const g = splitByStore[st] || (splitByStore[st] = { wd: { net: 0, days: new Set() }, off: { net: 0, days: new Set() } });
    const k = isOffDay(r.date) ? 'off' : 'wd';
    g[k].net += r.netSales || 0;
    g[k].days.add(r.date);
  });
  const salesByStoreList = Array.from(new Set([...Object.keys(salesByStoreMap), ...Object.keys(fcByStoreMap)]))
    .map((store) => {
      const sp = splitByStore[store] || { wd: { net: 0, days: new Set() }, off: { net: 0, days: new Set() } };
      const op = operatingByStore[store];
      const s = salesByStoreMap[store] || { tx: 0, net: 0, items: 0, days: new Set() };
      const f = fcByStoreMap[store] || { cost: 0, revenue: 0 };
      return {
        store,
        opDays: op && op.first ? dayDiff(op.first, op.last) : null,
        opFrom: op && op.first ? op.first : '',
        net: s.net,
        tx: s.tx,
        avgTicket: s.tx ? s.net / s.tx : 0,
        avgBasket: s.tx ? s.items / s.tx : 0,
        avgTxPerDay: s.days.size ? s.tx / s.days.size : 0,
        avgNetPerDay: s.days.size ? s.net / s.days.size : 0,
        avgNetWd: sp.wd.days.size ? sp.wd.net / sp.wd.days.size : null,
        avgNetOff: sp.off.days.size ? sp.off.net / sp.off.days.size : null,
        wdDays: sp.wd.days.size,
        offDays: sp.off.days.size,
        fcRevenue: f.revenue,
        fcPct: f.revenue ? (f.cost / f.revenue) * 100 : null
      };
    })
    .sort((a, b) => b.net - a.net);

  // Γραμμή «Σύνολο»: αθροίσματα όλων των σημείων. Οι μέσοι όροι ανά ημέρα αθροίζονται (= μέσος
  // ημερήσιος τζίρος/συναλλαγές όλων των σημείων μαζί)· Μ.Ο. συναλλαγής/καλαθιού και F.C. είναι σταθμισμένοι.
  const sumKey = (k) => salesByStoreList.reduce((a, s) => a + (s[k] || 0), 0);
  const salesTotals = (() => {
    const tx = sumKey('tx'), net = sumKey('net');
    const items = salesByStoreList.reduce((a, s) => a + (s.avgBasket || 0) * (s.tx || 0), 0);
    const fcRev = sumKey('fcRevenue');
    const fcCost = salesByStoreList.reduce((a, s) => a + (s.fcRevenue && s.fcPct != null ? (s.fcPct / 100) * s.fcRevenue : 0), 0);
    return {
      net, tx,
      avgTxPerDay: sumKey('avgTxPerDay'),
      avgNetPerDay: sumKey('avgNetPerDay'),
      avgNetWd: salesByStoreList.some((s) => s.avgNetWd != null) ? sumKey('avgNetWd') : null,
      avgNetOff: salesByStoreList.some((s) => s.avgNetOff != null) ? sumKey('avgNetOff') : null,
      avgTicket: tx ? net / tx : 0,
      avgBasket: tx ? items / tx : 0,
      fcRevenue: fcRev,
      fcPct: fcRev ? (fcCost / fcRev) * 100 : null
    };
  })();

  // Κινήσεις «Coffee»: γραμμές με όνομα/scancode/κατηγορία Coffee|Καφές στην τελευταία παρτίδα Sales Analysis ανά κατάστημα.
  const isCoffeeRow = (p) => /coffee|καφ/i.test(`${p.productName || ''} ${p.scancode || ''} ${p.cat1 || ''}`);
  // Το σύστημα βγάζει ΜΙΑ γραμμή «Coffee» με διαφορετικές τιμές· το κόστος είναι μέσος όρος ανά τεμάχιο.
  // Αν το αρχείο έχει κόστος 0 (π.χ. ανέβηκε πριν οριστεί), χρησιμοποιούμε τον μέσο όρο ανά τεμάχιο.
  const COFFEE_AVG_UNIT_COST = 0.39;
  let coffeeCostEstimated = false;
  const coffeeRows = currentProductsForBreakdown.filter(isCoffeeRow).map((p) => {
    if ((p.cost || 0) > 0) return p;
    coffeeCostEstimated = true;
    return { ...p, cost: (p.sold || 0) * COFFEE_AVG_UNIT_COST };
  });
  const coffeeSold = coffeeRows.reduce((a, p) => a + (p.sold || 0), 0);
  const coffeeNet = coffeeRows.reduce((a, p) => a + (p.netRevenue || 0), 0);
  const coffeeCost = coffeeRows.reduce((a, p) => a + (p.cost || 0), 0);
  const coffeeProfit = coffeeNet - coffeeCost;
  const coffeeFc = coffeeNet ? (coffeeCost / coffeeNet) * 100 : 0;
  const coffeeShare = fcTotalRevenue ? (coffeeNet / fcTotalRevenue) * 100 : 0;
  const coffeeByStoreMap = {};
  coffeeRows.forEach((p) => {
    const k = p.store || '—';
    if (!coffeeByStoreMap[k]) coffeeByStoreMap[k] = { sold: 0, net: 0, cost: 0 };
    coffeeByStoreMap[k].sold += p.sold || 0;
    coffeeByStoreMap[k].net += p.netRevenue || 0;
    coffeeByStoreMap[k].cost += p.cost || 0;
  });
  const coffeeByStore = Object.entries(coffeeByStoreMap).sort((a, b) => b[1].net - a[1].net);
  const coffeeProducts = [...coffeeRows].sort((a, b) => (b.netRevenue || 0) - (a.netRevenue || 0));

  // Εκπτώσεις / Promo: από το πεδίο discount του Sales Analysis (τελευταία παρτίδα ανά κατάστημα).
  // Επιλογή διαστήματος: οι αναφορές είναι αθροιστικές (από 01/05 μέχρι την ημερομηνία κάθε upload),
  // άρα το διάστημα [από, έως] προκύπτει ως διαφορά δύο αναφορών και προσαρμόζεται στις ημερομηνίες τους.
  const isoFromLabel = (label, which) => {
    const m = [...String(label || '').matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)];
    if (!m.length) return '';
    const x = which === 'first' ? m[0] : m[m.length - 1];
    return `${x[3]}-${x[2]}-${x[1]}`;
  };
  const isoToGr = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
  const isoNextDay = (iso) => new Date(new Date(iso + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  const promoBatches = {};
  salesProducts.forEach((p) => {
    const st = p.store || '—';
    const bk = p.batchId || p.uploadedAt;
    if (!promoBatches[st]) promoBatches[st] = {};
    if (!promoBatches[st][bk]) promoBatches[st][bk] = { start: isoFromLabel(p.periodLabel, 'first'), end: isoFromLabel(p.periodLabel, 'last'), uploadedAt: p.uploadedAt, rows: [] };
    promoBatches[st][bk].rows.push(p);
  });
  const promoAllBatches = Object.values(promoBatches).flatMap((o) => Object.values(o));
  // Coffee ανά ημέρα: οι αναφορές είναι αθροιστικές, άρα η διαφορά δύο διαδοχικών αναφορών δίνει τις πωλήσεις της περιόδου.
  // Όπου λείπει ημερήσια αναφορά, η γραμμή καλύπτει όλο το διάστημα (π.χ. 17–18/10).
  const COFFEE_DAILY_FROM = '2026-10-16';
  const coffeeDaily = (() => {
    const out = [];
    const stores = effectiveTrendSelectedStores.length ? effectiveTrendSelectedStores : Object.keys(promoBatches);
    stores.forEach((st) => {
      const all = Object.values(promoBatches[st] || {}).filter((b) => b.end && b.start);
      if (!all.length) return;
      const minStart = all.map((b) => b.start).sort()[0];
      const byEnd = {};
      all.filter((b) => b.start === minStart).forEach((b) => {
        if (!byEnd[b.end] || new Date(b.uploadedAt) > new Date(byEnd[b.end].uploadedAt)) byEnd[b.end] = b;
      });
      const ends = Object.keys(byEnd).sort();
      const snap = {};
      ends.forEach((e) => {
        const rows = byEnd[e].rows.filter(isCoffeeRow);
        snap[e] = { sold: rows.reduce((a, r) => a + (r.sold || 0), 0), net: rows.reduce((a, r) => a + (r.netRevenue || 0), 0) };
      });
      const last = ends[ends.length - 1];
      if (!last || last < COFFEE_DAILY_FROM) return;
      const before = ends.filter((e) => e < COFFEE_DAILY_FROM);
      let prevEnd = before.length ? before[before.length - 1] : null;
      for (let d = COFFEE_DAILY_FROM; d <= last; d = isoNextDay(d)) {
        if (snap[d]) {
          const pv = prevEnd ? snap[prevEnd] : { sold: 0, net: 0 };
          out.push({ store: st, date: d, sold: snap[d].sold - pv.sold, net: snap[d].net - pv.net, includesPrev: !!prevEnd && isoNextDay(prevEnd) < d });
          prevEnd = d;
        } else {
          out.push({ store: st, date: d, missing: true });
        }
      }
    });
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.store.localeCompare(b.store, 'el'));
  })();
  const coffeeDailyStores = Array.from(new Set(coffeeDaily.filter((r) => !r.missing && (r.sold || 0) > 0).map((r) => r.store))).sort((x, y) => x.localeCompare(y, 'el'));
  const COFFEE_WD = [0, 1, 2, 3, 4, 5, 6].map((i) => t('x2_wd_' + i));
  const coffeeDayLabel = (r) => isoToGr(r.date) + (r.includesPrev ? ' *' : '');
  const coffeeDailyHasGap = coffeeDaily.some((r) => r.includesPrev || r.missing);
  const eur2 = (n) => '€' + (Number(n) || 0).toFixed(2).replace('.', ',');
  const promoMinDate = promoAllBatches.map((b) => b.start).filter(Boolean).sort()[0] || '';
  const promoMaxDate = promoAllBatches.map((b) => b.end).filter(Boolean).sort().slice(-1)[0] || '';
  const promoRangeActive = !!(promoFrom || promoTo);
  // Τοπική επιλογή καταστήματος μέσα στην κάρτα Εκπτώσεις (υπερισχύει της επιλογής πάνω στην κάρτα Πωλήσεις).
  const promoStoreEff = trendStoreOptions.includes(promoStore) ? promoStore : '';
  const promoStoresSel = promoStoreEff ? [promoStoreEff] : effectiveTrendSelectedStores;
  let promoSourceRows = promoStoreEff ? currentProducts.filter((p) => p.store === promoStoreEff) : currentProductsForBreakdown;
  let promoEffStart = '';
  let promoEffEnd = '';
  if (promoRangeActive) {
    promoSourceRows = [];
    const stores = promoStoresSel.length ? promoStoresSel : Object.keys(promoBatches);
    stores.forEach((st) => {
      const bs = Object.values(promoBatches[st] || {})
        .filter((b) => b.end)
        .sort((a, b) => a.end.localeCompare(b.end) || new Date(a.uploadedAt) - new Date(b.uploadedAt));
      const toLim = promoTo || '9999-12-31';
      const eb = bs.filter((b) => b.end <= toLim).slice(-1)[0];
      if (!eb) return;
      const sb = promoFrom ? bs.filter((b) => b.end < promoFrom).slice(-1)[0] : undefined;
      if (sb && sb.end >= eb.end) return;
      const agg = (rows) => {
        const m = {};
        rows.forEach((r) => {
          const k = r.productName || '—';
          if (!m[k]) m[k] = { productName: k, store: st, cat1: '', scancode: r.scancode, discount: 0, totalPrice: 0, sold: 0 };
          if (r.cat1 && !m[k].cat1) m[k].cat1 = r.cat1;
          m[k].discount += r.discount || 0;
          m[k].totalPrice += r.totalPrice || 0;
          m[k].sold += r.sold || 0;
        });
        return m;
      };
      const E = agg(eb.rows);
      const S = sb ? agg(sb.rows) : {};
      Object.keys(E).forEach((k) => {
        promoSourceRows.push({
          ...E[k],
          discount: E[k].discount - (S[k] ? S[k].discount : 0),
          totalPrice: E[k].totalPrice - (S[k] ? S[k].totalPrice : 0),
          sold: E[k].sold - (S[k] ? S[k].sold : 0)
        });
      });
      const st0 = sb ? isoNextDay(sb.end) : eb.start;
      if (st0 && (!promoEffStart || st0 < promoEffStart)) promoEffStart = st0;
      if (!promoEffEnd || eb.end > promoEffEnd) promoEffEnd = eb.end;
    });
  }
  // Ημέρες με έκπτωση (από τις ημερήσιες πωλήσεις: πεδίο discount ανά ημέρα/κατάστημα).
  const promoDayRowsAll = (promoStoreEff ? salesDaily.filter((r) => r.store === promoStoreEff) : salesDailyF).filter((r) => r.date && (!promoFrom || r.date >= promoFrom) && (!promoTo || r.date <= promoTo));
  const promoDays = promoDayRowsAll
    .filter((r) => (r.discount || 0) > 0.005)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.store).localeCompare(String(b.store), 'el'));
  const promoDaysDistinct = new Set(promoDays.map((r) => r.date)).size;
  const promoDaysAllDistinct = new Set(promoDayRowsAll.filter((r) => (r.transactions || 0) > 0).map((r) => r.date)).size;
  // Υπενθύμιση αναφορών: για καθαρό F.C. Καθημερινών/Σαβ-κων χρειάζονται αναφορές Sales Analysis
  // (από την αρχή της περιόδου) με λήξη κάθε Παρασκευή και κάθε Κυριακή, και όχι πολύ παλιά τελευταία αναφορά.
  const reportGaps = (() => {
    const todayISO = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const addDays = (iso, n) => new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
    const yesterday = addDays(todayISO, -1);
    // τελευταία ολοκληρωμένη Κυριακή (≤ χθες)
    let sun = yesterday;
    while (new Date(sun + 'T00:00:00Z').getUTCDay() !== 0) sun = addDays(sun, -1);
    const out = [];
    Object.keys(promoBatches).forEach((st) => {
      const sales = salesDaily.filter((r) => (r.store || '—') === st && (r.transactions || 0) > 0).map((r) => r.date).sort();
      if (!sales.length) return;
      const firstSale = sales[0];
      const lastSale = sales[sales.length - 1];
      if (lastSale < addDays(todayISO, -14)) return; // ανενεργό κατάστημα
      const bs = Object.values(promoBatches[st]).filter((b) => b.end && b.start);
      if (!bs.length) return;
      const minStart = bs.map((b) => b.start).sort()[0];
      const ends = new Set(bs.filter((b) => b.start === minStart).map((b) => b.end));
      const lastEnd = [...ends].sort().slice(-1)[0];
      const missing = [];
      // Ημερήσια υπενθύμιση: κάθε μέρα των τελευταίων 14 με πωλήσεις πρέπει να έχει αναφορά με λήξη εκείνη την ημέρα.
      const salesDays = new Set(sales);
      const wdn = [0, 1, 2, 3, 4, 5, 6].map((i) => t('x2_wd_' + i));
      for (let k = 0; k < 14; k++) {
        const d = addDays(yesterday, -k);
        if (d < firstSale || !salesDays.has(d)) continue;
        if (!ends.has(d)) missing.push({ date: d, kind: wdn[new Date(d + 'T00:00:00Z').getUTCDay()] });
      }
      const stale = lastEnd < addDays(todayISO, -3);
      if (stale || missing.length) out.push({ store: st, lastEnd, stale, missing: missing.sort((a, b) => a.date.localeCompare(b.date)) });
    });
    return out.sort((a, b) => a.store.localeCompare(b.store, 'el'));
  })();
  const renderGaps = () => reportGaps.length === 0 ? null : (
    <details open style={{ marginBottom: 14, background: '#fff8e8', border: '1px solid #f0d9a0', borderRadius: 10, padding: '10px 14px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#8a5a00' }}>
        <Icon name="alert" /> {t('d_gaps_title')} ({reportGaps.reduce((a, g) => a + g.missing.length + (g.stale ? 1 : 0), 0)})
      </summary>
      <p style={{ fontSize: 12, color: '#6b7684', margin: '8px 0' }}>{t('d_gaps_how')}</p>
      {reportGaps.map((g) => (
        <div key={g.store} style={{ fontSize: 12.5, color: '#3a4353', marginBottom: 6 }}>
          <b>{g.store}</b>
          {g.stale && <div>{t('d_gaps_stale')} {g.lastEnd.split('-').reverse().join('/')}</div>}
          {g.missing.length > 0 && (
            <div>{t('d_gaps_missing')} {g.missing.slice().sort((a, b) => a.date.localeCompare(b.date)).map((m) => `${m.date.split('-').reverse().join('/')} (${m.kind})`).join(', ')}</div>
          )}
        </div>
      ))}
    </details>
  );
  const promoRows = promoSourceRows.filter((p) => (p.discount || 0) > 0.005);
  const promoDiscount = promoRows.reduce((a, p) => a + (p.discount || 0), 0);
  const promoGross = promoSourceRows.reduce((a, p) => a + (p.totalPrice || 0), 0);
  const promoPct = promoGross ? (promoDiscount / promoGross) * 100 : 0;
  const promoByCatMap = {};
  const promoByStoreMap = {};
  promoRows.forEach((p) => {
    const c = resolvedCat1(p) || '—';
    if (!promoByCatMap[c]) promoByCatMap[c] = { disc: 0, lines: 0 };
    promoByCatMap[c].disc += p.discount || 0;
    promoByCatMap[c].lines += 1;
    const st = p.store || '—';
    if (!promoByStoreMap[st]) promoByStoreMap[st] = { disc: 0, lines: 0, gross: 0 };
    promoByStoreMap[st].disc += p.discount || 0;
    promoByStoreMap[st].lines += 1;
  });
  promoSourceRows.forEach((p) => {
    const st = p.store || '—';
    if (promoByStoreMap[st]) promoByStoreMap[st].gross += p.totalPrice || 0;
  });
  const promoByCat = Object.entries(promoByCatMap).sort((a, b) => b[1].disc - a[1].disc);
  const promoByStore = Object.entries(promoByStoreMap).sort((a, b) => b[1].disc - a[1].disc);
  const promoTopProducts = [...promoRows].sort((a, b) => (b.discount || 0) - (a.discount || 0)).slice(0, 10);

  const productTotals = {};
  const categoryTotals = {};
  const categoryQty = {};
  let periodStart = null;
  let periodEnd = null;
  currentProductsForBreakdown.forEach((p) => {
    const name = p.productName || '—';
    if (!productTotals[name]) productTotals[name] = { sold: 0, netRevenue: 0 };
    productTotals[name].sold += p.sold || 0;
    productTotals[name].netRevenue += p.netRevenue || 0;

    const cat = resolvedCat1(p) || t('d_category_uncategorized_label');
    categoryTotals[cat] = (categoryTotals[cat] || 0) + (p.netRevenue || 0);
    categoryQty[cat] = (categoryQty[cat] || 0) + (p.sold || 0);

    const label = p.periodLabel || '';
    const matches = [...label.matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)];
    if (matches.length) {
      const first = matches[0];
      const last = matches[matches.length - 1];
      const firstText = `${first[1]}/${first[2]}/${first[3]}`;
      const firstDate = new Date(`${first[3]}-${first[2]}-${first[1]}`);
      const lastText = `${last[1]}/${last[2]}/${last[3]}`;
      const lastDate = new Date(`${last[3]}-${last[2]}-${last[1]}`);
      if (!periodStart || firstDate < periodStart.date) periodStart = { date: firstDate, text: firstText };
      if (!periodEnd || lastDate > periodEnd.date) periodEnd = { date: lastDate, text: lastText };
    }
  });
  const periodRangeText = periodStart && periodEnd
    ? (periodStart.text === periodEnd.text ? periodStart.text : `${periodStart.text} – ${periodEnd.text}`)
    : '';

  const productTotalsList = Object.entries(productTotals).map(([name, v]) => ({ name, ...v }));
  const topProducts = [...productTotalsList].sort((a, b) => b.sold - a.sold).slice(0, 20);
  const worstProducts = [...productTotalsList].sort((a, b) => a.sold - b.sold).slice(0, 20);
  const categoryBreakdown = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const categoryMax = categoryBreakdown.length ? categoryBreakdown[0][1] : 1;

  // Top 20 / Χειρότερα 20 ΜΕΣΑ σε κάθε κατηγορία (ποσότητα) — πάνω στα ίδια
  // currentProducts (πιο πρόσφατη παρτίδα ανά κατάστημα) που χρησιμοποιεί ήδη το
  // παραπάνω flat Top20/Worst20 block, ομαδοποιημένα κατά Cat1.
  const categoryProductTotals = {};
  currentProductsForBreakdown.forEach((p) => {
    const cat = resolvedCat1(p) || t('d_category_uncategorized_label');
    const name = p.productName || '—';
    if (!categoryProductTotals[cat]) categoryProductTotals[cat] = {};
    categoryProductTotals[cat][name] = (categoryProductTotals[cat][name] || 0) + (p.sold || 0);
  });
  const categoryTopWorst20 = Object.entries(categoryProductTotals)
    .map(([cat, totals]) => {
      const list = Object.entries(totals).map(([name, sold]) => ({ name, sold }));
      const top20 = [...list].sort((a, b) => b.sold - a.sold).slice(0, 20);
      const topNames = new Set(top20.map((p) => p.name));
      const worst20 = [...list].filter((p) => !topNames.has(p.name)).sort((a, b) => a.sold - b.sold).slice(0, 20);
      const categoryTotal = list.reduce((s, p) => s + p.sold, 0);
      return { cat, top20, worst20, categoryTotal };
    })
    .sort((a, b) => b.categoryTotal - a.categoryTotal);

  // --- Top20/Worst20 ΜΕ ΒΑΣΗ ΤΗ ΜΕΣΗ ΗΜΕΡΗΣΙΑ ΠΩΛΗΣΗ (ημέρες "ενεργό") ---------
  // Το Sales Analysis Report δεν έχει per-day γραμμές ανά προϊόν, μόνο ένα σύνολο
  // ανά batch/period. Ορίζουμε λοιπόν "ενεργή" ημέρα ενός προϊόντος ως κάθε ημέρα
  // μέσα στο period του batch όπου το προϊόν είχε sold > 0.
  // ΣΗΜΑΝΤΙΚΟ: χρησιμοποιούμε ΜΟΝΟ currentProducts (το πιο πρόσφατο batch ανά
  // κατάστημα — ίδιο dedup με το flat Top20/Worst20 παραπάνω), ΟΧΙ όλο το ιστορικό
  // salesProducts. Τα Sales Analysis Reports είναι συνήθως ΣΩΡΕΥΤΙΚΑ (κάθε νέο
  // ανέβασμα ξανακαλύπτει όλη την περίοδο από την αρχή) — αν χρησιμοποιούσαμε όλα
  // τα ιστορικά batches, οι επικαλυπτόμενες περίοδοι θα μετρούσαν τις ίδιες
  // πωλήσεις πολλαπλές φορές και θα φούσκωναν τους αριθμούς.
  function extractPeriodRange(label) {
    const matches = [...String(label || '').matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)];
    if (!matches.length) return null;
    const first = matches[0];
    const last = matches[matches.length - 1];
    const start = new Date(`${first[3]}-${first[2]}-${first[1]}T00:00:00`);
    const end = new Date(`${last[3]}-${last[2]}-${last[1]}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return null;
    return { start, end };
  }

  const activeDaysByProduct = {}; // name -> Set('yyyy-mm-dd')
  const soldByProductAllTime = {}; // name -> σύνολο πωλήσεων στις ενεργές ημέρες
  const activeDaysByCategoryProduct = {}; // cat -> name -> Set
  const soldByCategoryProduct = {}; // cat -> name -> σύνολο

  currentProductsForBreakdown.forEach((p) => {
    if (!(p.sold > 0)) return;
    const range = extractPeriodRange(p.periodLabel);
    if (!range) return;
    const name = p.productName || '—';
    const cat = resolvedCat1(p) || t('d_category_uncategorized_label');

    if (!activeDaysByProduct[name]) activeDaysByProduct[name] = new Set();
    soldByProductAllTime[name] = (soldByProductAllTime[name] || 0) + (p.sold || 0);

    if (!activeDaysByCategoryProduct[cat]) activeDaysByCategoryProduct[cat] = {};
    if (!activeDaysByCategoryProduct[cat][name]) activeDaysByCategoryProduct[cat][name] = new Set();
    if (!soldByCategoryProduct[cat]) soldByCategoryProduct[cat] = {};
    soldByCategoryProduct[cat][name] = (soldByCategoryProduct[cat][name] || 0) + (p.sold || 0);

    const cursor = new Date(range.start);
    while (cursor <= range.end) {
      const iso = cursor.toISOString().slice(0, 10);
      activeDaysByProduct[name].add(iso);
      activeDaysByCategoryProduct[cat][name].add(iso);
      cursor.setDate(cursor.getDate() + 1);
    }
  });

  const dailyRateList = Object.keys(activeDaysByProduct).map((name) => {
    const activeDays = activeDaysByProduct[name].size;
    const sold = soldByProductAllTime[name] || 0;
    return { name, activeDays, sold, rate: activeDays ? sold / activeDays : 0 };
  });
  const topByDailyRate = [...dailyRateList].sort((a, b) => b.rate - a.rate).slice(0, 20);
  const worstByDailyRate = [...dailyRateList].sort((a, b) => a.rate - b.rate).slice(0, 20);

  const categoryDailyRateTopWorst20 = Object.entries(activeDaysByCategoryProduct)
    .map(([cat, byName]) => {
      const list = Object.entries(byName).map(([name, daysSet]) => {
        const activeDays = daysSet.size;
        const sold = soldByCategoryProduct[cat][name] || 0;
        return { name, activeDays, sold, rate: activeDays ? sold / activeDays : 0 };
      });
      const top20 = [...list].sort((a, b) => b.rate - a.rate).slice(0, 20);
      const topNames = new Set(top20.map((p) => p.name));
      const worst20 = [...list].filter((p) => !topNames.has(p.name)).sort((a, b) => a.rate - b.rate).slice(0, 20);
      const categoryTotal = list.reduce((s, p) => s + p.sold, 0);
      return { cat, top20, worst20, categoryTotal };
    })
    .sort((a, b) => b.categoryTotal - a.categoryTotal);

  // --- Πωλήσεις (τεμάχια) ανά Κατηγορία, ανά ΜΗΝΑ (01–31) ---------------------
  // Το Sales Analysis Report δίνει ένα σύνολο ανά batch/period (όχι per-day). Στην
  // πράξη οι περίοδοι που ανεβάζει ο χρήστης καλύπτουν συχνά πάνω από έναν μήνα
  // (π.χ. 01/05–27/07), οπότε δεν υπάρχει καθόλου "καθαρό" μηνιαίο batch να δείξουμε
  // — αυτό δοκιμάστηκε και δεν επέστρεφε τίποτα. Αντ' αυτού, καταμερίζουμε (prorate)
  // το σύνολο κάθε προϊόντος ΑΝΑΛΟΓΙΚΑ στους μήνες που καλύπτει η περίοδός του, με
  // βάση το πλήθος ημερών που πέφτουν σε κάθε μήνα (π.χ. αν η περίοδος έχει 88 μέρες
  // και 27 απ' αυτές είναι μέσα στον Ιούλιο, ο Ιούλιος παίρνει 27/88 του συνόλου).
  // Αυτό δίνει μια λογική εκτίμηση ανά μήνα (υποθέτοντας σταθερό ρυθμό πωλήσεων μέσα
  // στην περίοδο) αντί για μηδενικά ή ολόκληρο το σύνολο σε έναν μήνα. Χρησιμοποιούμε
  // ΜΟΝΟ currentProducts (πιο πρόσφατο batch ανά κατάστημα) ώστε να μη διπλομετρηθούν
  // σωρευτικά reports.
  function daysBetweenInclusive(a, b) {
    return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
  }
  const monthCategoryQty = {}; // monthKey -> { cat -> qty }
  const monthCategoryProductQty = {}; // monthKey -> { cat -> { productName -> qty } }
  const monthPeriodTexts = {}; // monthKey -> Set(periodText) — για το hint
  // ΠΡΑΓΜΑΤΙΚΕΣ μηνιαίες ποσότητες: οι αναφορές είναι αθροιστικές (από την αρχή μέχρι τη λήξη τους),
  // άρα η διαφορά δύο αναφορών δίνει ακριβώς τις πωλήσεις του ενδιάμεσου διαστήματος. Για κάθε μήνα:
  // τέλος = η τελευταία αναφορά με λήξη ≤ τελευταία μέρα του μήνα, αρχή = η τελευταία αναφορά με λήξη
  // ≤ τελευταία μέρα του προηγούμενου μήνα (αν δεν υπάρχει, ξεκινά από το μηδέν). Το πραγματικό
  // διάστημα φαίνεται δίπλα στον μήνα (αν δεν υπάρχει αναφορά ακριβώς στο τέλος του μήνα, είναι μικρότερο).
  const addDaysISO = (iso, n) => new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
  const shortGr = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
  const mStores = effectiveTrendSelectedStores.length ? effectiveTrendSelectedStores : Object.keys(promoBatches);
  mStores.forEach((st) => {
    const all = Object.values(promoBatches[st] || {}).filter((b) => b.end && b.start);
    if (!all.length) return;
    const minStart = all.map((b) => b.start).sort()[0];
    const byEnd = {};
    all
      .filter((b) => b.start === minStart)
      .sort((a, b) => a.end.localeCompare(b.end) || new Date(a.uploadedAt) - new Date(b.uploadedAt))
      .forEach((b) => { byEnd[b.end] = b; });
    const ends = Object.keys(byEnd).sort();
    if (!ends.length) return;
    const aggRows = (b) => {
      const m = {};
      b.rows.forEach((r) => {
        const k = r.productName || '—';
        if (!m[k]) m[k] = { sold: 0, cat: '' };
        m[k].sold += r.sold || 0;
        const c = resolvedCat1(r);
        if (c && !m[k].cat) m[k].cat = c;
      });
      return m;
    };
    let [y, mo] = minStart.slice(0, 7).split('-').map(Number);
    const lastMonthKey = ends[ends.length - 1].slice(0, 7);
    for (;;) {
      const mk = `${y}-${String(mo).padStart(2, '0')}`;
      if (mk > lastMonthKey) break;
      const monthLast = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
      const prevLast = new Date(Date.UTC(y, mo - 1, 0)).toISOString().slice(0, 10);
      const eEnd = ends.filter((e) => e <= monthLast).slice(-1)[0];
      const sEnd = ends.filter((e) => e <= prevLast).slice(-1)[0];
      if (eEnd && (!sEnd || eEnd > sEnd)) {
        const E = aggRows(byEnd[eEnd]);
        const S = sEnd ? aggRows(byEnd[sEnd]) : {};
        Object.keys(E).forEach((name) => {
          const q = E[name].sold - (S[name] ? S[name].sold : 0);
          if (!(q > 0)) return;
          const cat = E[name].cat || t('d_category_uncategorized_label');
          if (!monthCategoryQty[mk]) monthCategoryQty[mk] = {};
          monthCategoryQty[mk][cat] = (monthCategoryQty[mk][cat] || 0) + q;
          if (!monthCategoryProductQty[mk]) monthCategoryProductQty[mk] = {};
          if (!monthCategoryProductQty[mk][cat]) monthCategoryProductQty[mk][cat] = {};
          monthCategoryProductQty[mk][cat][name] = (monthCategoryProductQty[mk][cat][name] || 0) + q;
        });
        const from = sEnd ? addDaysISO(sEnd, 1) : minStart;
        if (!monthPeriodTexts[mk]) monthPeriodTexts[mk] = new Set();
        monthPeriodTexts[mk].add(`${mStores.length > 1 ? st.split(' ')[0] + ': ' : ''}${shortGr(from)} – ${shortGr(eEnd)}`);
      }
      mo += 1;
      if (mo > 12) { mo = 1; y += 1; }
    }
  });
  const categoryMonthlyQtyList = Object.keys(monthCategoryQty)
    .sort()
    .map((mk) => {
      const categories = Object.entries(monthCategoryQty[mk])
        .map(([cat, qty]) => ({
          cat,
          qty: Math.round(qty),
          products: Object.entries(monthCategoryProductQty[mk][cat] || {})
            .map(([name, pqty]) => ({ name, qty: Math.round(pqty) }))
            .sort((a, b) => b.qty - a.qty)
        }))
        .sort((a, b) => b.qty - a.qty);
      const totalQty = categories.reduce((s, c) => s + c.qty, 0);
      return { monthKey: mk, periodTexts: Array.from(monthPeriodTexts[mk] || []), categories, totalQty };
    });

  // --- Κέρδος ανά Κατάστημα (πραγματικό σύνολο, χωρίς πρόραση/εκτίμηση) --------
  // Το Sales Analysis Report δίνει ήδη το πραγματικό κέρδος ανά προϊόν (στήλη "Net",
  // αποθηκευμένο ως p.netProfit) — υπολογισμένο από το ίδιο το ταμειακό σύστημα, όχι
  // εκτίμηση δική μας. Ο χρήστης ζήτησε ρητά να ΜΗΝ σπάμε αυτό το ποσό ανά μήνα (η
  // δηλωμένη περίοδος του report δεν είναι πάντα σωστή — π.χ. ένα κατάστημα που άνοιξε
  // πρόσφατα μπορεί να έχει periodLabel που ξεκινά μήνες νωρίτερα), γιατί αυτό
  // παράγει παραπλανητικά, "μαντεμένα" ποσά ανά μήνα. Δείχνουμε λοιπόν απλά το
  // πραγματικό άθροισμα netProfit ανά κατάστημα από το πιο πρόσφατο upload
  // (currentProducts), μαζί με την ακριβή περίοδο αναφοράς όπως τη δηλώνει το report,
  // ώστε ο χρήστης να βλέπει ο ίδιος τα πραγματικά δεδομένα χωρίς καμία επεξεργασία.
  const storeProfitTotals = {}; // store -> € πραγματικό συνολικό κέρδος
  const storeProfitPeriodTexts = {}; // store -> Set από periodLabel strings (ως έχουν)
  currentProducts.forEach((p) => {
    const store = p.store || t('d_category_uncategorized_label');
    storeProfitTotals[store] = (storeProfitTotals[store] || 0) + (p.netProfit || 0);
    if (!storeProfitPeriodTexts[store]) storeProfitPeriodTexts[store] = new Set();
    if (p.periodLabel) storeProfitPeriodTexts[store].add(p.periodLabel);
  });
  const profitByStoreList = Object.entries(storeProfitTotals)
    .map(([store, profit]) => ({
      store,
      profit: Math.round(profit),
      periodTexts: Array.from(storeProfitPeriodTexts[store] || [])
    }))
    .sort((a, b) => b.profit - a.profit);
  const profitChartMax = profitByStoreList.length ? Math.max(...profitByStoreList.map((m) => Math.abs(m.profit)), 1) : 1;
  const profitTotalAllStores = profitByStoreList.reduce((s, m) => s + m.profit, 0);

  // --- Ώρες Αιχμής (peak hours) --------------------------------------------
  // Ένα report "Sales By 30/15 Minutes" καλύπτει όλη την εφαρμογή μαζί (όχι ανά
  // κατάστημα) — κρατάμε μόνο την πιο πρόσφατη ανεβασμένη παρτίδα.
  const latestTimeBucketUploadedAt = latestUploadedAtByPeriodEnd(salesTimeBuckets);
  const peakHoursBuckets = salesTimeBuckets
    .filter((r) => r.uploadedAt === latestTimeBucketUploadedAt)
    .sort((a, b) => (a.bucketStart > b.bucketStart ? 1 : a.bucketStart < b.bucketStart ? -1 : 0));
  const peakHoursMax = peakHoursBuckets.length ? Math.max(...peakHoursBuckets.map((b) => b.grossSales)) : 0;
  const peakHoursPeriodLabel = peakHoursBuckets.length ? peakHoursBuckets[0].periodLabel : '';
  const peakHourBucket = peakHoursBuckets.reduce((best, b) => (!best || b.grossSales > best.grossSales ? b : best), null);

  // --- Βάρδιες ανά κατάστημα -------------------------------------------------
  // Μόνο καταστήματα από την κεντρική λίστα (Προϊόντα → Cost → Κατάστημα) — το report
  // περιέχει και μη-πραγματικά "καταστήματα" όπως "Inventory Units", που δεν έχει νόημα
  // να εμφανιστούν εδώ.
  const knownStoreNames = new Set();
  allProducts.forEach((p) => (p.stores || []).forEach((s) => s && s.name && knownStoreNames.add(s.name)));
  const latestShiftUploadedAt = latestUploadedAtByPeriodEnd(salesShiftBreakdown);
  // Ίδιο φίλτρο καταστημάτων εφαρμόζεται κι εδώ — αν είναι επιλεγμένα καταστήματα,
  // δείχνουμε μόνο τις δικές τους γραμμές.
  const shiftRowsLatest = salesShiftBreakdown.filter(
    (r) =>
      r.uploadedAt === latestShiftUploadedAt &&
      knownStoreNames.has(r.store) &&
      (effectiveTrendSelectedStores.length === 0 || effectiveTrendSelectedStores.includes(r.store))
  );
  const shiftPeriodLabel = shiftRowsLatest.length ? shiftRowsLatest[0].periodLabel : '';
  const shiftLabelsOrder = [];
  const shiftByStore = {};
  shiftRowsLatest.forEach((r) => {
    if (!shiftLabelsOrder.includes(r.shiftLabel)) shiftLabelsOrder.push(r.shiftLabel);
    if (!shiftByStore[r.store]) shiftByStore[r.store] = {};
    shiftByStore[r.store][r.shiftLabel] = r;
  });
  const shiftStoreRows = Object.entries(shiftByStore).sort((a, b) => {
    const totalA = Object.values(a[1]).reduce((s, r) => s + (r.sales || 0), 0);
    const totalB = Object.values(b[1]).reduce((s, r) => s + (r.sales || 0), 0);
    return totalB - totalA;
  });

  const hasSalesData = salesDaily.length > 0 || salesProducts.length > 0;

  // Ειδοποιήσεις: αυτόνομη καρτέλα με όλες τις υπενθυμίσεις (συμπεριλαμβανομένων των ληγμένων)
  const expiredNowCount = entryDiffs.filter((e) => e.diff <= 0).length;
  const expiredTomorrowCount = tomorrowEntries.length;
  const alertsTotal = (alerts.temps || 0) + expiredNowCount + expiredTomorrowCount + (isDriver ? 0 : (alerts.tasks || 0) + (alerts.destr || 0) + (alerts.short || 0) + (alerts.survey || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #e1e5ea', background: '#fff', flexShrink: 0 }}>
        <strong style={{ fontSize: 15 }}>{t('title_dashboard')}</strong>
      </div>
      <div className="dash-body" style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#f9fafb' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Καρτέλες */}
          <div className="dash-tabs" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { key: 'sales', label: t('d_sales_title'), color: '#2f8f8a', hide: isDriver },
              { key: 'promo', label: t('d_promo_title'), color: '#2f8f8a', hide: isDriver },
              { key: 'coffee', label: t('d_coffee_title'), color: '#2f8f8a', hide: isDriver },
              { key: 'margin', label: t('x2_tab_margin'), color: '#2f8f8a', hide: isDriver },
              { key: 'prodProfit', label: t('x2_tab_prodprofit'), color: '#2f8f8a', hide: isDriver },
              { key: 'expired', label: t('d_expired_title'), color: '#2f8f8a', hide: false },
              { key: 'surveys', label: tr('Έρευνες Ικανοποίησης'), color: '#2f8f8a', hide: isDriver },
              { key: 'contacts', label: t('d_contacts_by_status'), color: '#2f8f8a', hide: isDriver }
            ].filter((x) => !x.hide).map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => setActiveCard(x.key)}
                style={{
                  padding: '8px 14px', borderRadius: 999, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
                  border: `2px solid ${x.color}`,
                  background: activeCard === x.key ? x.color : '#fff',
                  color: activeCard === x.key ? '#fff' : x.color
                }}
              >
                {x.label}
                {x.key === 'expired' && entryDiffs.filter((e) => e.diff <= 0).length > 0 && (
                  <span style={{ marginLeft: 8, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#c0392b', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    {entryDiffs.filter((e) => e.diff <= 0).length}
                  </span>
                )}
                {x.key === 'expired' && tomorrowEntries.length > 0 && (
                  <span style={{ marginLeft: 4, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#e0703a', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    {tomorrowEntries.length}
                  </span>
                )}
              </button>
            ))}
            {alertsTotal > 0 && (
              <button
                type="button"
                onClick={() => setActiveCard('alerts')}
                style={{
                  padding: '8px 14px', borderRadius: 999, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
                  border: '2px solid #c0392b',
                  background: activeCard === 'alerts' ? '#c0392b' : '#fff',
                  color: activeCard === 'alerts' ? '#fff' : '#c0392b'
                }}
              >
                {tr('Ειδοποιήσεις')}
                <span style={{ marginLeft: 8, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: activeCard === 'alerts' ? '#fff' : '#c0392b', color: activeCard === 'alerts' ? '#c0392b' : '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  {alertsTotal}
                </span>
              </button>
            )}
          </div>

          {/* Πεδίο Ειδοποιήσεων — όλα τα μηνύματα εκκρεμοτήτων μαζί */}
          {activeCard === 'alerts' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {alertsTotal === 0 && <div style={{ color: '#97a2b0' }}>{tr('Δεν υπάρχουν ειδοποιήσεις.')}</div>}
              <ExpiryReminder entries={entries} defaultOpen />
              {!isDriver && <Tasks2Banner />}
              <TempReminderBanner />
              {!isDriver && <PendingDestructionsBanner />}
              {!isDriver && <PendingShortagesBanner />}
              {!isDriver && <SurveyDueBanner />}
            </div>
          )}

          {/* 1. Πωλήσεις — καθαρά ποσά (χωρίς ΦΠΑ), από τα uploads στο πεδίο "Πωλήσεις" */}
          {!isDriver && activeCard === 'sales' && (
          <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
            <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
              {t('d_sales_title')}
            </div>
            {renderGaps()}
            {!hasSalesData ? (
              <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_empty')}</p>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
                  {[
                    { key: 'overview', label: t('d_stab_overview') },
                    { key: 'trends', label: t('d_stab_trends') },
                    { key: 'products', label: t('d_stab_products') },
                    { key: 'hours', label: t('d_stab_hours') }
                  ].map((x) => (
                    <button
                      key={x.key}
                      type="button"
                      onClick={() => setSalesTab(x.key)}
                      style={{
                        padding: '6px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
                        border: '1px solid #2f8f8a',
                        background: salesTab === x.key ? '#2f8f8a' : '#fff',
                        color: salesTab === x.key ? '#fff' : '#2f8f8a'
                      }}
                    >
                      {x.label}
                    </button>
                  ))}
                </div>
                {coverage.list.length > 0 && (
                  <div style={{ background: '#f7f9fa', border: '1px solid #e4e8ec', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
                    <button
                      type="button"
                      onClick={() => setShowCoverage((v) => !v)}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontSize: 11.5, color: '#6b7684', fontWeight: 700, textTransform: 'uppercase', marginBottom: showCoverage ? 6 : 0 }}
                    >
                      <span>{tr('Δεδομένα που βλέπω: έως ποια μέρα')}</span>
                      <span style={{ fontSize: 11, color: '#2f8f8a', textTransform: 'none' }}>{showCoverage ? tr('Απόκρυψη ▴') : tr('Εμφάνιση ▾')}</span>
                    </button>
                    {showCoverage && (<>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ textAlign: 'left', color: '#97a2b0', fontSize: 11 }}>
                          <th style={{ padding: '3px 8px 3px 0' }}>{tr('Κατάστημα')}</th>
                          <th style={{ padding: '3px 8px' }}>{tr('Ημερήσιες πωλήσεις (Daily Sales Summary)')}</th>
                          <th style={{ padding: '3px 8px' }}>{tr('Προϊόντα / κατηγορίες (Sales Analysis Report)')}</th>
                          <th style={{ padding: '3px 8px' }}>{tr('Βάρδιες (Sales Time Details)')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {coverage.list.map((c) => (
                          <tr key={c.store} style={{ borderTop: '1px solid #eef1f4' }}>
                            <td style={{ padding: '4px 8px 4px 0', fontWeight: 600 }}>{c.store}</td>
                            <td style={{ padding: '4px 8px' }}>{c.to ? `${isoToDmy(c.from)} – ${isoToDmy(c.to)}` : '—'}</td>
                            <td style={{ padding: '4px 8px' }}>{c.products ? tr('έως {p0}', { p0: isoToDmy(c.products) }) : '—'}</td>
                            <td style={{ padding: '4px 8px' }}>{c.shifts ? tr('έως {p0}', { p0: isoToDmy(c.shifts) }) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div style={{ fontSize: 11.5, color: '#6b7684', marginTop: 6 }}>{tr('Ώρες (Sales By 30/15 Minutes, όλα τα καταστήματα):')} {coverage.hours ? tr('έως {p0}', { p0: isoToDmy(coverage.hours) }) : '—'}</div>
                    </>)}
                  </div>
                )}
                {trendStoreOptions.length > 0 && (
                  <div style={{ paddingBottom: 16, marginBottom: 18, borderBottom: '1px solid #eef1f4' }}>
                    <div style={{ fontSize: 11.5, color: '#6b7684', fontWeight: 600, marginBottom: 8 }}>{t('d_trend_store_filter_label')}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {trendStoreOptions.map((s) => {
                        const active = effectiveTrendSelectedStores.includes(s);
                        const color = STORE_TREND_COLORS[effectiveTrendSelectedStores.indexOf(s) >= 0 ? effectiveTrendSelectedStores.indexOf(s) % STORE_TREND_COLORS.length : 0];
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => toggleTrendStore(s)}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 14,
                              border: active ? `1px solid ${color}` : '1px solid #d7dce2',
                              background: active ? color + '1a' : '#fff', color: active ? color : '#6b7684',
                              fontSize: 12, fontWeight: active ? 700 : 500, cursor: 'pointer'
                            }}
                          >
                            {active && <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, display: 'inline-block' }} />}
                            {s}
                          </button>
                        );
                      })}
                      {effectiveTrendSelectedStores.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTrendSelectedStores(new Set())}
                          style={{ padding: '5px 10px', borderRadius: 14, border: '1px solid #d7dce2', background: '#fff', color: '#c0392b', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                        >
                          {t('d_trend_store_clear')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {salesTab === 'trends' && (<>
                <div style={{ borderBottom: '1px solid #eef1f4', paddingBottom: 18, marginBottom: 22 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: showProfitByMonth ? 6 : 0 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_profit_by_month_title')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 11.5 }}
                      onClick={() => setShowProfitByMonth((v) => !v)}
                    >
                      {showProfitByMonth ? t('d_category_breakdown_hide') : t('d_category_breakdown_show')}
                    </button>
                  </div>
                  {showProfitByMonth && (
                    <>
                      <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '0 0 14px' }}>{t('d_profit_by_month_hint')}</p>
                      {profitByStoreList.length === 0 ? (
                        <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                      ) : (
                        <>
                          <div style={{ fontSize: 24, fontWeight: 700, color: profitTotalAllStores >= 0 ? '#2f8f8a' : '#c0392b', marginBottom: 14 }}>
                            {formatEuro(profitTotalAllStores)}
                            <span style={{ fontSize: 12, color: '#97a2b0', fontWeight: 400, marginLeft: 8, textTransform: 'none' }}>{t('d_profit_by_month_total_label')}</span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            {profitByStoreList.map((s) => {
                              const barW = Math.max(4, (Math.abs(s.profit) / profitChartMax) * 100);
                              const barColor = s.profit >= 0 ? '#2f8f8a' : '#c0392b';
                              return (
                                <div key={s.store}>
                                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                                    <span style={{ fontSize: 13, fontWeight: 600, color: '#16233f' }}>{s.store}</span>
                                    <span style={{ fontSize: 15, fontWeight: 700, color: barColor }}>{formatEuro(s.profit)}</span>
                                  </div>
                                  <div style={{ height: 8, borderRadius: 4, background: '#eef1f4', overflow: 'hidden' }}>
                                    <div style={{ height: '100%', width: `${barW}%`, background: barColor, borderRadius: 4 }} />
                                  </div>
                                  {s.periodTexts.length > 0 && (
                                    <div style={{ fontSize: 10.5, color: '#97a2b0', marginTop: 4 }}>
                                      {s.periodTexts.join(' · ')}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
                </>)}

                {salesTab === 'overview' && (<>
                <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 22 }}>
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>€{salesNet.toFixed(0)}</div>
                    <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_net')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>{salesTx}</div>
                    <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_tx')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>€{avgTicket.toFixed(2)}</div>
                    <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_avg_ticket')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>{avgBasket.toFixed(2)}</div>
                    <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_avg_basket')}</div>
                  </div>
                  {fcTotalRevenue > 0 && (
                    <div>
                      <div style={{ fontSize: 30, fontWeight: 700, color: fcColor(fcPct) }}>{fcPct.toFixed(1)}%</div>
                      <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_fc')}</div>
                    </div>
                  )}
                </div>
                </>)}

                {salesTab === 'overview' && (<>
                {salesByStoreList.length > 1 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase', marginBottom: 10 }}>
                      {t('d_sales_by_store_title')}
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #eef1f4' }}>
                          <th style={{ textAlign: 'left', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('r_col_store')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{tr('Ημέρες λειτουργίας')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_net')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_tx')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_tx_per_day')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{tr('Μ.Ο. τζίρου / ημέρα')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{tr('Μ.Ο. καθημερινής')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#e0703a', fontWeight: 600 }}>{tr('Μ.Ο. ΣΚ & αργιών')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_ticket')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_basket')}</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_fc')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {salesByStoreList.map((s) => (
                          <tr key={s.store} style={{ borderBottom: '1px solid #f3f5f7' }}>
                            <td style={{ padding: '6px 8px', color: '#16233f', fontWeight: 600 }}>{s.store}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{s.opDays ? <>{s.opDays} <span style={{ color: '#97a2b0', fontSize: 11 }}>{tr('(από')} {fmtDMY(s.opFrom)})</span></> : '—'}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#16233f' }}>€{s.net.toFixed(0)}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{s.tx}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{s.avgTxPerDay.toFixed(1)}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#16233f', fontWeight: 600 }}>€{s.avgNetPerDay.toFixed(0)}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#16233f' }}>{s.avgNetWd != null ? <>€{s.avgNetWd.toFixed(0)} <span style={{ color: '#97a2b0', fontSize: 11 }}>({s.wdDays})</span></> : '—'}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e0703a', fontWeight: 600 }}>{s.avgNetOff != null ? <>€{s.avgNetOff.toFixed(0)} <span style={{ color: '#97a2b0', fontSize: 11, fontWeight: 400 }}>({s.offDays})</span></> : '—'}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>€{s.avgTicket.toFixed(2)}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{s.avgBasket.toFixed(2)}</td>
                            <td style={{ padding: '6px 8px', textAlign: 'right', color: fcColor(s.fcPct), fontWeight: 600 }}>{s.fcRevenue > 0 ? s.fcPct.toFixed(1) + '%' : '—'}</td>
                          </tr>
                        ))}
                        <tr style={{ borderTop: '2px solid #16233f', background: '#f6f8fa' }}>
                          <td style={{ padding: '8px', color: '#16233f', fontWeight: 800 }}>{tr('Σύνολο')}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#97a2b0' }}>—</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>€{salesTotals.net.toFixed(0)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>{salesTotals.tx}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>{salesTotals.avgTxPerDay.toFixed(1)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>€{salesTotals.avgNetPerDay.toFixed(0)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>{salesTotals.avgNetWd != null ? '€' + salesTotals.avgNetWd.toFixed(0) : '—'}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#e0703a', fontWeight: 800 }}>{salesTotals.avgNetOff != null ? '€' + salesTotals.avgNetOff.toFixed(0) : '—'}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>€{salesTotals.avgTicket.toFixed(2)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: '#16233f', fontWeight: 800 }}>{salesTotals.avgBasket.toFixed(2)}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: fcColor(salesTotals.fcPct), fontWeight: 800 }}>{salesTotals.fcRevenue > 0 && salesTotals.fcPct != null ? salesTotals.fcPct.toFixed(1) + '%' : '—'}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                </>)}

                {salesTab === 'trends' && (<>
                {monthKeys.length > 1 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>{t('d_sales_trend_title')}</span>
                      <div style={{ display: 'flex', gap: 12, fontSize: 10.5, color: '#6b7684', flexWrap: 'wrap' }}>
                        {effectiveTrendSelectedStores.length > 0 ? (
                          storeMonthCoords.map((s) => (
                            <span key={s.store}><span style={{ display: 'inline-block', width: 14, height: 2.5, background: s.color, marginRight: 4, verticalAlign: 'middle' }} />{s.store}</span>
                          ))
                        ) : (
                          <>
                            <span><span style={{ display: 'inline-block', width: 14, height: 2.5, background: SALES_LINE_COLORS.net, marginRight: 4, verticalAlign: 'middle' }} />{t('d_sales_net')}</span>
                            <span><span style={{ display: 'inline-block', width: 14, height: 2.5, background: SALES_LINE_COLORS.tx, marginRight: 4, verticalAlign: 'middle' }} />{t('d_sales_tx')}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div ref={trendChartWrapRef} style={{ width: '100%' }}>
                      <svg viewBox={`0 0 ${trendChartWidth} 110`} style={{ width: trendChartWidth, height: 160, display: 'block' }}>
                        {effectiveTrendSelectedStores.length > 0 ? (
                          storeMonthCoords.map((s) => (
                            <g key={s.store}>
                              <polyline points={coordsToPoints(s.coords)} fill="none" stroke={s.color} strokeWidth="2.5" />
                              {s.coords.map((c, i) => (
                                <g key={s.store + i}>
                                  <circle cx={c.x} cy={c.y} r="2.5" fill={s.color} />
                                  <text x={c.x} y={c.y - 8} textAnchor={i === 0 ? 'start' : i === s.coords.length - 1 ? 'end' : 'middle'} fontSize="8" fontWeight="700" fill={s.color}>
                                    {formatEuro(c.value)}
                                  </text>
                                </g>
                              ))}
                            </g>
                          ))
                        ) : (
                          <>
                            <polyline points={coordsToPoints(netCoords)} fill="none" stroke={SALES_LINE_COLORS.net} strokeWidth="2.5" />
                            <polyline points={coordsToPoints(txCoords)} fill="none" stroke={SALES_LINE_COLORS.tx} strokeWidth="2" strokeDasharray="4,3" />
                            {netCoords.map((c, i) => (
                              <g key={'net' + i}>
                                <circle cx={c.x} cy={c.y} r="2.5" fill={SALES_LINE_COLORS.net} />
                                <text x={c.x} y={c.y - 8} textAnchor={i === 0 ? 'start' : i === netCoords.length - 1 ? 'end' : 'middle'} fontSize="8" fontWeight="700" fill={SALES_LINE_COLORS.net}>
                                  {formatEuro(c.value)}
                                </text>
                              </g>
                            ))}
                            {txCoords.map((c, i) => (
                              <g key={'tx' + i}>
                                <circle cx={c.x} cy={c.y} r="2.5" fill={SALES_LINE_COLORS.tx} />
                                <text x={c.x} y={c.y + 15} textAnchor={i === 0 ? 'start' : i === txCoords.length - 1 ? 'end' : 'middle'} fontSize="8" fontWeight="700" fill={SALES_LINE_COLORS.tx}>
                                  {Math.round(c.value)}
                                </text>
                              </g>
                            ))}
                          </>
                        )}
                      </svg>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, color: '#97a2b0', marginTop: 4 }}>
                        {monthKeys.map((k) => <span key={k}>{monthLabel(k, lang)}</span>)}
                      </div>
                    </div>
                  </div>
                )}
                </>)}

                {salesTab === 'trends' && (<>
                {allDayKeys.length > 1 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>{t('d_sales_daily_trend_title')}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#6b7684', flexWrap: 'wrap' }}>
                        <span>{t('d_trend_range_from')}</span>
                        <DateInput  value={effDayFrom} min={allDayKeys[0]} max={effDayTo} onChange={(e) => setDayFrom(e.target.value)} style={{ fontSize: 11.5, padding: '2px 6px', border: '1px solid #d9dfe5', borderRadius: 6 }} />
                        <span>{t('d_trend_range_to')}</span>
                        <DateInput  value={effDayTo} min={effDayFrom} max={allDayKeys[allDayKeys.length - 1]} onChange={(e) => setDayTo(e.target.value)} style={{ fontSize: 11.5, padding: '2px 6px', border: '1px solid #d9dfe5', borderRadius: 6 }} />
                        <button type="button" onClick={() => { setDayFrom(allDayKeys[0] || ''); setDayTo(allDayKeys[allDayKeys.length - 1] || ''); }} style={{ fontSize: 11.5, padding: '2px 8px', border: '1px solid #d9dfe5', borderRadius: 6, background: '#fff', cursor: 'pointer' }}>{t('d_trend_range_all')}</button>
                        <button type="button" onClick={() => { setDayFrom(''); setDayTo(''); }} style={{ fontSize: 11.5, padding: '2px 8px', border: '1px solid #d9dfe5', borderRadius: 6, background: '#fff', cursor: 'pointer' }}>{t('d_trend_range_30')}</button>
                      </div>
                      <div style={{ display: 'flex', gap: 12, fontSize: 10.5, color: '#6b7684', flexWrap: 'wrap' }}>
                        {effectiveTrendSelectedStores.length > 0 ? (
                          storeDayCoords.map((s) => (
                            <span key={s.store}><span style={{ display: 'inline-block', width: 14, height: 2.5, background: s.color, marginRight: 4, verticalAlign: 'middle' }} />{s.store}</span>
                          ))
                        ) : (
                          <>
                            <span><span style={{ display: 'inline-block', width: 14, height: 2.5, background: SALES_LINE_COLORS.net, marginRight: 4, verticalAlign: 'middle' }} />{t('d_sales_net')}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <svg viewBox={`0 0 ${dayChartWidth} 110`} style={{ width: dayChartWidth, height: 130, display: 'block' }}>
                        {effectiveTrendSelectedStores.length > 0 ? (
                          storeDayCoords.map((s) => (
                            <g key={s.store}>
                              <polyline points={coordsToPoints(s.coords)} fill="none" stroke={s.color} strokeWidth="2.5" />
                              {s.coords.map((c, i) => (
                                <g key={s.store + i}>
                                  <circle cx={c.x} cy={c.y} r="2.5" fill={s.color} />
                                  <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="8" fontWeight="700" fill={s.color}>
                                    {formatEuro(c.value)}
                                  </text>
                                </g>
                              ))}
                            </g>
                          ))
                        ) : (
                          <>
                            <polyline points={coordsToPoints(dayNetCoords)} fill="none" stroke={SALES_LINE_COLORS.net} strokeWidth="2.5" />
                            {dayNetCoords.map((c, i) => (
                              <g key={'net' + i}>
                                <circle cx={c.x} cy={c.y} r="2.5" fill={SALES_LINE_COLORS.net} />
                                <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="8" fontWeight="700" fill={SALES_LINE_COLORS.net}>
                                  {formatEuro(c.value)}
                                </text>
                              </g>
                            ))}
                          </>
                        )}
                      </svg>
                      <div style={{ position: 'relative', width: dayChartWidth, height: 14, fontSize: 9.5, color: '#97a2b0', marginTop: 4 }}>
                        {dayKeys.map((k, i) => (i % dayLabelStep === 0 ? (
                          <span key={k} style={{ position: 'absolute', left: dayKeys.length > 1 ? (i * dayChartWidth) / (dayKeys.length - 1) : dayChartWidth / 2, transform: i === 0 ? 'none' : (i === dayKeys.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)'), whiteSpace: 'nowrap', ...(isWeekendISO(k) ? { color: '#e0703a', fontWeight: 700 } : {}) }}>{dayLabel(k)}</span>
                        ) : null))}
                      </div>
                    </div>
                    {(
                      <div style={{ marginTop: 22 }}>
                        <div style={{ display: 'flex', gap: 12, fontSize: 10.5, color: '#6b7684', marginBottom: 12 }}>
                          <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>{t('d_sales_tx')}</span>
                          {effectiveTrendSelectedStores.length > 0 ? (
                            storeDayTxCoords.map((s) => (
                              <span key={s.store}><svg width="22" height="6" style={{ marginRight: 4, verticalAlign: 'middle' }}><line x1="0" y1="3" x2="22" y2="3" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash} /></svg>{s.store}</span>
                            ))
                          ) : (
                            <span><span style={{ display: 'inline-block', width: 14, height: 2.5, background: SALES_LINE_COLORS.tx, marginRight: 4, verticalAlign: 'middle' }} />{t('d_sales_tx')}</span>
                          )}
                        </div>
                        <div style={{ overflowX: 'auto' }}>
                          <svg viewBox={`0 0 ${dayChartWidth} 110`} style={{ width: dayChartWidth, height: 130, display: 'block' }}>
                            {effectiveTrendSelectedStores.length > 0 ? (
                              storeDayTxCoords.map((st) => (
                                <g key={st.store}>
                                  <polyline points={coordsToPoints(st.coords)} fill="none" stroke={st.color} strokeWidth="2.5" strokeDasharray={st.dash} />
                                  {st.coords.map((c, i) => (
                                    <g key={st.store + i}>
                                      <circle cx={c.x} cy={c.y} r="2.5" fill={st.color} />
                                      <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="8" fontWeight="700" fill={st.color}>
                                        {Math.round(c.value)}
                                      </text>
                                    </g>
                                  ))}
                                </g>
                              ))
                            ) : (
                              <>
                                <polyline points={coordsToPoints(dayTxCoords)} fill="none" stroke={SALES_LINE_COLORS.tx} strokeWidth="2.5" />
                                {dayTxCoords.map((c, i) => (
                                  <g key={'tx' + i}>
                                    <circle cx={c.x} cy={c.y} r="2.5" fill={SALES_LINE_COLORS.tx} />
                                    <text x={c.x} y={c.y - 8} textAnchor="middle" fontSize="8" fontWeight="700" fill={SALES_LINE_COLORS.tx}>
                                      {Math.round(c.value)}
                                    </text>
                                  </g>
                                ))}
                              </>
                            )}
                          </svg>
                          <div style={{ position: 'relative', width: dayChartWidth, height: 14, fontSize: 9.5, color: '#97a2b0', marginTop: 4 }}>
                            {dayKeys.map((k, i) => (i % dayLabelStep === 0 ? (
                              <span key={k} style={{ position: 'absolute', left: dayKeys.length > 1 ? (i * dayChartWidth) / (dayKeys.length - 1) : dayChartWidth / 2, transform: i === 0 ? 'none' : (i === dayKeys.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)'), whiteSpace: 'nowrap', ...(isWeekendISO(k) ? { color: '#e0703a', fontWeight: 700 } : {}) }}>{dayLabel(k)}</span>
                            ) : null))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                </>)}

                {salesTab === 'overview' && (<>
                {dayTypeTotal.some((r) => r.days > 0) && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>
                      {t('d_daytype_title')}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#97a2b0', marginBottom: 10 }}>{t('d_daytype_note')}</div>
                    <div style={{ fontSize: 11.5, color: '#97a2b0', marginBottom: 10 }}>{t('d_daytype_fc_note')}{fcTotalRevenue > 0 ? ` ${t('d_daytype_fc_total')} ${fcPct.toFixed(1)}%.` : ''}</div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 520 }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #eef1f4' }}>
                            <th style={{ textAlign: 'left', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{dayTypeByStore.length ? t('r_col_store') : ''}</th>
                            <th style={{ textAlign: 'left', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}></th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_daytype_days')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_daytype_net_per_day')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_tx_per_day')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_ticket')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_sales_avg_basket')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_daytype_fc_header')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[{ store: dayTypeByStore.length ? t('d_daytype_all') : '', rows: dayTypeTotal }, ...dayTypeByStore].map((grp, gi) =>
                            grp.rows.map((r, ri) => (
                              <tr key={`${gi}-${r.key}`} style={{ borderTop: ri === 0 ? '1px solid #eef1f4' : 'none', background: gi === 0 && dayTypeByStore.length ? '#f8fafb' : 'transparent' }}>
                                <td style={{ padding: '6px 8px', color: '#16233f', fontWeight: 600 }}>{ri === 0 ? grp.store : ''}</td>
                                <td style={{ padding: '6px 8px', color: r.key === 'off' ? '#2f8f8a' : '#3a4353', fontWeight: 600 }}>{r.key === 'off' ? t('d_daytype_offday') : t('d_daytype_weekday')}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{r.days}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#16233f', fontWeight: 700 }}>{r.days ? formatEuro(r.netPerDay) : '—'}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{r.days ? r.txPerDay.toFixed(1) : '—'}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{r.days ? '€' + r.avgTicket.toFixed(2) : '—'}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#3a4353' }}>{r.days ? r.avgBasket.toFixed(2) : '—'}</td>
                                <td style={{ padding: '6px 8px', textAlign: 'right', color: r.fc != null ? fcColor(r.fc) : '#97a2b0', fontWeight: 600 }} title={r.fcDays ? `${r.fcDays}` : ''}>{r.fc != null ? r.fc.toFixed(1) + '%' : '—'}{r.fc != null && <span style={{ fontSize: 10, color: '#97a2b0', fontWeight: 400 }}> ({r.fcDays} {t('d_daytype_days_abbr')})</span>}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                </>)}

                {salesTab === 'overview' && (<>
                {monthKeys.length > 0 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase', marginBottom: 12 }}>
                      {t('d_sales_monthly_kpi_title')}
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 480 }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #eef1f4' }}>
                            <th style={{ textAlign: 'left', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_month')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_sales_net')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_sales_tx')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_sales_avg_tx_per_day')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_sales_avg_ticket')}</th>
                            <th style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('d_sales_avg_basket')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {monthKeys.map((k, i) => (
                            <tr key={k} style={{ borderTop: '1px solid #eef1f4' }}>
                              <td style={{ padding: '7px 8px', fontWeight: 600 }}>{monthLabel(k, lang)}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', color: '#16233f', fontWeight: 700 }}>{formatEuro(monthNet[i])}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', color: '#3a4353' }}>{monthTx[i]}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', color: '#3a4353' }}>{monthAvgTxPerDay[i].toFixed(1)}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', color: '#3a4353' }}>€{monthAvgTicket[i].toFixed(2)}</td>
                              <td style={{ padding: '7px 8px', textAlign: 'right', color: '#3a4353' }}>{monthAvgBasket[i].toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                </>)}

                {salesTab === 'products' && (<>
                <div style={{ marginBottom: 22 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_sales_by_category_monthly_title')}
                    </span>
                    {periodRangeText && (
                      <span style={{ fontSize: 11.5, color: '#97a2b0' }}>{t('d_sales_period_label')} {periodRangeText}</span>
                    )}
                  </div>
                  {categoryBreakdown.length === 0 ? (
                    <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                  ) : (
                    <div style={{ maxWidth: 420 }}>
                      {categoryBreakdown.map(([cat, val]) => (
                        <Bar key={cat} label={cat} value={Math.round(val)} max={categoryMax} color="#2f8f8a" suffix=" €" extra={`${Math.round(categoryQty[cat] || 0)} ${tr('τεμ.')}`} />
                      ))}
                    </div>
                  )}
                </div>
                </>)}

                {salesTab === 'hours' && (<>
                {peakHoursBuckets.length > 0 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                      <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                        {t('d_peak_hours_title')}
                      </span>
                      {peakHoursPeriodLabel && (
                        <span style={{ fontSize: 11.5, color: '#97a2b0' }}>{t('d_sales_period_label')} {peakHoursPeriodLabel}</span>
                      )}
                      {peakHourBucket && (
                        <span style={{ fontSize: 11.5, color: '#2f8f8a', fontWeight: 700 }}>
                          {t('d_peak_hours_peak_prefix')} {peakHourBucket.bucketStart} ({formatEuro(peakHourBucket.grossSales)})
                        </span>
                      )}
                    </div>
                    {effectiveTrendSelectedStores.length > 0 && (
                      <p style={{ fontSize: 11, color: '#97a2b0', margin: '0 0 10px' }}>{t('d_peak_hours_no_store_data')}</p>
                    )}
                    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 100, overflowX: 'auto' }}>
                      {peakHoursBuckets.map((b) => {
                        const pct = peakHoursMax ? Math.max(2, Math.round((b.grossSales / peakHoursMax) * 100)) : 2;
                        const isPeak = peakHourBucket && b.bucketStart === peakHourBucket.bucketStart;
                        return (
                          <div
                            key={b.bucketStart}
                            title={`${b.bucketLabel}: ${formatEuro(b.grossSales)} (${b.transactions} ${t('d_sales_tx')})`}
                            style={{ flex: '1 0 4px', minWidth: 4, height: pct + '%', background: isPeak ? '#c98a1f' : '#2f8f8a', borderRadius: '2px 2px 0 0' }}
                          />
                        );
                      })}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, color: '#97a2b0', marginTop: 4 }}>
                      {peakHoursBuckets.filter((b, i) => i % Math.ceil(peakHoursBuckets.length / 12) === 0).map((b) => (
                        <span key={b.bucketStart}>{b.bucketStart}</span>
                      ))}
                    </div>
                  </div>
                )}
                </>)}

                {salesTab === 'hours' && (<>
                {shiftStoreRows.length > 0 && (
                  <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginBottom: 22 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                      <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                        {t('d_shift_breakdown_title')}
                      </span>
                      {shiftPeriodLabel && (
                        <span style={{ fontSize: 11.5, color: '#97a2b0' }}>{t('d_sales_period_label')} {shiftPeriodLabel}</span>
                      )}
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 560 }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #eef1f4' }}>
                            <th style={{ textAlign: 'left', padding: '6px 8px', color: '#97a2b0', fontWeight: 700 }}>{t('sales_col_store')}</th>
                            {shiftLabelsOrder.map((label) => (
                              <th key={label} style={{ textAlign: 'right', padding: '6px 8px', color: '#97a2b0', fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {shiftStoreRows.map(([store, shifts]) => {
                            const busiestSales = Math.max(...shiftLabelsOrder.map((l) => (shifts[l] ? shifts[l].sales : 0)));
                            return (
                              <tr key={store} style={{ borderTop: '1px solid #eef1f4' }}>
                                <td style={{ padding: '7px 8px', fontWeight: 600 }}>{store}</td>
                                {shiftLabelsOrder.map((label) => {
                                  const r = shifts[label];
                                  const isBusiest = r && busiestSales > 0 && r.sales === busiestSales;
                                  return (
                                    <td key={label} style={{ padding: '7px 8px', textAlign: 'right', color: isBusiest ? '#16233f' : '#6b7684', fontWeight: isBusiest ? 700 : 400 }}>
                                      {r ? formatEuro(r.sales) : '—'}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                </>)}

                {salesTab === 'products' && (<>
                <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_sales_top_products_monthly_title')}
                    </span>
                    {periodRangeText && (
                      <span style={{ fontSize: 11.5, color: '#97a2b0' }}>{t('d_sales_period_label')} {periodRangeText}</span>
                    )}
                  </div>
                  {topProducts.length === 0 ? (
                    <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                  ) : (
                    <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 320px', minWidth: 280, maxWidth: 480 }}>
                        <div style={{ fontSize: 11.5, color: '#2f8f8a', fontWeight: 700, marginBottom: 8 }}>
                          {t('d_sales_top20_label')}
                        </div>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                          <tbody>
                            {topProducts.map((p) => (
                              <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                <td style={{ padding: '6px 0' }}>{p.name}</td>
                                <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.sold} {t('d_pieces_abbr')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div style={{ flex: '1 1 320px', minWidth: 280, maxWidth: 480 }}>
                        <div style={{ fontSize: 11.5, color: '#c0392b', fontWeight: 700, marginBottom: 8 }}>
                          {t('d_sales_worst20_label')}
                        </div>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                          <tbody>
                            {worstProducts.map((p) => (
                              <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                <td style={{ padding: '6px 0' }}>{p.name}</td>
                                <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.sold} {t('d_pieces_abbr')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                </>)}

                {salesTab === 'products' && (<>
                <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginTop: 22 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: showCategoryBreakdown ? 12 : 0 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_category_breakdown_title')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 11.5 }}
                      onClick={() => setShowCategoryBreakdown((v) => !v)}
                    >
                      {showCategoryBreakdown ? t('d_category_breakdown_hide') : t('d_category_breakdown_show')}
                    </button>
                  </div>
                  {showCategoryBreakdown && (
                    categoryTopWorst20.length === 0 ? (
                      <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                        {categoryTopWorst20.map(({ cat, top20, worst20 }) => (
                          <div key={cat} style={{ border: '1px solid #eef1f4', borderRadius: 8, padding: 14 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#16233f', marginBottom: 10 }}>{cat}</div>
                            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                              <div style={{ flex: '1 1 260px', minWidth: 240, maxWidth: 420 }}>
                                <div style={{ fontSize: 11, color: '#2f8f8a', fontWeight: 700, marginBottom: 8 }}>{t('d_category_top20_label')}</div>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                                  <tbody>
                                    {top20.map((p) => (
                                      <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                        <td style={{ padding: '5px 0' }}>{p.name}</td>
                                        <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.sold} {t('d_pieces_abbr')}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              {worst20.length > 0 && (
                              <div style={{ flex: '1 1 260px', minWidth: 240, maxWidth: 420 }}>
                                <div style={{ fontSize: 11, color: '#c0392b', fontWeight: 700, marginBottom: 8 }}>{t('d_category_worst20_label')}</div>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                                  <tbody>
                                    {worst20.map((p) => (
                                      <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                        <td style={{ padding: '5px 0' }}>{p.name}</td>
                                        <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.sold} {t('d_pieces_abbr')}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
                </>)}

                {salesTab === 'products' && (<>
                <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginTop: 22 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: showActiveDaysBreakdown ? 6 : 0 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_active_days_breakdown_title')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 11.5 }}
                      onClick={() => setShowActiveDaysBreakdown((v) => !v)}
                    >
                      {showActiveDaysBreakdown ? t('d_category_breakdown_hide') : t('d_category_breakdown_show')}
                    </button>
                  </div>
                  {showActiveDaysBreakdown && (
                    <>
                      <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '0 0 14px' }}>{t('d_active_days_breakdown_hint')}</p>

                      {dailyRateList.length === 0 ? (
                        <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                      ) : (
                        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 20 }}>
                          <div style={{ flex: '1 1 320px', minWidth: 280, maxWidth: 480 }}>
                            <div style={{ fontSize: 11.5, color: '#2f8f8a', fontWeight: 700, marginBottom: 8 }}>
                              {t('d_sales_top20_label')}
                            </div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                              <tbody>
                                {topByDailyRate.map((p) => (
                                  <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                    <td style={{ padding: '6px 0' }}>{p.name}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', color: '#97a2b0', whiteSpace: 'nowrap', fontSize: 11 }}>{p.activeDays} {t('d_active_days_abbr')}</td>
                                    <td style={{ padding: '6px 0 6px 10px', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.rate.toFixed(1)} {t('d_active_days_rate_abbr')}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div style={{ flex: '1 1 320px', minWidth: 280, maxWidth: 480 }}>
                            <div style={{ fontSize: 11.5, color: '#c0392b', fontWeight: 700, marginBottom: 8 }}>
                              {t('d_sales_worst20_label')}
                            </div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                              <tbody>
                                {worstByDailyRate.map((p) => (
                                  <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                    <td style={{ padding: '6px 0' }}>{p.name}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', color: '#97a2b0', whiteSpace: 'nowrap', fontSize: 11 }}>{p.activeDays} {t('d_active_days_abbr')}</td>
                                    <td style={{ padding: '6px 0 6px 10px', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.rate.toFixed(1)} {t('d_active_days_rate_abbr')}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {categoryDailyRateTopWorst20.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                          {categoryDailyRateTopWorst20.map(({ cat, top20, worst20 }) => (
                            <div key={cat} style={{ border: '1px solid #eef1f4', borderRadius: 8, padding: 14 }}>
                              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#16233f', marginBottom: 10 }}>{cat}</div>
                              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                                <div style={{ flex: '1 1 260px', minWidth: 240, maxWidth: 420 }}>
                                  <div style={{ fontSize: 11, color: '#2f8f8a', fontWeight: 700, marginBottom: 8 }}>{t('d_category_top20_label')}</div>
                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                                    <tbody>
                                      {top20.map((p) => (
                                        <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                          <td style={{ padding: '5px 0' }}>{p.name}</td>
                                          <td style={{ padding: '5px 0', textAlign: 'right', color: '#97a2b0', whiteSpace: 'nowrap', fontSize: 11 }}>{p.activeDays} {t('d_active_days_abbr')}</td>
                                          <td style={{ padding: '5px 0 5px 10px', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.rate.toFixed(1)} {t('d_active_days_rate_abbr')}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                {worst20.length > 0 && (
                                <div style={{ flex: '1 1 260px', minWidth: 240, maxWidth: 420 }}>
                                  <div style={{ fontSize: 11, color: '#c0392b', fontWeight: 700, marginBottom: 8 }}>{t('d_category_worst20_label')}</div>
                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                                    <tbody>
                                      {worst20.map((p) => (
                                        <tr key={p.name} style={{ borderTop: '1px solid #eef1f4' }}>
                                          <td style={{ padding: '5px 0' }}>{p.name}</td>
                                          <td style={{ padding: '5px 0', textAlign: 'right', color: '#97a2b0', whiteSpace: 'nowrap', fontSize: 11 }}>{p.activeDays} {t('d_active_days_abbr')}</td>
                                          <td style={{ padding: '5px 0 5px 10px', textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{p.rate.toFixed(1)} {t('d_active_days_rate_abbr')}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                </>)}

                {salesTab === 'products' && (<>
                <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18, marginTop: 22 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: showCategoryMonthlyQty ? 6 : 0 }}>
                    <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                      {t('d_category_monthly_qty_title')}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '5px 12px', fontSize: 11.5 }}
                      onClick={() => setShowCategoryMonthlyQty((v) => !v)}
                    >
                      {showCategoryMonthlyQty ? t('d_category_breakdown_hide') : t('d_category_breakdown_show')}
                    </button>
                  </div>
                  {showCategoryMonthlyQty && (
                    <>
                      <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '0 0 14px' }}>{t('d_category_monthly_qty_hint')}</p>
                      {categoryMonthlyQtyList.length >= 2 && (() => {
                        const PAL = ['#2f8f8a', '#e0932f', '#3b82c4', '#8a6bbf', '#7a8fa6', '#5aa469'];
                        const months = categoryMonthlyQtyList;
                        const catTotals = {};
                        months.forEach((m) => m.categories.forEach((c) => { catTotals[c.cat] = (catTotals[c.cat] || 0) + c.qty; }));
                        const topCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
                        const series = [
                          ...topCats.map((cat, i) => ({ name: cat, color: PAL[i % PAL.length], dash: '', vals: months.map((m) => (m.categories.find((c) => c.cat === cat) || { qty: 0 }).qty), w: 2 }))
                        ];
                        const maxV = Math.max(1, ...series.flatMap((x) => x.vals));
                        const niceMax = Math.ceil(maxV / 100) * 100 || 100;
                        const W = 1000, H = 380, L = 48, R = 46, T = 18, B = 32;
                        const px = (i) => L + (months.length === 1 ? 0 : (i * (W - L - R)) / (months.length - 1));
                        const py = (v) => T + (H - T - B) * (1 - v / niceMax);
                        const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
                        return (
                          <div style={{ marginBottom: 18 }}>
                            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
                              {ticks.map((tv) => (
                                <g key={tv}>
                                  <line x1={L} x2={W - R} y1={py(tv)} y2={py(tv)} stroke="#eef1f4" />
                                  <text x={L - 6} y={py(tv) + 3.5} fontSize="10" textAnchor="end" fill="#97a2b0">{tv}</text>
                                </g>
                              ))}
                              {months.map((m, i) => (
                                <text key={m.monthKey} x={px(i)} y={H - 10} fontSize="10" textAnchor="middle" fill="#6b7684">{monthLabel(m.monthKey, lang)}</text>
                              ))}
                              {series.map((sr) => (
                                <g key={sr.name}>
                                  <polyline fill="none" stroke={sr.color} strokeWidth={sr.w} strokeDasharray={sr.dash} strokeLinejoin="round" strokeLinecap="round"
                                    points={sr.vals.map((v, i) => `${px(i)},${py(v)}`).join(' ')} />
                                  {sr.vals.map((v, i) => (
                                    <circle key={i} cx={px(i)} cy={py(v)} r={3} fill="#fff" stroke={sr.color} strokeWidth="1.6">
                                      <title>{`${sr.name} · ${monthLabel(months[i].monthKey, lang)}: ${v} ${t('d_pieces_abbr')}`}</title>
                                    </circle>
                                  ))}
                                  {sr.dash && sr.vals.map((v, i) => (
                                    <text key={'l' + i} x={px(i)} y={py(v) - 8} fontSize="10" fontWeight="700" textAnchor="middle" fill={sr.color}>{v}</text>
                                  ))}
                                </g>
                              ))}
                            </svg>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 6 }}>
                              {series.map((sr) => (
                                <span key={sr.name} style={{ fontSize: 11.5, color: '#3a4353', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                  <span style={{ width: 16, height: 0, borderTop: `3px ${sr.dash ? 'dashed' : 'solid'} ${sr.color}`, display: 'inline-block' }} />
                                  {sr.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                      {categoryMonthlyQtyList.length === 0 ? (
                        <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_sales_no_products')}</p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                          {categoryMonthlyQtyList.map(({ monthKey: mk, periodTexts, categories, totalQty }) => (
                            <div key={mk} style={{ border: '1px solid #eef1f4', borderRadius: 8, padding: 14 }}>
                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 2 }}>
                                <span style={{ fontSize: 13, fontWeight: 700, color: '#16233f' }}>{monthLabel(mk, lang)}</span>
                                {periodTexts.length > 0 && (
                                  <span style={{ fontSize: 11, color: '#97a2b0' }}>({periodTexts.join(', ')})</span>
                                )}
                              </div>
                              <div style={{ fontSize: 12.5, color: '#2f8f8a', fontWeight: 700, marginBottom: 10 }}>
                                {t('d_category_monthly_qty_total_label')}: {totalQty} {t('d_pieces_abbr')}
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                {categories.map((c) => {
                                  const key = `${mk}|${c.cat}`;
                                  const isOpen = expandedMonthCategories.has(key);
                                  return (
                                    <div key={c.cat} style={{ borderTop: '1px solid #eef1f4' }}>
                                      <div
                                        onClick={() => toggleMonthCategory(key)}
                                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', cursor: 'pointer' }}
                                      >
                                        <span style={{ fontSize: 12.5 }}>
                                          <span style={{ display: 'inline-block', width: 12, color: '#97a2b0', fontSize: 10 }}>{isOpen ? '▾' : '▸'}</span>
                                          {c.cat}
                                        </span>
                                        <span style={{ fontSize: 12.5, textAlign: 'right', fontWeight: 700, color: '#16233f', whiteSpace: 'nowrap' }}>{c.qty} {t('d_pieces_abbr')}</span>
                                      </div>
                                      {isOpen && (
                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 8 }}>
                                          <tbody>
                                            {c.products.map((p) => (
                                              <tr key={p.name}>
                                                <td style={{ padding: '3px 0 3px 20px', color: '#6b7684' }}>{p.name}</td>
                                                <td style={{ padding: '3px 0', textAlign: 'right', color: '#3a4353', whiteSpace: 'nowrap' }}>{p.qty} {t('d_pieces_abbr')}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                </>)}
              </>
            )}
          </div>
          )}

          {/* Εκπτώσεις / Promo */}
          {!isDriver && activeCard === 'promo' && (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
              <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
                <Icon name="tag" /> {t('d_promo_title')}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12, fontSize: 12.5, color: '#6b7684' }}>
                <span>{t('d_trend_range_from')}</span>
                <DateInput  value={promoFrom} min={promoMinDate} max={promoMaxDate} onChange={(e) => setPromoFrom(e.target.value)} style={{ padding: '4px 8px', border: '1px solid #e1e5ea', borderRadius: 6, fontSize: 12.5 }} />
                <span>{t('d_trend_range_to')}</span>
                <DateInput  value={promoTo} min={promoMinDate} max={promoMaxDate} onChange={(e) => setPromoTo(e.target.value)} style={{ padding: '4px 8px', border: '1px solid #e1e5ea', borderRadius: 6, fontSize: 12.5 }} />
                {promoRangeActive && (
                  <button onClick={() => { setPromoFrom(''); setPromoTo(''); }} style={{ padding: '4px 10px', border: '1px solid #e1e5ea', background: '#fff', borderRadius: 6, cursor: 'pointer', fontSize: 12, color: '#2f8f8a', fontWeight: 600 }}>{t('d_trend_range_all')}</button>
                )}
              </div>
              {trendStoreOptions.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                  <span style={{ fontSize: 12.5, color: '#6b7684', marginRight: 2 }}>{t('d_promo_store_label')}</span>
                  {[{ v: '', l: t('d_promo_store_all') }, ...trendStoreOptions.map((s) => ({ v: s, l: s }))].map((o) => {
                    const active = promoStoreEff === o.v;
                    return (
                      <button
                        key={o.v || 'all'}
                        type="button"
                        onClick={() => setPromoStore(o.v)}
                        style={{ padding: '5px 12px', borderRadius: 14, border: active ? '1px solid #2f8f8a' : '1px solid #d7dce2', background: active ? '#2f8f8a' : '#fff', color: active ? '#fff' : '#6b7684', fontSize: 12, fontWeight: active ? 700 : 500, cursor: 'pointer' }}
                      >
                        {o.l}
                      </button>
                    );
                  })}
                </div>
              )}
              {promoRangeActive && (
                <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '0 0 12px' }}>{t('d_promo_range_note')}</p>
              )}
              {promoRows.length === 0 ? (
                <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{promoRangeActive ? t('d_promo_range_none') : t('d_promo_empty')}</p>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 6 }}>
                    {[
                      { v: formatEuro(promoDiscount), l: t('d_promo_total') },
                      { v: promoPct.toFixed(1) + '%', l: t('d_promo_pct') },
                      { v: String(promoRows.length), l: t('d_promo_lines') }
                    ].map((k) => (
                      <div key={k.l} style={{ flex: '1 1 160px', background: '#f4f6f8', border: '1px solid #e1e5ea', borderRadius: 10, padding: '12px 16px' }}>
                        <div style={{ fontSize: 26, fontWeight: 700, color: '#16233f' }}>{k.v}</div>
                        <div style={{ fontSize: 12.5, color: '#6b7684' }}>{k.l}</div>
                      </div>
                    ))}
                  </div>
                  {(promoRangeActive ? (promoEffStart && promoEffEnd ? `${isoToGr(promoEffStart)} – ${isoToGr(promoEffEnd)}` : '') : periodRangeText) && <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '8px 0 16px' }}>{t('d_sales_period_label')} {promoRangeActive ? `${isoToGr(promoEffStart)} – ${isoToGr(promoEffEnd)}` : periodRangeText}</p>}
                  {(() => {
                    const panel = { background: '#fff', border: '1px solid #e1e5ea', borderRadius: 10, padding: '14px 16px' };
                    const ptitle = { fontSize: 11.5, color: '#2f8f8a', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8, paddingBottom: 6, borderBottom: '2px solid #2f8f8a' };
                    return (
                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                        <div style={{ flex: '1 1 300px', minWidth: 260, display: 'flex', flexDirection: 'column', gap: 16 }}>
                          <div style={panel}>
                            <div style={ptitle}>{t('d_promo_by_category')}</div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                              <tbody>
                                {promoByCat.map(([cat, v]) => (
                                  <tr key={cat} style={{ borderTop: '1px solid #eef1f4' }}>
                                    <td style={{ padding: '6px 0' }}>{cat === '—' ? t('d_promo_no_category') : cat}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', color: '#97a2b0' }}>{v.lines}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700, width: 70 }}>{formatEuro(v.disc)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div style={panel}>
                            <div style={ptitle}>{t('d_sales_by_store_title')}</div>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                              <tbody>
                                {promoByStore.map(([store, v]) => (
                                  <tr key={store} style={{ borderTop: '1px solid #eef1f4' }}>
                                    <td style={{ padding: '6px 0', fontWeight: 600 }}>{store}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', color: '#97a2b0' }}>{v.gross ? ((v.disc / v.gross) * 100).toFixed(1) + '%' : '—'}</td>
                                    <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700, width: 70 }}>{formatEuro(v.disc)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                        <div style={{ ...panel, flex: '1 1 320px', minWidth: 280 }}>
                          <div style={ptitle}>{t('d_promo_top_products')}</div>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                            <tbody>
                              {promoTopProducts.map((p, i) => (
                                <tr key={(p.productName || '') + (p.store || '') + i} style={{ borderTop: '1px solid #eef1f4' }}>
                                  <td style={{ padding: '6px 0' }}>{p.productName}<div style={{ fontSize: 10.5, color: '#97a2b0' }}>{p.store}</div></td>
                                  <td style={{ padding: '6px 0', textAlign: 'right', color: '#97a2b0' }}>{p.totalPrice ? ((p.discount / p.totalPrice) * 100).toFixed(0) + '%' : ''}</td>
                                  <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700, width: 70 }}>{formatEuro(p.discount || 0)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()}
                  {promoDays.length > 0 && (
                    <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 10, padding: '14px 16px', marginTop: 16 }}>
                      <div style={{ fontSize: 11.5, color: '#2f8f8a', fontWeight: 700, textTransform: 'uppercase', marginBottom: 12, paddingBottom: 6, borderBottom: '2px solid #2f8f8a' }}>{t('d_promo_days_title')}</div>
                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                        {Array.from(new Set(promoDays.map((r) => r.store || '—'))).sort((a, b) => a.localeCompare(b, 'el')).map((st) => {
                          const rows = promoDays.filter((r) => (r.store || '—') === st);
                          const allDays = promoDayRowsAll.filter((r) => (r.store || '—') === st && (r.transactions || 0) > 0).length;
                          const totalDisc = rows.reduce((a, r) => a + (r.discount || 0), 0);
                          return (
                            <div key={st} style={{ flex: '1 1 380px', minWidth: 320, border: '1px solid #eef1f4', borderRadius: 8, padding: '12px 14px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 2 }}>
                                <span style={{ fontSize: 13, fontWeight: 700, color: '#16233f' }}>{st}</span>
                                <span style={{ fontSize: 13, fontWeight: 700, color: '#16233f' }}>{formatEuro(totalDisc)}</span>
                              </div>
                              <div style={{ fontSize: 12, color: '#6b7684', marginBottom: 8 }}>{rows.length} {t('d_promo_days_count')} {t('d_promo_days_of')} {allDays}</div>
                              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                                  <thead>
                                    <tr style={{ borderBottom: '1px solid #eef1f4' }}>
                                      <th style={{ textAlign: 'left', padding: '5px 0', color: '#6b7684', fontWeight: 600 }}>{t('d_promo_days_date')}</th>
                                      <th style={{ textAlign: 'right', padding: '5px 8px', color: '#6b7684', fontWeight: 600 }}>{t('d_promo_days_gross')}</th>
                                      <th style={{ textAlign: 'right', padding: '5px 8px', color: '#6b7684', fontWeight: 600 }}>%</th>
                                      <th style={{ textAlign: 'right', padding: '5px 0', color: '#6b7684', fontWeight: 600 }}>{t('d_promo_total')}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {rows.map((r) => {
                                      const gross = r.salesGross || r.totalSales || 0;
                                      const wd = new Date(r.date + 'T00:00:00Z').toLocaleDateString(lang === 'en' ? 'en-GB' : 'el-GR', { weekday: 'short', timeZone: 'UTC' });
                                      return (
                                        <tr key={r.id || r.date + r.store} style={{ borderTop: '1px solid #eef1f4' }}>
                                          <td style={{ padding: '5px 0', fontWeight: 600 }}>{String(r.date).split('-').reverse().join('/')} <span style={{ color: isOffDay(r.date) ? '#2f8f8a' : '#97a2b0', fontWeight: 400 }}>{wd}</span></td>
                                          <td style={{ padding: '5px 8px', textAlign: 'right', color: '#3a4353' }}>€{gross.toFixed(2)}</td>
                                          <td style={{ padding: '5px 8px', textAlign: 'right', color: '#97a2b0' }}>{gross ? ((r.discount / gross) * 100).toFixed(1) + '%' : '—'}</td>
                                          <td style={{ padding: '5px 0', textAlign: 'right', fontWeight: 700 }}>€{(r.discount || 0).toFixed(2)}</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Κέρδος & Κόστος — από το report Sales Summary and Cost */}
          {!isDriver && activeCard === 'margin' && (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
              <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
                {t('x2_tab_margin')}
              </div>
              <MarginCard />
            </div>
          )}

          {/* Έρευνες Ικανοποίησης */}
          {!isDriver && activeCard === 'surveys' && (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
              <SurveysDashboardCard active={activeCard === 'surveys'} canWrite={!!canWriteSurveys} />
            </div>
          )}

          {/* Κερδοφορία προϊόντων — από το report Sold Details */}
          {!isDriver && activeCard === 'prodProfit' && (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
              <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
                {t('x2_tab_prodprofit')}
              </div>
              <ProductProfitCard />
            </div>
          )}

          {/* Coffee — ξεχωριστές κινήσεις */}
          {!isDriver && activeCard === 'coffee' && (
            <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
              <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
                <Icon name="coffee" /> {t('d_coffee_title')}
              </div>
              {renderGaps()}
              {coffeeRows.length === 0 ? (
                <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_coffee_empty')}</p>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 18 }}>
                    <div><div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>{formatEuro(coffeeNet)}</div><div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_net')}</div></div>
                    <div><div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>{coffeeSold}</div><div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_coffee_pieces')}</div></div>
                    <div><div style={{ fontSize: 30, fontWeight: 700, color: fcColor(coffeeFc) }}>{coffeeFc.toFixed(1)}%</div><div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_sales_fc')}{coffeeCostEstimated ? ` · ${t('d_coffee_avg_cost_note')}` : ''}</div></div>
                    <div><div style={{ fontSize: 30, fontWeight: 700, color: '#1d7a4c' }}>{formatEuro(coffeeProfit)}</div><div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_coffee_profit')}</div></div>
                    <div><div style={{ fontSize: 30, fontWeight: 700, color: '#16233f' }}>{coffeeShare.toFixed(1)}%</div><div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_coffee_share')}</div></div>
                  </div>
                  <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 100%', minWidth: 280 }}>
                      <div style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase', marginBottom: 6 }}>{t('d_sales_by_store_title')}</div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                        <tbody>
                          {coffeeByStore.map(([store, v]) => (
                            <tr key={store} style={{ borderTop: '1px solid #eef1f4' }}>
                              <td style={{ padding: '6px 0', fontWeight: 600 }}>{store}</td>
                              <td style={{ padding: '6px 0', textAlign: 'right' }}>{v.sold} {t('d_pieces_abbr')}</td>
                              <td style={{ padding: '6px 0', textAlign: 'right', color: '#6b7684' }}>{(() => { const dc = coffeeDaily.filter((r) => r.store === store && !r.missing).length; return dc ? tr('{p0} τεμ./ημέρα', { p0: (v.sold / dc).toFixed(1) }) : '—'; })()}</td>
                              <td style={{ padding: '6px 0', textAlign: 'right', fontWeight: 700 }}>{formatEuro(v.net)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div style={{ flex: '1 1 100%', minWidth: 280 }}>
                      <div style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase', marginBottom: 8 }}>{t('d_coffee_by_day')}</div>
                      {coffeeDailyStores.map((st) => {
                        const rows = coffeeDaily.filter((r) => r.store === st);
                        const totSold = rows.reduce((a, r) => a + (r.missing ? 0 : r.sold || 0), 0);
                        const totNet = rows.reduce((a, r) => a + (r.missing ? 0 : r.net || 0), 0);
                        const maxSold = Math.max(1, ...rows.map((r) => (r.missing ? 0 : r.sold || 0)));
                        const daysCount = rows.filter((r) => !r.missing).length;
                        const split = { wk: { sold: 0, n: 0 }, we: { sold: 0, n: 0 } };
                        rows.forEach((r) => { if (r.missing) return; const w = new Date(r.date + 'T00:00:00Z').getUTCDay(); const g = w === 0 || w === 6 ? split.we : split.wk; g.sold += r.sold || 0; g.n += 1; });
                        const avgTxt = (g) => (g.n ? (g.sold / g.n).toFixed(1) + ' ' + tr('τεμ./ημέρα') + ' (' + g.n + ' ' + tr('ημέρες') + ')' : '—');
                        return (
                          <div key={st} style={{ border: '1px solid #e1e5ea', borderRadius: 10, overflow: 'hidden', marginBottom: 14 }}>
                            <div
                              onClick={() => setHiddenCoffeeStores((h) => ({ ...h, [st]: !h[st] }))}
                              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', padding: '10px 14px', background: '#f4f7f9', borderBottom: hiddenCoffeeStores[st] ? 'none' : '1px solid #e1e5ea', cursor: 'pointer' }}
                            >
                              <span style={{ fontSize: 14, fontWeight: 700, color: '#16233f' }}>{st}</span>
                              <span style={{ fontSize: 12.5, color: '#6b7684' }}>{totSold} {t('d_pieces_abbr')}{daysCount ? tr(' · {p0} τεμ./ημέρα', { p0: (totSold / daysCount).toFixed(1) }) : ''} · {eur2(totNet)}{totSold ? ` · ${t('d_coffee_col_avg')} ${eur2(totNet / totSold)}` : ''} <span style={{ color: '#2f8f8a', marginLeft: 8 }}>{hiddenCoffeeStores[st] ? tr('Εμφάνιση ▾') : tr('Απόκρυψη ▴')}</span>
                              <span style={{ flexBasis: '100%', fontSize: 12, color: '#6b7684' }}>{tr('Καθημερινές')}: <strong>{avgTxt(split.wk)}</strong> · {tr('Σαββατοκύριακο')}: <strong style={{ color: '#c98a1f' }}>{avgTxt(split.we)}</strong></span></span>
                            </div>
                            {!hiddenCoffeeStores[st] && <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                              <thead>
                                <tr style={{ color: '#97a2b0', fontSize: 11.5 }}>
                                  <th style={{ padding: '8px 14px', textAlign: 'left', fontWeight: 700 }}>{t('d_coffee_col_date')}</th>
                                  <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, width: 80 }}>{t('d_coffee_pieces')}</th>
                                  <th style={{ padding: '8px 8px', width: '30%' }}></th>
                                  <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, width: 100 }}>{t('d_coffee_col_avg')}</th>
                                  <th style={{ padding: '8px 14px', textAlign: 'right', fontWeight: 700, width: 100 }}>{t('d_coffee_col_value')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((r, i) => {
                                  const sold = r.missing ? 0 : r.sold || 0;
                                  const zero = !r.missing && sold === 0;
                                  const wd = new Date(r.date + 'T00:00:00Z').getUTCDay();
                                  const weekend = wd === 0 || wd === 6;
                                  const muted = r.missing || zero;
                                  return (
                                    <tr key={r.date + i} style={{ borderTop: '1px solid #eef1f4', background: weekend ? '#fafbfc' : undefined, color: muted ? '#b3bcc7' : '#16233f' }}>
                                      <td style={{ padding: '8px 14px' }}>
                                        <span style={{ display: 'inline-block', width: 30, color: weekend ? '#c98a1f' : '#97a2b0', fontSize: 11.5, fontWeight: 600 }}>{COFFEE_WD[wd]}</span>
                                        {coffeeDayLabel(r)}
                                      </td>
                                      <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 600 }}>{r.missing ? '—' : sold}</td>
                                      <td style={{ padding: '8px 8px' }}>
                                        {!muted && <div style={{ height: 8, borderRadius: 4, background: '#e6f2f1' }}><div style={{ width: `${(sold / maxSold) * 100}%`, height: 8, borderRadius: 4, background: '#2f8f8a' }} /></div>}
                                      </td>
                                      <td style={{ padding: '8px 8px', textAlign: 'right', color: muted ? undefined : '#6b7684' }}>{muted ? '—' : eur2(r.net / sold)}</td>
                                      <td style={{ padding: '8px 14px', textAlign: 'right', fontWeight: muted ? 400 : 700 }}>{r.missing ? '—' : eur2(r.net)}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>}
                          </div>
                        );
                      })}
                      {coffeeDailyHasGap && <p style={{ fontSize: 11.5, color: '#97a2b0', margin: '4px 0 0' }}>{t('d_coffee_by_day_note')}</p>}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. Ληγμένα */}
          {activeCard === 'expired' && (
          <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
            <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#c0392b', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
              {t('d_expired_title')}
            </div>
          <ExpiryReminder entries={entries} />

            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 22 }}>
              <div>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#c0392b' }}>{expiredQty}</div>
                <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_expired_pieces')}</div>
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#c0392b' }}>{bucketToday}</div>
                <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_today_pieces')}</div>
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#e0703a' }}>{tomorrowQty}</div>
                <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_tomorrow_pieces')}</div>
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#c98a1f' }}>{soonQty}</div>
                <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_soon_pieces')}</div>
              </div>
              <div>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#16233f' }}>{totalQty}</div>
                <div style={{ fontSize: 12.5, color: '#6b7684' }}>{t('d_total_pieces')}</div>
              </div>
            </div>

            <div style={{ borderTop: '1px solid #eef1f4', paddingTop: 18 }}>
              <div style={{ fontSize: 13.5, color: '#16233f', fontWeight: 700, marginBottom: 14 }}>
                {t('d_soon_analysis_title')}
              </div>
              {totalQty === 0 ? (
                <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_no_soon')}</p>
              ) : (
                <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 260px', minWidth: 240 }}>
                    {soonQty === 0 ? (
                      <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_no_soon')}</p>
                    ) : (
                      <>
                        <Bar label={t('d_bucket_today')} value={bucketToday} max={maxBucket} color="#c0392b" />
                        <Bar label={t('d_bucket_1_3')} value={bucket1_3} max={maxBucket} color="#e0703a" />
                        <Bar label={t('d_bucket_4_7')} value={bucket4_7} max={maxBucket} color="#c98a1f" />
                      </>
                    )}
                  </div>
                  <div style={{ flex: '1 1 300px', minWidth: 260 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: '#97a2b0', fontWeight: 700, textTransform: 'uppercase' }}>
                        {t('d_by_store_soon')}
                      </span>
                      <div style={{ display: 'flex', gap: 10, fontSize: 10.5, color: '#6b7684', flexWrap: 'wrap' }}>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#7a1f1f', marginRight: 3 }} />{t('d_expired_title')}</span>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#c0392b', marginRight: 3 }} />{t('d_bucket_today')}</span>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#e0703a', marginRight: 3 }} />{t('d_bucket_1_3')}</span>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#c98a1f', marginRight: 3 }} />{t('d_bucket_4_7')}</span>
                        <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#b9c3d6', marginRight: 3 }} />{t('d_bucket_rest')}</span>
                      </div>
                    </div>
                    {storeBreakdown.map(([store, s]) => {
                      const pctExpired = s.total ? Math.round((s.expired / s.total) * 100) : 0;
                      const pctToday = s.total ? Math.round((s.today / s.total) * 100) : 0;
                      const pct1_3 = s.total ? Math.round((s.d1_3 / s.total) * 100) : 0;
                      const pct4_7 = s.total ? Math.round((s.d4_7 / s.total) * 100) : 0;
                      const pctRest = s.total ? Math.max(0, 100 - pctExpired - pctToday - pct1_3 - pct4_7) : 0;
                      return (
                        <div key={store} style={{ marginBottom: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                            <span style={{ fontSize: 13 }}>{store}</span>
                            <strong style={{ fontSize: 13 }}>{s.total} {t('d_pieces_abbr')}</strong>
                          </div>
                          <div style={{ display: 'flex', height: 20, borderRadius: 5, overflow: 'hidden', background: '#f1f3f5' }}>
                            {s.expired > 0 && (
                              <div
                                style={{ width: pctExpired + '%', background: '#7a1f1f', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 1px rgba(0,0,0,0.35)' }}>{s.expired}</span>
                              </div>
                            )}
                            {s.today > 0 && (
                              <div
                                style={{ width: pctToday + '%', background: '#c0392b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 1px rgba(0,0,0,0.35)' }}>{s.today}</span>
                              </div>
                            )}
                            {s.d1_3 > 0 && (
                              <div
                                style={{ width: pct1_3 + '%', background: '#e0703a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 1px rgba(0,0,0,0.35)' }}>{s.d1_3}</span>
                              </div>
                            )}
                            {s.d4_7 > 0 && (
                              <div
                                style={{ width: pct4_7 + '%', background: '#c98a1f', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 1px rgba(0,0,0,0.35)' }}>{s.d4_7}</span>
                              </div>
                            )}
                            {s.rest > 0 && (
                              <div
                                style={{ width: pctRest + '%', background: '#b9c3d6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                              >
                                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#16233f', textShadow: '0 1px 1px rgba(255,255,255,0.35)' }}>{s.rest}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
          )}

          {/* 3. Επαφές ανά Status — κάτω, σε πλήρες πλάτος */}
          {!isDriver && activeCard === 'contacts' && (
          <div style={{ background: '#fff', border: '1px solid #e1e5ea', borderRadius: 12, padding: 22, overflow: 'hidden' }}>
            <div style={{ margin: '-22px -22px 16px', padding: '14px 22px', background: '#2f8f8a', color: '#fff', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', borderRadius: '12px 12px 0 0' }}>
              {t('d_contacts_by_status')}
            </div>
            {contacts.length === 0 ? (
              <p style={{ fontSize: 13, color: '#97a2b0', margin: 0 }}>{t('d_no_contacts')}</p>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', marginBottom: 22, paddingBottom: 16, borderBottom: '1px solid #eef1f4' }}>
                  <div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: '#16233f' }}>{contacts.length}</div>
                    <div style={{ fontSize: 12, color: '#6b7684' }}>{t('d_cs_total')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: '#27ae60' }}>{closedCount} <span style={{ fontSize: 14, fontWeight: 600 }}>({contacts.length ? Math.round((closedCount / contacts.length) * 100) : 0}%)</span></div>
                    <div style={{ fontSize: 12, color: '#6b7684' }}>{t('d_cs_closed')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: '#27ae60' }}>{closedPeople.toLocaleString('el-GR')}</div>
                    <div style={{ fontSize: 12, color: '#6b7684' }}>{t('d_cs_closed_people')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: '#2f8f8a' }}>{totalPeople.toLocaleString('el-GR')}</div>
                    <div style={{ fontSize: 12, color: '#6b7684' }}>{t('d_cs_total_people')}</div>
                  </div>
                </div>
                {statusOrder.map((key) => {
                  const count = statusGroups[key] || 0;
                  if (count === 0) return null;
                  const pct = contacts.length ? Math.round((count / contacts.length) * 100) : 0;
                  const people = peopleByStatus[key] || 0;
                  const color = contactStatusColors[key] || CONTACT_STATUS_COLORS[key] || (key ? '#6b7684' : '#c7cdd6');
                  return (
                    <div key={key || 'none'} style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5, gap: 12, flexWrap: 'wrap' }}>
                        <span style={{ background: color, color: '#fff', borderRadius: 12, padding: '3px 12px', fontSize: 14, fontWeight: 700 }}>{key ? (statusLabelKeys[key] ? t(statusLabelKeys[key]) : key) : t('d_no_status')}</span>
                        <span style={{ fontSize: 15, fontWeight: 700 }}>
                          {count} <span style={{ fontSize: 12.5, color: '#97a2b0', fontWeight: 400 }}>({pct}%)</span>
                          <span style={{ marginLeft: 14, fontSize: 12.5, color: '#6b7684', fontWeight: 600 }}>{people.toLocaleString('el-GR')} {t('d_cs_people_unit')}</span>
                        </span>
                      </div>
                      <div style={{ height: 10, background: '#f1f3f5', borderRadius: 6, overflow: 'hidden' }}>
                        <div style={{ width: pct + '%', height: '100%', background: color }} />
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
