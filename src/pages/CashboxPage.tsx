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
  buildDailySeries,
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

export function CashboxPage() {
  const {
    settings,
    products,
    customers,
    suppliers,
    transactions,
    cashDayCloses,
    currentStaff,
    setQuickModal,
    notify,
  } = useApp();

  const today = todayIsoDate();
  const [period, setPeriod] = useState<'today' | 'yesterday' | 'week' | 'month' | 'custom'>('today');
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo] = useState(today);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));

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

  // Previous equal-length period for delta % comparison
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

  const todayClose = cashDayCloses.find((c) => c.id === today);
  const [openingCashInput, setOpeningCashInput] = useState<string>(
    String(todayClose?.openingCash ?? Math.max(0, Math.round(wallets.cash - metrics.cashInKgs + metrics.cashOutSuppliersKgs + metrics.cashExpensesKgs)))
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

  const dailyHistory = useMemo(() => buildDailySeries(transactions, settings, 14).reverse(), [transactions, settings]);

  const expectedCashToday =
    (Number(openingCashInput) || 0) +
    metrics.cashInKgs -
    metrics.cashOutSuppliersKgs -
    metrics.cashExpensesKgs -
    metrics.withdrawalsKgs;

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
    notify(`Смена ${today} успешно закрыта (Z-отчёт сохранён)!`);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Касса, Счета и Итог дня</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            Раздельный учёт Наличных, MBank, Optima, О!Деньги и USD · Z-отчёт закрытия смены · Прибыль и долги
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setQuickModal({ kind: 'transfer' })}
            className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <ArrowLeftRight className="w-4 h-4 text-[var(--green)]" /> Перевод счетов
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'withdrawal' })}
            className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <MinusCircle className="w-4 h-4 text-[var(--warn-ink)]" /> − Забрать из кассы
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'expense' })}
            className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Receipt className="w-4 h-4 text-[var(--danger-ink)]" /> Расход
          </button>
          <button
            onClick={() => exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })}
            className="px-3.5 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" /> Скачать Excel
          </button>
        </div>
      </div>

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
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
              period === p.id
                ? 'bg-[var(--green)] text-white'
                : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)]'
            }`}
          >
            {p.label}
          </button>
        ))}
        {period === 'custom' && (
          <div className="flex items-center gap-2">
            <input type="date" className="dp-input py-1 text-xs w-auto" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            <span className="text-xs">—</span>
            <input type="date" className="dp-input py-1 text-xs w-auto" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </div>
        )}
      </div>

      {/* Multi-Wallet Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
          <div key={m} className="dp-card p-3.5">
            <div className="text-[11px] text-[var(--ink-muted)] font-medium">{PAYMENT_METHOD_LABELS[m].ru}</div>
            <div className="text-base sm:text-lg font-extrabold mt-1 tabular-nums text-[var(--green)]">
              {formatMoney(wallets[m], m === 'usd_cash' ? 'USD' : 'KGS')}
            </div>
          </div>
        ))}
      </div>

      {/* Main 3 Summary Cards: Cashbox Reconciliation + P&L + AR/AP Movement */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Cash Register Reconciliation & Z-Report */}
        <div className="dp-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[var(--green)]" />
              В кассе по записям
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

          <div className="p-3 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] space-y-2 text-xs">
            <label className="font-bold text-[var(--warn-ink)] block">
              Сколько наличных было утром в кассе?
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
            <RowLine label="+ Пришло наличными" val={`+${formatMoney(metrics.cashInKgs)}`} cls="text-[var(--success-ink)]" />
            <RowLine label="− Поставщикам налом" val={`−${formatMoney(metrics.cashOutSuppliersKgs)}`} cls="text-[var(--danger-ink)]" />
            <RowLine label="− Расходы налом" val={`−${formatMoney(metrics.cashExpensesKgs)}`} cls="text-[var(--danger-ink)]" />
            <RowLine label="− Инкассация" val={`−${formatMoney(metrics.withdrawalsKgs)}`} cls="text-[var(--warn-ink)]" />
            <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
              <span>Ожидается в ящике:</span>
              <span>{formatMoney(expectedCashToday)}</span>
            </div>
          </div>

          {period === 'today' && (
            <div className="pt-3 border-t border-[var(--line)] space-y-2">
              <label className="text-xs font-semibold block">Фактически пересчитано в кассе:</label>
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
        <div className="dp-card p-5 space-y-4">
          <h2 className="font-bold text-base">Итог за период ({range.from === range.to ? range.from : `${range.from} — ${range.to}`})</h2>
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
                Из них в долг: <strong>{formatMoney(metrics.salesCreditKgs)}</strong>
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
                <div className="text-xs text-[var(--green)] font-semibold">Чистая прибыль (после расходов)</div>
                <div className="text-2xl font-extrabold tabular-nums text-[var(--green)] mt-0.5">
                  {formatMoney(metrics.netProfitKgs)}
                </div>
                <div className="text-xs text-[var(--ink-soft)] mt-0.5">
                  Валовая прибыль: {formatMoney(metrics.grossProfitKgs)} · Себестоимость: {formatMoney(metrics.cogsKgs)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Card 3: AR & AP Movement */}
        <div className="dp-card p-5 space-y-5">
          <h2 className="font-bold text-base">Движение долгов за период</h2>

          <div className="space-y-2 text-xs">
            <div className="font-bold uppercase tracking-wider text-[var(--ink-muted)] text-[11px]">Клиенты (нам должны)</div>
            <RowLine label="+ Взяли в долг" val={`+${formatMoney(metrics.customerNewDebtKgs)}`} cls="text-[var(--danger-ink)]" />
            <RowLine label="− Оплатили долги" val={`−${formatMoney(metrics.customerDebtPaidKgs)}`} cls="text-[var(--success-ink)]" />
            <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
              <span>Итого изм. долга клиентов:</span>
              <span className="tabular-nums">
                {metrics.customerNetDebtDeltaKgs > 0 ? '+' : ''}
                {formatMoney(metrics.customerNetDebtDeltaKgs)}
              </span>
            </div>
          </div>

          <div className="space-y-2 text-xs pt-3 border-t border-[var(--line)]">
            <div className="font-bold uppercase tracking-wider text-[var(--ink-muted)] text-[11px]">Поставщики (мы должны)</div>
            <RowLine label="+ Новый товар в долг" val={`+${formatMoney(metrics.supplierNewDebtKgs)}`} cls="text-[var(--warn-ink)]" />
            <RowLine label="− Мы заплатили" val={`−${formatMoney(metrics.supplierDebtPaidKgs)}`} cls="text-[var(--success-ink)]" />
            <div className="pt-2 border-t border-[var(--line)] flex justify-between font-extrabold text-sm">
              <span>Итого изм. долга поставщикам:</span>
              <span className="tabular-nums">
                {metrics.supplierNetDebtDeltaKgs > 0 ? '+' : ''}
                {formatMoney(metrics.supplierNetDebtDeltaKgs)}
              </span>
            </div>
          </div>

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

      {/* Monthly Sales Calendar Heatmap */}
      <div className="dp-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--green)]" />
            <h2 className="font-bold text-base">Календарь продаж</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCalMonth((m) => shiftYearMonth(m, -1))}
              className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--surface-hover)] cursor-pointer"
              title="Предыдущий месяц"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-bold min-w-[130px] text-center">
              {RU_MONTHS[calendar.monthIdx]} {calendar.year}
            </span>
            <button
              type="button"
              onClick={() => setCalMonth((m) => shiftYearMonth(m, 1))}
              className="p-1.5 rounded-lg border border-[var(--line)] hover:bg-[var(--surface-hover)] cursor-pointer"
              title="Следующий месяц"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
            <span className="text-[var(--ink-muted)]">За месяц: </span>
            <strong className="tabular-nums">{formatMoney(calendar.totalSales)}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
            <span className="text-[var(--ink-muted)]">Средний день: </span>
            <strong className="tabular-nums">{formatMoney(calendar.avgSales)}</strong>
          </div>
          {calendar.bestDay && calendar.bestDay.sales > 0 && (
            <div className="px-3 py-1.5 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] text-[var(--green)]">
              <span>Лучший день ({formatDateRu(calendar.bestDay.date).slice(0, 5)}): </span>
              <strong className="tabular-nums">{formatMoney(calendar.bestDay.sales)}</strong>
            </div>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((wd) => (
            <div key={wd} className="text-[11px] font-bold text-[var(--ink-muted)] pb-1">
              {wd}
            </div>
          ))}
          {Array.from({ length: calendar.leadingBlanks }).map((_, i) => (
            <div key={`blank-${i}`} />
          ))}
          {calendar.days.map((d) => {
            const ratio = calendar.maxSales > 0 ? d.sales / calendar.maxSales : 0;
            const selected = range.from === d.date && range.to === d.date;
            const isToday = d.date === today;
            const alpha = d.sales > 0 ? 0.1 + ratio * 0.45 : 0;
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
                className={`p-2 rounded-xl border text-left transition-all cursor-pointer min-h-[58px] flex flex-col justify-between ${
                  selected
                    ? 'border-[var(--green)] ring-2 ring-[var(--green)]/30'
                    : isToday
                      ? 'border-[var(--green-border)]'
                      : 'border-[var(--line)] hover:border-[var(--green-border)]'
                }`}
                title={`${formatDateRu(d.date)}: ${formatMoney(d.sales)} (${d.count} чеков)`}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className={`font-bold ${isToday ? 'text-[var(--green)]' : ''}`}>{d.day}</span>
                  {d.count > 0 && (
                    <span className="text-[9px] text-[var(--ink-muted)]">{d.count}ч</span>
                  )}
                </div>
                <div className="text-[10px] sm:text-[11px] font-extrabold tabular-nums truncate">
                  {d.sales > 0 ? formatMoney(d.sales, 'KGS', true).replace(' сом', '') : '—'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 14-Day History Table */}
      <div className="dp-card p-5">
        <h2 className="font-bold text-base mb-3">История за 14 дней</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[var(--ink-muted)] uppercase text-[10px] text-left">
                <th className="py-2 px-3">Дата</th>
                <th className="py-2 px-3 text-right">Продажи</th>
                <th className="py-2 px-3 text-right">Расходы</th>
                {currentStaff.permissions.canViewCostProfit && (
                  <th className="py-2 px-3 text-right">Чистая прибыль</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] tabular-nums">
              {dailyHistory.map((d) => (
                <tr key={d.date} className="hover:bg-[var(--surface-hover)]">
                  <td className="py-2 px-3 font-semibold">{d.date}</td>
                  <td className="py-2 px-3 text-right font-bold">{formatMoney(d.sales)}</td>
                  <td className="py-2 px-3 text-right text-[var(--danger-ink)]">{formatMoney(d.expenses)}</td>
                  {currentStaff.permissions.canViewCostProfit && (
                    <td className={`py-2 px-3 text-right font-bold ${d.profit >= 0 ? 'text-[var(--success-ink)]' : 'text-[var(--danger-ink)]'}`}>
                      {formatMoney(d.profit)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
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
