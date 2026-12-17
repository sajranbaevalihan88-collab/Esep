import React, { useMemo } from 'react';
import {
  Boxes,
  Calculator,
  Camera,
  Cloud,
  CloudOff,
  Download,
  Home,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppPage } from '../types/domain';
import { computeCustomerLedger } from '../utils/finance';
import { ROLE_PRESETS } from '../db/seed';
import { InAppBrowserBanner } from './InstallAppModal';

interface NavItem {
  id: AppPage;
  labelKey: Parameters<ReturnType<typeof useApp>['tr']>[0];
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  badgeTone?: 'warn' | 'danger' | 'green';
  primary?: boolean;
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    page,
    setPage,
    settings,
    modules,
    products,
    customers,
    transactions,
    orders,
    staff,
    currentStaff,
    syncState,
    triggerSync,
    tr,
    setQuickModal,
    setCommandOpen,
    toasts,
    notify,
    pwa,
  } = useApp();

  const badges = useMemo(() => {
    const lowStock = products.filter((p) => !p.archived && !p.isService && p.stock <= p.minStock).length;
    const overdue = customers.filter(
      (c) => computeCustomerLedger(c, transactions, settings.fxRates).isOverdue
    ).length;
    const newOrders = orders.filter((o) => o.status === 'new').length;
    return { lowStock, overdue, newOrders };
  }, [products, customers, transactions, orders, settings.fxRates]);

  // Clean 5-section core navigation (same mental model on desktop and phone!)
  const coreNav: NavItem[] = [
    { id: 'dashboard', labelKey: 'nav_dashboard', icon: Home },
    { id: 'pos', labelKey: 'nav_pos', icon: ShoppingCart, primary: true },
    {
      id: 'customers',
      labelKey: 'nav_customers',
      icon: Users,
      badge: badges.overdue || undefined,
      badgeTone: 'danger',
    },
    {
      id: 'stock',
      labelKey: 'nav_stock',
      icon: Boxes,
      badge: badges.lowStock || undefined,
      badgeTone: 'warn',
    },
    { id: 'cashbox', labelKey: 'nav_cashbox', icon: Wallet },
  ];

  // Optional module pages appear ONLY when enabled
  const moduleNav: NavItem[] = [
    ...(modules.wholesaleStroy
      ? [{ id: 'quotes' as AppPage, labelKey: 'nav_quotes' as const, icon: Calculator }]
      : []),
    ...(modules.catalog
      ? [
          {
            id: 'catalog' as AppPage,
            labelKey: 'nav_catalog' as const,
            icon: ShoppingBag,
            badge: badges.newOrders || undefined,
            badgeTone: 'green' as const,
          },
        ]
      : []),
  ];

  const syncStatusChip = () => {
    if (syncState.syncing) {
      return {
        label: tr('status_syncing'),
        dot: 'bg-amber-400 animate-pulse',
        cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)] border-[var(--warn-border)]',
        icon: RefreshCw,
      };
    }
    if (!syncState.isOnline || !syncState.serverReachable) {
      return {
        label: `${tr('status_offline_local')}${syncState.pendingCount > 0 ? ` · ${syncState.pendingCount}` : ''}`,
        dot: 'bg-amber-500',
        cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)] border-[var(--warn-border)]',
        icon: CloudOff,
      };
    }
    if (syncState.pendingCount > 0) {
      return {
        label: `${tr('status_online_pending')} ${syncState.pendingCount}`,
        dot: 'bg-blue-500 animate-pulse',
        cls: 'bg-[var(--green-soft)] text-[var(--green)] border-[var(--green-border)]',
        icon: Cloud,
      };
    }
    return {
      label: tr('status_online_synced'),
      dot: 'bg-emerald-500',
      cls: 'bg-[var(--success-bg)] text-[var(--success-ink)] border-emerald-200',
      icon: Cloud,
    };
  };

  const chip = syncStatusChip();
  const ChipIcon = chip.icon;
  const hasMultipleStaff = staff.filter((s) => s.active).length > 1;

  const handleInstallClick = async () => {
    const res = await pwa.triggerInstall();
    if (res === 'accepted') {
      notify('Esep установлен на телефон!');
    }
  };

  return (
    <div className="min-h-dvh flex bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex flex-col w-[248px] shrink-0 border-r border-[var(--line)] bg-[var(--card)] sticky top-0 h-dvh">
        {/* Brand & Store */}
        <div className="px-4 pt-5 pb-3.5 border-b border-[var(--line)]">
          <button
            onClick={() => setPage('dashboard')}
            className="flex items-center gap-3 text-left w-full group cursor-pointer"
          >
            <img
              src="/icons/icon-192.png"
              alt="Esep"
              className="w-9 h-9 rounded-xl shadow-xs shrink-0 group-hover:scale-[1.03] transition-transform"
            />
            <div className="min-w-0">
              <div className="font-extrabold text-[18px] tracking-tight leading-none">Esep</div>
              <p className="text-[11px] text-[var(--ink-muted)] truncate mt-1">{settings.storeName}</p>
            </div>
          </button>

          {hasMultipleStaff && (
            <button
              onClick={() => setQuickModal({ kind: 'staff_switch' })}
              className="mt-3 w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] border border-[var(--line)] transition-colors text-left cursor-pointer"
              title="Сменить сотрудника (PIN)"
            >
              <UserCheck className="w-4 h-4 text-[var(--green)] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{currentStaff.name}</div>
                <div className="text-[10px] text-[var(--ink-muted)] truncate">
                  {ROLE_PRESETS[currentStaff.role]?.labelRu}
                </div>
              </div>
            </button>
          )}
        </div>

        {/* Core 5 Navigation Items + Enabled Modules */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          <div className="space-y-1">
            {coreNav.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setPage(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold shadow-[inset_0_0_0_1px_var(--green-border)]'
                      : item.primary
                        ? 'bg-[var(--green)] text-white hover:bg-[var(--green-hover)] shadow-sm my-1'
                        : 'text-[var(--ink-soft)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${item.primary && !active ? 'text-white' : ''}`} />
                  <span className="truncate flex-1 text-left">{tr(item.labelKey)}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                        item.badgeTone === 'danger'
                          ? 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
                          : 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {moduleNav.length > 0 && (
            <div className="pt-2 border-t border-[var(--line)] space-y-1">
              <div className="px-3 mb-1 text-[10px] font-bold uppercase tracking-[1.2px] text-[var(--ink-muted)]">
                Модули
              </div>
              {moduleNav.map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setPage(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold shadow-[inset_0_0_0_1px_var(--green-border)]'
                        : 'text-[var(--ink-soft)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate flex-1 text-left">{tr(item.labelKey)}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full tabular-nums bg-[var(--success-bg)] text-[var(--success-ink)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Clean Footer: Settings only */}
        <div className="p-3 border-t border-[var(--line)] bg-[var(--surface-soft)]">
          <button
            onClick={() => setPage('settings')}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
              page === 'settings'
                ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold'
                : 'text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <Settings className="w-[18px] h-[18px]" />
            <span>{tr('nav_settings')}</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <InAppBrowserBanner pwa={pwa} />

        {/* Clean Top Header (respects iOS notch safe-area) */}
        <header className="no-print sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--card)]/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
          <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2">
            {/* Mobile Left: Brand + Store Name (tappable to switch staff if >1) */}
            <div className="flex items-center gap-2 min-w-0 flex-1 lg:hidden">
              <button
                type="button"
                onClick={() => (hasMultipleStaff ? setQuickModal({ kind: 'staff_switch' }) : setPage('dashboard'))}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              >
                <img src="/icons/icon-192.png" alt="Esep" className="w-8 h-8 rounded-xl shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate leading-tight">{settings.storeName}</div>
                  {hasMultipleStaff && (
                    <div className="text-[10px] text-[var(--ink-muted)] truncate">{currentStaff.name}</div>
                  )}
                </div>
              </button>
            </div>

            {/* Desktop Left: Quick Search Ctrl+K + Quick Camera Table Scanner */}
            <div className="hidden lg:flex items-center gap-2 flex-1 max-w-[520px]">
              <button
                onClick={() => setCommandOpen(true)}
                className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--control-border)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] text-[13px] flex-1 overflow-hidden transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span className="truncate flex-1 text-left">{tr('search_placeholder')}</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--card)] border border-[var(--line)]">
                  Ctrl+K
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
                className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] hover:brightness-95 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                title="Сканер бумажных таблиц, накладных, тетрадей и чеков"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Сканер фото</span>
              </button>
            </div>

            {/* Right Controls: FX (only if multiCurrency), Mobile Scan, Sync, Install (visible on phones!), Mobile Settings */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Mobile 1-tap Camera Table Scanner */}
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
                className="lg:hidden p-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] cursor-pointer active:scale-95 transition"
                title="Сканер таблиц и фото"
                aria-label="Сканер таблиц и фото"
              >
                <Camera className="w-4 h-4" />
              </button>
              {modules.multiCurrency && (
                <button
                  onClick={() => setPage('settings')}
                  className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] text-[12px] text-[var(--ink-soft)] tabular-nums hover:border-[var(--green-border)] cursor-pointer"
                  title="Курсы валют"
                >
                  <span className="font-semibold">$ {settings.fxRates.USD}</span>
                  <span className="text-[var(--ink-muted)]">·</span>
                  <span className="font-semibold">₽ {settings.fxRates.RUB}</span>
                </button>
              )}

              {/* Quiet Sync Status Indicator */}
              <button
                onClick={() => void triggerSync(false)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[12px] font-medium transition-colors cursor-pointer ${chip.cls}`}
                title="Нажмите для синхронизации"
              >
                <ChipIcon className={`w-3.5 h-3.5 shrink-0 ${syncState.syncing ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline max-w-[160px] truncate">{chip.label}</span>
                {syncState.pendingCount > 0 && (
                  <span className="md:hidden font-bold tabular-nums text-[11px]">{syncState.pendingCount}</span>
                )}
              </button>

              {/* Install App Button — ALWAYS visible on phones & desktop until installed! */}
              {pwa.canShowInstall && (
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] text-xs font-bold hover:brightness-95 cursor-pointer"
                  title="Установить Esep на устройство"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Установить</span>
                </button>
              )}

              {/* Mobile Settings Gear (replaces bloated "Ещё" drawer) */}
              <button
                type="button"
                onClick={() => setPage('settings')}
                className={`lg:hidden p-2 rounded-xl border transition-colors cursor-pointer ${
                  page === 'settings'
                    ? 'bg-[var(--green-soft)] text-[var(--green)] border-[var(--green-border)]'
                    : 'border-[var(--line)] bg-[var(--surface-soft)] text-[var(--ink-soft)]'
                }`}
                title="Настройки"
                aria-label="Настройки"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Page Content (extra bottom padding on mobile for 5-tab bar + safe-area) */}
        <main className="flex-1 px-3 sm:px-6 py-4 sm:py-5 pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom 5-Tab Bar (NO "Ещё" clutter, full iPhone safe-area support) */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--card)]/98 backdrop-blur-md border-t border-[var(--line)] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
        <div className="h-[62px] px-1 flex items-center justify-around">
          <button
            onClick={() => setPage('dashboard')}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 text-[10px] font-medium cursor-pointer ${
              page === 'dashboard' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Главная</span>
          </button>

          <button
            onClick={() => setPage('customers')}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 text-[10px] font-medium relative cursor-pointer ${
              page === 'customers' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
            }`}
          >
            <div className="relative">
              <Users className="w-5 h-5" />
              {badges.overdue > 0 && (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-red-500" />
              )}
            </div>
            <span>Долги</span>
          </button>

          <button
            onClick={() => setPage('pos')}
            className="flex items-center justify-center gap-1 px-3.5 py-2.5 -mt-3 rounded-2xl bg-[var(--green)] text-white font-bold text-xs shadow-lg shadow-blue-600/30 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 text-white" />
            <span>Продажа</span>
          </button>

          <button
            onClick={() => setPage('stock')}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 text-[10px] font-medium relative cursor-pointer ${
              page === 'stock' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
            }`}
          >
            <div className="relative">
              <Boxes className="w-5 h-5" />
              {badges.lowStock > 0 && (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amber-500" />
              )}
            </div>
            <span>Склад</span>
          </button>

          <button
            onClick={() => setPage('cashbox')}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 text-[10px] font-medium cursor-pointer ${
              page === 'cashbox' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span>Касса</span>
          </button>
        </div>
      </nav>

      {/* Toast Notifications with optional 1-tap Action Button */}
      <div className="no-print fixed bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-5 right-4 z-[70] space-y-2 max-w-sm w-[calc(100vw-32px)] pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center justify-between gap-3 ${
              toast.tone === 'success'
                ? 'bg-[#0f172a] text-white border-[#1e293b]'
                : toast.tone === 'error'
                  ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                  : toast.tone === 'warn'
                    ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                    : 'bg-[var(--card)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <span className="leading-snug">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={toast.onAction}
                className="px-2.5 py-1 rounded-lg bg-[#2563eb] text-white text-xs font-bold shrink-0 cursor-pointer hover:brightness-110"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
