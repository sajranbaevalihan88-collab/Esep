import React, { useMemo } from 'react';
import { AlertTriangle, Award, BarChart3, Clock, PackageX, TrendingUp, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeFullAnalytics, formatMoney, formatNumber } from '../utils/finance';

export function AnalyticsPage() {
  const { products, customers, transactions, quotes, orders, settings } = useApp();

  const analytics = useMemo(
    () => computeFullAnalytics(products, customers, transactions, settings),
    [products, customers, transactions, settings]
  );

  const funnel = useMemo(() => {
    const activeSales = transactions.filter((t) => !t.voided && t.type === 'sale');
    const totalSalesKgs = activeSales.reduce((a, b) => a + b.totalKgs, 0);
    const collectedKgs = transactions
      .filter((t) => !t.voided && (t.type === 'sale' || t.type === 'payment_in'))
      .reduce((a, b) => a + b.paidKgs, 0);
    const collectionRate = totalSalesKgs > 0 ? Math.min(100, Math.round((collectedKgs / totalSalesKgs) * 100)) : 100;
    return {
      quotesCount: quotes.length,
      ordersCount: orders.length,
      salesCount: activeSales.length,
      totalSalesKgs,
      collectedKgs,
      collectionRate,
    };
  }, [transactions, quotes, orders]);

  return (
    <div className="space-y-5">
      <div>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#dcf2a5] text-[#1a483a] text-[11px] font-bold mb-1.5">
          ВСЕ БИЗНЕС-ОТЧЁТЫ ОТКРЫТЫ БЕСПЛАТНО И ОФЛАЙН
        </div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Аналитика, ABC, Воронки и Продавцы</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          Выручка по товарам (ABC 80/15/5), залежалый товар 30+ дней, старение долгов и эффективность продавцов
        </p>
      </div>

      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-[var(--green)]" /> Собираемость оплат
          </div>
          <div className="text-2xl font-extrabold text-[var(--green)] mt-1 tabular-nums">{funnel.collectionRate}%</div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            Собрано {formatMoney(funnel.collectedKgs)} из {formatMoney(funnel.totalSalesKgs)}
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <PackageX className="w-3.5 h-3.5 text-[var(--warn-ink)]" /> Заморожено в залежалом товаре
          </div>
          <div className="text-2xl font-extrabold text-[var(--warn-ink)] mt-1 tabular-nums">
            {formatMoney(analytics.frozenCapitalKgs)}
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            {analytics.deadStock.length} поз. без продаж 30+ дней
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Продажа ниже себестоимости
          </div>
          <div className="text-2xl font-extrabold text-[var(--danger-ink)] mt-1 tabular-nums">
            {analytics.belowCostItems.length} поз.
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">С учётом актуальных курсов USD/RUB</div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Просроченные долги
          </div>
          <div className="text-2xl font-extrabold text-[var(--danger-ink)] mt-1 tabular-nums">
            {formatMoney(Math.round(analytics.aging.medium + analytics.aging.overdue))}
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            В сроке: {formatMoney(Math.round(analytics.aging.fresh))}
          </div>
        </div>
      </div>

      {/* ABC Product Matrix */}
      <div className="dp-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--green)]" />
              ABC-анализ товаров и маржинальность
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Группа A приносит 80% выручки — держите её всегда в наличии
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface-soft)] text-[10px] uppercase text-[var(--ink-muted)] text-left">
                <th className="py-2.5 px-3">ABC</th>
                <th className="py-2.5 px-3">Товар</th>
                <th className="py-2.5 px-3 text-right">Продано</th>
                <th className="py-2.5 px-3 text-right">Выручка</th>
                <th className="py-2.5 px-3 text-right">Прибыль</th>
                <th className="py-2.5 px-3 text-right">Маржа</th>
                <th className="py-2.5 px-3 text-right">Остаток</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] tabular-nums">
              {analytics.ranked.map((r) => (
                <tr key={r.product.id} className="hover:bg-[var(--surface-hover)]/60">
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-block w-6 h-6 leading-6 text-center rounded-lg font-extrabold text-xs ${
                        r.abc === 'A'
                          ? 'bg-[var(--green)] text-[#dcf2a5]'
                          : r.abc === 'B'
                            ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                            : 'bg-[var(--surface-soft)] text-[var(--ink-muted)]'
                      }`}
                    >
                      {r.abc}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-semibold">{r.product.name}</td>
                  <td className="py-2.5 px-3 text-right">
                    {formatNumber(r.qty)} {r.product.unit}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold">{formatMoney(Math.round(r.revenue))}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-[var(--success-ink)]">
                    {formatMoney(Math.round(r.profit))}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <span className={r.belowCost ? 'text-[var(--danger-ink)] font-bold' : ''}>
                      {r.marginPct}%
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {formatNumber(r.product.stock)} {r.product.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: Sellers + Top Customers + Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Sellers Leaderboard */}
        <div className="dp-card p-5 space-y-3">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Award className="w-4 h-4 text-[var(--green)]" />
            Эффективность продавцов
          </h2>
          <div className="divide-y divide-[var(--line)] text-xs">
            {analytics.sellers.map((s) => (
              <div key={s.staffId} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">{s.staffName}</div>
                  <div className="text-[var(--ink-muted)]">
                    Продаж: {s.salesCount} · Выдано в долг: {formatMoney(Math.round(s.creditIssued))}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="font-extrabold text-sm text-[var(--green)]">
                    {formatMoney(Math.round(s.salesTotal))}
                  </div>
                  <div className="text-[var(--success-ink)]">
                    Собрано: {formatMoney(Math.round(s.collected))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Customers & Funnel */}
        <div className="dp-card p-5 space-y-4">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--green)]" />
            Топ клиентов и воронка продаж
          </h2>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
              <div className="text-lg font-extrabold tabular-nums">{funnel.quotesCount + funnel.ordersCount}</div>
              <div className="text-[11px] text-[var(--ink-muted)]">Сметы + Заказы</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)]">
              <div className="text-lg font-extrabold text-[var(--green)] tabular-nums">{funnel.salesCount}</div>
              <div className="text-[11px] text-[var(--green)]">Продажи</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--success-bg)]">
              <div className="text-lg font-extrabold text-[var(--success-ink)] tabular-nums">{funnel.collectionRate}%</div>
              <div className="text-[11px] text-[var(--success-ink)]">Оплачено</div>
            </div>
          </div>

          <div className="divide-y divide-[var(--line)] text-xs">
            {analytics.topCustomers.slice(0, 5).map((row) => (
              <div key={row.customer.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{row.customer.name}</div>
                  <div className="text-[var(--ink-muted)]">
                    Долг: {formatMoney(Math.max(0, row.balance), row.customer.currency)}
                  </div>
                </div>
                <div className="font-bold tabular-nums text-[var(--green)]">
                  {formatMoney(row.totalSales, row.customer.currency)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
