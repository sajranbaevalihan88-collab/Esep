import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveEntity } from '../db/database';
import {
  clearAllBusinessTables,
  createBlankSettings,
  initializeCleanAccountStore,
  ROLE_PRESETS,
} from '../db/seed';
import { syncEngine } from '../sync/syncEngine';
import type {
  AppPage,
  AuditEntry,
  CashDayClose,
  CatalogOrder,
  Customer,
  DocumentItem,
  Product,
  Quote,
  StaffMember,
  StocktakeSession,
  StoreSettings,
  Supplier,
  SyncStateSnapshot,
  Transaction,
} from '../types/domain';
import { t, type TranslationKey } from '../i18n/translations';
import { uid } from '../utils/finance';
import {
  loadCachedSession,
  saveCachedSession,
  type AuthSession,
} from '../services/authService';
import { firebaseSignOut, subscribeFirebaseAuth } from '../services/firebase';

export type QuickModalType =
  | null
  | { kind: 'payment_in'; customerId?: string }
  | { kind: 'payment_out'; supplierId?: string }
  | { kind: 'expense'; documentId?: string }
  | { kind: 'transfer' }
  | { kind: 'withdrawal' }
  | { kind: 'purchase'; supplierId?: string; prefillItems?: { productId: string; qty: number }[] }
  | { kind: 'adjustment'; customerId?: string }
  | { kind: 'return_items'; mode: 'customer' | 'supplier'; customerId?: string; supplierId?: string }
  | { kind: 'notebook_import'; kindMode: 'customers' | 'suppliers' }
  | { kind: 'staff_switch' };

export type PrintPayload =
  | null
  | { kind: 'transaction'; tx: Transaction; format?: 'a4' | 'receipt' }
  | { kind: 'quote'; quote: Quote }
  | { kind: 'statement'; customer: Customer };

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info' | 'warn';
}

