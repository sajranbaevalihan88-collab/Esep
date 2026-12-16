import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CreditCard,
  Edit3,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity } from '../db/database';
import type { Currency, Supplier } from '../types/domain';
import {
  computeSupplierLedger,
  formatDateRu,
  formatMoney,
  nowLocalIso,
  uid,
} from '../utils/finance';

export function SuppliersPage({ embedded = false }: { embedded?: boolean }) {
  const { suppliers, transactions, settings, modules, currentStaff, setQuickModal, notify } = useApp();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(suppliers[0]?.id || null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Supplier> | null>(null);

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers
      .map((s) => ({
        supplier: s,
        ...computeSupplierLedger(s, transactions, settings.fxRates),
      }))
      .filter((row) =>
        !q
          ? true
          : row.supplier.name.toLowerCase().includes(q) ||
            row.supplier.phone.toLowerCase().includes(q)
      )
      .sort((a, b) => b.balanceKgs - a.balanceKgs);
  }, [suppliers, transactions, settings.fxRates, search]);

  const active = enriched.find((r) => r.supplier.id === selectedId) || enriched[0] || null;
  const totalDebtKgs = Math.round(
    enriched.reduce((sum, r) => sum + Math.max(0, r.balanceKgs), 0)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && (
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Поставщики</h1>
          )}
          <p className="text-xs text-[var(--ink-muted)]">
            Наш общий долг поставщикам: <strong className="text-[var(--warn-ink)]">{formatMoney(totalDebtKgs)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setQuickModal({ kind: 'notebook_import', kindMode: 'suppliers' })}
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <BookOpen className="w-4 h-4 text-[var(--green)]" /> Из тетради
          </button>
          <button
            onClick={() => setQuickModal({ kind: 'purchase' })}
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Truck className="w-4 h-4 text-[var(--green)]" /> Приход
          </button>
          <button
            onClick={() =>
              setEditing({
                name: '',
                phone: '',
                address: '',
                notes: '',
                currency: 'KGS',
                openingBalance: 0,
              })
            }
            className="px-3.5 py-2 dp-btn-primary text-xs sm:text-sm flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Добавить
          </button>
        </div>
      </div>

      {!mobileDetailOpen && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            className="dp-input pl-9"
            placeholder="Поиск поставщика..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div
          className={`lg:col-span-5 dp-card divide-y divide-[var(--line)] overflow-hidden lg:max-h-[650px] lg:overflow-y-auto ${
            mobileDetailOpen ? 'hidden lg:block' : 'block'
          }`}
        >
          {enriched.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--ink-muted)]">Поставщиков пока нет</div>
          ) : (
            enriched.map((row) => (
              <button
                key={row.supplier.id}
                onClick={() => {
                  setSelectedId(row.supplier.id);
                  setMobileDetailOpen(true);
                }}
                className={`w-full p-4 text-left flex items-start justify-between gap-3 cursor-pointer ${
                  active?.supplier.id === row.supplier.id ? 'bg-[var(--green-soft)]' : 'hover:bg-[var(--surface-hover)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">{row.supplier.name}</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    {row.supplier.phone || 'Без телефона'}
                    {modules.multiCurrency ? ` · ${row.supplier.currency}` : ''}
                  </div>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <div className={`font-extrabold text-sm ${row.balance > 0 ? 'text-[var(--warn-ink)]' : 'text-[var(--success-ink)]'}`}>
                    {formatMoney(row.balance, row.supplier.currency)}
                  </div>
                  {row.supplier.currency !== 'KGS' && (
                    <div className="text-[10px] text-[var(--ink-muted)]">
                      ≈ {formatMoney(Math.round(row.balanceKgs))}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className={`lg:col-span-7 ${mobileDetailOpen ? 'block' : 'hidden lg:block'}`}>
          {active ? (
            <div className="dp-card p-4 sm:p-5 space-y-4">
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                className="lg:hidden inline-flex items-center gap-1.5 text-xs font-bold text-[var(--green)] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> Все поставщики
              </button>

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold">{active.supplier.name}</h2>
                  <div className="text-xs text-[var(--ink-muted)] mt-1 flex flex-wrap gap-3">
                    {active.supplier.phone && (
                      <span className="flex items-center gap-1"><Phone className="w-3.5 h-3.5" /> {active.supplier.phone}</span>
                    )}
                    {active.supplier.address && <span>{active.supplier.address}</span>}
                  </div>
                </div>
                <button
                  onClick={() => setEditing(active.supplier)}
                  className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Изменить
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-3">
                <div>
                  <div className="text-xs text-[var(--ink-muted)]">Наш долг поставщику</div>
                  <div className="text-2xl font-extrabold text-[var(--warn-ink)] tabular-nums mt-0.5">
                    {formatMoney(active.balance, active.supplier.currency)}
                  </div>
                  {active.supplier.currency !== 'KGS' && (
                    <div className="text-xs text-[var(--ink-muted)]">
                      По текущему курсу: ≈ {formatMoney(Math.round(active.balanceKgs))}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setQuickModal({ kind: 'payment_out', supplierId: active.supplier.id })}
                    className="px-3.5 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Заплатить
                  </button>
                  <button
                    onClick={() => setQuickModal({ kind: 'purchase', supplierId: active.supplier.id })}
                    className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Truck className="w-3.5 h-3.5 text-[var(--green)]" /> Приход товара
                  </button>
                  <button
                    onClick={() =>
                      setQuickModal({ kind: 'return_items', mode: 'supplier', supplierId: active.supplier.id })
                    }
                    className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[var(--danger-ink)]" /> Возврат
                  </button>
                </div>
              </div>

              {active.supplier.notes && (
                <div className="text-xs text-[var(--ink-soft)] p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  {active.supplier.notes}
                </div>
              )}

              <div>
                <h3 className="font-bold text-sm mb-2">История поставок и оплат</h3>
                <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-xl overflow-hidden text-xs">
                  {active.history.map((h) => (
                    <div key={h.tx.id} className="p-3 flex items-center justify-between gap-2 bg-[var(--card)]">
                      <div className="min-w-0">
                        <div className="font-semibold">
                          {h.tx.number} ·{' '}
                          {h.tx.type === 'purchase'
                            ? 'Приход товара'
                            : h.tx.type === 'payment_out'
                              ? 'Наша оплата'
                              : h.tx.type === 'return_supplier'
                                ? 'Возврат поставщику'
                                : 'Корректировка'}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)]">{formatDateRu(h.tx.date, true)}</div>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <div className={`font-bold ${h.delta > 0 ? 'text-[var(--warn-ink)]' : 'text-[var(--success-ink)]'}`}>
                          {h.delta > 0 ? '+' : ''}
                          {formatMoney(h.delta, active.supplier.currency)}
                        </div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          Ост: {formatMoney(h.balanceAfter, active.supplier.currency)}
                        </div>
                      </div>
                    </div>
                  ))}
                  {active.history.length === 0 && (
                    <div className="py-6 text-center text-[var(--ink-muted)]">
                      Операций с этим поставщиком ещё нет
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="dp-card p-10 text-center text-sm text-[var(--ink-muted)]">Добавьте первого поставщика</div>
          )}
        </div>
      </div>

      {editing && (
        <SupplierModal
          initial={editing}
          showMultiCurrency={modules.multiCurrency}
          onClose={() => setEditing(null)}
          onSaved={async (rec) => {
            await saveEntity('suppliers', rec, {
              actorName: currentStaff.name,
              actorRole: currentStaff.role,
              action: editing.id ? 'update_supplier' : 'create_supplier',
              summary: `Поставщик: ${rec.name}`,
            });
            setSelectedId(rec.id);
            setEditing(null);
            notify(`Поставщик «${rec.name}» сохранён`);
          }}
        />
      )}
    </div>
  );
}

function SupplierModal({
  initial,
  showMultiCurrency,
  onClose,
  onSaved,
}: {
  initial: Partial<Supplier>;
  showMultiCurrency: boolean;
  onClose: () => void;
  onSaved: (s: Supplier) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim()) return;
    const now = nowLocalIso();
    await onSaved({
      id: form.id || uid('sup'),
      name: form.name.trim(),
      phone: form.phone?.trim() || '',
      address: form.address?.trim() || '',
      notes: form.notes?.trim() || '',
      currency: (form.currency as Currency) || 'KGS',
      openingBalance: Number(form.openingBalance) || 0,
      createdAt: form.createdAt || now,
      updatedAt: now,
    });
  };
  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
      <form onSubmit={submit} className="w-full max-w-lg dp-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)] flex justify-between items-center bg-[var(--surface-soft)]">
          <h3 className="font-bold text-base">{form.id ? 'Редактировать поставщика' : 'Новый поставщик'}</h3>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">Название поставщика *</label>
            <input className="dp-input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Телефон</label>
              <input className="dp-input" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Начальный долг ({form.currency || 'KGS'})</label>
              <input type="number" step="any" className="dp-input" value={form.openingBalance ?? 0} onChange={(e) => setForm({ ...form, openingBalance: Number(e.target.value) })} />
            </div>
          </div>
          {showMultiCurrency && (
            <div>
              <label className="block text-xs font-semibold mb-1">Валюта расчёта</label>
              <select className="dp-input" value={form.currency || 'KGS'} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}>
                <option value="KGS">Сом (KGS)</option>
                <option value="USD">Доллар (USD)</option>
                <option value="RUB">Рубль (RUB)</option>
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1">Адрес / заметка</label>
            <input className="dp-input" value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </div>
        <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
          <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
          <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Сохранить</button>
        </div>
      </form>
    </div>
  );
}
