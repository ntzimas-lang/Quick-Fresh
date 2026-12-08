import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
const ProductsView = lazy(() => import('./components/ProductsView.jsx'));
const ContactsView = lazy(() => import('./components/ContactsView.jsx'));
const HistoryView = lazy(() => import('./components/HistoryView.jsx'));
const ProductEntryView = lazy(() => import('./components/ProductEntryView.jsx'));
const ExpiredReportView = lazy(() => import('./components/ExpiredReportView.jsx'));
const DestructionsReportView = lazy(() => import('./components/DestructionsReportView.jsx'));
const DeliveryShortagesView = lazy(() => import('./components/DeliveryShortagesView.jsx'));
const StoreEquipmentView = lazy(() => import('./components/StoreEquipmentView.jsx'));
const PendingInstallationsView = lazy(() => import('./components/PendingInstallationsView.jsx'));
const Order365View = lazy(() => import('./components/Order365View.jsx'));
const PushersOrderView = lazy(() => import('./components/PushersOrderView.jsx'));
const ManufacturerOrdersView = lazy(() => import('./components/ManufacturerOrdersView.jsx'));
const NcAttachmentsView = lazy(() => import('./components/NcAttachmentsView.jsx'));
const ScenariosView = lazy(() => import('./components/ScenariosView.jsx'));
const CustomerOffersView = lazy(() => import('./components/CustomerOffersView.jsx'));
const FBInventoryView = lazy(() => import('./components/FBInventoryView.jsx'));
const ErpView = lazy(() => import('./components/ErpView.jsx'));
const UsersView = lazy(() => import('./components/UsersView.jsx'));
const DeliveryNotesView = lazy(() => import('./components/DeliveryNotesView.jsx'));
const DashboardView = lazy(() => import('./components/DashboardView.jsx'));
const SalesView = lazy(() => import('./components/SalesView.jsx'));
const ForecastView = lazy(() => import('./components/ForecastView.jsx'));
import GlobalSearch from './components/GlobalSearch.jsx';
import Login from './components/Login.jsx';
import { Auth, Entries, StoreEquipment, Tasks2, TemperatureLogs, Destructions, DeliveryShortages, SalesDaily, Surveys } from './api.js';
import { shortagesByDay } from './shortagesPending.js';
import { pendingByDay } from './destructionsPending.js';
import { computeMissingTemps, notifyTemps } from './tempReminders.js';
const TemperatureView = lazy(() => import('./components/TemperatureView.jsx'));
const Tasks2View = lazy(() => import('./components/Tasks2View.jsx'));
const SurveysView = lazy(() => import('./components/SatisfactionSurveys.jsx').then((m) => ({ default: m.SurveysView })));
const StoreOpeningView = lazy(() => import('./components/StoreOpeningView.jsx'));
const PlanogramView = lazy(() => import('./components/PlanogramView.jsx'));
const PriceLabelsView = lazy(() => import('./components/PriceLabelsView.jsx'));
const InventoryView = lazy(() => import('./components/InventoryView.jsx'));
const DriverMapView = lazy(() => import('./components/DriverMapView.jsx'));
import DriverTracker from './components/DriverTracker.jsx';
const OrdersCalendarView = lazy(() => import('./components/OrdersCalendarView.jsx'));
const followupDueCount = (list) => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); return (list || []).filter((x) => x.id !== 'config-categories' && x.kind !== 'config' && x.status !== 'done' && x.reminderDate && x.reminderDate <= d).length; };
import { contractAlertCount } from './contractUtils.js';
import { computeSurveysDue } from './surveysDue.js';
import { useLanguage } from './LanguageContext.jsx';
import { tr } from './i18n-gr.js';

const SIDEBAR_KEY = 'qf_sidebar_open';
const SOON_DAYS = 7; // πόσες ημέρες πριν τη λήξη θεωρείται "επικείμενη λήξη" για το badge
// Η Επαναφορά διαγραφών στο Ιστορικό είναι σκόπιμα περιορισμένη ΜΟΝΟ σε αυτό το email
// (όχι σε όλους τους Super User) — έτσι το ζήτησε ρητά ο ιδιοκτήτης.
const HISTORY_RESTORE_OWNER_EMAIL = 'ntzimas@gmail.com';

