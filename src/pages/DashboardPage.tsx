import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Calculator,
  Camera,
  CheckCircle2,
  CreditCard,
  Edit3,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { deliverStoredItemsAtomic } from '../db/database';
import {
  buildDailySeries,
  computeCustomerLedger,
  computeFullAnalytics,
  computePeriodMetrics,
  computeSupplierLedger,
  computeWalletBalances,
  formatDateRu,
  formatMoney,
  formatNumber,
  PAYMENT_METHOD_LABELS,
  todayIsoDate,
} from '../utils/finance';
import type { PaymentMethod, Transaction } from '../types/domain';

export function DashboardPage() {
  const {
    settings,
    modules,
    activeWallets,
    products,
    customers,
    suppliers,
    transactions,
    orders,
    currentStaff,
    setPage,
    setPosPrefill,
    setQuickModal,
    setPrintPayload,
    setCommandOpen,
    notify,
    tr,
  } = useApp();

  const [homeMode, setHomeMode] = useState<'full' | 'simple'>(() => {
    try {
      return localStorage.getItem('esep_home_mode') === 'simple' ? 'simple' : 'full';
    } catch {
      return 'full';
    }
  });
  const toggleHomeMode = () => {
    const next = homeMode === 'simple' ? 'full' : 'simple';
    setHomeMode(next);
    try {
      localStorage.setItem('esep_home_mode', next);
    } catch {
      // ignore
    }
  };
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [deliverModalTx, setDeliverModalTx] = useState<Transaction | null>(null);
  const [deliverCounts, setDeliverCounts] = useState<Record<string, number>>({});

  const today = todayIsoDate();

  const metrics = useMemo(() => {
    const todayMetrics = computePeriodMetrics(transactions, settings, today, today);
    const wallets = computeWalletBalances(settings, transactions);
    const totalCashAndBankKgs =
      wallets.cash +
      wallets.mbank +
      wallets.optima +
      wallets.odengi +
      wallets.card +
      Math.round(wallets.usd_cash * settings.fxRates.USD);

    // Show configured active wallets + any wallet that currently holds non-zero balance
    const visibleWallets = (Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).filter(
      (m) => activeWallets.includes(m) || Math.abs(wallets[m] || 0) > 0.009
    );

    const customerLedgers = customers.map((c) => ({
      customer: c,
      ...computeCustomerLedger(c, transactions, settings.fxRates),
    }));
    const totalCustomerDebtKgs = Math.round(
      customerLedgers.reduce((sum, l) => sum + Math.max(0, l.balanceKgs), 0)
    );
    const overdueCount = customerLedgers.filter((l) => l.isOverdue).length;

    const totalSupplierDebtKgs = Math.round(
      suppliers.reduce(
        (sum, s) => sum + Math.max(0, computeSupplierLedger(s, transactions, settings.fxRates).balanceKgs),
        0
      )
    );

    const analytics = computeFullAnalytics(products, customers, transactions, settings);
    const dailySeries = buildDailySeries(transactions, settings, 14);
    const partialDeliveries = transactions.filter(
      (tx) => !tx.voided && tx.type === 'sale' && (tx.deliveryStatus === 'partial' || tx.deliveryStatus === 'stored')
    );
    const newOrders = orders.filter((o) => o.status === 'new');
    const recentTx = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

    return {
      todayMetrics,
      wallets,
      visibleWallets,
      totalCashAndBankKgs,
      totalCustomerDebtKgs,
      overdueCount,
      totalSupplierDebtKgs,
      analytics,
      dailySeries,
      partialDeliveries,
      newOrders,
      recentTx,
    };
  }, [transactions, settings, activeWallets, today, customers, suppliers, products, orders]);

  const openDeliverModal = (tx: Transaction) => {
    const initial: Record<string, number> = {};
    for (const item of tx.items) {
      const rem = item.qty - (item.deliveredQty ?? item.qty);
      if (rem > 0) initial[item.id] = rem;
    }
    setDeliverCounts(initial);
    setDeliverModalTx(tx);
  };

  const confirmDeliver = async () => {
    if (!deliverModalTx) return;
    await deliverStoredItemsAtomic(deliverModalTx.id, deliverCounts, currentStaff);
    notify(`Отгрузка по накладной ${deliverModalTx.number} зафиксирована`);
    setDeliverModalTx(null);
  };

  const isBrandNewStore = products.length === 0 && transactions.length === 0;
  const maxChartVal = Math.max(1000, ...metrics.dailySeries.map((d) => Math.max(d.sales, d.profit)));
  const showStored = modules.wholesaleStroy || metrics.partialDeliveries.length > 0;
  const showCatalogAlert = modules.catalog && metrics.newOrders.length > 0;
  const hasAlerts =
    metrics.overdueCount > 0 ||
    metrics.analytics.reorderList.length > 0 ||
    showCatalogAlert ||
    (showStored && metrics.partialDeliveries.length > 0);

  return (
    <div className="space-y-5">
      {/* Header & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight capitalize">
              {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
            </h1>
            <div className="flex items-center gap-3 mt-1 text-xs">
              <button
                type="button"
                onClick={() => setPage('cashbox', { tab: 'shift' })}
                className="font-bold text-[var(--green)] hover:underline cursor-pointer"
              >
                Итог дня →
              </button>
              <button
                type="button"
                onClick={toggleHomeMode}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)] underline cursor-pointer"
              >
                {homeMode === 'simple' ? 'Полная главная' : 'Простой вид'}
              </button>
            </div>
          </div>

          {/* Mobile quick search button right on Home (like native thumb UX) */}
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="md:hidden w-10 h-10 rounded-xl border border-[var(--line)] bg-[var(--card)] flex items-center justify-center text-[var(--ink-soft)] shrink-0 cursor-pointer active:scale-95 transition"
            aria-label="Быстрый поиск"
            title="Быстрый поиск"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop Quick Actions Bar */}
        <div className="hidden sm:flex flex-wrap gap-2">
          <button
            onClick={() => setPage('pos')}
            className="px-4 py-2.5 dp-btn-primary text-xs sm:text-sm flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            {tr('btn_new_sale')}
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
            className="px-3.5 py-2.5 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] hover:brightness-95 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            Сканер фото
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'payment_in' })}
            className="px-3 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <CreditCard className="w-4 h-4 text-[var(--green)]" />
            Клиент оплатил
          </button>
          {currentStaff.role !== 'seller' && (
            <button
              onClick={() => setQuickModal({ kind: 'purchase' })}
              className="px-3 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <Truck className="w-4 h-4 text-[var(--green)]" />
              Приход
            </button>
          )}
          <button
            onClick={() => setQuickModal({ kind: 'expense' })}
            className="px-3 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Receipt className="w-4 h-4 text-[var(--danger-ink)]" />
            Расход
          </button>
          {modules.wholesaleStroy && (
            <button
              onClick={() => setPage('quotes')}
              className="px-3 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <Calculator className="w-4 h-4 text-[var(--ink-soft)]" />
              Сметы
            </button>
          )}
          {modules.catalog && (
            <button
              onClick={() => setPage('catalog')}
              className="px-3 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <ShoppingBag className="w-4 h-4 text-[var(--green)]" />
              Витрина
            </button>
          )}
        </div>
      </div>

      {/* SIMPLE MODE (Big 1-thumb buttons for owners who want maximum simplicity) */}
      {homeMode === 'simple' ? (
        <div className="space-y-3 max-w-xl">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPage('customers', { tab: 'customers', filter: 'debtors' })}
              className="dp-card p-4 text-left hover:border-[var(--green)] transition cursor-pointer"
            >
              <div className="text-xs text-[var(--ink-muted)]">Мне должны</div>
              <div className="text-lg font-extrabold tabular-nums mt-1 text-[var(--green)]">
                {formatMoney(metrics.totalCustomerDebtKgs)}
              </div>
            </button>
            {currentStaff.role !== 'seller' ? (
              <button
                type="button"
                onClick={() => setPage('customers', { tab: 'suppliers' })}
                className="dp-card p-4 text-left hover:border-[var(--green)] transition cursor-pointer"
              >
                <div className="text-xs text-[var(--ink-muted)]">Я должен</div>
                <div className="text-lg font-extrabold tabular-nums mt-1 text-[var(--warn-ink)]">
                  {formatMoney(metrics.totalSupplierDebtKgs)}
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPage('cashbox', { tab: 'shift' })}
                className="dp-card p-4 text-left hover:border-[var(--green)] transition cursor-pointer"
              >
                <div className="text-xs text-[var(--ink-muted)]">Продажи сегодня</div>
                <div className="text-lg font-extrabold tabular-nums mt-1">
                  {formatMoney(metrics.todayMetrics.salesTotalKgs)}
                </div>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPage('pos')}
            className="w-full p-5 rounded-2xl bg-[var(--green)] text-white shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.99] transition"
          >
            <div className="text-left">
              <div className="text-base font-extrabold">Новая продажа</div>
              <div className="text-xs text-white/80 mt-0.5">Наличные, перевод или в долг</div>
            </div>
            <Plus className="w-6 h-6 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
            className="w-full p-4 rounded-2xl bg-[var(--green-soft)] border border-[var(--green-border)] text-left flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--card)] text-[var(--green)] flex items-center justify-center border border-[var(--green-border)] shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-[var(--ink)]">Сканер таблицы / фото</div>
                <div className="text-xs text-[var(--ink-soft)]">Снять бумажную накладную, тетрадь или чек</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--green)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setQuickModal({ kind: 'payment_in' })}
            className="w-full dp-card p-4 text-left flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--surface-soft)] text-[var(--green)] flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">Клиент принёс деньги</div>
                <div className="text-xs text-[var(--ink-muted)]">Погашение долга с квитанцией в WhatsApp</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setQuickModal({ kind: 'expense' })}
            className="w-full dp-card p-4 text-left flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--danger-bg)] text-[var(--danger-ink)] flex items-center justify-center shrink-0">
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">Внести расход</div>
                <div className="text-xs text-[var(--ink-muted)]">Вручную или сфотографировать чек</div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
          </button>

          {currentStaff.role !== 'seller' && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'purchase' })}
                className="dp-card p-4 text-left space-y-1.5 cursor-pointer active:scale-[0.99] transition"
              >
                <Truck className="w-5 h-5 text-[var(--green)]" />
                <div className="text-sm font-bold leading-tight">Товар от поставщика</div>
              </button>
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'payment_out' })}
                className="dp-card p-4 text-left space-y-1.5 cursor-pointer active:scale-[0.99] transition"
              >
                <ArrowUpRight className="w-5 h-5 text-[var(--warn-ink)]" />
                <div className="text-sm font-bold leading-tight">Оплатить поставщику</div>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Thumb-First Grouped Action Tiles (2x2 clean grid like best-in-class mobile POS) */}
          <div className="sm:hidden space-y-3">
            <div className="p-3 rounded-2xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-2">
              <div className="text-[11px] font-bold text-[var(--green)] px-0.5">С клиентами</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPage('pos')}
                  className="min-h-[78px] p-3.5 rounded-xl bg-[var(--green)] text-white flex flex-col items-center justify-center gap-1.5 shadow-xs cursor-pointer active:scale-[0.98] transition"
                >
                  <Plus className="w-5 h-5" />
                  <span className="text-xs font-extrabold">Продажа</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuickModal({ kind: 'payment_in' })}
                  className="min-h-[78px] p-3.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex flex-col items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
                >
                  <CreditCard className="w-5 h-5 text-[var(--green)]" />
                  <span className="text-xs font-bold text-center leading-tight">Клиент оплатил</span>
                </button>
              </div>
            </div>

            {/* Highlighted Camera Table Scanner + Expense */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
                className="min-h-[72px] p-3 rounded-2xl bg-[var(--green-soft)] border border-[var(--green-border)] flex flex-col items-center justify-center gap-1 text-center cursor-pointer active:scale-[0.98] transition"
              >
                <Camera className="w-5 h-5 text-[var(--green)]" />
                <span className="text-xs font-extrabold text-[var(--green)] leading-tight">Сканер таблицы</span>
                <span className="text-[10px] text-[var(--ink-soft)] leading-tight">Накладная / тетрадь</span>
              </button>
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'expense' })}
                className="min-h-[72px] p-3 rounded-2xl bg-[var(--card)] border border-[var(--line)] flex flex-col items-center justify-center gap-1 text-center cursor-pointer active:scale-[0.98] transition"
              >
                <Receipt className="w-5 h-5 text-[var(--danger-ink)]" />
                <span className="text-xs font-bold leading-tight">Внести расход</span>
                <span className="text-[10px] text-[var(--ink-muted)] leading-tight">Вручную или чек</span>
              </button>
            </div>

            {currentStaff.role !== 'seller' && (
              <div className="dp-card p-3 space-y-2">
                <div className="text-[11px] font-bold text-[var(--ink-muted)] px-0.5">С поставщиками</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setQuickModal({ kind: 'purchase' })}
                    className="min-h-[68px] p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex flex-col items-center justify-center gap-1 text-center cursor-pointer active:scale-[0.98] transition"
                  >
                    <Truck className="w-4 h-4 text-[var(--green)]" />
                    <span className="text-xs font-bold leading-tight">Товар от пост.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickModal({ kind: 'payment_out' })}
                    className="min-h-[68px] p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex flex-col items-center justify-center gap-1 text-center cursor-pointer active:scale-[0.98] transition"
                  >
                    <ArrowUpRight className="w-4 h-4 text-[var(--warn-ink)]" />
                    <span className="text-xs font-bold leading-tight">Оплата пост.</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* First-Time Getting Started Strip */}
          {isBrandNewStore && (
            <div className="dp-card p-5 border-[var(--green-border)] bg-[var(--green-wash)] space-y-4">
              <div>
                <h2 className="font-bold text-base">С чего начать работу</h2>
                <p className="text-xs text-[var(--ink-soft)] mt-0.5">
                  Магазин готов. Сфотографируйте тетрадь с долгами, добавьте товары или оформите первую продажу.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'notebook', notebookKind: 'customers' })}
                  className="p-4 rounded-xl bg-[var(--card)] border border-[var(--green-border)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-[var(--green)]">Шаг 1 · По фото</div>
                    <div className="text-sm font-bold mt-0.5">Сфотографировать тетрадь</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">Перенесёт долги в базу сам</div>
                  </div>
                  <Camera className="w-5 h-5 text-[var(--green)] shrink-0" />
                </button>
                <button
                  onClick={() => setPage('stock')}
                  className="p-4 rounded-xl bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-[var(--green)]">Шаг 2</div>
                    <div className="text-sm font-bold mt-0.5">Добавить товары</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">Вручную, из Excel или по фото</div>
                  </div>
                  <Boxes className="w-5 h-5 text-[var(--green)] shrink-0" />
                </button>
                <button
                  onClick={() => setPage('pos')}
                  className="p-4 rounded-xl bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-[var(--green)]">Шаг 3</div>
                    <div className="text-sm font-bold mt-0.5">Первая продажа</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">Наличные, MBank или долг</div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-[var(--green)] shrink-0" />
                </button>
              </div>
            </div>
          )}

      {/* Clean KPI Grid */}
      <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
        <KpiCard
          title={tr('kpi_today_sales')}
          value={formatMoney(metrics.todayMetrics.salesTotalKgs)}
          sub={`Чеков: ${metrics.todayMetrics.salesCount} · Долг: ${formatMoney(metrics.todayMetrics.salesCreditKgs)}`}
          icon={TrendingUp}
          tone="blue"
          onClick={() => setPage('cashbox', { tab: 'operations' })}
        />
        <KpiCard
          title={tr('kpi_cashbox')}
          value={formatMoney(metrics.totalCashAndBankKgs)}
          sub={`Нал: ${formatMoney(metrics.wallets.cash)} · MBank: ${formatMoney(metrics.wallets.mbank)}`}
          icon={Wallet}
          tone="blue"
          onClick={() => setPage('cashbox', { tab: 'shift' })}
        />
        <KpiCard
          title={tr('kpi_customer_debt')}
          value={formatMoney(metrics.totalCustomerDebtKgs)}
          sub={
            metrics.overdueCount > 0
              ? `Просрочено: ${metrics.overdueCount}`
              : 'Просрочек нет'
          }
          icon={ArrowDownLeft}
          tone={metrics.overdueCount > 0 ? 'danger' : 'neutral'}
          onClick={() => setPage('customers', { tab: 'customers', filter: metrics.overdueCount > 0 ? 'overdue' : 'debtors' })}
        />
        {currentStaff.role !== 'seller' && (
          <KpiCard
            title={tr('kpi_supplier_debt')}
            value={formatMoney(metrics.totalSupplierDebtKgs)}
            sub={`Поставщиков: ${suppliers.length}`}
            icon={ArrowUpRight}
            tone="warn"
            onClick={() => setPage('customers', { tab: 'suppliers' })}
          />
        )}
        {currentStaff.permissions.canViewCostProfit ? (
          <KpiCard
            title={tr('kpi_today_profit')}
            value={formatMoney(metrics.todayMetrics.netProfitKgs)}
            sub={`Расходы: ${formatMoney(metrics.todayMetrics.expensesKgs)}`}
            icon={CheckCircle2}
            tone={metrics.todayMetrics.netProfitKgs >= 0 ? 'success' : 'danger'}
            onClick={() => setPage('cashbox', { tab: 'analytics' })}
          />
        ) : (
          <KpiCard
            title="Расходы сегодня"
            value={formatMoney(metrics.todayMetrics.expensesKgs)}
            sub="Все расходы за день"
            icon={Receipt}
            tone="neutral"
            onClick={() => setPage('cashbox', { tab: 'operations' })}
          />
        )}
        <KpiCard
          title={tr('kpi_stock_value')}
          value={formatMoney(metrics.analytics.totalInventoryRetailKgs)}
          sub={`Мало товара: ${metrics.analytics.reorderList.length} поз.`}
          icon={Boxes}
          tone={metrics.analytics.reorderList.length > 0 ? 'warn' : 'neutral'}
          onClick={() => setPage('stock')}
        />
      </div>

      {/* Middle Grid: 14-Day Chart + Actionable Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 min-w-0">
        <div className="xl:col-span-2 dp-card p-4 sm:p-5 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-bold text-base">Динамика за 14 дней</h2>
              <p className="text-xs text-[var(--ink-muted)]">Выручка и чистая прибыль по дням</p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#2563eb]" /> Выручка
              </span>
              {currentStaff.permissions.canViewCostProfit && (
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#38bdf8]" /> Прибыль
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="h-[190px] min-w-[300px] flex items-end gap-1 sm:gap-2 pt-6 pb-1 relative">
              {metrics.dailySeries.map((day, idx) => {
                const salesH = Math.max(4, Math.round((day.sales / maxChartVal) * 140));
                const profitH = Math.max(2, Math.round((Math.max(0, day.profit) / maxChartVal) * 140));
                const isHovered = hoveredDay === idx;
                return (
                  <div
                    key={day.date}
                    onMouseEnter={() => setHoveredDay(idx)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="flex-1 flex flex-col items-center justify-end h-full relative"
                  >
                    {isHovered && (
                      <div className="absolute -top-2 z-10 px-2.5 py-1.5 rounded-lg bg-[#0f172a] text-white text-[11px] whitespace-nowrap shadow-lg pointer-events-none">
                        <div className="font-bold">{day.label}</div>
                        <div>Выручка: {formatMoney(day.sales)}</div>
                        {currentStaff.permissions.canViewCostProfit && (
                          <div>Прибыль: {formatMoney(day.profit)}</div>
                        )}
                      </div>
                    )}
                    <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1">
                      <div
                        style={{ height: `${salesH}px` }}
                        className={`w-full max-w-[18px] rounded-t-md transition-all ${
                          isHovered ? 'bg-[#1d4ed8]' : 'bg-[#2563eb]/85'
                        }`}
                      />
                      {currentStaff.permissions.canViewCostProfit && (
                        <div
                          style={{ height: `${profitH}px` }}
                          className="w-full max-w-[10px] rounded-t-md bg-[#38bdf8]"
                        />
                      )}
                    </div>
                    <span className="text-[9px] sm:text-[10px] text-[var(--ink-muted)] mt-1.5 tabular-nums">
                      {day.label.slice(0, 2)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Actionable Alerts */}
        <div className="dp-card p-4 sm:p-5 flex flex-col justify-between space-y-4">
          <div>
            <h2 className="font-bold text-base mb-3">Требует внимания</h2>

            {!hasAlerts ? (
              <div className="p-6 rounded-xl bg-[var(--surface-soft)] text-center space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-[var(--success-ink)] mx-auto opacity-80" />
                <div className="text-sm font-semibold">Всё в порядке</div>
                <div className="text-xs text-[var(--ink-muted)]">
                  Просроченных долгов и критических остатков нет
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {metrics.overdueCount > 0 && (
                  <button
                    onClick={() => setPage('customers', { tab: 'customers', filter: 'overdue' })}
                    className="w-full p-3 rounded-xl bg-[var(--danger-bg)] text-[var(--danger-ink)] flex items-start gap-2.5 text-left hover:brightness-97 cursor-pointer"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Просроченные долги ({metrics.overdueCount})</div>
                      <div className="opacity-85 mt-0.5">Открыть список и напомнить в WhatsApp</div>
                    </div>
                  </button>
                )}

                {metrics.analytics.reorderList.length > 0 && (
                  <button
                    onClick={() => setPage('stock', { tab: 'reorder' })}
                    className="w-full p-3 rounded-xl bg-[var(--warn-bg)] text-[var(--warn-ink)] flex items-start gap-2.5 text-left hover:brightness-97 cursor-pointer"
                  >
                    <Boxes className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Заканчивается {metrics.analytics.reorderList.length} товаров</div>
                      <div className="opacity-85 mt-0.5">
                        {metrics.analytics.reorderList
                          .slice(0, 2)
                          .map((r) => r.product.name.split(' ')[0])
                          .join(', ')}
                      </div>
                    </div>
                  </button>
                )}

                {showCatalogAlert && (
                  <button
                    onClick={() => setPage('catalog')}
                    className="w-full p-3 rounded-xl bg-[var(--green-soft)] text-[var(--green)] flex items-start gap-2.5 text-left hover:brightness-97 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Новые заказы ({metrics.newOrders.length})</div>
                      <div className="opacity-85 mt-0.5">Оформить в продажу</div>
                    </div>
                  </button>
                )}

                {showStored && metrics.partialDeliveries.length > 0 && (
                  <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-2">
                    <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
                      <PackageCheck className="w-4 h-4 text-[var(--green)]" />
                      На хранении ({metrics.partialDeliveries.length})
                    </div>
                    {metrics.partialDeliveries.slice(0, 2).map((tx) => {
                      const pendingItem = tx.items.find((i) => (i.deliveredQty ?? i.qty) < i.qty);
                      return (
                        <div key={tx.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate">
                            <strong>{tx.customerName}</strong> ·{' '}
                            {pendingItem
                              ? `ост. ${formatNumber(pendingItem.qty - (pendingItem.deliveredQty ?? 0))} ${pendingItem.unit}`
                              : tx.number}
                          </span>
                          <button
                            onClick={() => openDeliverModal(tx)}
                            className="px-2 py-1 rounded-lg bg-[var(--green)] text-white font-semibold shrink-0 cursor-pointer"
                          >
                            Выдать
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Active Wallets + Recent Operations */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="dp-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">Счета и касса</h2>
            <button
              onClick={() => setQuickModal({ kind: 'transfer' })}
              className="text-xs font-semibold text-[var(--green)] hover:underline cursor-pointer"
            >
              Перевод
            </button>
          </div>
          <div className="space-y-2">
            {metrics.visibleWallets.map((m) => (
              <div
                key={m}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] text-sm"
              >
                <span className="font-medium text-[var(--ink-soft)]">{PAYMENT_METHOD_LABELS[m].ru}</span>
                <span className="font-bold tabular-nums">
                  {formatMoney(metrics.wallets[m], m === 'usd_cash' ? 'USD' : 'KGS')}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-2 dp-card p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-base">Последние операции</h2>
            <button
              onClick={() => setPage('cashbox', { tab: 'operations' })}
              className="text-xs font-semibold text-[var(--green)] hover:underline cursor-pointer"
            >
              Все ({transactions.length}) →
            </button>
          </div>

          {metrics.recentTx.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--ink-muted)]">
              Операций пока нет. Нажмите «Новая продажа», чтобы создать первую запись.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {metrics.recentTx.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--line)] shrink-0">
                        {tx.number}
                      </span>
                      <span className={`font-semibold truncate ${tx.voided ? 'line-through opacity-50' : ''}`}>
                        {tx.customerName || tx.supplierName || tx.expenseCategory || tx.notes || tx.type}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                      {formatDateRu(tx.date, true)} · {tx.staffName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="text-right tabular-nums">
                      <div
                        className={`font-bold text-xs sm:text-sm ${
                          tx.type === 'expense' ||
                          tx.type === 'payment_out' ||
                          tx.type === 'purchase' ||
                          tx.type === 'return_customer'
                            ? 'text-[var(--danger-ink)]'
                            : 'text-[var(--success-ink)]'
                        }`}
                      >
                        {tx.type === 'expense' || tx.type === 'payment_out' || tx.type === 'return_customer'
                          ? '−'
                          : '+'}
                        {formatMoney(tx.total, tx.currency)}
                      </div>
                      {tx.debtDelta > 0 && tx.type === 'sale' && (
                        <div className="text-[10px] text-[var(--danger-ink)]">
                          долг: {formatMoney(tx.debtDelta, tx.currency)}
                        </div>
                      )}
                    </div>
                    {tx.type === 'sale' && !tx.voided && (
                      <button
                        onClick={() => {
                          setPosPrefill({ editTxId: tx.id });
                          setPage('pos');
                        }}
                        className="p-2 rounded-lg hover:bg-[var(--green-soft)] text-[var(--green)] cursor-pointer"
                        title="Исправить продажу"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {(tx.type === 'sale' ||
                      tx.type === 'payment_in' ||
                      tx.type === 'purchase' ||
                      tx.type === 'return_customer' ||
                      tx.type === 'return_supplier') && (
                      <button
                        onClick={() => setPrintPayload({ kind: 'transaction', tx })}
                        className="p-2 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] cursor-pointer"
                        title="Печать / WhatsApp"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
        </>
      )}

      {/* Partial Delivery Release Modal */}
      {deliverModalTx && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md dp-card p-5 space-y-4">
            <div>
              <h3 className="font-bold text-base">Выдача товара с хранения · {deliverModalTx.number}</h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Клиент: {deliverModalTx.customerName}. Укажите, сколько единиц выдаётся сейчас.
              </p>
            </div>
            <div className="space-y-2.5">
              {deliverModalTx.items
                .filter((i) => (i.deliveredQty ?? i.qty) < i.qty)
                .map((item) => {
                  const remaining = item.qty - (item.deliveredQty ?? 0);
                  return (
                    <div key={item.id} className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                      <div className="text-xs font-semibold">{item.name}</div>
                      <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                        Куплено: {item.qty} · Выдано: {item.deliveredQty ?? 0} · Осталось: <strong>{remaining} {item.unit}</strong>
                      </div>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        max={remaining}
                        className="dp-input mt-2 py-1.5 text-sm font-bold"
                        value={deliverCounts[item.id] ?? 0}
                        onChange={(e) =>
                          setDeliverCounts((prev) => ({
                            ...prev,
                            [item.id]: Math.max(0, Math.min(remaining, Number(e.target.value) || 0)),
                          }))
                        }
                      />
                    </div>
                  );
                })}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeliverModalTx(null)} className="px-4 py-2 dp-btn-secondary text-sm">
                Отмена
              </button>
              <button onClick={() => void confirmDeliver()} className="px-5 py-2 dp-btn-primary text-sm">
                Подтвердить выдачу
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  icon: Icon,
  tone,
  onClick,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'blue' | 'success' | 'danger' | 'warn' | 'neutral';
  onClick?: () => void;
}) {
  const iconCls =
    tone === 'blue'
      ? 'bg-[var(--green-soft)] text-[var(--green)]'
      : tone === 'success'
        ? 'bg-[var(--success-bg)] text-[var(--success-ink)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
          : tone === 'warn'
            ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
            : 'bg-[var(--surface-soft)] text-[var(--ink-soft)]';

  return (
    <button
      onClick={onClick}
      className="dp-card p-3.5 sm:p-4 text-left hover:border-[var(--green-border)] transition-all flex items-start justify-between gap-2 cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-[11px] sm:text-xs font-medium text-[var(--ink-muted)] truncate">{title}</div>
        <div className="text-lg sm:text-2xl font-extrabold tracking-tight mt-1 tabular-nums truncate">
          {value}
        </div>
        <div className="text-[11px] text-[var(--ink-soft)] mt-1 truncate">{sub}</div>
      </div>
      <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${iconCls}`}>
        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
    </button>
  );
}
