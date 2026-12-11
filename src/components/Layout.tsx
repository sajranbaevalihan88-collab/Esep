import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BellRing,
  Boxes,
  Calculator,
  Camera,
  Cloud,
  CloudOff,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppPage } from '../types/domain';
import { computeCustomerLedger, formatDateRu } from '../utils/finance';
import { ROLE_PRESETS } from '../db/seed';

interface NavItem {
  id: AppPage;
  labelKey: Parameters<ReturnType<typeof useApp>['tr']>[0];
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  badgeTone?: 'warn' | 'danger' | 'green';
  primary?: boolean;
  simpleVisible?: boolean;
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    page,
    setPage,
    settings,
    products,
    customers,
    transactions,
    orders,
    currentStaff,
    authSession,
    logoutAccount,
    syncState,
    triggerSync,
    updateSettings,
    tr,
    setQuickModal,
    setCommandOpen,
    toasts,
    canInstallPwa,
    installPwa,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showAllSimple, setShowAllSimple] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const badges = useMemo(() => {
    const lowStock = products.filter((p) => !p.archived && p.stock <= p.minStock).length;
    const overdue = customers.filter(
      (c) => computeCustomerLedger(c, transactions, settings.fxRates).isOverdue
    ).length;
    const newOrders = orders.filter((o) => o.status === 'new').length;
    return { lowStock, overdue, newOrders };
  }, [products, customers, transactions, orders, settings.fxRates]);

  const navGroups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Основное',
      items: [
        { id: 'dashboard', labelKey: 'nav_dashboard', icon: Home, simpleVisible: true },
        { id: 'pos', labelKey: 'nav_pos', icon: ShoppingCart, primary: true, simpleVisible: true },
        { id: 'quotes', labelKey: 'nav_quotes', icon: Calculator },
      ],
    },
    {
      title: 'Учёт и склад',
      items: [
        {
          id: 'stock',
          labelKey: 'nav_stock',
          icon: Boxes,
          badge: badges.lowStock || undefined,
          badgeTone: 'warn',
        },
        {
          id: 'customers',
          labelKey: 'nav_customers',
          icon: Users,
          badge: badges.overdue || undefined,
          badgeTone: 'danger',
          simpleVisible: true,
        },
        { id: 'suppliers', labelKey: 'nav_suppliers', icon: Truck },
        { id: 'transactions', labelKey: 'nav_transactions', icon: FileSpreadsheet, simpleVisible: true },
      ],
    },
    {
      title: 'Финансы и рост',
      items: [
        { id: 'cashbox', labelKey: 'nav_cashbox', icon: Wallet, simpleVisible: true },
        { id: 'analytics', labelKey: 'nav_analytics', icon: BarChart3 },
        {
          id: 'catalog',
          labelKey: 'nav_catalog',
          icon: ShoppingBag,
          badge: badges.newOrders || undefined,
          badgeTone: 'green',
        },
        { id: 'documents', labelKey: 'nav_documents', icon: Camera },
        {
          id: 'remind',
          labelKey: 'nav_remind',
          icon: BellRing,
          badge: badges.overdue || undefined,
          badgeTone: 'danger',
        },
      ],
    },
  ];

  const isOfflineEffective = !syncState.isOnline || syncState.simulatedOffline || !syncState.serverReachable;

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

  const handleNavigate = (p: AppPage) => {
    setPage(p);
    setMobileMenuOpen(false);
  };

  const isSimple = settings.viewMode === 'simple';

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden lg:flex flex-col w-[258px] shrink-0 border-r border-[var(--line)] bg-[var(--card)] sticky top-0 h-screen">
        {/* Brand Header */}
        <div className="px-5 pt-5 pb-3 border-b border-[var(--line)]">
          <button
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-3 text-left w-full group cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl overflow-hidden shadow-xs shrink-0 group-hover:scale-[1.03] transition-transform">
              <img src="/icon.svg" alt="Esep" className="w-9 h-9" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-[19px] tracking-tight leading-none">Esep</div>
              <p className="text-[11px] text-[var(--ink-muted)] truncate mt-1">{tr('tagline')}</p>
            </div>
          </button>

          {/* Store & Active Staff Switcher */}
          <button
            onClick={() => setQuickModal({ kind: 'staff_switch' })}
            className="mt-3.5 w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] border border-[var(--line)] transition-colors text-left cursor-pointer"
            title="Сменить сотрудника (PIN)"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--green-soft)] text-[var(--green)] font-bold text-xs flex items-center justify-center shrink-0">
              {settings.storeName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold truncate">{settings.storeName}</div>
              <div className="text-[11px] text-[var(--ink-muted)] truncate flex items-center gap-1">
                <UserCheck className="w-3 h-3 text-[var(--green)]" />
                {currentStaff.name} · {ROLE_PRESETS[currentStaff.role]?.labelRu}
              </div>
            </div>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {navGroups.map((group) => {
            const visibleItems =
              isSimple && !showAllSimple
                ? group.items.filter((i) => i.simpleVisible)
                : group.items;
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.title}>
                <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[1.4px] text-[var(--ink-muted)]">
                  {group.title}
                </div>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = page === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => handleNavigate(item.id)}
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
                                : item.badgeTone === 'warn'
                                  ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                                  : 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {isSimple && (
            <button
              onClick={() => setShowAllSimple((v) => !v)}
              className="w-full px-3 py-2 text-xs font-medium text-[var(--green)] hover:bg-[var(--green-soft)] rounded-xl text-left cursor-pointer"
            >
              {showAllSimple ? 'Скрыть доп. разделы ↑' : 'Показать все разделы ↓'}
            </button>
          )}
        </nav>

        {/* Footer Sync Card & Settings */}
        <div className="p-3 border-t border-[var(--line)] space-y-1.5 bg-[var(--surface-soft)]">
          <div className="flex items-center gap-1">
            <button
              onClick={() => handleNavigate('settings')}
              className={`flex-1 flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer ${
                page === 'settings'
                  ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold'
                  : 'text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
              <span>{tr('nav_settings')}</span>
            </button>
            <button
              onClick={() => setHelpOpen(true)}
              className="p-2 rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] cursor-pointer"
              title="Справка по работе"
            >
              <HelpCircle className="w-[18px] h-[18px]" />
            </button>
          </div>

          {/* Compact Sync & Account Card */}
          <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${chip.dot}`} />
                <span className="font-semibold truncate">
                  {isOfflineEffective ? 'Нет сети' : 'Синхронизировано'}
                </span>
              </div>
              <button
                onClick={() => void triggerSync(false)}
                disabled={syncState.syncing}
                className="p-1 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--green)] disabled:opacity-50 cursor-pointer"
                title={tr('btn_sync')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncState.syncing ? 'animate-spin' : ''}`} />
              </button>
            </div>
            {syncState.pendingCount > 0 && (
              <div className="mt-1 text-[11px] text-[var(--warn-ink)] font-medium">
                Не отправлено: {syncState.pendingCount}
              </div>
            )}
            {authSession && (
              <div className="mt-2 pt-2 border-t border-[var(--line)] flex items-center justify-between gap-1.5">
                <span className="text-[11px] text-[var(--ink-soft)] truncate" title={authSession.email}>
                  {authSession.email || authSession.displayName}
                </span>
                <button
                  onClick={() => void logoutAccount()}
                  className="p-1 rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer shrink-0"
                  title="Выйти из аккаунта"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Header */}
        <header className="no-print sticky top-0 z-30 h-15 border-b border-[var(--line)] bg-[var(--card)]/90 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-2">
          {/* Left: Mobile Brand + Search */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              onClick={() => handleNavigate('dashboard')}
              className="lg:hidden w-9 h-9 rounded-xl flex items-center justify-center shrink-0 overflow-hidden"
            >
              <img src="/icon.svg" alt="Esep" className="w-9 h-9" />
            </button>

            <button
              onClick={() => setCommandOpen(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--control-border)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] text-[13px] min-w-0 flex-1 max-w-[380px] overflow-hidden transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="truncate flex-1 text-left">{tr('search_placeholder')}</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--card)] border border-[var(--line)]">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* FX Rates pill */}
            <button
              onClick={() => handleNavigate('settings')}
              className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] text-[12px] text-[var(--ink-soft)] tabular-nums hover:border-[var(--green-border)] cursor-pointer"
              title="Курсы валют (нажмите для редактирования)"
            >
              <span className="font-semibold">$ {settings.fxRates.USD}</span>
              <span className="text-[var(--ink-muted)]">·</span>
              <span className="font-semibold">₽ {settings.fxRates.RUB}</span>
            </button>

            {/* Live Online/Offline + Sync button */}
            <button
              onClick={() => void triggerSync(false)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[12px] font-medium transition-colors cursor-pointer ${chip.cls}`}
              title="Нажмите для синхронизации"
            >
              <ChipIcon className={`w-3.5 h-3.5 shrink-0 ${syncState.syncing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline max-w-[180px] truncate">{chip.label}</span>
              {syncState.pendingCount > 0 && (
                <span className="md:hidden font-bold tabular-nums">{syncState.pendingCount}</span>
              )}
            </button>

            {/* View mode toggle */}
            <button
              onClick={() =>
                void updateSettings({ viewMode: isSimple ? 'full' : 'simple' })
              }
              className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[12px] text-[var(--ink-soft)] cursor-pointer"
              title="Переключить Простой / Полный режим"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{isSimple ? tr('simple_mode') : tr('full_mode')}</span>
            </button>

            {/* Language RU/KY */}
            <button
              onClick={() =>
                void updateSettings({ language: settings.language === 'ru' ? 'ky' : 'ru' })
              }
              className="px-2.5 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[12px] font-bold text-[var(--green)] cursor-pointer"
              title="Русский / Кыргызча"
            >
              {settings.language === 'ru' ? 'RU' : 'KG'}
            </button>

            {/* Dark/Light Theme */}
            <button
              onClick={() =>
                void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
              }
              className="p-2 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[var(--ink-soft)] cursor-pointer"
              title="Светлая / Тёмная тема"
            >
              {settings.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {canInstallPwa && (
              <button
                onClick={() => void installPwa()}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] text-[12px] font-bold hover:brightness-95 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Установить</span>
              </button>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 px-3 sm:px-6 py-5 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[64px] bg-[var(--card)] border-t border-[var(--line)] px-2 flex items-center justify-around shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
        <button
          onClick={() => handleNavigate('dashboard')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
            page === 'dashboard' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
          }`}
        >
          <Home className="w-5 h-5" />
          <span>Главная</span>
        </button>

        <button
          onClick={() => handleNavigate('customers')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium relative ${
            page === 'customers' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span>Клиенты</span>
          {badges.overdue > 0 && (
            <span className="absolute top-0 right-1 w-2 h-2 rounded-full bg-red-500" />
          )}
        </button>

        <button
          onClick={() => handleNavigate('pos')}
          className="flex items-center gap-1.5 px-4 py-2.5 -mt-4 rounded-2xl bg-[var(--green)] text-white font-bold text-[13px] shadow-lg shadow-blue-600/30"
        >
          <Plus className="w-4 h-4 text-white" />
          <span>Продажа</span>
        </button>

        <button
          onClick={() => handleNavigate('stock')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
            page === 'stock' ? 'text-[var(--green)] font-bold' : 'text-[var(--ink-muted)]'
          }`}
        >
          <Boxes className="w-5 h-5" />
          <span>Склад</span>
        </button>

        <button
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium text-[var(--ink-muted)]"
        >
          <Menu className="w-5 h-5" />
          <span>Ещё</span>
        </button>
      </nav>

      {/* Mobile Full Menu Drawer */}
      {mobileMenuOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative ml-auto w-[300px] max-w-[85vw] bg-[var(--card)] h-full flex flex-col shadow-2xl">
            <div className="p-4 border-b border-[var(--line)] flex items-center justify-between">
              <div>
                <div className="font-bold text-[15px]">{settings.storeName}</div>
                <div className="text-xs text-[var(--ink-muted)]">{currentStaff.name}</div>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-xl hover:bg-[var(--surface-hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {navGroups.map((g) => (
                <div key={g.title}>
                  <div className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    {g.title}
                  </div>
                  <div className="space-y-1">
                    {g.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          onClick={() => handleNavigate(item.id)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                            page === item.id
                              ? 'bg-[var(--green-soft)] text-[var(--green)] font-semibold'
                              : 'text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="flex-1 text-left">{tr(item.labelKey)}</span>
                          {item.badge ? (
                            <span className="text-xs font-bold px-1.5 py-0.5 rounded-full bg-[var(--warn-bg)] text-[var(--warn-ink)]">
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                onClick={() => handleNavigate('settings')}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]"
              >
                <Settings className="w-4 h-4" />
                <span>{tr('nav_settings')}</span>
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setHelpOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]"
              >
                <HelpCircle className="w-4 h-4" />
                <span>Помощь и ответы</span>
              </button>
            </div>
            <div className="p-3 border-t border-[var(--line)] space-y-2">
              <button
                onClick={() => {
                  void triggerSync(false);
                  setMobileMenuOpen(false);
                }}
                className="w-full py-2.5 px-3 dp-btn-primary text-xs flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                {tr('btn_sync')}
              </button>
              <button
                onClick={() => {
                  void logoutAccount();
                  setMobileMenuOpen(false);
                }}
                className="w-full py-2 px-3 rounded-xl border border-[var(--line)] text-xs font-semibold text-[var(--danger-ink)] flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Выйти из аккаунта
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Help / Quick FAQ Modal */}
      {helpOpen && (
        <div className="no-print fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg dp-card overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-[var(--green)]" />
                <h3 className="font-bold text-base">Помощь по работе в Esep</h3>
              </div>
              <button onClick={() => setHelpOpen(false)} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              {[
                {
                  q: 'Как перенести старые долги из бумажной тетради?',
                  a: 'Откройте «Клиенты и долги» (или «Поставщики») и нажмите кнопку «Из тетради». Впишите имена и суммы в таблицу — всё сохранится одним нажатием без лишних движений по кассе.',
                },
                {
                  q: 'Как оформить частичную или смешанную оплату?',
                  a: 'В «Кассе / Продаже» выберите режим «Смешанная». Укажите сумму наличными и/или переводом на MBank — остаток автоматически запишется в долг выбранного клиента.',
                },
                {
                  q: 'Как исправить ошибку в уже оформленной продаже?',
                  a: 'В разделе «Все записи» или в карточке клиента нажмите значок карандаша на нужной продаже. Чек откроется в кассе — исправьте количество, цену или оплату и сохраните, склад и долг пересчитаются сами.',
                },
                {
                  q: 'Как оформить возврат товара от клиента или поставщику?',
                  a: 'Нажмите «Возврат» в карточке клиента, у поставщика или в разделе «Все записи». При возврате от клиента товар вернётся на склад, а сумма уменьшит долг или спишется из кассы.',
                },
                {
                  q: 'Что делать, если пропал интернет?',
                  a: 'Продолжайте работать как обычно: продажи, склад и долги сохраняются на устройстве. Как только появится связь, все записи автоматически загрузятся в облако.',
                },
                {
                  q: 'Как добавить свой QR-код MBank / Optima на накладную?',
                  a: 'Зайдите в «Настройки → Оплата и накладные» и загрузите картинку вашего банковского QR. Он сразу появится на всех печатных накладных A4 и чеках 80мм.',
                },
              ].map((item) => (
                <div key={item.q} className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-1">
                  <div className="font-bold text-[var(--ink)]">{item.q}</div>
                  <p className="text-[var(--ink-soft)] leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-[var(--line)] flex justify-end bg-[var(--surface-soft)]">
              <button onClick={() => setHelpOpen(false)} className="px-4 py-2 dp-btn-primary text-xs">
                Понятно
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="no-print fixed bottom-20 lg:bottom-5 right-4 z-[70] space-y-2 max-w-sm w-[calc(100vw-32px)] pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center gap-2.5 ${
              toast.tone === 'success'
                ? 'bg-[#0f172a] text-white border-[#1e293b]'
                : toast.tone === 'error'
                  ? 'bg-[#dc2626] text-white border-[#b91c1c]'
                  : toast.tone === 'warn'
                    ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                    : 'bg-[var(--card)] text-[var(--ink)] border-[var(--line)]'
            }`}
          >
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
