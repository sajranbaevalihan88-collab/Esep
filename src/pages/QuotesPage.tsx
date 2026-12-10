import React, { useState } from 'react';
import { ArrowRight, Calculator, Plus, Printer, Trash2, Weight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity, softDeleteEntity } from '../db/database';
import type { Quote } from '../types/domain';
import { formatDateRu, formatMoney, formatNumber } from '../utils/finance';

export function QuotesPage() {
  const { quotes, currentStaff, setPage, setPosPrefill, setPrintPayload, notify } = useApp();
  const [filter, setFilter] = useState<'all' | Quote['status']>('all');

  const filtered = quotes
    .filter((q) => (filter === 'all' ? true : q.status === filter))
    .sort((a, b) => b.date.localeCompare(a.date));

  const convertToSale = (q: Quote) => {
    setPosPrefill({ quoteId: q.id });
    setPage('pos');
    notify(`Смета ${q.number} загружена в Кассу — проверьте оплату и проведите продажу!`, 'info');
  };

  const statusBadge = (s: Quote['status']) => {
    switch (s) {
      case 'converted':
        return { label: 'Переведена в продажу', cls: 'bg-[var(--success-bg)] text-[var(--success-ink)]' };
      case 'sent':
        return { label: 'Отправлена клиенту', cls: 'bg-[var(--green-soft)] text-[var(--green)]' };
      case 'cancelled':
        return { label: 'Отменена', cls: 'bg-[var(--danger-bg)] text-[var(--danger-ink)]' };
      default:
        return { label: 'Черновик', cls: 'bg-[var(--surface-soft)] text-[var(--ink-muted)]' };
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Сметы и Коммерческие предложения (КП)</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            Рассчитывайте заказы прорабам и клиентам без списания со склада — и превращайте в продажу в 1 клик
          </p>
        </div>
        <button
          onClick={() => setPage('pos')}
          className="px-4 py-2.5 dp-btn-primary text-sm flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Собрать новую смету в Кассе
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: `Все (${quotes.length})` },
            { id: 'sent', label: 'Активные' },
            { id: 'converted', label: 'Проданные' },
            { id: 'cancelled', label: 'Отменённые' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
              filter === tab.id
                ? 'bg-[var(--green)] text-white'
                : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="dp-card p-10 text-center space-y-3">
          <Calculator className="w-10 h-10 text-[var(--green)] mx-auto opacity-70" />
          <div className="font-bold">Смет пока нет</div>
          <p className="text-xs text-[var(--ink-muted)] max-w-md mx-auto">
            Откройте «Касса / Продажа», добавьте нужные стройматериалы и нажмите «В смету» — клиент получит красивое КП в PDF или WhatsApp.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((q) => {
            const st = statusBadge(q.status);
            return (
              <div key={q.id} className="dp-card p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--line)]">
                          {q.number}
                        </span>
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <h3 className="font-bold text-base mt-1.5">{q.title}</h3>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {q.customerName} {q.branchName ? `· ${q.branchName}` : ''} · от {formatDateRu(q.date)}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-lg font-extrabold text-[var(--green)]">{formatMoney(q.total)}</div>
                      {q.totalWeightKg > 0 && (
                        <div className="text-[11px] text-[var(--ink-muted)] flex items-center justify-end gap-1">
                          <Weight className="w-3 h-3" /> {formatNumber(q.totalWeightKg, 1)} кг
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Items preview */}
                  <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-1 text-xs">
                    {q.items.slice(0, 4).map((it) => (
                      <div key={it.id} className="flex justify-between gap-2">
                        <span className="truncate">{it.name}</span>
                        <span className="tabular-nums shrink-0 font-medium">
                          {formatNumber(it.qty)} {it.unit} × {formatMoney(it.unitPrice)}
                        </span>
                      </div>
                    ))}
                    {q.items.length > 4 && (
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        + ещё {q.items.length - 4} позиций...
                      </div>
                    )}
                  </div>

                  {q.notes && <p className="text-xs text-[var(--ink-soft)]">{q.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setPrintPayload({ kind: 'quote', quote: q })}
                      className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" /> PDF / WhatsApp
                    </button>
                    {q.status !== 'cancelled' && q.status !== 'converted' && (
                      <button
                        onClick={() =>
                          void saveEntity('quotes', { ...q, status: 'cancelled' }).then(() =>
                            notify(`Смета ${q.number} отменена`, 'info')
                          )
                        }
                        className="p-1.5 rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer"
                        title="Отменить смету"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    {q.status === 'cancelled' && (
                      <button
                        onClick={() =>
                          void softDeleteEntity('quotes', q.id, {
                            actorName: currentStaff.name,
                            actorRole: currentStaff.role,
                            summary: `Удалена смета ${q.number}`,
                          })
                        }
                        className="p-1.5 rounded-lg hover:bg-[var(--danger-bg)] text-[var(--danger-ink)] cursor-pointer"
                        title="Удалить"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {q.status !== 'converted' && q.status !== 'cancelled' && (
                    <button
                      onClick={() => convertToSale(q)}
                      className="px-4 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
                    >
                      Оформить продажу <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
