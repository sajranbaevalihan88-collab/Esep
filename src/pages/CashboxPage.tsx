import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  MinusCircle,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity } from '../db/database';
import type { CashDayClose, PaymentMethod } from '../types/domain';
import {
  buildMonthCalendar,
  computePeriodMetrics,
  computeWalletBalances,
  formatDateRu,
  formatMoney,
  nowLocalIso,
  PAYMENT_METHOD_LABELS,
  todayIsoDate,
} from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';
import { TransactionsPage } from './TransactionsPage';
import { AnalyticsPage } from './AnalyticsPage';

const RU_MONTHS = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
];

function shiftDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftDateFrom(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function compactDayAmount(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M`;
  if (abs >= 10_000) return `${Math.round(n / 1000)}к`;
  if (abs >= 1_000) return `${(n / 1000).toFixed(1).replace('.0', '')}к`;
  return String(Math.round(n));
}

export function CashboxPage() {
  const {
    settings,
    activeWallets,
    products,
    customers,
    suppliers,
    transactions,
    cashDayCloses,
    currentStaff,
    pageIntent,
    clearPageIntent,
    setQuickModal,
    notify,
  } = useApp();

  const canViewAnalytics = currentStaff.permissions.canViewCostProfit;
  const [mainTab, setMainTab] = useState<'shift' | 'operations' | 'analytics'>('shift');
  const today = todayIsoDate();
  const [period, setPeriod] = useState<'today' | 'yesterday' | 'week' | 'month' | 'custom'>('today');
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo] = useState(today);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));

  useEffect(() => {
    if (!pageIntent) return;
    if (pageIntent.tab === 'operations') setMainTab('operations');
    else if (pageIntent.tab === 'analytics' && canViewAnalytics) setMainTab('analytics');
    else if (pageIntent.tab === 'shift') setMainTab('shift');
    clearPageIntent();
  }, [pageIntent, canViewAnalytics, clearPageIntent]);

  const range = useMemo(() => {
    if (period === 'today') return { from: today, to: today };
    if (period === 'yesterday') {
      const y = shiftDate(-1);
      return { from: y, to: y };
    }
    if (period === 'week') return { from: shiftDate(-6), to: today };
    if (period === 'month') return { from: shiftDate(-29), to: today };
    return { from: customFrom || today, to: customTo || today };
  }, [period, today, customFrom, customTo]);

  const metrics = useMemo(
    () => computePeriodMetrics(transactions, settings, range.from, range.to),
    [transactions, settings, range]
  );

  const prevMetrics = useMemo(() => {
    const startMs = Date.parse(range.from);
    const endMs = Date.parse(range.to);
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
    const prevTo = shiftDateFrom(range.from, -1);
    const prevFrom = shiftDateFrom(range.from, -spanDays);
    return computePeriodMetrics(transactions, settings, prevFrom, prevTo);
  }, [transactions, settings, range]);

  const salesDeltaPct = useMemo(() => {
    if (prevMetrics.salesTotalKgs <= 0) return null;
    return Math.round(((metrics.salesTotalKgs - prevMetrics.salesTotalKgs) / prevMetrics.salesTotalKgs) * 100);
  }, [metrics.salesTotalKgs, prevMetrics.salesTotalKgs]);

  const calendar = useMemo(
    () => buildMonthCalendar(transactions, settings, calMonth),
    [transactions, settings, calMonth]
  );

  const wallets = useMemo(
    () => computeWalletBalances(settings, transactions),
    [settings, transactions]
  );

  // Show active wallets + any wallet holding a non-zero balance so funds can never hide
  const visibleWallets = useMemo(
    () =>
      (Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).filter(
        (m) => activeWallets.includes(m) || Math.abs(wallets[m] || 0) > 0.009
      ),
    [activeWallets, wallets]
  );

  // Exact KGS cash drawer delta for the selected day
  const drawerNetDelta =
    metrics.drawerCashInKgs -
    metrics.drawerCashOutSuppliersKgs -
    metrics.cashExpensesKgs -
    metrics.cashRefundsKgs -
    metrics.cashWithdrawalsKgs +
    metrics.cashTransferNetKgs;

  const todayClose = cashDayCloses.find((c) => c.id === today);
  const [openingCashInput, setOpeningCashInput] = useState<string>(
    String(todayClose?.openingCash ?? Math.max(0, Math.round(wallets.cash - drawerNetDelta)))
  );
  const [actualCashInput, setActualCashInput] = useState<string>(String(Math.round(wallets.cash)));
  const [closeNotes, setCloseNotes] = useState('');

  useEffect(() => {
    setActualCashInput(String(Math.round(wallets.cash)));
  }, [wallets.cash]);

  useEffect(() => {
    if (todayClose) {
      setOpeningCashInput(String(todayClose.openingCash));
    }
  }, [todayClose?.openingCash]);

  const expectedCashToday = Math.round((Number(openingCashInput) || 0) + drawerNetDelta);

  const handleCloseDay = async () => {
    const actual = Number(actualCashInput) || 0;
    const rec: CashDayClose = {
      id: today,
      date: today,
      openingCash: Number(openingCashInput) || 0,
      expectedCash: expectedCashToday,
      actualCash: actual,
      discrepancy: actual - expectedCashToday,
      walletSnapshots: wallets,
      closed: true,
      closedAt: nowLocalIso(),
      closedBy: currentStaff.name,
      notes: closeNotes.trim(),
      updatedAt: nowLocalIso(),
    };
    await saveEntity('cashDayCloses', rec, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'close_cash_day',
      summary: `Закрыта смена ${today}: факт ${actual} сом, расхождение ${rec.discrepancy} сом`,
    });
    notify(`Смена ${today} закрыта (Z-отчёт сохранён)`);
  };

  return (
    <div className="space-y-4">
      {/* Header + Main 3-Tab Switch (Смена и итог | Операции | Аналитика) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Касса и итоги</h1>
          <div className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--card)] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMainTab('shift')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                mainTab === 'shift' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
              }`}
            >
              Смена
            </button>
            <button
              type="button"
              onClick={() => setMainTab('operations')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                mainTab === 'operations' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
              }`}
            >
              Операции ({transactions.length})
            </button>
            {canViewAnalytics && (
              <button
                type="button"
                onClick={() => setMainTab('analytics')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                  mainTab === 'analytics' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
                }`}
              >
                Аналитика
              </button>
            )}
          </div>
        </div>

        {mainTab === 'shift' && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setQuickModal({ kind: 'transfer' })}
              className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <ArrowLeftRight className="w-4 h-4 text-[var(--green)]" /> Перевод
            </button>
            <button
              onClick={() => setQuickModal({ kind: 'withdrawal' })}
              className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <MinusCircle className="w-4 h-4 text-[var(--warn-ink)]" /> Забрать
            </button>
            <button
              onClick={() => setQuickModal({ kind: 'expense' })}
              className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <Receipt className="w-4 h-4 text-[var(--danger-ink)]" /> Расход
            </button>
            <button
              onClick={() => void exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })}
              className="px-3 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" /> Excel
            </button>
          </div>
        )}
      </div>

      {mainTab === 'operations' ? (
        <TransactionsPage embedded />
      ) : mainTab === 'analytics' && canViewAnalytics ? (
        <AnalyticsPage embedded />
      ) : (
        <div className="space-y-4">
          {/* Period Selector */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'today', label: 'Сегодня' },
                { id: 'yesterday', label: 'Вчера' },
                { id: 'week', label: '7 дней' },
                { id: 'month', label: '30 дней' },
                { id: 'custom', label: 'Период' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  period === p.id
                    ? 'bg-[var(--green)] text-white'
                    : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)]'
                }`}
              >
                {p.label}
              </button>
            ))}
            {period === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="date"
                  className="dp-input py-1 text-xs flex-1 sm:w-auto"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
                <span className="text-xs">—</span>
                <input
                  type="date"
                  className="dp-input py-1 text-xs flex-1 sm:w-auto"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Active Wallets Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {visibleWallets.map((m) => (
              <div key={m} className="dp-card p-3.5">
                <div className="text-[11px] text-[var(--ink-muted)] font-medium">{PAYMENT_METHOD_LABELS[m].ru}</div>
                <div className="text-base sm:text-lg font-extrabold mt-1 tabular-nums text-[var(--green)]">
                  {formatMoney(wallets[m], m === 'usd_cash' ? 'USD' : 'KGS')}
                </div>
              </div>
            ))}
          </div>

          {/* Main 3 Summary Cards: Z-Report + P&L + AR/AP Movement */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Card 1: Cash Register Reconciliation & Z-Report */}
            <div className="dp-card p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-base flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[var(--green)]" />
                  Наличные в кассе
                </h2>
                {todayClose?.closed && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--success-bg)] text-[var(--success-ink)] flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" /> Закрыта
                  </span>
                )}
              </div>

              <div className="text-3xl font-extrabold text-[var(--green)] tabular-nums">
                {formatMoney(wallets.cash)}
              </div>

              <div className="p-3 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] space-y-1.5 text-xs">
                <label className="font-bold text-[var(--warn-ink)] block">
                  Наличных утром в кассе
                </label>
                <input
                  type="number"
                  className="dp-input py-1.5 text-sm font-bold tabular-nums"
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 text-xs tabular-nums">
                <RowLine label="Утром в кассе" val={formatMoney(Number(openingCashInput) || 0)} />
                <RowLine label="+ Пришло налом" val={`+${formatMoney(metrics.drawerCashInKgs)}`} cls="text-[var(--success-ink)]" />
                <RowLine label="− Поставщикам налом" val={`−${formatMoney(metrics.drawerCashOutSuppliersKgs)}`} cls="text-[var(--danger-ink)]" />
                <RowLine label="− Расходы налом" val={`−${formatMoney(metrics.cashExpensesKgs)}`} cls="text-[var(--danger-ink)]" />
                {metrics.cashRefundsKgs > 0 && (
                  <RowLine label="− Возвраты налом" val={`−${formatMoney(metrics.cashRefundsKgs)}`} cls="text-[var(--danger-ink)]" />
                )}
                <RowLine label="− Инкассация налом" val={`−${formatMoney(metrics.cashWithdrawalsKgs)}`} cls="text-[var(--warn-ink)]" />
                {metrics.cashTransferNetKgs !== 0 && (
                  <RowLine
                    label="± Переводы (банк ↔ касса)"
                    val={`${metrics.cashTransferNetKgs > 0 ? '+' : ''}${formatMoney(metrics.cashTransferNetKgs)}`}
                    cls={metrics.cashTransferNetKgs > 0 ? 'text-[var(--success-ink)]' : 'text-[var(--warn-ink)]'}
                  />
                )}
                <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
                  <span>Ожидается в ящике:</span>
                  <span>{formatMoney(expectedCashToday)}</span>
                </div>
              </div>

              {period === 'today' && (
                <div className="pt-3 border-t border-[var(--line)] space-y-2">
                  <label className="text-xs font-semibold block">Фактически пересчитано:</label>
                  <input
                    type="number"
                    className="dp-input py-1.5 font-bold tabular-nums"
                    value={actualCashInput}
                    onChange={(e) => setActualCashInput(e.target.value)}
                  />
                  <input
                    className="dp-input py-1.5 text-xs"
                    placeholder="Заметка к закрытию смены"
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                  />
                  <button
                    onClick={() => void handleCloseDay()}
                    className="w-full py-2.5 dp-btn-primary text-xs flex items-center justify-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" /> Закрыть смену (Z-отчёт)
                  </button>
                </div>
              )}
            </div>

            {/* Card 2: Period P&L */}
            <div className="dp-card p-4 sm:p-5 space-y-3.5">
              <h2 className="font-bold text-base">
                Итог ({range.from === range.to ? formatDateRu(range.from) : `${formatDateRu(range.from)} — ${formatDateRu(range.to)}`})
              </h2>
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--ink-muted)]">Продано ({metrics.salesCount} чеков)</span>
                    {salesDeltaPct !== null && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                          salesDeltaPct >= 0
                            ? 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                            : 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
                        }`}
                      >
                        {salesDeltaPct >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {salesDeltaPct > 0 ? `+${salesDeltaPct}%` : `${salesDeltaPct}%`}
                      </span>
                    )}
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums mt-0.5">{formatMoney(metrics.salesTotalKgs)}</div>
                  <div className="text-xs text-[var(--ink-soft)] mt-0.5">
                    В долг: <strong>{formatMoney(metrics.salesCreditKgs)}</strong>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <div className="text-xs text-[var(--ink-muted)]">Получено деньгами</div>
                  <div className="text-xl font-extrabold tabular-nums text-[var(--success-ink)] mt-0.5">
                    {formatMoney(metrics.totalReceivedKgs)}
                  </div>
                  <div className="text-xs text-[var(--ink-soft)] mt-0.5">
                    Нал: {formatMoney(metrics.cashInKgs)} · Переводы: {formatMoney(metrics.transferInKgs)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <div className="text-xs text-[var(--ink-muted)]">Расходы за период</div>
                  <div className="text-xl font-extrabold tabular-nums text-[var(--danger-ink)] mt-0.5">
                    {formatMoney(metrics.expensesKgs)}
                  </div>
                </div>

                {currentStaff.permissions.canViewCostProfit && (
                  <div className="p-4 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)]">
                    <div className="text-xs text-[var(--green)] font-semibold">Чистая прибыль</div>
                    <div className="text-2xl font-extrabold tabular-nums text-[var(--green)] mt-0.5">
                      {formatMoney(metrics.netProfitKgs)}
                    </div>
                    <div className="text-xs text-[var(--ink-soft)] mt-0.5">
                      Валовая: {formatMoney(metrics.grossProfitKgs)} · Себест.: {formatMoney(metrics.cogsKgs)}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Card 3: AR & AP Movement */}
            <div className="dp-card p-4 sm:p-5 space-y-5">
              <h2 className="font-bold text-base">Движение долгов</h2>

              <div className="space-y-2 text-xs">
                <div className="font-bold uppercase tracking-wider text-[var(--ink-muted)] text-[11px]">Клиенты</div>
                <RowLine label="+ Взяли в долг" val={`+${formatMoney(metrics.customerNewDebtKgs)}`} cls="text-[var(--danger-ink)]" />
                <RowLine label="− Оплатили долги" val={`−${formatMoney(metrics.customerDebtPaidKgs)}`} cls="text-[var(--success-ink)]" />
                <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
                  <span>Изменение:</span>
                  <span className="tabular-nums">
                    {metrics.customerNetDebtDeltaKgs > 0 ? '+' : ''}
                    {formatMoney(metrics.customerNetDebtDeltaKgs)}
                  </span>
                </div>
              </div>

              {currentStaff.role !== 'seller' && (
                <div className="space-y-2 text-xs pt-3 border-t border-[var(--line)]">
                  <div className="font-bold uppercase tracking-wider text-[var(--ink-muted)] text-[11px]">Поставщики</div>
                  <RowLine label="+ Товар в долг" val={`+${formatMoney(metrics.supplierNewDebtKgs)}`} cls="text-[var(--warn-ink)]" />
                  <RowLine label="− Мы заплатили" val={`−${formatMoney(metrics.supplierDebtPaidKgs)}`} cls="text-[var(--success-ink)]" />
                  <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
                    <span>Изменение:</span>
                    <span className="tabular-nums">
                      {metrics.supplierNetDebtDeltaKgs > 0 ? '+' : ''}
                      {formatMoney(metrics.supplierNetDebtDeltaKgs)}
                    </span>
                  </div>
                </div>
              )}

              {cashDayCloses.length > 0 && (
                <div className="pt-3 border-t border-[var(--line)] space-y-1.5">
                  <div className="font-bold text-xs text-[var(--ink-muted)]">Последние Z-отчёты</div>
                  {cashDayCloses.slice(0, 4).map((cl) => (
                    <div key={cl.id} className="flex justify-between text-xs py-1">
                      <span>{cl.date} ({cl.closedBy})</span>
                      <span className="font-bold tabular-nums">{formatMoney(cl.actualCash)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Mobile-safe Monthly Sales Calendar Heatmap */}
          <div className="dp-card p-3.5 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--green)]" />
                <h2 className="font-bold text-base">Календарь продаж</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCalMonth((m) => shiftYearMonth(m, -1))}
                  className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs sm:text-sm font-bold min-w-[110px] text-center">
                  {RU_MONTHS[calendar.monthIdx]} {calendar.year}
                </span>
                <button
                  type="button"
                  onClick={() => setCalMonth((m) => shiftYearMonth(m, 1))}
                  className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <div className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                <span className="text-[var(--ink-muted)]">За месяц: </span>
                <strong className="tabular-nums">{formatMoney(calendar.totalSales)}</strong>
              </div>
              <div className="px-2.5 py-1.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                <span className="text-[var(--ink-muted)]">Средний день: </span>
                <strong className="tabular-nums">{formatMoney(calendar.avgSales)}</strong>
              </div>
              {calendar.bestDay && calendar.bestDay.sales > 0 && (
                <div className="px-2.5 py-1.5 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] text-[var(--green)]">
                  <span>Лучший ({formatDateRu(calendar.bestDay.date).slice(0, 5)}): </span>
                  <strong className="tabular-nums">{formatMoney(calendar.bestDay.sales)}</strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
              {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((wd) => (
                <div key={wd} className="text-[10px] sm:text-[11px] font-bold text-[var(--ink-muted)] pb-1">
                  {wd}
                </div>
              ))}
              {Array.from({ length: calendar.leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} />
              ))}
              {calendar.days.map((d) => {
                const ratio = calendar.maxSales > 0 ? Math.max(0, d.sales) / calendar.maxSales : 0;
                const selected = range.from === d.date && range.to === d.date;
                const isToday = d.date === today;
                const alpha = d.sales > 0 ? 0.1 + ratio * 0.42 : 0;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => {
                      setCustomFrom(d.date);
                      setCustomTo(d.date);
                      setPeriod('custom');
                    }}
                    style={
                      d.sales > 0
                        ? { backgroundColor: `rgba(37, 99, 235, ${alpha.toFixed(2)})` }
                        : undefined
                    }
                    className={`p-1 sm:p-2 rounded-lg sm:rounded-xl border text-left transition-all cursor-pointer min-h-[44px] sm:min-h-[56px] flex flex-col justify-between overflow-hidden ${
                      selected
                        ? 'border-[var(--green)] ring-2 ring-[var(--green)]/30'
                        : isToday
                          ? 'border-[var(--green-border)]'
                          : 'border-[var(--line)] hover:border-[var(--green-border)]'
                    }`}
                    title={`${formatDateRu(d.date)}: ${formatMoney(d.sales)} (${d.count} чеков)`}
                  >
                    <div className="flex items-center justify-between text-[10px] sm:text-[11px]">
                      <span className={`font-bold ${isToday ? 'text-[var(--green)]' : ''}`}>{d.day}</span>
                      {d.count > 0 && (
                        <span className="hidden sm:inline text-[9px] text-[var(--ink-muted)]">{d.count}ч</span>
                      )}
                    </div>
                    <div className="text-[9px] sm:text-[11px] font-extrabold tabular-nums truncate">
                      {d.sales !== 0 ? compactDayAmount(d.sales) : '—'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RowLine({ label, val, cls = '' }: { label: string; val: string; cls?: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[var(--ink-soft)]">{label}</span>
      <span className={`font-semibold tabular-nums ${cls}`}>{val}</span>
    </div>
  );
}
