import React, { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  Camera,
  Download,
  Edit3,
  Image as ImageIcon,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { bulkChangeTransactionDateAtomic, saveEntity, voidTransactionAtomic } from '../db/database';
import type { DocumentItem, Transaction, TransactionType } from '../types/domain';
import { dateKey, formatDateRu, formatMoney, nowLocalIso, todayIsoDate } from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';

const TYPE_LABELS: Record<TransactionType, { label: string; cls: string }> = {
  sale: { label: 'Продажа', cls: 'bg-[var(--success-bg)] text-[var(--success-ink)]' },
  purchase: { label: 'Приход', cls: 'bg-[var(--green-soft)] text-[var(--green)]' },
  payment_in: { label: 'Оплата клиента', cls: 'bg-[var(--success-bg)] text-[var(--success-ink)]' },
  payment_out: { label: 'Оплата пост.', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
  expense: { label: 'Расход', cls: 'bg-[var(--danger-bg)] text-[var(--danger-ink)]' },
  adjustment: { label: 'Корректировка', cls: 'bg-[var(--surface-soft)] text-[var(--ink-soft)]' },
  return_customer: { label: 'Возврат клиента', cls: 'bg-[var(--danger-bg)] text-[var(--danger-ink)]' },
  return_supplier: { label: 'Возврат пост.', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
  transfer: { label: 'Перевод', cls: 'bg-[var(--surface-soft)] text-[var(--ink-soft)]' },
  cash_withdrawal: { label: 'Инкассация', cls: 'bg-[var(--warn-bg)] text-[var(--warn-ink)]' },
};

export function TransactionsPage({ embedded = false }: { embedded?: boolean }) {
  const {
    transactions,
    documents,
    cashDayCloses,
    products,
    customers,
    suppliers,
    settings,
    currentStaff,
    setPage,
    setPosPrefill,
    setQuickModal,
    setPrintPayload,
    notify,
  } = useApp();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showVoided, setShowVoided] = useState(true);
  const [onlyWithPhoto, setOnlyWithPhoto] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDate, setBulkDate] = useState(() => todayIsoDate());
  const [bulkVoidOpen, setBulkVoidOpen] = useState(false);
  const [bulkVoidReason, setBulkVoidReason] = useState('');
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);

  const docById = useMemo(() => {
    const map = new Map<string, DocumentItem>();
    for (const d of documents) map.set(d.id, d);
    return map;
  }, [documents]);

  const linkedDocIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of transactions) {
      if (t.documentId) set.add(t.documentId);
    }
    return set;
  }, [transactions]);

  const pendingPhotos = useMemo(
    () =>
      documents
        .filter((d) => !d.deletedAt && d.ocrStatus === 'pending' && !linkedDocIds.has(d.id))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [documents, linkedDocIds]
  );

  const closedDateSet = useMemo(
    () => new Set(cashDayCloses.filter((c) => c.closed).map((c) => c.date)),
    [cashDayCloses]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((t) => {
        if (!showVoided && t.voided) return false;
        if (onlyWithPhoto && !t.documentId) return false;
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
  }, [transactions, showVoided, onlyWithPhoto, typeFilter, dateFrom, dateTo, search]);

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

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((tx) => selectedIds.includes(tx.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) setSelectedIds([]);
    else setSelectedIds(filtered.map((t) => t.id));
  };

  const handleBulkDateChange = async () => {
    if (!selectedIds.length || !bulkDate) return;
    if (currentStaff.role !== 'owner') {
      notify('Смена даты операций доступна только владельцу', 'error');
      return;
    }
    if (closedDateSet.has(bulkDate)) {
      notify(`Смена за ${formatDateRu(bulkDate)} уже закрыта Z-отчётом — перенести туда нельзя`, 'error');
      return;
    }
    const touchesClosed = selectedIds.some((id) => {
      const tx = transactions.find((t) => t.id === id);
      return tx && closedDateSet.has(dateKey(tx.date));
    });
    if (touchesClosed) {
      notify('Нельзя менять дату у операций внутри уже закрытой смены (Z-отчёта)', 'error');
      return;
    }
    const count = await bulkChangeTransactionDateAtomic(selectedIds, bulkDate, currentStaff);
    notify(`Дата изменена у ${count} операций → ${formatDateRu(bulkDate)}`);
    setSelectedIds([]);
  };

  const handleBulkVoidConfirm = async () => {
    if (!currentStaff.permissions.canVoid) {
      notify('У вашей роли нет прав на отмену операций', 'error');
      return;
    }
    const reason = bulkVoidReason.trim() || 'Массовая отмена';
    let count = 0;
    for (const id of selectedIds) {
      const tx = transactions.find((t) => t.id === id);
      if (tx && !tx.voided) {
        await voidTransactionAtomic(id, reason, currentStaff);
        count++;
      }
    }
    notify(`Отменено операций: ${count}`, 'warn');
    setBulkVoidOpen(false);
    setBulkVoidReason('');
    setSelectedIds([]);
  };

  const openPhotoForTx = (tx: Transaction) => {
    if (!tx.documentId) return;
    const doc = docById.get(tx.documentId);
    if (doc) setPreviewDoc(doc);
    else notify('Фото документа не найдено на этом устройстве', 'warn');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {!embedded ? (
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Журнал операций</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              Все продажи, приходы, оплаты, возвраты и прикреплённые фото
            </p>
          </div>
        ) : (
          <div className="text-xs text-[var(--ink-muted)]">
            Показано операций: <strong>{filtered.length}</strong>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
            className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] hover:brightness-95 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" /> По фото
          </button>
          <button onClick={() => setPage('pos')} className="px-3 py-2 dp-btn-primary text-xs flex items-center gap-1.5">
            <ShoppingCart className="w-3.5 h-3.5" /> Продажа
          </button>
          {currentStaff.role !== 'seller' && (
            <button onClick={() => setQuickModal({ kind: 'purchase' })} className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-[var(--green)]" /> Приход
            </button>
          )}
          <button onClick={() => setQuickModal({ kind: 'expense' })} className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5">
            <Receipt className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Расход
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'return_items', mode: 'customer' })}
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Возврат
          </button>
          <button
            onClick={() =>
              void exportFullExcelWorkbook({
                settings,
                products,
                customers,
                suppliers,
                transactions: dateFrom || dateTo || typeFilter !== 'all' || search.trim() ? filtered : transactions,
              })
            }
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
        </div>
      </div>

      {/* Deferred Photos Inbox ("Фото без записи") */}
      {pendingPhotos.length > 0 && (
        <div className="dp-card p-4 border-[var(--green-border)] bg-[var(--green-wash)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[var(--green)]" />
                <span>Фото без записи ({pendingPhotos.length})</span>
              </div>
              <p className="text-[11px] text-[var(--ink-soft)]">
                Фото само по себе не меняет долг или склад — нажмите «Распознать», чтобы оформить операцию.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {pendingPhotos.map((doc) => (
              <div
                key={doc.id}
                className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex items-center gap-3"
              >
                <button
                  type="button"
                  onClick={() => setPreviewDoc(doc)}
                  className="w-12 h-12 rounded-lg overflow-hidden border border-[var(--line)] shrink-0 cursor-pointer"
                >
                  <img src={doc.imageDataUrl} alt={doc.title} className="w-full h-full object-cover" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{doc.title}</div>
                  <div className="text-[10px] text-[var(--ink-muted)]">{formatDateRu(doc.date, true)}</div>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setQuickModal({
                          kind: 'smart_scan',
                          initialMode: doc.ocrMode || 'invoice',
                          documentId: doc.id,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-[var(--green)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" /> Распознать
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void saveEntity('documents', { ...doc, deletedAt: nowLocalIso() }).then(() =>
                          notify('Отложенное фото удалено', 'info')
                        )
                      }
                      className="p-1 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer"
                      title="Удалить фото"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="dp-card p-3.5 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="dp-input pl-9"
            placeholder="Номер, клиент, комментарий..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="dp-input w-full sm:w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="all">Все типы ({transactions.length})</option>
          <option value="sale">Продажи</option>
          <option value="purchase">Приход товара</option>
          <option value="payment_in">Оплаты клиентов</option>
          <option value="payment_out">Оплаты поставщикам</option>
          <option value="expense">Расходы</option>
          <option value="return_customer">Возвраты клиентов</option>
          <option value="return_supplier">Возвраты поставщикам</option>
          <option value="adjustment">Корректировки</option>
          <option value="transfer">Переводы счетов</option>
          <option value="cash_withdrawal">Инкассация</option>
        </select>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input type="date" className="dp-input flex-1 sm:w-auto text-xs" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <input type="date" className="dp-input flex-1 sm:w-auto text-xs" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer">
          <input type="checkbox" checked={onlyWithPhoto} onChange={(e) => setOnlyWithPhoto(e.target.checked)} />
          <span>С фото</span>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer">
          <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} />
          <span>Отменённые</span>
        </label>
      </div>

      {/* Bulk Action Bar (void for permitted roles, date change strictly for owner) */}
      {selectedIds.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-[var(--green-soft)] border border-[var(--green-border)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-[var(--green)]">
            <span>Выбрано: {selectedIds.length}</span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="p-1 rounded hover:bg-[var(--card)] text-[var(--ink-muted)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {currentStaff.role === 'owner' && (
              <div className="flex items-center gap-1.5 bg-[var(--card)] border border-[var(--line)] rounded-xl px-2 py-1">
                <Calendar className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                <input
                  type="date"
                  className="bg-transparent text-xs outline-none"
                  value={bulkDate}
                  onChange={(e) => setBulkDate(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => void handleBulkDateChange()}
                  className="px-2.5 py-1 dp-btn-primary text-[11px]"
                >
                  Сменить дату
                </button>
              </div>
            )}
            {currentStaff.permissions.canVoid && (
              <button
                type="button"
                onClick={() => setBulkVoidOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-[var(--danger-bg)] text-[var(--danger-ink)] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" /> Отменить
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Cards */}
      <div className="md:hidden dp-card divide-y divide-[var(--line)] overflow-hidden">
        {filtered.map((tx) => {
          const badge = TYPE_LABELS[tx.type] || { label: tx.type, cls: '' };
          return (
            <div key={tx.id} className={`p-3.5 space-y-2 ${tx.voided ? 'opacity-55' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`font-mono text-xs font-bold ${tx.voided ? 'line-through' : ''}`}>
                      {tx.number}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="font-semibold text-sm mt-1 truncate">
                    {tx.customerName || tx.supplierName || tx.expenseCategory || '—'}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    {formatDateRu(tx.date, true)} · {tx.staffName}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className="font-extrabold text-sm">{formatMoney(tx.total, tx.currency)}</div>
                  {tx.debtDelta > 0 && (
                    <div className="text-[11px] text-[var(--danger-ink)] font-bold">
                      Долг +{formatMoney(tx.debtDelta, tx.currency)}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-1.5 pt-1">
                {tx.documentId && (
                  <button
                    onClick={() => openPhotoForTx(tx)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-soft)] text-[var(--green)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Фото
                  </button>
                )}
                {!tx.voided && tx.type === 'sale' && (
                  <button
                    onClick={() => {
                      setPosPrefill({ editTxId: tx.id });
                      setPage('pos');
                    }}
                    className="p-2 rounded-lg bg-[var(--green-soft)] text-[var(--green)] cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => setPrintPayload({ kind: 'transaction', tx })}
                  className="p-2 rounded-lg bg-[var(--surface-soft)] text-[var(--ink-soft)] cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                </button>
                {!tx.voided && currentStaff.permissions.canVoid && (
                  <button
                    onClick={() => setVoidTarget(tx)}
                    className="p-2 rounded-lg bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="p-4">
            {transactions.length === 0 ? (
              <div className="p-3.5 rounded-2xl border border-dashed border-[var(--control-border)] bg-[var(--surface-soft)] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Пример — так будет выглядеть журнал
                </div>
                <div className="space-y-2 opacity-65 pointer-events-none select-none text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)]">
                    <div>
                      <div className="font-bold">ПР-0001 · Бакыт</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">Продажа · Наличные + В долг</div>
                    </div>
                    <span className="font-extrabold tabular-nums">12 400 сом</span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)]">
                    <div>
                      <div className="font-bold">РС-0001 · Доставка</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">Расход по фото чека</div>
                    </div>
                    <span className="font-extrabold tabular-nums text-[var(--danger-ink)]">−1 200 сом</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[var(--ink-muted)]">Операций не найдено</div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block dp-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--ink-muted)] text-left">
                <th className="py-3 pl-4 pr-2 w-8">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAll}
                    aria-label="Выбрать все"
                  />
                </th>
                <th className="py-3 px-3">Документ / Дата</th>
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
                const checked = selectedIds.includes(tx.id);
                return (
                  <tr
                    key={tx.id}
                    className={`hover:bg-[var(--surface-hover)]/60 ${tx.voided ? 'opacity-55' : ''} ${
                      checked ? 'bg-[var(--green-soft)]/50' : ''
                    }`}
                  >
                    <td className="py-3 pl-4 pr-2">
                      <input type="checkbox" checked={checked} onChange={() => toggleSelect(tx.id)} />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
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
                      {tx.documentId && (
                        <button
                          onClick={() => openPhotoForTx(tx)}
                          className="p-1.5 rounded-lg hover:bg-[var(--green-soft)] text-[var(--green)] cursor-pointer"
                          title="Посмотреть фото чека/накладной"
                        >
                          <ImageIcon className="w-4 h-4" />
                        </button>
                      )}
                      {!tx.voided && tx.type === 'sale' && (
                        <button
                          onClick={() => {
                            setPosPrefill({ editTxId: tx.id });
                            setPage('pos');
                          }}
                          className="p-1.5 rounded-lg hover:bg-[var(--green-soft)] text-[var(--green)] cursor-pointer"
                          title="Исправить продажу"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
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
                  <td colSpan={7} className="py-10 px-4 text-center">
                    {transactions.length === 0 ? (
                      <div className="max-w-md mx-auto p-4 rounded-2xl border border-dashed border-[var(--control-border)] bg-[var(--surface-soft)] text-left space-y-2.5">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                          Пример — так будет выглядеть журнал
                        </div>
                        <div className="space-y-2 opacity-65 pointer-events-none select-none text-xs">
                          <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)]">
                            <div>
                              <span className="font-mono font-bold mr-2">ПР-0001</span>
                              <span className="font-semibold">Бакыт (прораб)</span>
                              <div className="text-[11px] text-[var(--ink-muted)]">Сегодня · Наличные + В долг</div>
                            </div>
                            <span className="font-extrabold tabular-nums">12 400 сом</span>
                          </div>
                          <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)]">
                            <div>
                              <span className="font-mono font-bold mr-2">РС-0001</span>
                              <span className="font-semibold">Доставка (Портер)</span>
                              <div className="text-[11px] text-[var(--ink-muted)]">Сегодня · Расход по чеку</div>
                            </div>
                            <span className="font-extrabold tabular-nums text-[var(--danger-ink)]">−1 200 сом</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <span className="text-sm text-[var(--ink-muted)]">Операций по выбранному фильтру нет</span>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Photo Preview Lightbox */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75"
          onClick={() => setPreviewDoc(null)}
        >
          <div className="w-full max-w-2xl dp-card overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">{previewDoc.title}</div>
                <div className="text-[11px] text-[var(--ink-muted)]">
                  {formatDateRu(previewDoc.date, true)} · {previewDoc.staffName}
                </div>
              </div>
              <button onClick={() => setPreviewDoc(null)} className="p-1.5 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 bg-black/5 flex justify-center max-h-[75vh] overflow-auto">
              <img src={previewDoc.imageDataUrl} alt={previewDoc.title} className="max-h-[70vh] object-contain rounded-lg" />
            </div>
          </div>
        </div>
      )}

      {/* Bulk Void Modal */}
      {bulkVoidOpen && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md dp-card p-5 space-y-4">
            <h3 className="font-bold text-base text-[var(--danger-ink)]">
              Отменить выбранные операции ({selectedIds.length})?
            </h3>
            <p className="text-xs text-[var(--ink-soft)]">
              Остатки на складе, баланс кассы и долги клиентов пересчитаются автоматически.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Причина отмены</label>
              <input
                className="dp-input"
                placeholder="Например: ошибочный ввод"
                value={bulkVoidReason}
                onChange={(e) => setBulkVoidReason(e.target.value)}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setBulkVoidOpen(false)} className="px-4 py-2 dp-btn-secondary text-sm">
                Закрыть
              </button>
              <button
                onClick={() => void handleBulkVoidConfirm()}
                className="px-4 py-2 rounded-xl bg-[#b23b26] text-white text-sm font-bold cursor-pointer"
              >
                Отменить ({selectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Void Modal */}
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