function daysDiff(expiryDateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(expiryDateStr + 'T00:00:00');
  return Math.round((expiry.getTime() - today.getTime()) / 86400000);
}


// Μινιμαλιστικά γραμμικά εικονίδια (stroke = currentColor) για το πλαϊνό μενού.
const NAV_ICON_PATHS = {
  temp: <><path d="M14 14.8V5a2 2 0 10-4 0v9.8a4 4 0 104 0z" /><path d="M12 9v7" /></>,
  survey: <><path d="M4 5h16v11H9l-5 4V5z" /><path d="M8 9h8M8 12.5h5" /></>,
  tasks: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8l1.5 1.5L12 7M8 15l1.5 1.5L12 14M14 8.5h3M14 15.5h3" /></>,
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  entry: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  expired: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  destructions: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  shortages: <><path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
  contacts: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  attachments: <><path d="M21 12l-8.5 8.5a5 5 0 01-7-7L14 5a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 8" /></>,
  stores: <><path d="M3 9l1.5-5h15L21 9M3 9h18M3 9v11h18V9M9 20v-6h6v6" /></>,
  installations: <><path d="M14.7 6.3a4 4 0 01-5 5L4 17l3 3 5.7-5.7a4 4 0 005-5l-2.5 2.5-2.5-.5-.5-2.5 2.5-2.5z" /></>,
  products: <><path d="M6 7h12l1 13H5L6 7z" /><path d="M9 7V6a3 3 0 016 0v1" /></>,
  erp: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
  scenarios: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  fb: <><path d="M5 8h12v6a5 5 0 01-5 5h-2a5 5 0 01-5-5V8z" /><path d="M17 10h2a2 2 0 010 4h-2M8 3v2M12 3v2" /></>,
  forecast: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  history: <><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.5L3 9" /><path d="M3 4v5h5M12 8v4l3 2" /></>,
  sales: <><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></>,
  helpers: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 4.5a3.5 3.5 0 010 7M18 14.5c2.5.5 4 2.2 4 5" /></>
};
function NavLabel({ icon, children, badge, badgeRed }) {
  const pill = (bg, n) => (
    <span style={{ minWidth: 17, height: 17, padding: '0 5px', borderRadius: 9, background: bg, color: '#fff', fontSize: 10.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{n}</span>
  );
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: 0.9 }}>
        {NAV_ICON_PATHS[icon]}
      </svg>
      <span>{children}</span>
      {(badgeRed > 0 || badge > 0) && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {badgeRed > 0 && pill('#c0392b', badgeRed)}
          {badge > 0 && pill('#e0703a', badge)}
        </span>
      )}
    </span>
  );
}

