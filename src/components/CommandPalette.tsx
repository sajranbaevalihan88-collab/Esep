import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Calculator,
  CreditCard,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeCustomerLedger, formatMoney } from '../utils/finance';

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    products,
    customers,
    suppliers,
    transactions,
    settings,
    modules,
    setPage,
    setQuickModal,
    triggerSync,
    syncState,
  } = useApp();

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandOpen]);

  const q = query.trim().toLowerCase();

  const quickActions = useMemo(
    () => [
      {
        id: 'act_sale',
        title: 'Новая продажа (Касса / Накладная)',
        sub: 'Оформить розничную или оптовую продажу',
        icon: ShoppingCart,
        run: () => setPage('pos'),
      },
      {
        id: 'act_payin',
        title: 'Принять оплату от клиента',
        sub: 'Погашение долга с квитанцией в WhatsApp',
        icon: CreditCard,
        run: () => setQuickModal({ kind: 'payment_in' }),
      },
      {
        id: 'act_purchase',
        title: 'Приход товара от поставщика',
        sub: 'Пополнить склад (поддержка USD/RUB и упаковок)',
        icon: Truck,
        run: () => setQuickModal({ kind: 'purchase' }),
      },
      {
        id: 'act_expense',
        title: 'Записать расход',
        sub: 'Аренда, зарплата, доставка, хоз. нужды',
        icon: Receipt,
        run: () => setQuickModal({ kind: 'expense' }),
      },
      {
        id: 'act_return',
        title: 'Возврат товара от клиента',
        sub: 'Вернуть товар на склад и уменьшить долг или выдать деньги',
        icon: RotateCcw,
        run: () => setQuickModal({ kind: 'return_items', mode: 'customer' }),
      },
      {
        id: 'act_notebook',
        title: 'Перенести долги из тетради',
        sub: 'Массовый ввод старых долгов клиентов или поставщиков',
        icon: BookOpen,
        run: () => setQuickModal({ kind: 'notebook_import', kindMode: 'customers' }),
      },
      ...(modules.wholesaleStroy
        ? [
            {
              id: 'act_quote',
              title: 'Создать смету / КП',
              sub: 'Коммерческое предложение с конвертацией в продажу',
              icon: Calculator,
              run: () => setPage('quotes'),
            },
          ]
        : []),
      {
        id: 'act_sync',
        title: 'Синхронизировать данные',
        sub: syncState.pendingCount > 0 ? `Не отправлено: ${syncState.pendingCount}` : 'Обновить данные из облака',
        icon: RefreshCw,
        run: () => void triggerSync(false),
      },
    ],
    [modules.wholesaleStroy, setPage, setQuickModal, syncState.pendingCount, triggerSync]
  );

  const matchedProducts = useMemo(() => {
    if (!q) return products.slice(0, 4);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.aliases.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [products, q]);

  const matchedCustomers = useMemo(() => {
    if (!q) return customers.slice(0, 3);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [customers, q]);

  const matchedActions = useMemo(() => {
    if (!q) return quickActions;
    return quickActions.filter(
      (a) => a.title.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q)
    );
  }, [quickActions, q]);

  if (!commandOpen) return null;

  return (
    <div className="no-print fixed inset-0 z-[80] flex items-start justify-center pt-[10vh] px-4">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-xs"
        onClick={() => setCommandOpen(false)}
      />
      <div className="relative w-full max-w-2xl dp-card overflow-hidden shadow-2xl">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--line)]">
          <Search className="w-5 h-5 text-[var(--green)] shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCommandOpen(false);
            }}
            placeholder="Ищите товар, клиента, штрихкод или команду..."
            className="flex-1 bg-transparent outline-none text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
          />
          <button
            onClick={() => setCommandOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
          {matchedActions.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Быстрые действия
              </div>
              <div className="space-y-1">
                {matchedActions.map((a) => {
                  const Icon = a.icon;
                  return (
                    <button
                      key={a.id}
                      onClick={() => {
                        setCommandOpen(false);
                        a.run();
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-[var(--green-soft)] text-left transition-colors cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-center text-[var(--green)] shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold truncate">{a.title}</div>
                        <div className="text-xs text-[var(--ink-muted)] truncate">{a.sub}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[var(--ink-muted)]" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchedProducts.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Товары на складе ({products.length})
              </div>
              <div className="space-y-1">
                {matchedProducts.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setCommandOpen(false);
                      setPage('stock', { itemId: p.id });
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[var(--surface-hover)] text-left cursor-pointer"
                  >
                    <Boxes className="w-4 h-4 text-[var(--green)] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{p.name}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {p.sku} · Остаток: {p.stock} {p.unit}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-sm font-bold">{formatMoney(p.retailPrice)}</div>
                      {p.wholesalePrice > 0 && (
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          Опт: {formatMoney(p.wholesalePrice)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedCustomers.length > 0 && (
            <div>
              <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Клиенты ({customers.length}) · Поставщики ({suppliers.length})
              </div>
              <div className="space-y-1">
                {matchedCustomers.map((c) => {
                  const ledger = computeCustomerLedger(c, transactions, settings.fxRates);
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        setCommandOpen(false);
                        setPage('customers', { tab: 'customers', itemId: c.id });
                      }}
                      className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[var(--surface-hover)] text-left cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-[var(--green)] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{c.name}</div>
                        <div className="text-xs text-[var(--ink-muted)]">{c.phone || c.address || 'Без телефона'}</div>
                      </div>
                      <div
                        className={`text-sm font-bold tabular-nums ${
                          ledger.balance > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--success-ink)]'
                        }`}
                      >
                        {ledger.balance > 0
                          ? `Долг: ${formatMoney(ledger.balance, c.currency)}`
                          : 'Нет долга'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
