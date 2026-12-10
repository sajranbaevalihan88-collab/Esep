import React, { useMemo, useState } from 'react';
import { Ban, Download, Printer, Receipt, Search, ShoppingCart, Truck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { voidTransactionAtomic } from '../db/database';
import type { Transaction, TransactionType } from '../types/domain';
import { dateKey, formatDateRu, formatMoney } from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';

const TYPE_LABELS: Record<TransactionType, { label: string; cls: string }> = {
  sale: { label: 'Продажа', cls: 'bg-[var(--success-bg)] text-[var(--success-ink)]' },
  purchase: { label: 'Приход товара', cls: 'bg-[var(--green-soft)] text-[var(--green)]' },
  payment_in: { label: 'Оплата клиента', cls: 'bg-[var(--success-bg)] text-[var(--success-ink)]' },
  payment_out: { label: 'Оплата поставщику', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
  expense: { label: 'Расход', cls: 'bg-[var(--danger-bg)] text-[var(--danger-ink)]' },
  adjustment: { label: 'Корректировка', cls: 'bg-[var(--surface-soft)] text-[var(--ink-soft)]' },
  return_customer: { label: 'Возврат клиента', cls: 'bg-[var(--danger-bg)] text-[var(--danger-ink)]' },
  return_supplier: { label: 'Возврат поставщику', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
  transfer: { label: 'Перевод счетов', cls: 'bg-[var(--surface-soft)] text-[var(--ink-soft)]' },
  cash_withdrawal: { label: 'Инкассация', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
};

export function TransactionsPage() {
  const {
    transactions,
    products,
    customers,
    suppliers,
    settings,
    currentStaff,
    setPage,
    setQuickModal,
    setPrintPayload,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showVoided, setShowVoided] = useState(true);
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => {
        if (!showVoided && t.voided) return false;
        if (typeFilter !== 'all' && t.type !== typeFilter) return false;
        if (dateFrom && dateKey(t.date) < dateFrom) return false;
        if (dateTo && dateKey(t.date) > dateTo) return false;
        if (!q) return true;
        return (
          t.number.toLowerCase().includes(q) ||
          (t.customerName || '').toLowerCase().includes(q) ||
          (t.supplierName || '').toLowerCase().includes(q) ||
          (t.expenseCategory || '').toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          t.staffName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, showVoided, typeFilter, dateFrom, dateTo, search]);

  const handleVoidConfirm = async () => {
    if (!voidTarget) return;
    if (!currentStaff.permissions.canVoid) {
      notify('У вашей роли нет прав на отмену операций', 'error');
      return;
    }
    await voidTransactionAtomic(voidTarget.id, voidReason.trim() || 'Отмена операции', currentStaff);
    notify(`Операция ${voidTarget.number} отменена (остатки и долги пересчитаны)`, 'warn');
    setVoidTarget(null);
    setVoidReason('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Все записи и журнал операций</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            Записи никогда не удаляются бесследно — отмена фиксируется в аудите и автоматически возвращает товар на склад
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setPage('pos')} className="px-3.5 py-2 dp-btn-primary text-xs flex items-center gap-1.5">
            <ShoppingCart className="w-4 h-4" /> Продажа
          </button>
          <button onClick={() => setQuickModal({ kind: 'purchase' })} className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5">
            <Truck className="w-4 h-4 text-[var(--green)]" /> Приход
          </button>
          <button onClick={() => setQuickModal({ kind: 'expense' })} className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5">
            <Receipt className="w-4 h-4 text-[var(--danger-ink)]" /> Расход
          </button>
          <button
            onClick={() => exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })}
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" /> Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="dp-card p-4 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="dp-input pl-9"
            placeholder="Номер, клиент, поставщик, комментарий..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="dp-input w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="all">Все типы ({transactions.length})</option>
          <option value="sale">Продажи</option>
          <option value="purchase">Приход товара</option>
          <option value="payment_in">Оплаты клиентов</option>
          <option value="payment_out">Оплаты поставщикам</option>
          <option value="expense">Расходы</option>
          <option value="transfer">Переводы счетов</option>
          <option value="cash_withdrawal">Инкассация</option>
        </select>
        <input type="date" className="dp-input w-auto text-xs" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <input type="date" className="dp-input w-auto text-xs" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer ml-auto">
          <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} />
          <span>Показывать отменённые</span>
        </label>
      </div>

      {/* Table */}
      <div className="dp-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--ink-muted)] text-left">
                <th className="py-3 px-4">Документ / Дата</th>
                <th className="py-3 px-3">Тип</th>
                <th className="py-3 px-3">Контрагент / Детали</th>
                <th className="py-3 px-3 text-right">Сумма</th>
                <th className="py-3 px-3 text-right">Оплачено / Долг</th>
                <th className="py-3 px-4 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filtered.map((tx) => {
                const badge = TYPE_LABELS[tx.type] || { label: tx.type, cls: '' };
                return (
                  <tr key={tx.id} className={`hover:bg-[var(--surface-hover)]/60 ${tx.voided ? 'opacity-55' : ''}`}>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className={`font-mono text-xs font-bold ${tx.voided ? 'line-through' : ''}`}>{tx.number}</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">{formatDateRu(tx.date, true)}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {tx.voided && (
                        <div className="text-[10px] font-bold text-[var(--danger-ink)] mt-0.5">
                          ОТМЕНЕНО: {tx.voidReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">
                        {tx.customerName || tx.supplierName || tx.expenseCategory || '—'}
                        {tx.branchName && <span className="text-xs font-normal text-[var(--ink-muted)]"> · {tx.branchName}</span>}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] truncate max-w-[340px]">
                        {tx.items.length > 0 ? `${tx.items.length} поз. · ` : ''}
                        {tx.notes || tx.staffName}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-extrabold tabular-nums whitespace-nowrap">
                      {formatMoney(tx.total, tx.currency)}
                    </td>
                    <td className="py-3 px-3 text-right text-xs tabular-nums whitespace-nowrap">
                      <div className="text-[var(--success-ink)] font-semibold">
                        Опл: {formatMoney(tx.paidAmount, tx.currency)}
                      </div>
                      {tx.debtDelta > 0 && (
                        <div className="text-[var(--danger-ink)] font-bold">
                          Долг: +{formatMoney(tx.debtDelta, tx.currency)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => setPrintPayload({ kind: 'transaction', tx })}
                        className="p-1.5 rounded-lg hover:bg-[var(--surface-soft)] text-[var(--ink-soft)] cursor-pointer"
                        title="Печать / WhatsApp"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      {!tx.voided && currentStaff.permissions.canVoid && (
                        <button
                          onClick={() => setVoidTarget(tx)}
                          className="p-1.5 rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer"
                          title="Отменить операцию"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-[var(--ink-muted)]">
                    Операций по выбранному фильтру нет
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Void Confirmation Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md dp-card p-5 space-y-4">
            <h3 className="font-bold text-base text-[var(--danger-ink)]">
              Отменить операцию {voidTarget.number}?
            </h3>
            <p className="text-xs text-[var(--ink-soft)]">
              Товарные остатки, баланс кассы и долг контрагента будут автоматически пересчитаны. Запись останется в журнале с пометкой «Отменено».
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Причина отмены</label>
              <input
                className="dp-input"
                placeholder="Например: ошибка в количестве или возврат"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setVoidTarget(null)} className="px-4 py-2 dp-btn-secondary text-sm">
                Закрыть
              </button>
              <button
                onClick={() => void handleVoidConfirm()}
                className="px-4 py-2 rounded-xl bg-[#b23b26] text-white text-sm font-bold cursor-pointer"
              >
                Подтвердить отмену
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