export default function App() {
  const { lang, setLang, t } = useLanguage();
  const [view, setView] = useState('dashboard');
  const [helpersOpen, setHelpersOpen] = useState(false);
  const [installsOpen, setInstallsOpen] = useState(false);
  const [session, setSession] = useState(undefined); // undefined = loading, null = logged out
  const [profile, setProfile] = useState(null);
  // Όταν πατιέται "+ Νέα Καταστροφή" στο Report Καταστροφών, θέλουμε να πάμε κατευθείαν
  // στην Καταχώρηση με προεπιλεγμένη τη λειτουργία "Καταστροφή" — one-shot τιμή, καταναλώνεται
  // από το ProductEntryView μόλις ανοίξει.
  const [pendingEntryMode, setPendingEntryMode] = useState(null);
  // Στόχοι "άφιξης" από την καθολική αναζήτηση (sidebar) — κάθε ένα καταναλώνεται
  // (ξαναγίνεται null) από το αντίστοιχο view μόλις το χρησιμοποιήσει, ώστε ένα δεύτερο
  // κλικ στο ίδιο αποτέλεσμα να ξαναδουλέψει κανονικά.
  const [jumpProductId, setJumpProductId] = useState(null);
  const [jumpExpiredSearch, setJumpExpiredSearch] = useState(null);
  const [jumpDestructionsSearch, setJumpDestructionsSearch] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      const v = localStorage.getItem(SIDEBAR_KEY);
      if (v !== null) return v === '1';
      // Πρώτη φορά: σε στενή οθόνη (κινητό) ξεκινάει κρυμμένο για περισσότερο χώρο.
      return typeof window === 'undefined' || window.innerWidth > 640;
    } catch (e) {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? '1' : '0');
    } catch (e) {
      // ignore storage errors
    }
  }, [sidebarOpen]);

  // Η ροδέλα του mouse δεν πρέπει να αλλάζει κατά λάθος έναν αριθμό ενώ ο χρήστης
  // απλά κάνει scroll στη σελίδα (κλασικό πρόβλημα στα input type="number").
  useEffect(() => {
    function blurNumberInputOnWheel() {
      if (document.activeElement && document.activeElement.type === 'number') {
        document.activeElement.blur();
      }
    }
    document.addEventListener('wheel', blurNumberInputOnWheel, { passive: true });
    return () => document.removeEventListener('wheel', blurNumberInputOnWheel);
  }, []);

  useEffect(() => {
    Auth.getSession().then((s) => setSession(s || null));
    const sub = Auth.onAuthStateChange((s) => setSession(s || null));
    return () => sub && sub.unsubscribe && sub.unsubscribe();
  }, []);

  useEffect(() => {
    if (session && session.user) {
      Auth.getMyProfile(session.user.id)
        .then(setProfile)
        .catch(() => setProfile({ role: 'viewer', email: session.user.email }));
    } else {
      setProfile(null);
    }
  }, [session]);

  useEffect(() => {
    if (profile?.role === 'driver' && view === 'products') {
      setView('entry');
    }
  }, [profile]);

  // Badge στο μενού για "Report Ληγμένα" — δείχνει πόσα έχουν ήδη λήξει ή λήγουν
  // σύντομα, ώστε να μη χρειάζεται να μπαίνεις χειροκίνητα για να το δεις.
  const [alertCounts, setAlertCounts] = useState({ expired: 0, soon: 0, tomorrow: 0, todayEntries: 0, contracts: 0, tasks: 0, temps: 0, destr: 0, short: 0, survey: 0 });

  // Οι οθόνες φορτώνονται (και τρέχουν τα δεδομένα τους) μόνο όταν τις ανοίξεις για πρώτη φορά.
  const [seen, setSeen] = useState({});
  useEffect(() => { setSeen((m) => (m[view] ? m : { ...m, [view]: true })); }, [view]);
  const isSeen = (k) => !!seen[k] || view === k;

  const lastSurveyCalc = useRef({ at: 0, n: 0 });
  const lastRefresh = useRef(0);
  async function refreshAlertCounts() {
    lastRefresh.current = Date.now();
    try {
      // Όλα τα αιτήματα τρέχουν παράλληλα· η αποτυχία ενός δεν επηρεάζει τα υπόλοιπα.
      const safe = (p, fallback) => p.catch(() => fallback);
      const [list, equipment, followups, tempLogs, destrList, shortList] = await Promise.all([
        Entries.list(),
        safe(StoreEquipment.list(), null),
        safe(Tasks2.list(), null),
        safe(TemperatureLogs.list(), null),
        safe(Destructions.list(), null),
        safe(DeliveryShortages.list(), null)
      ]);
      let expired = 0;
      let soon = 0;
      let tomorrow = 0;
      let todayEntries = 0;
      list.forEach((e) => {
        if (!e.expiryDate) return;
        // Μετράμε τεμάχια (ποσότητα), όχι αριθμό καταχωρήσεων — ίδια λογική με τον
        // Πίνακα Ελέγχου, ώστε ο αριθμός στο badge να ταιριάζει με αυτόν εκεί.
        const q = Number(e.quantity);
        const qty = Number.isFinite(q) && q > 0 ? q : 1;
        const d = daysDiff(e.expiryDate);
        if (d === 1) tomorrow += 1;
        if (d <= 0) todayEntries += 1;
        if (d < 0) expired += qty;
        else if (d <= SOON_DAYS) soon += qty;
      });
      const contracts = equipment ? contractAlertCount(equipment) : 0;
      const tasks = followups ? followupDueCount(followups) : 0;
      let temps = 0;
      if (equipment && tempLogs) {
        const miss = computeMissingTemps(equipment, tempLogs);
        temps = miss.reduce((a, m) => a + m.missing, 0);
        notifyTemps(miss);
      }
      const destr = destrList ? pendingByDay(destrList).length : 0;
      const short = shortList ? shortagesByDay(shortList).length : 0;
      // Οι έρευνες (βαριά ερώτηση: όλες οι ημερήσιες πωλήσεις) υπολογίζονται το πολύ κάθε 30 λεπτά
      let survey = lastSurveyCalc.current.n;
      if (Date.now() - lastSurveyCalc.current.at > 30 * 60 * 1000) {
        try {
          survey = computeSurveysDue(await SalesDaily.list(), await Surveys.list()).length;
          lastSurveyCalc.current = { at: Date.now(), n: survey };
        } catch (err) { /* χωρίς badge ερευνών */ }
      }
      setAlertCounts((prev) => ({ expired, soon, tomorrow, todayEntries, contracts, tasks, temps, destr, short, survey: lastSurveyCalc.current.at ? survey : prev.survey }));
    } catch (e) {
      // αν αποτύχει, απλά δεν δείχνουμε badge — δεν χρειάζεται να ενοχλήσουμε τον χρήστη
    }
  }

  useEffect(() => {
    if (session && session.user) {
      refreshAlertCounts();
      const interval = setInterval(refreshAlertCounts, 5 * 60 * 1000);
      return () => clearInterval(interval);
    }
  }, [session]);

  // Σε αλλαγή οθόνης ανανεώνουμε τα badge το πολύ μία φορά ανά 2 λεπτά (πριν: σε κάθε κλικ)
  useEffect(() => {
    if (session && session.user && Date.now() - lastRefresh.current > 2 * 60 * 1000) refreshAlertCounts();
  }, [view]);

  if (session === undefined) {
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: '#97a2b0' }}>{t('d_loading')}</div>;
  }

  if (!session) {
    return <Login />;
  }

  const role = profile?.role || 'viewer';
  // Ο ρόλος "Χρήστης" (user) μπορεί να κάνει καταχωρήσεις/επεξεργασίες παντού όπως ο
  // Super User — μόνο ο Viewer (και ο περιορισμένος Οδηγός, μέσω των ξεχωριστών nav-guards
  // παρακάτω) μένει readOnly. Η διαγραφή παραμένει ξεχωριστό δικαίωμα (canDelete), μόνο
  // για τον Super User.
  const readOnly = role !== 'super_user' && role !== 'user';
  // Ο οδηγός μπορεί να ΕΠΕΞΕΡΓΑΖΕΤΑΙ ό,τι βλέπει (ληγμένα, καταστροφές, ελλείψεις, θερμοκρασίες), όχι να διαγράφει
  const canEditData = role === 'super_user' || role === 'user' || role === 'driver';

  return (
    <div className="app">
      {!sidebarOpen && (
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarOpen(true)}
          title={t('show_menu')}
        >
          ☰
        </button>
      )}
      {sidebarOpen && (
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">QF</div>
          <div className="brand-name" style={{ flex: 1 }}>Quick &amp; Fresh</div>
          <button
            className="sidebar-toggle sidebar-toggle--inline"
            onClick={() => setSidebarOpen(false)}
            title={t('hide_menu')}
          >
            ‹
          </button>
        </div>
        <GlobalSearch
          onNavigate={setView}
          onJumpProduct={setJumpProductId}
          onJumpExpired={setJumpExpiredSearch}
          onJumpDestructions={setJumpDestructionsSearch}
        />
        <nav className="nav">
          <button
            className={'nav-item' + (view === 'dashboard' ? ' active' : '')}
            onClick={() => setView('dashboard')}
          >
            <NavLabel icon="dashboard">{t('nav_dashboard')}</NavLabel>
          </button>
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'tasks2' ? ' active' : '')}
              onClick={() => setView('tasks2')}
            >
              <NavLabel icon="tasks" badge={alertCounts.tasks} badgeRed={alertCounts.tasks}>Tasks</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'surveys' ? ' active' : '')}
              onClick={() => setView('surveys')}
            >
              <NavLabel icon="survey" badge={alertCounts.survey} badgeRed={alertCounts.survey}>{tr('Έρευνες Ικανοποίησης')}</NavLabel>
            </button>
          )}
          {(role === 'super_user' || role === 'user' || role === 'driver') && (
            <button
              className={'nav-item' + (view === 'inventory' ? ' active' : '')}
              onClick={() => setView('inventory')}
            >
              <NavLabel icon="entry">{tr('Απογραφή')}</NavLabel>
            </button>
          )}
          <button
            className={'nav-item' + (view === 'orderscal' ? ' active' : '')}
            onClick={() => setView('orderscal')}
          >
            <NavLabel icon="entry">{tr('Ημερολόγιο παραγγελιών')}</NavLabel>
          </button>
          {(role === 'super_user' || role === 'user') && (
            <button
              className={'nav-item' + (view === 'drivermap' ? ' active' : '')}
              onClick={() => setView('drivermap')}
            >
              <NavLabel icon="entry">{tr('Χάρτης οδηγού')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'planogram' ? ' active' : '')}
              onClick={() => setView('planogram')}
            >
              <NavLabel icon="products">{tr('Πλανόγραμμα')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'opening' ? ' active' : '')}
              onClick={() => setView('opening')}
            >
              <NavLabel icon="stores">{tr('Άνοιγμα Καταστήματος')}</NavLabel>
            </button>
          )}
          <div style={{ height: 14 }} />
          <button
            className={'nav-item' + (view === 'temperature' ? ' active' : '')}
            onClick={() => setView('temperature')}
          >
            <NavLabel icon="temp" badge={alertCounts.temps} badgeRed={alertCounts.temps}>{tr('Θερμοκρασίες')}</NavLabel>
          </button>
          <button
            className={'nav-item' + (view === 'entry' ? ' active' : '')}
            onClick={() => setView('entry')}
          >
            <NavLabel icon="entry">{t('nav_entry')}</NavLabel>
          </button>
          <button
            className={'nav-item' + (view === 'expired' ? ' active' : '')}
            onClick={() => setView('expired')}
          >
            <NavLabel icon="expired" badge={alertCounts.tomorrow} badgeRed={alertCounts.todayEntries}>{t('nav_expired')}</NavLabel>
          </button>
          <button
            className={'nav-item' + (view === 'destructionsReport' ? ' active' : '')}
            onClick={() => setView('destructionsReport')}
          >
            <NavLabel icon="destructions" badge={role !== 'driver' ? alertCounts.destr : 0} badgeRed={role !== 'driver' ? alertCounts.destr : 0}>{t('nav_destructions_store')}</NavLabel>
          </button>
          <button
            className={'nav-item' + (view === 'destructionsSample' ? ' active' : '')}
            onClick={() => setView('destructionsSample')}
          >
            <NavLabel icon="destructions">{t('nav_destructions_sample')}</NavLabel>
          </button>
          <button
            className={'nav-item' + (view === 'deliveryShortages' ? ' active' : '')}
            onClick={() => setView('deliveryShortages')}
          >
            <NavLabel icon="shortages" badge={role !== 'driver' ? alertCounts.short : 0} badgeRed={role !== 'driver' ? alertCounts.short : 0}>{t('nav_delivery_shortages')}</NavLabel>
          </button>
          {role !== 'driver' && (
            <button className={'nav-item' + (view === 'deliveryNotes' ? ' active' : '')} onClick={() => setView('deliveryNotes')}>
              <NavLabel icon="shortages">{tr('Δελτία Αποστολής')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && <div style={{ height: 14 }} />}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'contacts' ? ' active' : '')}
              onClick={() => setView('contacts')}
            >
              <NavLabel icon="contacts">{t('nav_contacts')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'storeEquipment' ? ' active' : '')}
              onClick={() => setView('storeEquipment')}
            >
              <NavLabel icon="stores" badge={alertCounts.contracts}>{t('nav_store_equipment')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'scenarios' ? ' active' : '')}
              onClick={() => setView('scenarios')}
            >
              <NavLabel icon="scenarios">{t('nav_scenarios')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'customerOffers' ? ' active' : '')}
              onClick={() => setView('customerOffers')}
            >
              <NavLabel icon="scenarios">{tr('Προσφορά πελάτη')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && <div style={{ height: 14 }} />}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'products' ? ' active' : '')}
              onClick={() => setView('products')}
            >
              <NavLabel icon="products">{t('nav_products')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && (
            <button
              className={'nav-item' + (view === 'pricelabels' ? ' active' : '')}
              onClick={() => setView('pricelabels')}
            >
              <NavLabel icon="products">{tr('Ετικέτες τιμών')}</NavLabel>
            </button>
          )}
          {role !== 'driver' && <div style={{ height: 14 }} />}
          {role !== 'driver' && (
            <>
              <button
                className={'nav-item' + (!installsOpen && ['pendingInstallations', 'manufacturerOrders', 'quoteLocal', 'order365', 'orderPushers'].includes(view) ? ' active' : '')}
                onClick={() => setInstallsOpen((v) => !v)}
              >
                <NavLabel icon="installations">{t('nav_installs_group')}</NavLabel>
                <span style={{ fontSize: 11, opacity: 0.7 }}>{installsOpen ? '▲' : '▼'}</span>
              </button>
              {installsOpen && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 14 }}>
                  <button className={'nav-item' + (view === 'pendingInstallations' ? ' active' : '')} onClick={() => setView('pendingInstallations')}>
                    <NavLabel icon="installations">{t('nav_pending_installations')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'manufacturerOrders' ? ' active' : '')} onClick={() => setView('manufacturerOrders')}>
                    <NavLabel icon="installations">{t('nav_manufacturer_orders')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'quoteLocal' ? ' active' : '')} onClick={() => setView('quoteLocal')}>
                    <NavLabel icon="installations">{t('nav_quote_local')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'order365' ? ' active' : '')} onClick={() => setView('order365')}>
                    <NavLabel icon="installations">{t('nav_order_365')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'orderPushers' ? ' active' : '')} onClick={() => setView('orderPushers')}>
                    <NavLabel icon="installations">{t('nav_order_pushers')}</NavLabel>
                  </button>
                </div>
              )}
              <button
                className={'nav-item' + (!helpersOpen && ['sales', 'ncAttachments', 'erp', 'forecast', 'fbInventory', 'history', 'users'].includes(view) ? ' active' : '')}
                onClick={() => setHelpersOpen((v) => !v)}
              >
                <NavLabel icon="helpers">{t('nav_helpers')}</NavLabel>
                <span style={{ fontSize: 11, opacity: 0.7 }}>{helpersOpen ? '▲' : '▼'}</span>
              </button>
              {helpersOpen && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 14 }}>
                  <button className={'nav-item' + (view === 'sales' ? ' active' : '')} onClick={() => setView('sales')}>
                    <NavLabel icon="sales">{t('nav_sales')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'ncAttachments' ? ' active' : '')} onClick={() => setView('ncAttachments')}>
                    <NavLabel icon="attachments">{t('nav_nc_attachments')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'erp' ? ' active' : '')} onClick={() => setView('erp')}>
                    <NavLabel icon="erp">{t('nav_erp')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'forecast' ? ' active' : '')} onClick={() => setView('forecast')}>
                    <NavLabel icon="forecast">{t('nav_forecast')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'fbInventory' ? ' active' : '')} onClick={() => setView('fbInventory')}>
                    <NavLabel icon="fb">{t('nav_fb_inventory')}</NavLabel>
                  </button>
                  <button className={'nav-item' + (view === 'history' ? ' active' : '')} onClick={() => setView('history')}>
                    <NavLabel icon="history">{t('nav_history')}</NavLabel>
                  </button>
                  {role === 'super_user' && (
                    <button className={'nav-item' + (view === 'users' ? ' active' : '')} onClick={() => setView('users')}>
                      <NavLabel icon="users">{t('nav_users')}</NavLabel>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          <div style={{ height: 14 }} />
          <button
            className="nav-item lang-toggle"
            onClick={() => setLang(lang === 'el' ? 'en' : 'el')}
            title={t('language')}
          >
            <span>{t('language')}</span>
            <span className="lang-badge">{lang === 'el' ? tr('ΕΛ / En') : tr('El / ΕΝ')}</span>
          </button>
        </nav>
        <div style={{ marginTop: 'auto', padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: 11.5, color: '#b9c3d6' }}>
          <div style={{ marginBottom: 6 }}>{profile?.email || session.user.email}</div>
          <div style={{ marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.3, color: '#7fd6cf' }}>
            {role === 'super_user' ? t('role_super_user') : role === 'driver' ? t('role_driver') : role === 'user' ? t('role_user') : t('role_viewer')}
          </div>
          <button
            onClick={() => Auth.signOut()}
            style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.25)', color: '#fff', borderRadius: 6, padding: '6px 10px', fontSize: 11.5, cursor: 'pointer', width: '100%' }}
          >
            {t('logout')}
          </button>
        </div>
      </aside>
      )}
      <main className={'main' + (!sidebarOpen ? ' main-collapsed' : '')}>
        {role === 'driver' && session && session.user && <DriverTracker userId={session.user.id} name={profile?.name || profile?.email} />}
        <section className={'view' + (view === 'temperature' ? ' active' : '')}>
          {isSeen('temperature') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <TemperatureView canWrite={role === 'driver' || role === 'user' || role === 'super_user'} canDelete={role === 'super_user' || role === 'user'} active={view === 'temperature'} onSaved={refreshAlertCounts} />
        </Suspense>}
        </section>
        <section className={'view' + (view === 'dashboard' ? ' active' : '')}>
          {isSeen('dashboard') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <DashboardView isSuperUser={role === 'super_user'} isDriver={role === 'driver'} alerts={alertCounts} canWriteSurveys={role === 'super_user' || role === 'user'} />
        </Suspense>}
        </section>
        {role !== 'driver' && (
          <section className={'view' + (view === 'products' ? ' active' : '')}>
          {isSeen('products') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ProductsView readOnly={readOnly} jumpToProductId={jumpProductId} onConsumeJump={() => setJumpProductId(null)} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'erp' ? ' active' : '')}>
          {isSeen('erp') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ErpView canUpload={role === 'super_user' || role === 'user'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'contacts' ? ' active' : '')}>
          {isSeen('contacts') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ContactsView readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'storeEquipment' ? ' active' : '')}>
          {isSeen('storeEquipment') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <StoreEquipmentView readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'pendingInstallations' ? ' active' : '')}>
          {isSeen('pendingInstallations') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <PendingInstallationsView canDelete={role === 'super_user'} readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'manufacturerOrders' ? ' active' : '')}>
          {isSeen('manufacturerOrders') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ManufacturerOrdersView canDelete={role === 'super_user'} readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'quoteLocal' ? ' active' : '')}>
          {isSeen('quoteLocal') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ManufacturerOrdersView quote canDelete={role === 'super_user'} readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'order365' ? ' active' : '')}>
          {isSeen('order365') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <Order365View canDelete={role === 'super_user'} readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'orderPushers' ? ' active' : '')}>
          {isSeen('orderPushers') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <PushersOrderView readOnly={readOnly} />
          </Suspense>}
        </section>
        )}
        <section className={'view' + (view === 'entry' ? ' active' : '')}>
          {isSeen('entry') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <ProductEntryView
            canDeletePending={role === 'super_user'}
            initialMode={pendingEntryMode}
            onConsumeInitialMode={() => setPendingEntryMode(null)}
          />
        </Suspense>}
        </section>
        <section className={'view' + (view === 'expired' ? ' active' : '')}>
          {isSeen('expired') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <ExpiredReportView
            canDelete={role === 'super_user'}
            canEdit={canEditData}
            jumpToSearch={jumpExpiredSearch}
            onConsumeJump={() => setJumpExpiredSearch(null)}
          />
        </Suspense>}
        </section>
        <section className={'view' + (view === 'destructionsReport' ? ' active' : '')}>
          {isSeen('destructionsReport') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <DestructionsReportView
            canEdit={canEditData}
            active={view === 'destructionsReport'}
            onChanged={refreshAlertCounts}
            canDelete={role === 'super_user' || role === 'user'}
            onNewDestruction={() => { setPendingEntryMode('destruction'); setView('entry'); }}
            jumpToSearch={jumpDestructionsSearch}
            onConsumeJump={() => setJumpDestructionsSearch(null)}
          />
        </Suspense>}
        </section>
        <section className={'view' + (view === 'destructionsSample' ? ' active' : '')}>
          {isSeen('destructionsSample') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <DestructionsReportView
            canEdit={canEditData}
            mode="sample"
            canDelete={role === 'super_user' || role === 'user'}
            onNewDestruction={() => { setPendingEntryMode('destruction:sample'); setView('entry'); }}
          />
        </Suspense>}
        </section>
        <section className={'view' + (view === 'deliveryShortages' ? ' active' : '')}>
          {isSeen('deliveryShortages') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
          <DeliveryShortagesView active={view === 'deliveryShortages'} onChanged={refreshAlertCounts} canDelete={role === 'super_user' || role === 'user'} canEdit={canEditData} />
        </Suspense>}
        </section>
        {role !== 'driver' && (
          <section className={'view' + (view === 'deliveryNotes' ? ' active' : '')}>
          {isSeen('deliveryNotes') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <DeliveryNotesView canEdit={role === 'super_user' || role === 'user'} canDelete={role === 'super_user' || role === 'user'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'history' ? ' active' : '')}>
          {isSeen('history') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <HistoryView canRestore={(session.user.email || '').toLowerCase() === HISTORY_RESTORE_OWNER_EMAIL} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'sales' ? ' active' : '')}>
          {isSeen('sales') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <SalesView canDelete={role === 'super_user'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'ncAttachments' ? ' active' : '')}>
          {isSeen('ncAttachments') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <NcAttachmentsView />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'scenarios' ? ' active' : '')}>
          {isSeen('scenarios') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ScenariosView readOnly={readOnly} canDelete={role === 'super_user'} active={view === 'scenarios'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'customerOffers' ? ' active' : '')}>
          {isSeen('customerOffers') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <CustomerOffersView canEdit={role === 'super_user' || role === 'user'} canDelete={role === 'super_user'} active={view === 'customerOffers'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'tasks2' ? ' active' : '')}>
          {isSeen('tasks2') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <Tasks2View canEdit={role === 'super_user' || role === 'user'} canDelete={role === 'super_user'} active={view === 'tasks2'} onChanged={(l) => setAlertCounts((c) => ({ ...c, tasks: followupDueCount(l) }))} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'surveys' ? ' active' : '')}>
          {isSeen('surveys') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <SurveysView canWrite={role === 'super_user' || role === 'user'} canDelete={role === 'super_user' || role === 'user'} active={view === 'surveys'} onChanged={(n) => setAlertCounts((c) => ({ ...c, survey: n }))} />
          </Suspense>}
        </section>
        )}
        {(role === 'super_user' || role === 'user' || role === 'driver') && (
          <section className={'view' + (view === 'inventory' ? ' active' : '')}>
            {isSeen('inventory') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
              <InventoryView role={role} active={view === 'inventory'} />
            </Suspense>}
          </section>
        )}
        <section className={'view' + (view === 'drivermap' ? ' active' : '')}>
          {isSeen('drivermap') && (role === 'super_user' || role === 'user') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <DriverMapView canEdit active={view === 'drivermap'} />
          </Suspense>}
        </section>
        <section className={'view' + (view === 'orderscal' ? ' active' : '')}>
          {isSeen('orderscal') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <OrdersCalendarView canEdit={role === 'super_user' || role === 'user'} active={view === 'orderscal'} />
          </Suspense>}
        </section>
        {role !== 'driver' && (
          <section className={'view' + (view === 'pricelabels' ? ' active' : '')}>
            {isSeen('pricelabels') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
              <PriceLabelsView canEdit={role === 'super_user' || role === 'user'} active={view === 'pricelabels'} />
            </Suspense>}
          </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'planogram' ? ' active' : '')}>
          {isSeen('planogram') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <PlanogramView canEdit={role === 'super_user' || role === 'user'} active={view === 'planogram'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'opening' ? ' active' : '')}>
          {isSeen('opening') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <StoreOpeningView canEdit={role === 'super_user' || role === 'user'} active={view === 'opening'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'fbInventory' ? ' active' : '')}>
          {isSeen('fbInventory') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <FBInventoryView readOnly={readOnly} active={view === 'fbInventory'} />
          </Suspense>}
        </section>
        )}
        {role !== 'driver' && (
          <section className={'view' + (view === 'forecast' ? ' active' : '')}>
          {isSeen('forecast') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <ForecastView />
          </Suspense>}
        </section>
        )}
        {role === 'super_user' && (
          <section className={'view' + (view === 'users' ? ' active' : '')}>
          {isSeen('users') && <Suspense fallback={<div style={{ padding: 24, color: '#97a2b0' }}>{tr('Φόρτωση…')}</div>}>
            <UsersView />
          </Suspense>}
        </section>
        )}
      </main>
    </div>
  );
}