interface AppContextValue {
  ready: boolean;
  accountLoading: boolean;
  needsOnboarding: boolean;
  authSession: AuthSession | null;
  setAuthSession: (s: AuthSession | null) => void;
  logoutAccount: () => Promise<void>;
  page: AppPage;
  setPage: (p: AppPage) => void;
  settings: StoreSettings;
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  transactions: Transaction[];
  quotes: Quote[];
  orders: CatalogOrder[];
  documents: DocumentItem[];
  stocktakes: StocktakeSession[];
  cashDayCloses: CashDayClose[];
  staff: StaffMember[];
  auditLogs: AuditEntry[];
  currentStaff: StaffMember;
  switchStaff: (staffId: string) => void;
  syncState: SyncStateSnapshot;
  triggerSync: (silent?: boolean) => Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }>;
  toggleSimulatedOffline: () => Promise<void>;
  updateSettings: (patch: Partial<StoreSettings>) => Promise<void>;
  tr: (key: TranslationKey) => string;
  quickModal: QuickModalType;
  setQuickModal: (m: QuickModalType) => void;
  printPayload: PrintPayload;
  setPrintPayload: (p: PrintPayload) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  posPrefill: { quoteId?: string; orderId?: string; customerId?: string; documentId?: string; editTxId?: string } | null;
  setPosPrefill: (p: { quoteId?: string; orderId?: string; customerId?: string; documentId?: string; editTxId?: string } | null) => void;
  toasts: ToastItem[];
  notify: (message: string, tone?: ToastItem['tone']) => void;
  canInstallPwa: boolean;
  installPwa: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const FALLBACK_SETTINGS = createBlankSettings({
  storeName: 'Мой магазин',
  onboardingCompleted: false,
});
const FALLBACK_STAFF: StaffMember = {
  id: 'stf_owner',
  name: 'Владелец',
  phone: '',
  role: 'owner',
  pin: '1111',
  active: true,
  permissions: ROLE_PRESETS.owner.permissions,
  createdAt: '',
  updatedAt: '',
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [accountLoading, setAccountLoading] = useState(false);
  const [authSession, setAuthSessionState] = useState<AuthSession | null>(() => loadCachedSession());
  const [page, setPage] = useState<AppPage>('dashboard');
  const [activeStaffId, setActiveStaffId] = useState<string>(() => {
    try {
      return localStorage.getItem('esep_active_staff') || 'stf_owner';
    } catch {
      return 'stf_owner';
    }
  });
  const [syncState, setSyncState] = useState<SyncStateSnapshot>(() => syncEngine.getState());
  const [quickModal, setQuickModal] = useState<QuickModalType>(null);
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [posPrefill, setPosPrefill] = useState<{
    quoteId?: string;
    orderId?: string;
    customerId?: string;
    documentId?: string;
    editTxId?: string;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  const notify = (message: string, tone: ToastItem['tone'] = 'success') => {
    const id = uid('tst');
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  };

  useEffect(() => {
    setReady(true);

    const unsub = syncEngine.subscribe((snap) => setSyncState(snap));

    // Keep cached Firebase auth session refreshed whenever online
    const unsubFb = subscribeFirebaseAuth((fbUser) => {
      if (fbUser) {
        const syncedSession: AuthSession = {
          uid: fbUser.uid,
          email: fbUser.email || '',
          displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Владелец',
          photoURL: fbUser.photoURL || undefined,
          provider: fbUser.providerData.some((p) => p.providerId === 'google.com')
            ? 'firebase_google'
            : 'firebase_email',
          storeKey: `fb_${fbUser.uid}`,
          signedInAt: new Date().toISOString(),
        };
        saveCachedSession(syncedSession);
        setAuthSessionState((prev) => (prev?.uid === syncedSession.uid ? prev : syncedSession));
      }
    });

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      unsub();
      unsubFb();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Strict per-account data isolation: switching accounts or creating a new account
  // NEVER inherits demo data or another user's local records.
  useEffect(() => {
    if (!authSession) return;
    let cancelled = false;

    const prepareAccountStore = async () => {
      const [ownerRec, existingSettings] = await Promise.all([
        db.syncMeta.get('ownerUid'),
        db.settings.get('main'),
      ]);
      const storedUid = typeof ownerRec?.value === 'string' ? ownerRec.value : null;

      if (storedUid === authSession.uid && existingSettings) {
        // Same user reopening app (online or offline) — instant local startup!
        void syncEngine.start();
        return;
      }

      // New user or different user on this browser — wipe previous local store cleanly
      setAccountLoading(true);
      try {
        await clearAllBusinessTables();
        await db.syncMeta.bulkPut([
          { key: 'ownerUid', value: authSession.uid },
          { key: 'lastSyncSeq', value: 0 },
          { key: 'lastFirestoreUpdatedAt', value: null },
          { key: 'lastSyncAt', value: null },
        ]);

        // If online, check cloud first in case this is a returning user signing in on a new device
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          await syncEngine.pullFullSnapshot();
        }

        const afterPullSettings = await db.settings.get('main');
        if (!afterPullSettings && !cancelled) {
          // Brand-new account: create an empty workspace and launch Store Onboarding
          await initializeCleanAccountStore({
            uid: authSession.uid,
            storeKey: authSession.storeKey,
            ownerName: authSession.displayName || 'Владелец',
            onboardingCompleted: false,
          });
        }
        if (!cancelled) {
          void syncEngine.start();
        }
      } finally {
        if (!cancelled) {
          setAccountLoading(false);
        }
      }
    };

    void prepareAccountStore();
    return () => {
      cancelled = true;
    };
  }, [authSession?.uid]);

  const settingsRecord = useLiveQuery(() => db.settings.get('main'), []);
  const settings = settingsRecord || FALLBACK_SETTINGS;
  const needsOnboarding = Boolean(
    authSession && !accountLoading && settingsRecord && settingsRecord.onboardingCompleted === false
  );
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) || [];
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), []) || [];
  const transactions = useLiveQuery(() => db.transactions.toArray(), []) || [];
  const quotes = useLiveQuery(() => db.quotes.toArray(), []) || [];
  const orders = useLiveQuery(() => db.orders.toArray(), []) || [];
  const documents = useLiveQuery(() => db.documents.toArray(), []) || [];
  const stocktakes = useLiveQuery(() => db.stocktakes.toArray(), []) || [];
  const cashDayCloses = useLiveQuery(() => db.cashDayCloses.toArray(), []) || [];
  const staff = useLiveQuery(() => db.staff.toArray(), []) || [];
  const auditLogs = useLiveQuery(() => db.auditLogs.orderBy('timestamp').reverse().limit(150).toArray(), []) || [];
  const livePendingCount = useLiveQuery(() => db.syncOutbox.where('synced').equals(0).count(), []) ?? syncState.pendingCount;

  // Apply light/dark theme attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme || 'light');
  }, [settings.theme]);

  // Debounced auto-push when pending changes appear while online
  useEffect(() => {
    if (!ready) return;
    if (livePendingCount > 0 && syncState.isOnline && !syncState.simulatedOffline && settings.syncConfig?.enabled !== false) {
      const tmr = window.setTimeout(() => {
        void syncEngine.syncNow(true);
      }, 2200);
      return () => window.clearTimeout(tmr);
    }
  }, [livePendingCount, ready, syncState.isOnline, syncState.simulatedOffline, settings.syncConfig?.enabled]);

  const mergedSyncState = useMemo(
    () => ({ ...syncState, pendingCount: livePendingCount }),
    [syncState, livePendingCount]
  );

  const currentStaff = useMemo(() => {
    const activeList = staff.filter((s) => !s.deletedAt && s.active);
    return activeList.find((s) => s.id === activeStaffId) || activeList[0] || FALLBACK_STAFF;
  }, [staff, activeStaffId]);

  const switchStaff = (staffId: string) => {
    setActiveStaffId(staffId);
    try {
      localStorage.setItem('esep_active_staff', staffId);
    } catch {
      // ignore
    }
  };

  const triggerSync = async (silent = false) => {
    const res = await syncEngine.syncNow(silent);
    if (!silent) {
      if (res.ok) {
        notify(
          res.pushed || res.pulled
            ? `Синхронизация завершена: отправлено ${res.pushed}, загружено ${res.pulled}`
            : 'Данные актуальны — всё синхронизировано',
          'success'
        );
      } else {
        notify(res.error || 'Офлайн-режим: данные надёжно сохранены на устройстве', 'warn');
      }
    }
    return res;
  };

  const toggleSimulatedOffline = async () => {
    const next = !mergedSyncState.simulatedOffline;
    await syncEngine.setSimulatedOffline(next);
    notify(
      next
        ? 'Включён офлайн-режим: все изменения копятся локально в очереди'
        : 'Выход из офлайн-режима: синхронизируем накопленные данные...',
      next ? 'warn' : 'info'
    );
  };

  const updateSettings = async (patch: Partial<StoreSettings>) => {
    const merged: StoreSettings = {
      ...settings,
      ...patch,
      fxRates: patch.fxRates ? { ...settings.fxRates, ...patch.fxRates } : settings.fxRates,
      paymentDetails: patch.paymentDetails
        ? { ...settings.paymentDetails, ...patch.paymentDetails }
        : settings.paymentDetails,
      invoiceSettings: patch.invoiceSettings
        ? { ...settings.invoiceSettings, ...patch.invoiceSettings }
        : settings.invoiceSettings,
      syncConfig: patch.syncConfig
        ? { ...settings.syncConfig, ...patch.syncConfig }
        : settings.syncConfig,
      walletsOpening: patch.walletsOpening
        ? { ...settings.walletsOpening, ...patch.walletsOpening }
        : settings.walletsOpening,
    };
    await saveEntity('settings', merged, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'update_settings',
      summary: 'Обновлены настройки магазина',
    });
  };

  const setAuthSession = (session: AuthSession | null) => {
    saveCachedSession(session);
    setAuthSessionState(session);
  };

  const logoutAccount = async () => {
    await firebaseSignOut();
    saveCachedSession(null);
    setAuthSessionState(null);
    setPage('dashboard');
    notify('Вы вышли из аккаунта', 'info');
  };

  const installPwa = async () => {
    if (!deferredPrompt) {
      notify('В браузере нажмите «Установить приложение» в адресной строке или «На экран Домой»', 'info');
      return;
    }
    deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res?.outcome === 'accepted') {
      notify('Esep установлен как офлайн-приложение!', 'success');
    }
    setDeferredPrompt(null);
  };

  const tr = (key: TranslationKey) => t(settings.language || 'ru', key);

  const value: AppContextValue = {
    ready,
    accountLoading,
    needsOnboarding,
    authSession,
    setAuthSession,
    logoutAccount,
    page,
    setPage,
    settings,
    products: products.filter((p) => !p.deletedAt),
    customers: customers.filter((c) => !c.deletedAt),
    suppliers: suppliers.filter((s) => !s.deletedAt),
    transactions: transactions.filter((tx) => !tx.deletedAt),
    quotes: quotes.filter((q) => !q.deletedAt),
    orders: orders.filter((o) => !o.deletedAt),
    documents: documents.filter((d) => !d.deletedAt),
    stocktakes: stocktakes.filter((st) => !st.deletedAt),
    cashDayCloses,
    staff: staff.filter((s) => !s.deletedAt),
    auditLogs,
    currentStaff,
    switchStaff,
    syncState: mergedSyncState,
    triggerSync,
    toggleSimulatedOffline,
    updateSettings,
    tr,
    quickModal,
    setQuickModal,
    printPayload,
    setPrintPayload,
    commandOpen,
    setCommandOpen,
    posPrefill,
    setPosPrefill,
    toasts,
    notify,
    canInstallPwa: Boolean(deferredPrompt),
    installPwa,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
