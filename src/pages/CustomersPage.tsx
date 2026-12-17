import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  Calendar,
  Camera,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Edit3,
  FileText,
  MessageCircle,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity } from '../db/database';
import type { Currency, Customer, CustomerBranch } from '../types/domain';
import {
  addDaysIso,
  buildWhatsAppUrl,
  computeCustomerLedger,
  extractFirstName,
  fillMessageTemplate,
  formatDateRu,
  formatMoney,
  nextFridayIso,
  nowLocalIso,
  uid,
} from '../utils/finance';
import { compressImageFile } from '../utils/image';
import { SuppliersPage } from './SuppliersPage';

export function CustomersPage() {
  const {
    customers,
    suppliers,
    transactions,
    staff,
    settings,
    modules,
    currentStaff,
    pageIntent,
    clearPageIntent,
    setQuickModal,
    setPrintPayload,
    setPage,
    setPosPrefill,
    notify,
  } = useApp();

  const canSeeSuppliers = currentStaff.role !== 'seller';
  const [section, setSection] = useState<'customers' | 'suppliers'>('customers');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'debtors' | 'overdue' | 'wholesale'>('all');
  const [staffFilter, setStaffFilter] = useState<string>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historyTab, setHistoryTab] = useState<'all' | 'sales' | 'payments'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(customers[0]?.id || null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Customer> | null>(null);

  useEffect(() => {
    if (!pageIntent) return;
    if (pageIntent.tab === 'suppliers' && canSeeSuppliers) {
      setSection('suppliers');
    } else if (pageIntent.tab === 'customers') {
      setSection('customers');
    }
    if (pageIntent.filter === 'overdue' || pageIntent.filter === 'debtors') {
      setFilter(pageIntent.filter);
    }
    if (pageIntent.itemId) {
      setSection('customers');
      setSelectedId(pageIntent.itemId);
      setMobileDetailOpen(true);
    }
    clearPageIntent();
  }, [pageIntent, canSeeSuppliers, clearPageIntent]);

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((c) => ({
        customer: c,
        ...computeCustomerLedger(c, transactions, settings.fxRates),
      }))
      .filter((row) => {
        if (filter === 'debtors' && row.balance <= 0) return false;
        if (filter === 'overdue' && !row.isOverdue) return false;
        if (filter === 'wholesale' && !row.customer.isWholesale) return false;
        if (staffFilter !== 'all' && row.customer.createdById !== staffFilter) return false;
        if (!q) return true;
        return (
          row.customer.name.toLowerCase().includes(q) ||
          row.customer.phone.toLowerCase().includes(q) ||
          row.customer.address.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        return b.balanceKgs - a.balanceKgs;
      });
  }, [customers, transactions, settings.fxRates, search, filter, staffFilter]);

  const activeRow =
    enriched.find((r) => r.customer.id === selectedId) || enriched[0] || null;

  const filteredHistory = useMemo(() => {
    if (!activeRow) return [];
    const q = historySearch.trim().toLowerCase();
    return activeRow.history.filter((h) => {
      if (historyTab === 'sales' && h.tx.type !== 'sale') return false;
      if (historyTab === 'payments' && h.tx.type !== 'payment_in') return false;
      if (!q) return true;
      return (
        h.tx.number.toLowerCase().includes(q) ||
        (h.tx.notes || '').toLowerCase().includes(q) ||
        (h.tx.branchName || '').toLowerCase().includes(q) ||
        h.tx.items.some((it) => it.name.toLowerCase().includes(q))
      );
    });
  }, [activeRow, historySearch, historyTab]);

  const setQuickDueDate = async (customer: Customer, dueDate?: string) => {
    await saveEntity(
      'customers',
      { ...customer, dueDate: dueDate || undefined },
      {
        actorName: currentStaff.name,
        actorRole: currentStaff.role,
        action: 'update_due_date',
        summary: `Срок оплаты ${customer.name}: ${dueDate || 'снят'}`,
      }
    );
    notify(dueDate ? `Срок оплаты установлен: ${formatDateRu(dueDate)}` : 'Срок оплаты снят', 'info');
  };

  const totalDebtKgs = Math.round(
    customers.reduce(
      (sum, c) => sum + Math.max(0, computeCustomerLedger(c, transactions, settings.fxRates).balanceKgs),
      0
    )
  );

  const overdueCount = customers.filter(
    (c) => computeCustomerLedger(c, transactions, settings.fxRates).isOverdue
  ).length;

  const openNewCustomer = () => {
    setEditing({
      name: '',
      phone: '',
      address: '',
      notes: '',
      currency: 'KGS',
      creditLimit: 0,
      dueDate: '',
      isWholesale: false,
      isChain: false,
      branches: [],
      openingBalance: 0,
    });
  };

  const buildCustomerWaUrl = (c: Customer, balance: number) =>
    buildWhatsAppUrl(
      c.phone,
      fillMessageTemplate(settings.invoiceSettings.whatsappDebtTemplate, {
        клиент: extractFirstName(c.name),
        магазин: settings.storeName,
        долг: formatMoney(Math.max(0, balance), c.currency),
        mbank: settings.paymentDetails.mbank || settings.phone,
      })
    );

  return (
    <div className="space-y-4">
      {/* Top Section Header + Клиенты | Поставщики Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Клиенты и долги</h1>
          {canSeeSuppliers && (
            <div className="inline-flex rounded-xl border border-[var(--line)] bg-[var(--card)] p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSection('customers')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                  section === 'customers' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
                }`}
              >
                Клиенты ({customers.length})
              </button>
              <button
                type="button"
                onClick={() => setSection('suppliers')}
                className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                  section === 'suppliers' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
                }`}
              >
                Поставщики ({suppliers.length})
              </button>
            </div>
          )}
        </div>

        {section === 'customers' && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setQuickModal({ kind: 'notebook_import', kindMode: 'customers' })}
              className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4 text-[var(--green)]" />
              Из тетради
            </button>
            <button
              onClick={() => setQuickModal({ kind: 'payment_in' })}
              className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
            >
              <CreditCard className="w-4 h-4 text-[var(--green)]" />
              Оплата
            </button>
            <button onClick={openNewCustomer} className="px-3.5 py-2 dp-btn-primary text-xs sm:text-sm flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              Клиент
            </button>
          </div>
        )}
      </div>

      {section === 'suppliers' && canSeeSuppliers ? (
        <SuppliersPage embedded />
      ) : (
        <>
          <div className="text-xs text-[var(--ink-muted)] -mt-2">
            Общий долг клиентов: <strong className="text-[var(--danger-ink)]">{formatMoney(totalDebtKgs)}</strong>
            {overdueCount > 0 && (
              <span className="ml-2 text-[var(--danger-ink)] font-semibold">· Просрочено: {overdueCount}</span>
            )}
          </div>

          {/* Search & Filters (hidden while viewing mobile detail card) */}
          <div className={`flex flex-wrap items-center gap-2 ${mobileDetailOpen ? 'hidden lg:flex' : 'flex'}`}>
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                className="dp-input pl-9"
                placeholder="Поиск клиента или телефона..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {(
              [
                { id: 'all', label: `Все (${customers.length})` },
                { id: 'debtors', label: 'С долгом' },
                { id: 'overdue', label: overdueCount > 0 ? `Просрочка (${overdueCount})` : 'Просрочка' },
                ...(modules.wholesaleStroy ? [{ id: 'wholesale', label: 'Опт' }] : []),
              ] as { id: 'all' | 'debtors' | 'overdue' | 'wholesale'; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  filter === f.id
                    ? 'bg-[var(--green)] text-white'
                    : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)]'
                }`}
              >
                {f.label}
              </button>
            ))}
            {staff.length > 1 && (
              <select
                className="dp-input w-auto py-2 text-xs font-semibold"
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
              >
                <option value="all">Все сотрудники</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    Вносил: {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Responsive 2-Screen Mobile / Side-by-Side Desktop Master-Detail */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left List */}
            <div
              className={`lg:col-span-5 dp-card divide-y divide-[var(--line)] overflow-hidden lg:max-h-[680px] lg:overflow-y-auto ${
                mobileDetailOpen ? 'hidden lg:block' : 'block'
              }`}
            >
              {enriched.length === 0 ? (
                <div className="p-4">
                  {customers.length === 0 ? (
                    <div className="p-4 rounded-2xl border border-dashed border-[var(--control-border)] bg-[var(--surface-soft)] space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                        Пример — так будут выглядеть должники
                      </div>
                      <div className="space-y-2 opacity-65 pointer-events-none select-none text-xs">
                        <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex items-center justify-between">
                          <div>
                            <div className="font-bold">Бакыт (прораб)</div>
                            <div className="text-[11px] text-[var(--ink-muted)]">+996 555 12-34-56 · просрочен 3 дн.</div>
                          </div>
                          <span className="font-extrabold tabular-nums text-[var(--danger-ink)]">15 400 сом</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex items-center justify-between">
                          <div>
                            <div className="font-bold">Мээрим</div>
                            <div className="text-[11px] text-[var(--ink-muted)]">Аванс / переплата</div>
                          </div>
                          <span className="font-extrabold tabular-nums text-[var(--success-ink)]">−500 сом</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'notebook', notebookKind: 'customers' })}
                          className="px-3.5 py-2 dp-btn-primary text-xs font-bold flex items-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5" /> Сфотографировать тетрадь
                        </button>
                        <button
                          type="button"
                          onClick={openNewCustomer}
                          className="px-3.5 py-2 dp-btn-secondary text-xs font-bold flex items-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" /> Добавить вручную
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-[var(--ink-muted)]">Клиенты не найдены</div>
                  )}
                </div>
              ) : (
                enriched.map((row) => {
                  const selected = activeRow?.customer.id === row.customer.id;
                  return (
                    <div
                      key={row.customer.id}
                      onClick={() => {
                        setSelectedId(row.customer.id);
                        setMobileDetailOpen(true);
                      }}
                      className={`w-full p-3.5 sm:p-4 text-left transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
                        selected ? 'bg-[var(--green-soft)]' : 'hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {row.customer.photoDataUrl && (
                          <img
                            src={row.customer.photoDataUrl}
                            alt=""
                            className="w-9 h-9 rounded-full object-cover border border-[var(--line)] shrink-0 mt-0.5"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm truncate">{row.customer.name}</span>
                            {modules.wholesaleStroy && row.customer.isWholesale && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--green-soft)] text-[var(--green)]">
                                ОПТ
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--ink-muted)] mt-0.5 truncate">
                            {row.customer.phone || row.customer.address || 'Без телефона'}
                          </div>
                          {row.isOverdue && (
                            <div className="text-[11px] font-bold text-[var(--danger-ink)] mt-0.5 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" /> Просрочка {row.overdueDays} дн.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Balance + 1-tap WhatsApp reminder icon (replaces RemindersPage!) */}
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right tabular-nums">
                          <div
                            className={`font-extrabold text-sm ${
                              row.balance > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--success-ink)]'
                            }`}
                          >
                            {row.balance > 0 ? formatMoney(row.balance, row.customer.currency) : '0'}
                          </div>
                          {row.customer.currency !== 'KGS' && row.balance > 0 && (
                            <div className="text-[10px] text-[var(--ink-muted)]">
                              ≈ {formatMoney(Math.round(row.balanceKgs))}
                            </div>
                          )}
                        </div>
                        {row.balance > 0 && (
                          <a
                            href={buildCustomerWaUrl(row.customer, row.balance)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="w-9 h-9 rounded-xl bg-[#25d366] text-white flex items-center justify-center hover:brightness-95 shrink-0"
                            title={row.customer.phone ? 'Напомнить в WhatsApp' : 'Выбрать чат в WhatsApp'}
                          >
                            <MessageCircle className="w-4 h-4" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Right Detail Panel */}
            <div className={`lg:col-span-7 ${mobileDetailOpen ? 'block' : 'hidden lg:block'}`}>
              {!activeRow ? (
                <div className="dp-card p-10 text-center text-sm text-[var(--ink-muted)]">
                  Выберите клиента из списка
                </div>
              ) : (
                <div className="dp-card p-4 sm:p-5 space-y-4">
                  {/* Mobile Back Button */}
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="lg:hidden inline-flex items-center gap-1.5 text-xs font-bold text-[var(--green)] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Все клиенты
                  </button>

                  {/* Customer Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {activeRow.customer.photoDataUrl && (
                        <img
                          src={activeRow.customer.photoDataUrl}
                          alt={activeRow.customer.name}
                          className="w-12 h-12 rounded-full object-cover border border-[var(--line)] shrink-0"
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-lg sm:text-xl font-extrabold">{activeRow.customer.name}</h2>
                          {modules.wholesaleStroy && activeRow.customer.isWholesale && (
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[var(--green-soft)] text-[var(--green)]">
                              Опт
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)] mt-0.5 flex flex-wrap gap-3">
                          {activeRow.customer.phone && (
                            <span className="flex items-center gap-1">
                              <Phone className="w-3.5 h-3.5" /> {activeRow.customer.phone}
                            </span>
                          )}
                          {activeRow.customer.address && <span>{activeRow.customer.address}</span>}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => setEditing(activeRow.customer)}
                      className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Изменить
                    </button>
                  </div>

                  {/* Balance + Actions */}
                  <div className="p-4 rounded-2xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-3">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <div className="text-xs text-[var(--ink-muted)]">Текущий долг</div>
                        <div
                          className={`text-2xl sm:text-3xl font-extrabold tabular-nums mt-0.5 ${
                            activeRow.balance > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--success-ink)]'
                          }`}
                        >
                          {formatMoney(activeRow.balance, activeRow.customer.currency)}
                        </div>
                      </div>
                      <div className="text-right text-xs text-[var(--ink-soft)] space-y-0.5 tabular-nums">
                        <div>Купил: <strong>{formatMoney(activeRow.totalSales, activeRow.customer.currency)}</strong></div>
                        <div>Оплатил: <strong>{formatMoney(activeRow.totalPaid, activeRow.customer.currency)}</strong></div>
                        {activeRow.customer.dueDate && (
                          <div className={activeRow.isOverdue ? 'text-[var(--danger-ink)] font-bold' : ''}>
                            Срок: {formatDateRu(activeRow.customer.dueDate)}
                          </div>
                        )}
                      </div>
                    </div>

                    {activeRow.customer.creditLimit > 0 && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-[var(--ink-muted)]">Лимит долга</span>
                          <span className={`font-bold tabular-nums ${activeRow.isOverLimit ? 'text-[var(--danger-ink)]' : ''}`}>
                            {formatMoney(Math.max(0, activeRow.balance), activeRow.customer.currency)} /{' '}
                            {formatMoney(activeRow.customer.creditLimit, activeRow.customer.currency)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--line)] overflow-hidden">
                          <div
                            style={{
                              width: `${Math.min(100, Math.round((Math.max(0, activeRow.balance) / activeRow.customer.creditLimit) * 100))}%`,
                            }}
                            className={`h-full rounded-full ${activeRow.isOverLimit ? 'bg-red-500' : 'bg-[var(--green)]'}`}
                          />
                        </div>
                      </div>
                    )}

                    {/* Quick Due-Date Chips */}
                    {activeRow.balance > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[var(--ink-muted)] flex items-center gap-1 mr-1">
                          <Calendar className="w-3.5 h-3.5" /> Срок:
                        </span>
                        {[
                          { label: '+3 дня', date: addDaysIso(3) },
                          { label: '+7 дней', date: addDaysIso(7) },
                          { label: '+14 дней', date: addDaysIso(14) },
                          { label: 'Пятница', date: nextFridayIso() },
                        ].map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => void setQuickDueDate(activeRow.customer, chip.date)}
                            className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer ${
                              activeRow.customer.dueDate === chip.date
                                ? 'bg-[var(--green)] text-white border-[var(--green)]'
                                : 'bg-[var(--card)] border-[var(--line)] hover:border-[var(--green)]'
                            }`}
                          >
                            {chip.label}
                          </button>
                        ))}
                        {activeRow.customer.dueDate && (
                          <button
                            type="button"
                            onClick={() => void setQuickDueDate(activeRow.customer, undefined)}
                            className="px-2 py-0.5 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer"
                          >
                            Сбросить
                          </button>
                        )}
                      </div>
                    )}

                    {/* Primary 3 Actions + Secondary 3 Actions */}
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
                      <button
                        onClick={() => setQuickModal({ kind: 'payment_in', customerId: activeRow.customer.id })}
                        className="px-3.5 py-2.5 dp-btn-primary text-xs flex items-center justify-center gap-1.5"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Принять оплату
                      </button>
                      <a
                        href={buildCustomerWaUrl(activeRow.customer, activeRow.balance)}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3.5 py-2.5 rounded-xl bg-[#25d366] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {activeRow.customer.phone ? 'WhatsApp' : 'Выбрать чат WA'}
                      </a>
                      <button
                        onClick={() => {
                          setPosPrefill({ customerId: activeRow.customer.id });
                          setPage('pos');
                        }}
                        className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 text-[var(--green)]" /> Продажа
                      </button>
                      <button
                        onClick={() => setPrintPayload({ kind: 'statement', customer: activeRow.customer })}
                        className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" /> Акт сверки
                      </button>
                      <button
                        onClick={() =>
                          setQuickModal({ kind: 'return_items', mode: 'customer', customerId: activeRow.customer.id })
                        }
                        className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Возврат
                      </button>
                      <button
                        onClick={() => setQuickModal({ kind: 'adjustment', customerId: activeRow.customer.id })}
                        className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" /> Корректировка
                      </button>
                    </div>
                  </div>

                  {/* Objects/Branches (only if wholesaleStroy or already populated) */}
                  {(modules.wholesaleStroy || activeRow.customer.branches.length > 0) &&
                    activeRow.customer.branches.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5" /> Объекты
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {activeRow.customer.branches.map((b) => (
                            <div key={b.id} className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] text-xs">
                              <div className="font-bold">{b.name}</div>
                              {b.foremanName && <div className="text-[var(--ink-soft)]">Прораб: {b.foremanName}</div>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {activeRow.customer.notes && (
                    <div className="text-xs p-3 rounded-xl bg-[var(--warn-bg)]/50 border border-[var(--warn-border)] text-[var(--ink-soft)]">
                      Заметка: {activeRow.customer.notes}
                    </div>
                  )}

                  {/* History (cards on mobile, table on desktop) */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-bold text-sm">История и остаток долга</h3>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: 'all', label: 'Все' },
                            { id: 'sales', label: 'Продажи' },
                            { id: 'payments', label: 'Оплаты' },
                          ] as const
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setHistoryTab(t.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                              historyTab === t.id
                                ? 'bg-[var(--green)] text-white'
                                : 'bg-[var(--surface-soft)] text-[var(--ink-soft)]'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeRow.history.length > 0 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          className="dp-input pl-8 py-1.5 text-xs"
                          placeholder="Поиск по товару, номеру или заметке..."
                          value={historySearch}
                          onChange={(e) => setHistorySearch(e.target.value)}
                        />
                      </div>
                    )}

                    {filteredHistory.length === 0 ? (
                      <div className="text-xs text-[var(--ink-muted)] py-6 text-center border border-dashed border-[var(--line)] rounded-xl">
                        {activeRow.history.length === 0
                          ? 'Операций с этим клиентом ещё нет'
                          : 'По фильтру операций не найдено'}
                      </div>
                    ) : (
                      <>
                        {/* Mobile cards */}
                        <div className="md:hidden divide-y divide-[var(--line)] border border-[var(--line)] rounded-xl overflow-hidden text-xs">
                          {filteredHistory.map((h) => (
                            <div
                              key={h.tx.id}
                              onClick={() => setPrintPayload({ kind: 'transaction', tx: h.tx })}
                              className="p-3 bg-[var(--card)] flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold">
                                  {h.tx.number} ·{' '}
                                  {h.tx.type === 'sale'
                                    ? 'Продажа'
                                    : h.tx.type === 'payment_in'
                                      ? 'Оплата'
                                      : h.tx.type === 'return_customer'
                                        ? 'Возврат'
                                        : 'Корр.'}
                                </div>
                                <div className="text-[11px] text-[var(--ink-muted)]">
                                  {formatDateRu(h.tx.date, true)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="text-right tabular-nums">
                                  <div className={`font-bold ${h.delta > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--success-ink)]'}`}>
                                    {h.delta > 0 ? '+' : ''}
                                    {formatMoney(h.delta, activeRow.customer.currency)}
                                  </div>
                                  <div className="text-[10px] text-[var(--ink-muted)]">
                                    Ост: {formatMoney(h.balanceAfter, activeRow.customer.currency)}
                                  </div>
                                </div>
                                {h.tx.type === 'sale' && !h.tx.voided && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPosPrefill({ editTxId: h.tx.id });
                                      setPage('pos');
                                    }}
                                    className="p-2 rounded-lg bg-[var(--green-soft)] text-[var(--green)]"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop table */}
                        <div className="hidden md:block overflow-x-auto border border-[var(--line)] rounded-xl">
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-[var(--surface-soft)] border-b border-[var(--line)] text-[var(--ink-muted)] uppercase text-[10px]">
                                <th className="py-2 px-3 text-left">Дата / Документ</th>
                                <th className="py-2 px-3 text-right">Сумма</th>
                                <th className="py-2 px-3 text-right">Изм. долга</th>
                                <th className="py-2 px-3 text-right">Остаток после</th>
                                <th className="py-2 px-2 text-right w-10" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--line)]">
                              {filteredHistory.map((h) => (
                                <tr
                                  key={h.tx.id}
                                  onClick={() => setPrintPayload({ kind: 'transaction', tx: h.tx })}
                                  className="hover:bg-[var(--surface-hover)] cursor-pointer"
                                >
                                  <td className="py-2.5 px-3">
                                    <div className="font-semibold">
                                      {h.tx.number} ·{' '}
                                      {h.tx.type === 'sale'
                                        ? 'Продажа'
                                        : h.tx.type === 'payment_in'
                                          ? 'Оплата'
                                          : h.tx.type === 'return_customer'
                                            ? 'Возврат'
                                            : 'Корректировка'}
                                    </div>
                                    <div className="text-[11px] text-[var(--ink-muted)]">
                                      {formatDateRu(h.tx.date, true)} {h.tx.branchName ? `· ${h.tx.branchName}` : ''}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums">
                                    {formatMoney(h.tx.total, activeRow.customer.currency)}
                                  </td>
                                  <td
                                    className={`py-2.5 px-3 text-right font-bold tabular-nums ${
                                      h.delta > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--success-ink)]'
                                    }`}
                                  >
                                    {h.delta > 0 ? '+' : ''}
                                    {formatMoney(h.delta, activeRow.customer.currency)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-extrabold tabular-nums">
                                    {formatMoney(h.balanceAfter, activeRow.customer.currency)}
                                  </td>
                                  <td className="py-2.5 px-2 text-right">
                                    {h.tx.type === 'sale' && !h.tx.voided && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPosPrefill({ editTxId: h.tx.id });
                                          setPage('pos');
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-[var(--green-soft)] text-[var(--green)] cursor-pointer"
                                        title="Исправить продажу"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {editing && (
            <CustomerEditorModal
              initial={editing}
              onClose={() => setEditing(null)}
              onSaved={(saved) => {
                setSelectedId(saved.id);
                setEditing(null);
                notify(`Клиент «${saved.name}» сохранён`);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function CustomerEditorModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: Partial<Customer>;
  onClose: () => void;
  onSaved: (c: Customer) => void;
}) {
  const { currentStaff, modules, notify } = useApp();
  const [form, setForm] = useState<Partial<Customer>>(initial);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initial.id));
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchForeman, setNewBranchForeman] = useState('');

  const addBranch = () => {
    if (!newBranchName.trim()) return;
    const b: CustomerBranch = {
      id: uid('br'),
      name: newBranchName.trim(),
      foremanName: newBranchForeman.trim() || undefined,
    };
    setForm({ ...form, isChain: true, branches: [...(form.branches || []), b] });
    setNewBranchName('');
    setNewBranchForeman('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim()) {
      notify('Введите имя клиента', 'error');
      return;
    }
    const now = nowLocalIso();
    const record: Customer = {
      id: form.id || uid('cus'),
      name: form.name.trim(),
      phone: form.phone?.trim() || '',
      address: form.address?.trim() || '',
      notes: form.notes?.trim() || '',
      currency: (form.currency as Currency) || 'KGS',
      creditLimit: Number(form.creditLimit) || 0,
      dueDate: form.dueDate || undefined,
      isWholesale: Boolean(form.isWholesale),
      isChain: Boolean((form.branches || []).length > 0),
      branches: form.branches || [],
      photoDataUrl: form.photoDataUrl,
      openingBalance: Number(form.openingBalance) || 0,
      createdById: form.createdById || currentStaff.id,
      createdAt: form.createdAt || now,
      updatedAt: now,
    };
    await saveEntity('customers', record, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: form.id ? 'update_customer' : 'create_customer',
      summary: `${form.id ? 'Обновлён' : 'Создан'} клиент: ${record.name}`,
    });
    onSaved(record);
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs">
      <form onSubmit={submit} className="w-full max-w-lg dp-card overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
          <h3 className="font-bold text-base">{form.id ? 'Редактировать клиента' : 'Новый клиент'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* 3 Core Fields always visible */}
          <div>
            <label className="block text-xs font-semibold mb-1">Имя или компания *</label>
            <input
              className="dp-input"
              placeholder="Например: Нурлан"
              value={form.name || ''}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              autoFocus
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Телефон (WhatsApp)</label>
              <input
                className="dp-input"
                placeholder="+996 ..."
                value={form.phone || ''}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Начальный долг</label>
              <input
                type="number"
                step="any"
                className="dp-input font-bold"
                value={form.openingBalance ?? 0}
                onChange={(e) => setForm({ ...form, openingBalance: Number(e.target.value) })}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-bold text-[var(--green)] flex items-center gap-1 cursor-pointer"
          >
            {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {showAdvanced ? 'Скрыть доп. поля' : 'Ещё параметры (лимит, срок, фото, адрес...)'}
          </button>

          {showAdvanced && (
            <div className="space-y-4 pt-2 border-t border-[var(--line)]">
              <div className="flex items-center gap-3">
                {form.photoDataUrl ? (
                  <img
                    src={form.photoDataUrl}
                    alt=""
                    className="w-12 h-12 rounded-full object-cover border border-[var(--line)] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-center text-[var(--ink-muted)] shrink-0">
                    <Camera className="w-4 h-4" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[var(--green)]" />
                    {form.photoDataUrl ? 'Сменить фото' : 'Фото клиента'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await compressImageFile(file, { maxDim: 320, quality: 0.78 });
                        setForm((prev) => ({ ...prev, photoDataUrl: dataUrl }));
                      }}
                    />
                  </label>
                  {form.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, photoDataUrl: undefined }))}
                      className="text-xs text-[var(--danger-ink)] hover:underline cursor-pointer"
                    >
                      Убрать
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {modules.multiCurrency && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Валюта</label>
                    <select
                      className="dp-input"
                      value={form.currency || 'KGS'}
                      onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
                    >
                      <option value="KGS">Сом (KGS)</option>
                      <option value="USD">Доллар (USD)</option>
                      <option value="RUB">Рубль (RUB)</option>
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold mb-1">Лимит долга</label>
                  <input
                    type="number"
                    className="dp-input"
                    value={form.creditLimit ?? 0}
                    onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Срок оплаты до</label>
                  <input
                    type="date"
                    className="dp-input"
                    value={form.dueDate || ''}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  />
                </div>
              </div>

              {modules.wholesaleStroy && (
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.isWholesale)}
                    onChange={(e) => setForm({ ...form, isWholesale: e.target.checked })}
                  />
                  <span>Оптовый клиент (автоматические опт. цены)</span>
                </label>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Адрес доставки</label>
                <input
                  className="dp-input"
                  value={form.address || ''}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>

              {modules.wholesaleStroy && (
                <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-2.5">
                  <div className="text-xs font-bold">Объекты / Филиалы</div>
                  {(form.branches || []).map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs bg-[var(--card)] px-3 py-2 rounded-lg border border-[var(--line)]">
                      <span>
                        <strong>{b.name}</strong> {b.foremanName ? `· прораб: ${b.foremanName}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({ ...form, branches: (form.branches || []).filter((x) => x.id !== b.id) })
                        }
                        className="text-[var(--danger-ink)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      className="dp-input py-1.5 text-xs sm:col-span-6"
                      placeholder="Название объекта"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                    />
                    <input
                      className="dp-input py-1.5 text-xs sm:col-span-4"
                      placeholder="Прораб"
                      value={newBranchForeman}
                      onChange={(e) => setNewBranchForeman(e.target.value)}
                    />
                    <button type="button" onClick={addBranch} className="sm:col-span-2 py-1.5 dp-btn-secondary text-xs font-bold">
                      + Добавить
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Заметка</label>
                <textarea
                  rows={2}
                  className="dp-input"
                  value={form.notes || ''}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
          <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
          <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Сохранить</button>
        </div>
      </form>
    </div>
  );
}
