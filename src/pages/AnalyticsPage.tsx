import React, { useMemo } from 'react';
import { AlertTriangle, Award, BarChart3, Clock, Lock, PackageX, TrendingUp, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeFullAnalytics, formatMoney, formatNumber } from '../utils/finance';

export function AnalyticsPage({ embedded = false }: { embedded?: boolean }) {
  const { products, customers, transactions, quotes, orders, settings, modules, currentStaff } = useApp();

  if (!currentStaff.permissions.canViewCostProfit) {
    return (
      <div className="dp-card p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-[var(--ink-muted)] mx-auto" />
        <div className="font-bold text-sm">Аналитика и прибыль доступны только владельцу и управляющему</div>
      </div>
    );
  }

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
      {!embedded && (
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Аналитика</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            ABC-анализ, рентабельность товаров, просроченные долги и показатели продавцов
          </p>
        </div>
      )}

      {/* Top Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-[var(--green)]" /> Собираемость
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--green)] mt-1 tabular-nums">{funnel.collectionRate}%</div>
          <div className="text-[11px] text-[var(--ink-muted)] truncate">
            {formatMoney(funnel.collectedKgs)} из {formatMoney(funnel.totalSalesKgs)}
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <PackageX className="w-3.5 h-3.5 text-[var(--warn-ink)]" /> Залежалый товар
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--warn-ink)] mt-1 tabular-nums">
            {formatMoney(analytics.frozenCapitalKgs)}
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            {analytics.deadStock.length} поз. 30+ дней
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Ниже себестоимости
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--danger-ink)] mt-1 tabular-nums">
            {analytics.belowCostItems.length} поз.
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">Проверьте наценку</div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Просрочка
          </div>
          <div className="text-xl sm:text-2xl font-extrabold text-[var(--danger-ink)] mt-1 tabular-nums">
            {formatMoney(Math.round(analytics.aging.medium + analytics.aging.overdue))}
          </div>
          <div className="text-[11px] text-[var(--ink-muted)]">
            В сроке: {formatMoney(Math.round(analytics.aging.fresh))}
          </div>
        </div>
      </div>

      {/* ABC Product Matrix */}
      <div className="dp-card p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--green)]" />
            ABC-анализ товаров и маржа
          </h2>
          <p className="text-xs text-[var(--ink-muted)]">
            Группа A приносит 80% выручки — держите её всегда в наличии
          </p>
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
                          ? 'bg-[var(--green)] text-white'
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
              {analytics.ranked.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[var(--ink-muted)]">
                    Нет данных для анализа — оформите первые продажи
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: Sellers + Top Customers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="dp-card p-4 sm:p-5 space-y-3">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Award className="w-4 h-4 text-[var(--green)]" />
            Показатели продавцов
          </h2>
          <div className="divide-y divide-[var(--line)] text-xs">
            {analytics.sellers.map((s) => (
              <div key={s.staffId} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">{s.staffName}</div>
                  <div className="text-[var(--ink-muted)]">
                    Продаж: {s.salesCount} · В долг: {formatMoney(Math.round(s.creditIssued))}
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
            {analytics.sellers.length === 0 && (
              <div className="py-6 text-center text-[var(--ink-muted)]">Продаж пока нет</div>
            )}
          </div>
        </div>

        <div className="dp-card p-4 sm:p-5 space-y-4">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--green)]" />
            Топ клиентов
          </h2>
          {(modules.wholesaleStroy || modules.catalog) && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                <div className="text-base font-extrabold tabular-nums">{funnel.quotesCount + funnel.ordersCount}</div>
                <div className="text-[10px] text-[var(--ink-muted)]">Сметы / Заказы</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)]">
                <div className="text-base font-extrabold text-[var(--green)] tabular-nums">{funnel.salesCount}</div>
                <div className="text-[10px] text-[var(--green)]">Продажи</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--success-bg)]">
                <div className="text-base font-extrabold text-[var(--success-ink)] tabular-nums">{funnel.collectionRate}%</div>
                <div className="text-[10px] text-[var(--success-ink)]">Оплачено</div>
              </div>
            </div>
          )}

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
            {analytics.topCustomers.length === 0 && (
              <div className="py-6 text-center text-[var(--ink-muted)]">Клиентов пока нет</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
