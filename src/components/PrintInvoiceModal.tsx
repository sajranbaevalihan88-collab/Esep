import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { MessageCircle, Printer, Receipt, FileText, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildWhatsAppUrl,
  computeCustomerLedger,
  extractFirstName,
  fillMessageTemplate,
  formatDateRu,
  formatMoney,
  formatNumber,
  PAYMENT_METHOD_LABELS,
} from '../utils/finance';

export function PrintInvoiceModal() {
  const { printPayload, setPrintPayload, settings, customers, transactions } = useApp();
  const [format, setFormat] = useState<'a4' | 'receipt'>('a4');
  const [qrSvgUrl, setQrSvgUrl] = useState<string>('');

  useEffect(() => {
    if (printPayload?.kind === 'transaction' && printPayload.format) {
      setFormat(printPayload.format);
    } else {
      setFormat('a4');
    }
  }, [printPayload]);

  useEffect(() => {
    if (!printPayload) return;
    if (settings.paymentDetails.qrDataUrl) {
      setQrSvgUrl(settings.paymentDetails.qrDataUrl);
      return;
    }
    const qrText =
      settings.paymentDetails.mbank ||
      settings.paymentDetails.odengi ||
      `${settings.storeName} · ${settings.phone}`;
    QRCode.toDataURL(qrText, { width: 140, margin: 1 })
      .then((url) => setQrSvgUrl(url))
      .catch(() => setQrSvgUrl(''));
  }, [printPayload, settings]);

  if (!printPayload) return null;

  const renderTransaction = () => {
    if (printPayload.kind !== 'transaction') return null;
    const tx = printPayload.tx;
    const customer = tx.customerId ? customers.find((c) => c.id === tx.customerId) : undefined;
    const ledger = customer ? computeCustomerLedger(customer, transactions, settings.fxRates) : null;

    const waText = fillMessageTemplate(settings.invoiceSettings.whatsappSaleTemplate, {
      клиент: extractFirstName(tx.customerName || 'Покупатель'),
      номер: tx.number,
      дата: formatDateRu(tx.date, true),
      магазин: settings.storeName,
      сумма: formatMoney(tx.total, tx.currency),
      оплачено: formatMoney(tx.paidAmount, tx.currency),
      долг: ledger ? formatMoney(Math.max(0, ledger.balance), customer?.currency || 'KGS') : '0 сом',
      mbank: settings.paymentDetails.mbank || settings.phone,
    });

    const isReceipt = format === 'receipt';

    return (
      <>
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--line)] bg-[var(--surface-soft)]">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setFormat('a4')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                !isReceipt ? 'bg-[var(--green)] text-white' : 'dp-btn-secondary'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Накладная A4
            </button>
            <button
              onClick={() => setFormat('receipt')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                isReceipt ? 'bg-[var(--green)] text-white' : 'dp-btn-secondary'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Чек 80мм
            </button>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={buildWhatsAppUrl(customer?.phone || '', waText)}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-[#25d366] text-white text-xs font-bold flex items-center gap-1.5 hover:brightness-95"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Отправить в WhatsApp
            </a>
            <button
              onClick={() => window.print()}
              className="px-3.5 py-1.5 dp-btn-primary text-xs flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Печать / PDF
            </button>
            <button
              onClick={() => setPrintPayload(null)}
              className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div className="p-5 overflow-y-auto max-h-[82vh] bg-[#e9ece7] flex justify-center items-start">
          <div
            className={`dp-print-sheet bg-white text-[#111] shadow-lg rounded-lg h-fit ${
              isReceipt ? 'w-[310px] p-4 pb-6 text-[12px] font-mono' : 'w-full max-w-[780px] p-8 text-[13px]'
            }`}
          >
            {/* Header */}
            <div className={`flex ${isReceipt ? 'flex-col text-center' : 'justify-between items-start'} border-b border-gray-300 pb-4 mb-4`}>
              <div>
                <div className={`font-extrabold ${isReceipt ? 'text-base' : 'text-xl'} text-[#0f172a]`}>
                  {settings.storeName}
                </div>
                {settings.address && <div className="text-gray-600 text-xs mt-0.5">{settings.address}</div>}
                {settings.phone && <div className="text-gray-600 text-xs">Тел: {settings.phone}</div>}
              </div>
              <div className={isReceipt ? 'mt-2' : 'text-right'}>
                <div className="font-bold text-base">
                  {tx.type === 'sale'
                    ? 'РАСХОДНАЯ НАКЛАДНАЯ'
                    : tx.type === 'payment_in'
                      ? 'КВИТАНЦИЯ ОБ ОПЛАТЕ'
                      : tx.type === 'purchase'
                        ? 'ПРИХОДНАЯ НАКЛАДНАЯ'
                        : tx.type === 'return_customer'
                          ? 'ВОЗВРАТ ОТ КЛИЕНТА'
                          : tx.type === 'return_supplier'
                            ? 'ВОЗВРАТ ПОСТАВЩИКУ'
                            : 'ДОКУМЕНТ'}{' '}
                  № {tx.number}
                </div>
                <div className="text-xs text-gray-600 mt-0.5">Дата: {formatDateRu(tx.date, true)}</div>
                <div className="text-xs text-gray-600">Продавец: {tx.staffName}</div>
              </div>
            </div>

            {/* Client info */}
            <div className="mb-4 text-xs space-y-1 bg-gray-50 p-3 rounded border border-gray-200">
              <div>
                <span className="text-gray-500">Контрагент: </span>
                <span className="font-bold">{tx.customerName || tx.supplierName || 'Розничный покупатель'}</span>
                {tx.branchName && <span className="text-gray-600"> · Объект: {tx.branchName}</span>}
              </div>
              {settings.invoiceSettings.showAddress && customer?.address && (
                <div>
                  <span className="text-gray-500">Адрес: </span>
                  <span>{customer.address}</span>
                </div>
              )}
              {customer?.phone && (
                <div>
                  <span className="text-gray-500">Телефон: </span>
                  <span>{customer.phone}</span>
                </div>
              )}
            </div>

            {/* Items table */}
            {tx.items.length > 0 && (
              <table className="w-full border-collapse mb-4">
                <thead>
                  <tr className="border-b-2 border-gray-300 text-left text-[11px] uppercase text-gray-600">
                    <th className="py-1.5 pr-2">№</th>
                    <th className="py-1.5 pr-2">Товар</th>
                    <th className="py-1.5 text-right pr-2">Кол-во</th>
                    {!isReceipt && <th className="py-1.5 text-right pr-2">Цена</th>}
                    <th className="py-1.5 text-right">Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {tx.items.map((item, idx) => (
                    <tr key={item.id} className="border-b border-gray-200">
                      <td className="py-1.5 pr-2 text-gray-500">{idx + 1}</td>
                      <td className="py-1.5 pr-2">
                        <div className="font-medium">{item.name}</div>
                        {item.deliveredQty !== undefined && item.deliveredQty < item.qty && (
                          <div className="text-[10px] text-amber-700">
                            Выдано: {item.deliveredQty} · На хранении: {item.qty - item.deliveredQty} {item.unit}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 text-right pr-2 tabular-nums whitespace-nowrap">
                        {formatNumber(item.qty)} {item.unit}
                      </td>
                      {!isReceipt && (
                        <td className="py-1.5 text-right pr-2 tabular-nums whitespace-nowrap">
                          {formatMoney(item.unitPrice, tx.currency)}
                        </td>
                      )}
                      <td className="py-1.5 text-right font-semibold tabular-nums whitespace-nowrap">
                        {item.discount > 0 && (
                          <div className="text-[10px] text-gray-400 line-through font-normal">
                            {formatMoney(item.qty * item.unitPrice, tx.currency)}
                          </div>
                        )}
                        {formatMoney(item.total, tx.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {/* Totals & Payment */}
            <div className="flex flex-col sm:flex-row justify-between gap-4 border-t-2 border-gray-300 pt-3">
              <div className="text-xs space-y-1">
                {settings.invoiceSettings.showWeight && tx.totalWeightKg > 0 && (
                  <div>
                    Общий вес груза: <strong>{formatNumber(tx.totalWeightKg, 1)} кг</strong>
                  </div>
                )}
                {tx.payments.length > 0 && (
                  <div>
                    Оплата:{' '}
                    {tx.payments
                      .map((p) => `${PAYMENT_METHOD_LABELS[p.method]?.short || p.method}: ${formatMoney(p.amount, p.method === 'usd_cash' ? 'USD' : tx.currency)}`)
                      .join(', ')}
                  </div>
                )}
                {tx.notes && <div className="text-gray-600">Комментарий: {tx.notes}</div>}
                {settings.paymentDetails.mbank && (
                  <div className="pt-1 text-gray-700">
                    MBank: <strong>{settings.paymentDetails.mbank}</strong>
                  </div>
                )}
              </div>

              <div className="text-right space-y-1 min-w-[200px] tabular-nums">
                {tx.discount > 0 && (
                  <>
                    <div className="text-xs text-gray-400 line-through">
                      {formatMoney(tx.subtotal, tx.currency)}
                    </div>
                    <div className="text-xs text-gray-600">
                      Скидка: −{formatMoney(tx.discount, tx.currency)}
                    </div>
                  </>
                )}
                <div className="text-base font-extrabold">
                  ИТОГО: {formatMoney(tx.total, tx.currency)}
                </div>
                <div className="text-xs text-emerald-700 font-semibold">
                  Оплачено: {formatMoney(tx.paidAmount, tx.currency)}
                </div>
                {tx.debtDelta > 0 && (
                  <div className="text-xs text-red-700 font-bold">
                    В долг по документу: {formatMoney(tx.debtDelta, tx.currency)}
                  </div>
                )}
                {settings.invoiceSettings.showDebtAfter && ledger && (
                  <div className="text-xs pt-1 border-t border-gray-200 font-bold">
                    Общий долг клиента: {formatMoney(Math.max(0, ledger.balance), customer?.currency || 'KGS')}
                  </div>
                )}
              </div>
            </div>

            {/* QR & Signatures */}
            {!isReceipt ? (
              <div className="mt-6 pt-4 border-t border-gray-200 flex items-end justify-between gap-4">
                <div className="space-y-4 text-xs">
                  <div>Отпустил ({settings.invoiceSettings.sellerSignature || tx.staffName}): ______________________</div>
                  <div>Получил ({tx.customerName || 'Покупатель'}): ______________________</div>
                </div>
                {settings.invoiceSettings.showQr && qrSvgUrl && (
                  <div className="text-center">
                    <img src={qrSvgUrl} alt="QR оплаты" className="w-24 h-24 object-contain mx-auto border border-gray-200 rounded bg-white p-0.5" />
                    <div className="text-[10px] text-gray-500 mt-1">Оплата по QR</div>
                  </div>
                )}
              </div>
            ) : (
              settings.invoiceSettings.showQr &&
              qrSvgUrl && (
                <div className="mt-4 pt-3 border-t border-dashed border-gray-300 text-center">
                  <img src={qrSvgUrl} alt="QR оплаты" className="w-28 h-28 object-contain mx-auto border border-gray-200 rounded bg-white p-0.5" />
                  <div className="text-[10px] text-gray-600 mt-1">Оплата по QR</div>
                </div>
              )
            )}

            <div className="mt-4 text-center text-[10px] text-gray-400">
              Сформировано в Esep · Спасибо за сотрудничество!
            </div>
          </div>
        </div>
      </>
    );
  };

  const renderQuote = () => {
    if (printPayload.kind !== 'quote') return null;
    const q = printPayload.quote;
    const customer = q.customerId ? customers.find((c) => c.id === q.customerId) : undefined;
    const waText = `Салам, ${q.customerName}! Смета / КП ${q.number} («${q.title}») от ${settings.storeName}.\nПозиций: ${q.items.length}\nИтого: ${formatMoney(q.total)}\nОбщий вес: ${formatNumber(q.totalWeightKg, 1)} кг\nДействует до: ${q.validUntil}\n${q.notes}`;

    return (
      <>
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-[var(--line)] bg-[var(--surface-soft)]">
          <div className="font-bold text-sm">Коммерческое предложение / Смета {q.number}</div>
          <div className="flex items-center gap-2">
            <a
              href={buildWhatsAppUrl(customer?.phone || '', waText)}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-[#25d366] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
            <button onClick={() => window.print()} className="px-3.5 py-1.5 dp-btn-primary text-xs flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              Печать / PDF
            </button>
            <button onClick={() => setPrintPayload(null)} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-5 overflow-y-auto max-h-[82vh] bg-[#e9ece7] flex justify-center">
          <div className="dp-print-sheet bg-white text-[#111] shadow-lg rounded-lg w-full max-w-[780px] p-8 text-[13px]">
            <div className="flex justify-between items-start border-b border-gray-300 pb-4 mb-4">
              <div>
                <div className="text-xl font-extrabold text-[#0f172a]">{settings.storeName}</div>
                <div className="text-xs text-gray-600">{settings.address} · {settings.phone}</div>
              </div>
              <div className="text-right">
                <div className="font-bold text-base">СМЕТА / КП № {q.number}</div>
                <div className="text-xs text-gray-600">От {formatDateRu(q.date)} · Действует до {q.validUntil}</div>
              </div>
            </div>
            <div className="mb-4 p-3 rounded bg-gray-50 border border-gray-200 text-xs">
              <div className="font-bold text-sm mb-1">{q.title}</div>
              <div>Клиент: <strong>{q.customerName}</strong> {q.branchName ? `· Объект: ${q.branchName}` : ''}</div>
            </div>
            <table className="w-full border-collapse mb-4">
              <thead>
                <tr className="border-b-2 border-gray-300 text-left text-[11px] uppercase text-gray-600">
                  <th className="py-1.5">№</th>
                  <th className="py-1.5">Наименование</th>
                  <th className="py-1.5 text-right">Кол-во</th>
                  <th className="py-1.5 text-right">Цена</th>
                  <th className="py-1.5 text-right">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {q.items.map((it, i) => (
                  <tr key={it.id} className="border-b border-gray-200">
                    <td className="py-1.5 text-gray-500">{i + 1}</td>
                    <td className="py-1.5 font-medium">{it.name}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatNumber(it.qty)} {it.unit}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatMoney(it.unitPrice)}</td>
                    <td className="py-1.5 text-right font-semibold tabular-nums">{formatMoney(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-between items-start border-t-2 border-gray-300 pt-3">
              <div className="text-xs text-gray-600 max-w-md">
                {q.totalWeightKg > 0 && <div>Расчётный вес груза: <strong>{formatNumber(q.totalWeightKg, 1)} кг</strong></div>}
                {q.notes && <div className="mt-1">{q.notes}</div>}
              </div>
              <div className="text-right tabular-nums">
                {q.discount > 0 && <div className="text-xs text-gray-600">Скидка: −{formatMoney(q.discount)}</div>}
                <div className="text-lg font-extrabold text-[#1d4ed8]">ИТОГО: {formatMoney(q.total)}</div>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  };

  const renderStatement = () => {
    if (printPayload.kind !== 'statement') return null;
    const c = printPayload.customer;
    const ledger = computeCustomerLedger(c, transactions, settings.fxRates);
    const waText = `Акт сверки (${settings.storeName}) · Клиент: ${c.name}\nВсего покупок: ${formatMoney(ledger.totalSales, c.currency)}\nВсего оплачено: ${formatMoney(ledger.totalPaid, c.currency)}\nТекущий остаток долга: ${formatMoney(ledger.balance, c.currency)}\nMBank: ${settings.paymentDetails.mbank}`;

    return (
      <>
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-[var(--line)] bg-[var(--surface-soft)]">
          <div className="font-bold text-sm">Акт сверки · {c.name}</div>
          <div className="flex items-center gap-2">
            <a
              href={buildWhatsAppUrl(c.phone, waText)}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-[#25d366] text-white text-xs font-bold flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Отправить в WhatsApp
            </a>
            <button onClick={() => window.print()} className="px-3.5 py-1.5 dp-btn-primary text-xs flex items-center gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              Печать / PDF
            </button>
            <button onClick={() => setPrintPayload(null)} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-5 overflow-y-auto max-h-[82vh] bg-[#e9ece7] flex justify-center">
          <div className="dp-print-sheet bg-white text-[#111] shadow-lg rounded-lg w-full max-w-[780px] p-8 text-[13px]">
            <div className="flex justify-between border-b border-gray-300 pb-4 mb-4">
              <div>
                <div className="text-xl font-extrabold text-[#0f172a]">{settings.storeName}</div>
                <div className="text-xs text-gray-600">{settings.phone}</div>
              </div>
              <div className="text-right">
                <div className="font-bold text-base">АКТ СВЕРКИ ВЗАИМОРАСЧЁТОВ</div>
                <div className="text-xs text-gray-600">Клиент: {c.name} · {c.phone}</div>
              </div>
            </div>
            <table className="w-full border-collapse mb-4 text-xs">
              <thead>
                <tr className="border-b-2 border-gray-300 text-left uppercase text-gray-600">
                  <th className="py-1.5">Дата</th>
                  <th className="py-1.5">Документ</th>
                  <th className="py-1.5 text-right">Сумма</th>
                  <th className="py-1.5 text-right">Изм. долга</th>
                  <th className="py-1.5 text-right">Остаток долга</th>
                </tr>
              </thead>
              <tbody>
                {[...ledger.history].reverse().map((row) => (
                  <tr key={row.tx.id} className="border-b border-gray-200">
                    <td className="py-1.5">{formatDateRu(row.tx.date)}</td>
                    <td className="py-1.5">
                      {row.tx.number} (
                      {row.tx.type === 'sale'
                        ? 'Продажа'
                        : row.tx.type === 'payment_in'
                          ? 'Оплата'
                          : row.tx.type === 'return_customer'
                            ? 'Возврат'
                            : 'Корректировка'}
                      )
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{formatMoney(row.tx.total, c.currency)}</td>
                    <td className="py-1.5 text-right tabular-nums">{row.delta > 0 ? '+' : ''}{formatMoney(row.delta, c.currency)}</td>
                    <td className="py-1.5 text-right font-bold tabular-nums">{formatMoney(row.balanceAfter, c.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right font-extrabold text-base border-t-2 border-gray-300 pt-3">
              ИТОГО ДОЛГ НА СЕГОДНЯ: {formatMoney(ledger.balance, c.currency)}
            </div>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="dp-print-overlay fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-xs">
      <div className="w-full max-w-4xl dp-card overflow-hidden shadow-2xl">
        {renderTransaction()}
        {renderQuote()}
        {renderStatement()}
      </div>
    </div>
  );
}
