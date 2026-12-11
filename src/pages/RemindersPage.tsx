import React, { useMemo } from 'react';
import { AlertTriangle, BellRing, CreditCard, MessageCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildWhatsAppUrl,
  computeCustomerLedger,
  extractFirstName,
  fillMessageTemplate,
  formatMoney,
} from '../utils/finance';

export function RemindersPage() {
  const { customers, transactions, settings, setQuickModal } = useApp();

  const debtors = useMemo(() => {
    return customers
      .map((c) => ({
        customer: c,
        ...computeCustomerLedger(c, transactions, settings.fxRates),
      }))
      .filter((r) => r.balance > 0)
      .sort((a, b) => {
        if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
        return b.balanceKgs - a.balanceKgs;
      });
  }, [customers, transactions, settings.fxRates]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Напоминания о долгах</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          Просроченные клиенты показаны первыми · Готовое вежливое сообщение с реквизитами MBank в 1 нажатие
        </p>
      </div>

      {debtors.length === 0 ? (
        <div className="dp-card p-10 text-center space-y-2">
          <BellRing className="w-10 h-10 text-[var(--green)] mx-auto opacity-60" />
          <div className="font-bold">Должников нет — все клиенты в расчёте!</div>
        </div>
      ) : (
        <div className="space-y-3">
          {debtors.map((d) => {
            const msg = fillMessageTemplate(settings.invoiceSettings.whatsappDebtTemplate, {
              клиент: extractFirstName(d.customer.name),
              магазин: settings.storeName,
              долг: formatMoney(d.balance, d.customer.currency),
              mbank: settings.paymentDetails.mbank || settings.phone,
            });
            return (
              <div key={d.customer.id} className="dp-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {d.customer.photoDataUrl && (
                      <img
                        src={d.customer.photoDataUrl}
                        alt=""
                        className="w-8 h-8 rounded-full object-cover border border-[var(--line)] shrink-0"
                      />
                    )}
                    <h3 className="font-bold text-base">{d.customer.name}</h3>
                    {d.isOverdue && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--danger-bg)] text-[var(--danger-ink)] flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> Просрочка {d.overdueDays} дн.
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    {d.customer.phone || 'Телефон не указан (можно выбрать чат в WhatsApp)'}
                    {d.customer.dueDate ? ` · Срок был: ${d.customer.dueDate}` : ''}
                  </div>
                  <p className="text-xs text-[var(--ink-soft)] bg-[var(--surface-soft)] border border-[var(--line)] rounded-lg px-3 py-2 mt-2 max-w-2xl whitespace-pre-line">
                    {msg}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <div className="text-xl font-extrabold text-[var(--danger-ink)] tabular-nums">
                    {formatMoney(d.balance, d.customer.currency)}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setQuickModal({ kind: 'payment_in', customerId: d.customer.id })}
                      className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                    >
                      <CreditCard className="w-3.5 h-3.5 text-[var(--green)]" /> Оплатил
                    </button>
                    <a
                      href={buildWhatsAppUrl(d.customer.phone, msg)}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 rounded-xl bg-[#25d366] text-white text-xs font-bold flex items-center gap-1.5 hover:brightness-95"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {d.customer.phone ? 'Отправить в WhatsApp' : 'Выбрать чат в WhatsApp'}
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
