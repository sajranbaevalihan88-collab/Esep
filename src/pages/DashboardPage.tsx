import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Boxes,
  Calculator,
  CheckCircle2,
  CreditCard,
  Edit3,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  ShoppingBag,
  ShoppingCart,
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
    products,
    customers,
    suppliers,
    transactions,
    orders,
    currentStaff,
    updateSettings,
    setPage,
    setPosPrefill,
    setQuickModal,
    setPrintPayload,
    notify,
    tr,
  } = useApp();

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
    const recentTx = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);

    return {
      todayMetrics,
      wallets,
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
  }, [transactions, settings, today, customers, suppliers, products, orders]);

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

  if (settings.viewMode === 'simple') {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="dp-card p-6 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">{settings.storeName}</h1>
            <p className="text-sm text-[var(--ink-soft)] mt-1">
              Сегодня продано: <strong>{formatMoney(metrics.todayMetrics.salesTotalKgs)}</strong> · В кассе:{' '}
              <strong>{formatMoney(metrics.wallets.cash)}</strong>
            </p>
          </div>
          <button
            onClick={() => void updateSettings({ viewMode: 'full' })}
            className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold shrink-0"
          >
            Полный вид →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            onClick={() => setPage('pos')}
            className="dp-card p-6 text-left bg-[var(--green)] text-white border-none hover:brightness-105 transition cursor-pointer"
          >
            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center mb-4">
              <ShoppingCart className="w-5 h-5 text-white" />
            </div>
            <div className="text-lg font-bold">{tr('btn_new_sale')}</div>
            <div className="text-xs text-white/80 mt-1">Наличные, перевод или в долг</div>
          </button>

          <button
            onClick={() => setQuickModal({ kind: 'payment_in' })}
            className="dp-card p-6 text-left hover:border-[var(--green)] transition cursor-pointer"
          >
            <div className="w-11 h-11 rounded-2xl bg-[var(--green-soft)] text-[var(--green)] flex items-center justify-center mb-4">
              <CreditCard className="w-5 h-5" />
            </div>
            <div className="text-lg font-bold">{tr('btn_receive_payment')}</div>
            <div className="text-xs text-[var(--ink-muted)] mt-1">
              Долги клиентов: {formatMoney(metrics.totalCustomerDebtKgs)}
            </div>
          </button>

          <button
            onClick={() => setPage('remind')}
            className="dp-card p-6 text-left hover:border-[var(--green)] transition cursor-pointer"
          >
            <div className="w-11 h-11 rounded-2xl bg-[var(--warn-bg)] text-[var(--warn-ink)] flex items-center justify-center mb-4">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="text-lg font-bold">{tr('btn_remind_debt')}</div>
            <div className="text-xs text-[var(--ink-muted)] mt-1">
              {metrics.overdueCount > 0 ? `Просрочено: ${metrics.overdueCount}` : 'Отправить в WhatsApp'}
            </div>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button onClick={() => setQuickModal({ kind: 'purchase' })} className="dp-card p-4 text-left hover:bg-[var(--surface-hover)] cursor-pointer">
            <Truck className="w-5 h-5 text-[var(--green)] mb-2" />
            <div className="text-sm font-semibold">Приход товара</div>
          </button>
          <button onClick={() => setQuickModal({ kind: 'expense' })} className="dp-card p-4 text-left hover:bg-[var(--surface-hover)] cursor-pointer">
            <Receipt className="w-5 h-5 text-[var(--warn-ink)] mb-2" />
            <div className="text-sm font-semibold">Расход</div>
          </button>
          <button onClick={() => setPage('stock')} className="dp-card p-4 text-left hover:bg-[var(--surface-hover)] cursor-pointer">
            <Boxes className="w-5 h-5 text-[var(--green)] mb-2" />
            <div className="text-sm font-semibold">Склад ({products.length})</div>
          </button>
          <button onClick={() => setPage('cashbox')} className="dp-card p-4 text-left hover:bg-[var(--surface-hover)] cursor-pointer">
            <Wallet className="w-5 h-5 text-[var(--green)] mb-2" />
            <div className="text-sm font-semibold">Касса</div>
          </button>
        </div>
      </div>
    );
  }

  const maxChartVal = Math.max(1000, ...metrics.dailySeries.map((d) => Math.max(d.sales, d.profit)));
  const hasAlerts =
    metrics.overdueCount > 0 ||
    metrics.analytics.reorderList.length > 0 ||
    metrics.newOrders.length > 0 ||
    metrics.partialDeliveries.length > 0;

  return (
    <div className="space-y-5">
      {/* Clean Page Header & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{settings.storeName}</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5 capitalize">
            {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setPage('pos')}
            className="px-4 py-2.5 dp-btn-primary text-sm flex items-center gap-2 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            {tr('btn_new_sale')}
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'payment_in' })}
            className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <CreditCard className="w-4 h-4 text-[var(--green)]" />
            Оплата
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'purchase' })}
            className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Truck className="w-4 h-4 text-[var(--green)]" />
            Приход
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'expense' })}
            className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Receipt className="w-4 h-4 text-[var(--danger-ink)]" />
            Расход
          </button>
          <button
            onClick={() => setPage('quotes')}
            className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Calculator className="w-4 h-4 text-[var(--ink-soft)]" />
            Смета
          </button>
        </div>
      </div>

      {/* First-Time Clean Store Getting Started Strip */}
      {isBrandNewStore && (
        <div className="dp-card p-5 border-[var(--green-border)] bg-[var(--green-wash)] space-y-4">
          <div>
            <h2 className="font-bold text-base">С чего начать работу</h2>
            <p className="text-xs text-[var(--ink-soft)] mt-0.5">
              Ваш магазин создан и пуст. Добавьте первые позиции и проведите первую продажу.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={() => setPage('stock')}
              className="p-4 rounded-xl bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-[var(--green)]">Шаг 1</div>
                <div className="text-sm font-bold mt-0.5">Добавить товары</div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5">Вручную или из Excel</div>
              </div>
              <Boxes className="w-5 h-5 text-[var(--green)] shrink-0" />
            </button>
            <button
              onClick={() => setPage('customers')}
              className="p-4 rounded-xl bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-[var(--green)]">Шаг 2</div>
                <div className="text-sm font-bold mt-0.5">Добавить клиентов</div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5">Контакты и текущие долги</div>
              </div>
              <Users className="w-5 h-5 text-[var(--green)] shrink-0" />
            </button>
            <button
              onClick={() => setPage('pos')}
              className="p-4 rounded-xl bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-left flex items-center justify-between gap-3 transition cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-[var(--green)]">Шаг 3</div>
                <div className="text-sm font-bold mt-0.5">Первая продажа</div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5">С чеком и накладной</div>
              </div>
              <ArrowRight className="w-5 h-5 text-[var(--green)] shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        <KpiCard
          title={tr('kpi_today_sales')}
          value={formatMoney(metrics.todayMetrics.salesTotalKgs)}
          sub={`Чеков: ${metrics.todayMetrics.salesCount} · В долг: ${formatMoney(metrics.todayMetrics.salesCreditKgs)}`}
          icon={TrendingUp}
          tone="blue"
          onClick={() => setPage('transactions')}
        />
        <KpiCard
          title={tr('kpi_cashbox')}
          value={formatMoney(metrics.totalCashAndBankKgs)}
          sub={`Нал: ${formatMoney(metrics.wallets.cash)} · MBank: ${formatMoney(metrics.wallets.mbank)}`}
          icon={Wallet}
          tone="blue"
          onClick={() => setPage('cashbox')}
        />
        <KpiCard
          title={tr('kpi_customer_debt')}
          value={formatMoney(metrics.totalCustomerDebtKgs)}
          sub={
            metrics.overdueCount > 0
              ? `Просрочено у ${metrics.overdueCount} клиентов`
              : 'Просрочек нет'
          }
          icon={ArrowDownLeft}
          tone={metrics.overdueCount > 0 ? 'danger' : 'neutral'}
          onClick={() => setPage('customers')}
        />
        <KpiCard
          title={tr('kpi_supplier_debt')}
          value={formatMoney(metrics.totalSupplierDebtKgs)}
          sub={`Поставщиков: ${suppliers.length}`}
          icon={ArrowUpRight}
          tone="warn"
          onClick={() => setPage('suppliers')}
        />
        {currentStaff.permissions.canViewCostProfit ? (
          <KpiCard
            title={tr('kpi_today_profit')}
            value={formatMoney(metrics.todayMetrics.netProfitKgs)}
            sub={`Валовая: ${formatMoney(metrics.todayMetrics.grossProfitKgs)} · Расходы: ${formatMoney(metrics.todayMetrics.expensesKgs)}`}
            icon={CheckCircle2}
            tone={metrics.todayMetrics.netProfitKgs >= 0 ? 'success' : 'danger'}
            onClick={() => setPage('analytics')}
          />
        ) : (
          <KpiCard
            title="Расходы сегодня"
            value={formatMoney(metrics.todayMetrics.expensesKgs)}
            sub="Все операционные расходы"
            icon={Receipt}
            tone="neutral"
            onClick={() => setPage('cashbox')}
          />
        )}
        <KpiCard
          title={tr('kpi_stock_value')}
          value={formatMoney(metrics.analytics.totalInventoryRetailKgs)}
          sub={`Закупка: ${formatMoney(metrics.analytics.totalInventoryCostKgs)} · Мало: ${metrics.analytics.reorderList.length}`}
          icon={Boxes}
          tone={metrics.analytics.reorderList.length > 0 ? 'warn' : 'neutral'}
          onClick={() => setPage('stock')}
        />
      </div>

      {/* Main Middle Grid: 14-Day Chart + Actionable Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 min-w-0">
        <div className="xl:col-span-2 dp-card p-5 min-w-0 overflow-hidden">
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
            <div className="h-[210px] min-w-[320px] flex items-end gap-1 sm:gap-2 pt-6 pb-1 relative">
              {metrics.dailySeries.map((day, idx) => {
                const salesH = Math.max(4, Math.round((day.sales / maxChartVal) * 155));
                const profitH = Math.max(2, Math.round((Math.max(0, day.profit) / maxChartVal) * 155));
                const isHovered = hoveredDay === idx;
                return (
                  <div
                    key={day.date}
                    onMouseEnter={() => setHoveredDay(idx)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="flex-1 flex flex-col items-center justify-end h-full relative group"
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
        <div className="dp-card p-5 flex flex-col justify-between space-y-4">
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
                    onClick={() => setPage('remind')}
                    className="w-full p-3 rounded-xl bg-[var(--danger-bg)] text-[var(--danger-ink)] flex items-start gap-2.5 text-left hover:brightness-97 cursor-pointer"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Просроченные долги ({metrics.overdueCount})</div>
                      <div className="opacity-85 mt-0.5">Отправить напоминание в WhatsApp</div>
                    </div>
                  </button>
                )}

                {metrics.analytics.reorderList.length > 0 && (
                  <button
                    onClick={() => setPage('stock')}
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

                {metrics.newOrders.length > 0 && (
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

                {metrics.partialDeliveries.length > 0 && (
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

      {/* Bottom Row: Wallets Overview + Recent Operations */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="dp-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">Счета и кассы</h2>
            <button
              onClick={() => setQuickModal({ kind: 'transfer' })}
              className="text-xs font-semibold text-[var(--green)] hover:underline cursor-pointer"
            >
              Перевод
            </button>
          </div>
          <div className="space-y-2">
            {(['cash', 'mbank', 'optima', 'odengi', 'usd_cash'] as PaymentMethod[]).map((m) => (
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

        <div className="xl:col-span-2 dp-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-base">Последние операции</h2>
            <button
              onClick={() => setPage('transactions')}
              className="text-xs font-semibold text-[var(--green)] hover:underline cursor-pointer"
            >
              Все операции ({transactions.length}) →
            </button>
          </div>

          {metrics.recentTx.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--ink-muted)]">
              Операций пока нет. Нажмите «Новая продажа», чтобы создать первую запись.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {metrics.recentTx.map((tx) => (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--line)]">
                        {tx.number}
                      </span>
                      <span className={`font-semibold truncate ${tx.voided ? 'line-through opacity-50' : ''}`}>
                        {tx.customerName || tx.supplierName || tx.expenseCategory || tx.notes || tx.type}
                      </span>
                      {tx.deliveryStatus === 'partial' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--warn-bg)] text-[var(--warn-ink)]">
                          Хранение
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                      {formatDateRu(tx.date, true)} · {tx.staffName}
                      {tx.branchName ? ` · ${tx.branchName}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right tabular-nums">
                      <div
                        className={`font-bold ${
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
                        <div className="text-[11px] text-[var(--danger-ink)]">
                          в долг: {formatMoney(tx.debtDelta, tx.currency)}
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
      className="dp-card p-4 text-left hover:border-[var(--green-border)] transition-all flex items-start justify-between gap-3 cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-[var(--ink-muted)]">{title}</div>
        <div className="text-xl sm:text-2xl font-extrabold tracking-tight mt-1 tabular-nums truncate">
          {value}
        </div>
        <div className="text-[11.5px] text-[var(--ink-soft)] mt-1 truncate">{sub}</div>
      </div>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconCls}`}>
        <Icon className="w-5 h-5" />
      </div>
    </button>
  );
}
