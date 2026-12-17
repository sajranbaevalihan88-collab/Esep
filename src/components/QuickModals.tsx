import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useApp, type PurchasePrefillItem } from '../context/AppContext';
import { createTransactionAtomic, nextDocNumber, saveEntity } from '../db/database';
import { compressImageFile } from '../utils/image';
import { SmartScanModal } from './SmartScanModal';
import type {
  Currency,
  Customer,
  LineItem,
  PaymentMethod,
  Supplier,
  Transaction,
} from '../types/domain';
import {
  calcLineItem,
  computeCustomerLedger,
  computeSupplierLedger,
  computeWalletBalances,
  convertCurrency,
  formatDateRu,
  formatMoney,
  formatNumber,
  fromKgs,
  getFxRate,
  getProductCostKgs,
  nowLocalIso,
  PAYMENT_METHOD_LABELS,
  todayIsoDate,
  toKgs,
  uid,
} from '../utils/finance';
import { ROLE_PRESETS } from '../db/seed';

const ALL_WALLET_ORDER: PaymentMethod[] = ['cash', 'mbank', 'optima', 'odengi', 'card', 'usd_cash'];

function getSelectableWallets(
  activeWallets: PaymentMethod[],
  balances?: Record<PaymentMethod, number>,
  includeNonZero = false,
  allowUsd = true
): PaymentMethod[] {
  const set = new Set<PaymentMethod>(['cash']);
  for (const w of activeWallets) {
    if (w === 'usd_cash' && !allowUsd) continue;
    set.add(w);
  }
  if (includeNonZero && balances) {
    for (const w of ALL_WALLET_ORDER) {
      if (w === 'usd_cash' && !allowUsd) continue;
      if (Math.abs(balances[w] || 0) > 0.005) set.add(w);
    }
  }
  return ALL_WALLET_ORDER.filter((w) => set.has(w));
}

export function QuickModals() {
  const {
    quickModal,
    setQuickModal,
    staff,
    currentStaff,
    switchStaff,
    notify,
  } = useApp();

  if (!quickModal) return null;

  const isWide =
    quickModal.kind === 'notebook_import' ||
    quickModal.kind === 'return_items' ||
    quickModal.kind === 'smart_scan';

  return (
    <div className="no-print fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 backdrop-blur-xs">
      <div
        className={`w-full ${
          isWide ? 'sm:max-w-3xl' : 'sm:max-w-xl'
        } dp-card rounded-b-none sm:rounded-b-2xl rounded-t-2xl overflow-hidden shadow-2xl max-h-[94dvh] sm:max-h-[92vh] flex flex-col`}
      >
        {quickModal.kind === 'smart_scan' && (
          <SmartScanModal
            initialMode={quickModal.initialMode}
            initialNotebookKind={quickModal.notebookKind}
            initialDocumentId={quickModal.documentId}
            onClose={() => setQuickModal(null)}
          />
        )}
        {quickModal.kind === 'payment_in' && (
          <PaymentInForm initialCustomerId={quickModal.customerId} onClose={() => setQuickModal(null)} />
        )}
        {quickModal.kind === 'payment_out' && (
          <PaymentOutForm initialSupplierId={quickModal.supplierId} onClose={() => setQuickModal(null)} />
        )}
        {quickModal.kind === 'expense' && (
          <ExpenseForm
            documentId={quickModal.documentId}
            prefillAmount={quickModal.prefillAmount}
            prefillCategory={quickModal.prefillCategory}
            prefillDate={quickModal.prefillDate}
            prefillNote={quickModal.prefillNote}
            prefillPhoto={quickModal.prefillPhoto}
            onClose={() => setQuickModal(null)}
          />
        )}
        {quickModal.kind === 'transfer' && <TransferForm onClose={() => setQuickModal(null)} />}
        {quickModal.kind === 'withdrawal' && <WithdrawalForm onClose={() => setQuickModal(null)} />}
        {quickModal.kind === 'purchase' && (
          <PurchaseModal
            initialSupplierId={quickModal.supplierId}
            prefillItems={quickModal.prefillItems}
            documentId={quickModal.documentId}
            onClose={() => setQuickModal(null)}
          />
        )}
        {quickModal.kind === 'adjustment' && (
          <AdjustmentForm initialCustomerId={quickModal.customerId} onClose={() => setQuickModal(null)} />
        )}
        {quickModal.kind === 'return_items' && (
          <ReturnItemsModal
            mode={quickModal.mode}
            initialCustomerId={quickModal.customerId}
            initialSupplierId={quickModal.supplierId}
            onClose={() => setQuickModal(null)}
          />
        )}
        {quickModal.kind === 'notebook_import' && (
          <NotebookImportModal
            initialMode={quickModal.kindMode}
            onClose={() => setQuickModal(null)}
          />
        )}
        {quickModal.kind === 'staff_switch' && (
          <StaffPinSwitcher
            staff={staff}
            currentStaffId={currentStaff.id}
            onSwitch={(id) => {
              switchStaff(id);
              const s = staff.find((x) => x.id === id);
              notify(`Активный сотрудник: ${s?.name}`, 'info');
              setQuickModal(null);
            }}
            onClose={() => setQuickModal(null)}
          />
        )}
      </div>
    </div>
  );
}

function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
      <div>
        <h3 className="font-bold text-base">{title}</h3>
        {subtitle && <p className="text-xs text-[var(--ink-muted)] mt-0.5">{subtitle}</p>}
      </div>
      <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}

function PaymentInForm({ initialCustomerId, onClose }: { initialCustomerId?: string; onClose: () => void }) {
  const { customers, transactions, settings, activeWallets, modules, currentStaff, notify, setPrintPayload } = useApp();
  const [customerId, setCustomerId] = useState(initialCustomerId || customers[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [dateTime, setDateTime] = useState(() => nowLocalIso().slice(0, 16));
  const [notes, setNotes] = useState('');

  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, undefined, false, modules.multiCurrency),
    [activeWallets, modules.multiCurrency]
  );

  const selected = customers.find((c) => c.id === customerId);
  const ledger = selected ? computeCustomerLedger(selected, transactions, settings.fxRates) : null;

  const duplicateRefTx = useMemo(() => {
    const q = reference.trim().toLowerCase();
    if (q.length < 3) return null;
    return (
      transactions.find(
        (t) =>
          !t.deletedAt &&
          !t.voided &&
          t.payments.some((p) => (p.reference || '').trim().toLowerCase() === q)
      ) || null
    );
  }, [reference, transactions]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!selected || !num || num <= 0) {
      notify('Выберите клиента и укажите сумму оплаты', 'error');
      return;
    }
    const rate = getFxRate(selected.currency, settings.fxRates);
    const totalKgs = Math.round(num * rate);
    const effectiveDate = dateTime && dateTime.length >= 16 ? `${dateTime.slice(0, 16)}:00` : nowLocalIso();
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('ОП'),
      type: 'payment_in',
      date: effectiveDate,
      customerId: selected.id,
      customerName: selected.name,
      currency: selected.currency,
      fxRate: rate,
      items: [],
      subtotal: num,
      discount: 0,
      total: num,
      totalKgs,
      paidAmount: num,
      paidKgs: totalKgs,
      debtDelta: -num,
      payments: [{ method, amount: num, reference: reference.trim() || undefined }],
      totalCostKgs: 0,
      totalWeightKg: 0,
      notes: notes.trim(),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    const saved = await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Принята оплата ${formatMoney(num, selected.currency)} от ${selected.name}`);
    onClose();
    setPrintPayload({ kind: 'transaction', tx: saved, format: 'receipt' });
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader title="Принять оплату от клиента" subtitle="Долг уменьшится автоматически, квитанция готова для WhatsApp" onClose={onClose} />
      <div className="p-5 space-y-4 overflow-y-auto">
        <div>
          <label className="block text-xs font-semibold mb-1.5">Клиент</label>
          <select className="dp-input" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
            <option value="">— Выберите клиента —</option>
            {customers.map((c) => {
              const bal = computeCustomerLedger(c, transactions, settings.fxRates).balance;
              return (
                <option key={c.id} value={c.id}>
                  {c.name} {bal > 0 ? `(Долг: ${formatMoney(bal, c.currency)})` : '(Нет долга)'}
                </option>
              );
            })}
          </select>
        </div>

        {ledger && (
          <div className="p-3 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] flex items-center justify-between text-xs">
            <span>Текущий долг клиента:</span>
            <div className="flex items-center gap-2">
              <strong className="text-sm tabular-nums">{formatMoney(ledger.balance, selected?.currency)}</strong>
              {ledger.balance > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(ledger.balance))}
                  className="px-2 py-1 rounded-lg bg-[var(--green)] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Весь долг
                </button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">
              Сумма ({selected?.currency || 'KGS'})
            </label>
            <input
              type="number"
              step="any"
              min="0.01"
              className="dp-input text-base font-bold tabular-nums"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Куда поступили деньги</label>
            <select className="dp-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {walletOptions.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m].ru}
                </option>
              ))}
            </select>
          </div>
        </div>

        {method !== 'cash' && method !== 'usd_cash' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold">Номер перевода / чека (для проверки дублей)</label>
            <input className="dp-input" placeholder="Напр. MB-901234" value={reference} onChange={(e) => setReference(e.target.value)} />
            {duplicateRefTx && (
              <div className="p-2.5 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] text-[var(--warn-ink)] text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Такой номер перевода уже использовался в операции <strong>{duplicateRefTx.number}</strong> от{' '}
                  {formatDateRu(duplicateRefTx.date, true)} ({formatMoney(duplicateRefTx.total, duplicateRefTx.currency)}). Проверьте, не дубль ли это!
                </span>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Дата и время</label>
            <input
              type="datetime-local"
              className="dp-input text-xs"
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Комментарий</label>
            <input className="dp-input" placeholder="Необязательно" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">
          Отмена
        </button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm flex items-center gap-1.5">
          <Check className="w-4 h-4" />
          Принять и выдать квитанцию
        </button>
      </div>
    </form>
  );
}

function PaymentOutForm({ initialSupplierId, onClose }: { initialSupplierId?: string; onClose: () => void }) {
  const { suppliers, transactions, settings, activeWallets, modules, currentStaff, notify } = useApp();
  const [supplierId, setSupplierId] = useState(initialSupplierId || suppliers[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [dateTime, setDateTime] = useState(() => nowLocalIso().slice(0, 16));
  const [notes, setNotes] = useState('');

  const selected = suppliers.find((s) => s.id === supplierId);
  const ledger = selected ? computeSupplierLedger(selected, transactions, settings.fxRates) : null;
  const wallets = useMemo(() => computeWalletBalances(settings, transactions), [settings, transactions]);
  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, wallets, true, modules.multiCurrency),
    [activeWallets, wallets, modules.multiCurrency]
  );
  const altWallet = useMemo(
    () => walletOptions.find((m) => m !== 'cash' && m !== 'usd_cash'),
    [walletOptions]
  );

  const numAmount = Number(amount) || 0;
  const rate = selected ? getFxRate(selected.currency, settings.fxRates) : 1;
  const amountInWallet = method === 'usd_cash' && selected?.currency === 'USD' ? numAmount : numAmount * rate;
  const cashWarning = method === 'cash' && amountInWallet > wallets.cash;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || numAmount <= 0) {
      notify('Выберите поставщика и укажите сумму', 'error');
      return;
    }
    const totalKgs = Math.round(numAmount * rate);
    const effectiveDate = dateTime && dateTime.length >= 16 ? `${dateTime.slice(0, 16)}:00` : nowLocalIso();
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('ПЛ'),
      type: 'payment_out',
      date: effectiveDate,
      supplierId: selected.id,
      supplierName: selected.name,
      currency: selected.currency,
      fxRate: rate,
      items: [],
      subtotal: numAmount,
      discount: 0,
      total: numAmount,
      totalKgs,
      paidAmount: numAmount,
      paidKgs: totalKgs,
      debtDelta: -numAmount,
      payments: [{ method, amount: numAmount }],
      totalCostKgs: 0,
      totalWeightKg: 0,
      notes: notes.trim(),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Оплата поставщику ${selected.name}: ${formatMoney(numAmount, selected.currency)}`);
    onClose();
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader title="Оплата поставщику" subtitle="Спишется с выбранного счёта и уменьшит долг поставщику" onClose={onClose} />
      <div className="p-5 space-y-4 overflow-y-auto">
        <div>
          <label className="block text-xs font-semibold mb-1.5">Поставщик</label>
          <select className="dp-input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
            <option value="">— Выберите поставщика —</option>
            {suppliers.map((s) => {
              const bal = computeSupplierLedger(s, transactions, settings.fxRates).balance;
              return (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.currency}) · Долг: {formatMoney(bal, s.currency)}
                </option>
              );
            })}
          </select>
        </div>

        {ledger && (
          <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-between text-xs">
            <span>Наш долг поставщику:</span>
            <div className="flex items-center gap-2">
              <strong className="text-sm tabular-nums">{formatMoney(ledger.balance, selected?.currency)}</strong>
              {ledger.balance > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(ledger.balance))}
                  className="px-2 py-1 rounded-lg bg-[var(--green)] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Закрыть долг
                </button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Сумма ({selected?.currency || 'KGS'})</label>
            <input
              type="number"
              step="any"
              min="0.01"
              className="dp-input text-base font-bold tabular-nums"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Счёт списания</label>
            <select className="dp-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {walletOptions.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m].ru} ({formatMoney(wallets[m], m === 'usd_cash' ? 'USD' : 'KGS')})
                </option>
              ))}
            </select>
          </div>
        </div>

        {cashWarning && (
          <div className="p-3 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] text-[var(--warn-ink)] text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              В наличной кассе сейчас {formatMoney(wallets.cash)}, а сумма оплаты {formatMoney(amountInWallet)}.
              {altWallet && (
                <button
                  type="button"
                  onClick={() => setMethod(altWallet)}
                  className="underline font-bold ml-1 cursor-pointer"
                >
                  Переключить на {PAYMENT_METHOD_LABELS[altWallet].short}?
                </button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Дата и время</label>
            <input type="datetime-local" className="dp-input text-xs" value={dateTime} onChange={(e) => setDateTime(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Комментарий</label>
            <input className="dp-input" placeholder="Например: оплата за партию арматуры" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Записать оплату</button>
      </div>
    </form>
  );
}

function ExpenseForm({
  documentId,
  prefillAmount,
  prefillCategory,
  prefillDate,
  prefillNote,
  prefillPhoto,
  onClose,
}: {
  documentId?: string;
  prefillAmount?: number;
  prefillCategory?: string;
  prefillDate?: string;
  prefillNote?: string;
  prefillPhoto?: string;
  onClose: () => void;
}) {
  const { settings, transactions, activeWallets, modules, updateSettings, currentStaff, notify, setQuickModal } = useApp();
  const [amount, setAmount] = useState(prefillAmount ? String(prefillAmount) : '');
  const [category, setCategory] = useState(
    prefillCategory && settings.expenseCategories.includes(prefillCategory)
      ? prefillCategory
      : settings.expenseCategories[0] || 'Аренда'
  );
  const [customCategory, setCustomCategory] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [dateTime, setDateTime] = useState(() =>
    prefillDate && /^\d{4}-\d{2}-\d{2}$/.test(prefillDate)
      ? `${prefillDate}T12:00`
      : nowLocalIso().slice(0, 16)
  );
  const [notes, setNotes] = useState(prefillNote || '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>(prefillPhoto || '');
  const [compressing, setCompressing] = useState(false);

  const wallets = useMemo(() => computeWalletBalances(settings, transactions), [settings, transactions]);
  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, wallets, true, modules.multiCurrency),
    [activeWallets, wallets, modules.multiCurrency]
  );

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file, { maxDim: 960, quality: 0.78 });
      setPhotoDataUrl(compressed);
    } catch {
      notify('Не удалось обработать фото чека', 'error');
    } finally {
      setCompressing(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!num || num <= 0) {
      notify('Укажите сумму расхода', 'error');
      return;
    }
    let finalCat = category;
    if (category === '__custom__') {
      finalCat = customCategory.trim() || 'Прочее';
      if (!settings.expenseCategories.includes(finalCat)) {
        await updateSettings({ expenseCategories: [...settings.expenseCategories, finalCat] });
      }
    }

    let linkedDocId = documentId;
    if (photoDataUrl && !linkedDocId) {
      const docId = uid('doc');
      await saveEntity('documents', {
        id: docId,
        title: `Чек: ${finalCat} (${formatMoney(num)})`,
        kind: 'receipt',
        imageDataUrl: photoDataUrl,
        ocrStatus: 'linked',
        extractedTotal: num,
        extractedNote: notes,
        date: nowLocalIso(),
        staffName: currentStaff.name,
        createdAt: nowLocalIso(),
        updatedAt: nowLocalIso(),
      });
      linkedDocId = docId;
    }

    const effectiveDate = dateTime && dateTime.length >= 16 ? `${dateTime.slice(0, 16)}:00` : nowLocalIso();
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('РС'),
      type: 'expense',
      date: effectiveDate,
      currency: 'KGS',
      fxRate: 1,
      items: [],
      subtotal: num,
      discount: 0,
      total: num,
      totalKgs: num,
      paidAmount: num,
      paidKgs: num,
      debtDelta: 0,
      payments: [{ method, amount: num }],
      expenseCategory: finalCat,
      totalCostKgs: 0,
      totalWeightKg: 0,
      documentId: linkedDocId,
      notes: notes.trim(),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Расход «${finalCat}» на ${formatMoney(num)} записан`);
    onClose();
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader title="Записать расход" subtitle="Спишется из кассы и учтётся в чистой прибыли" onClose={onClose} />
      <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
        {/* Prominent 1-tap Receipt Photo OCR banner */}
        <button
          type="button"
          onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'receipt' })}
          className="w-full p-3.5 rounded-2xl bg-[var(--green-soft)] border border-[var(--green-border)] hover:brightness-95 text-left flex items-center gap-3 transition cursor-pointer"
        >
          <div className="w-10 h-10 rounded-xl bg-[var(--card)] text-[var(--green)] flex items-center justify-center shrink-0 border border-[var(--green-border)]">
            <Camera className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[var(--ink)]">Заполнить по фото чека</div>
            <div className="text-xs text-[var(--ink-soft)]">
              Сумма, дата и категория определятся автоматически
            </div>
          </div>
        </button>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Сумма расхода, сом</label>
            <input
              type="number"
              step="any"
              min="1"
              className="dp-input py-3 text-xl font-extrabold tabular-nums"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Откуда оплатили</label>
            <select className="dp-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {walletOptions.map((m) => (
                <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].ru}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5">На что потратили?</label>
          <select className="dp-input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {settings.expenseCategories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
            <option value="__custom__">+ Своя категория расхода…</option>
          </select>
          {category === '__custom__' && (
            <input
              className="dp-input mt-2"
              placeholder="Название новой категории"
              value={customCategory}
              onChange={(e) => setCustomCategory(e.target.value)}
              required
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Дата и время</label>
            <input type="datetime-local" className="dp-input text-xs" value={dateTime} onChange={(e) => setDateTime(e.target.value)} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Комментарий</label>
            <input className="dp-input" placeholder="За что именно (необязательно)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[var(--control-border)] hover:bg-[var(--surface-hover)] text-xs font-medium cursor-pointer">
            <Camera className="w-4 h-4 text-[var(--green)]" />
            <span>
              {compressing
                ? 'Сжимаем фото...'
                : photoDataUrl
                  ? 'Фото чека прикреплено (заменить)'
                  : 'Прикрепить фото чека'}
            </span>
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhoto} />
          </label>
          {photoDataUrl && (
            <button
              type="button"
              onClick={() => setPhotoDataUrl('')}
              className="text-xs text-[var(--danger-ink)] hover:underline cursor-pointer"
            >
              Удалить
            </button>
          )}
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Сохранить расход</button>
      </div>
    </form>
  );
}

function TransferForm({ onClose }: { onClose: () => void }) {
  const { settings, transactions, activeWallets, currentStaff, notify } = useApp();
  const wallets = useMemo(() => computeWalletBalances(settings, transactions), [settings, transactions]);
  const transferWallets = useMemo(() => {
    const base = getSelectableWallets(activeWallets, wallets, true, false);
    return base.length >= 2 ? base : (['cash', 'mbank'] as PaymentMethod[]);
  }, [activeWallets, wallets]);
  const [from, setFrom] = useState<PaymentMethod>(() => transferWallets.find((m) => m !== 'cash') || 'mbank');
  const [to, setTo] = useState<PaymentMethod>('cash');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!num || num <= 0 || from === to) {
      notify('Выберите разные счета и сумму больше 0', 'error');
      return;
    }
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('ПРВ'),
      type: 'transfer',
      date: nowLocalIso(),
      currency: 'KGS',
      fxRate: 1,
      items: [],
      subtotal: num,
      discount: 0,
      total: num,
      totalKgs: num,
      paidAmount: num,
      paidKgs: num,
      debtDelta: 0,
      payments: [],
      transferFrom: from,
      transferTo: to,
      totalCostKgs: 0,
      totalWeightKg: 0,
      notes: notes.trim() || `Перевод ${PAYMENT_METHOD_LABELS[from].short} → ${PAYMENT_METHOD_LABELS[to].short}`,
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Перевод ${formatMoney(num)} выполнен`);
    onClose();
  };

  return (
    <form onSubmit={submit}>
      <ModalHeader title="Перевод между счетами" subtitle="Напр. обналичить с MBank в кассу или положить наличные в банк" onClose={onClose} />
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Откуда</label>
            <select className="dp-input" value={from} onChange={(e) => setFrom(e.target.value as PaymentMethod)}>
              {transferWallets.map((m) => (
                <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].short} ({formatMoney(wallets[m])})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Куда</label>
            <select className="dp-input" value={to} onChange={(e) => setTo(e.target.value as PaymentMethod)}>
              {transferWallets.map((m) => (
                <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].short} ({formatMoney(wallets[m])})</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5">Сумма, сом</label>
          <input type="number" min="1" step="any" className="dp-input font-bold text-base" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5">Комментарий</label>
          <input className="dp-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Необязательно" />
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Перевести</button>
      </div>
    </form>
  );
}

function WithdrawalForm({ onClose }: { onClose: () => void }) {
  const { settings, transactions, activeWallets, modules, currentStaff, notify } = useApp();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');

  const wallets = useMemo(() => computeWalletBalances(settings, transactions), [settings, transactions]);
  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, wallets, true, modules.multiCurrency),
    [activeWallets, wallets, modules.multiCurrency]
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!num || num <= 0) return;
    const isUsd = method === 'usd_cash';
    const fxRate = isUsd ? getFxRate('USD', settings.fxRates) : 1;
    const totalKgs = Math.round(num * fxRate);
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('ИНК'),
      type: 'cash_withdrawal',
      date: nowLocalIso(),
      currency: isUsd ? 'USD' : 'KGS',
      fxRate,
      items: [],
      subtotal: num,
      discount: 0,
      total: num,
      totalKgs,
      paidAmount: num,
      paidKgs: totalKgs,
      debtDelta: 0,
      payments: [{ method, amount: num }],
      totalCostKgs: 0,
      totalWeightKg: 0,
      notes: notes.trim() || 'Инкассация / Изъятие владельцем',
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Изъято из кассы: ${formatMoney(num, isUsd ? 'USD' : 'KGS')}`);
    onClose();
  };

  return (
    <form onSubmit={submit}>
      <ModalHeader title="Забрать из кассы (Инкассация)" subtitle="Уменьшает остаток кассы, но НЕ считается расходом магазина" onClose={onClose} />
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1.5">Сумма</label>
            <input type="number" min="1" step="any" className="dp-input font-bold text-base" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Счёт</label>
            <select className="dp-input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {walletOptions.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m].ru} ({formatMoney(wallets[m], m === 'usd_cash' ? 'USD' : 'KGS')})
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5">Комментарий</label>
          <input className="dp-input" placeholder="Например: забрал выручку за день" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Записать изъятие</button>
      </div>
    </form>
  );
}

function AdjustmentForm({ initialCustomerId, onClose }: { initialCustomerId?: string; onClose: () => void }) {
  const { customers, currentStaff, settings, notify } = useApp();
  const [customerId, setCustomerId] = useState(initialCustomerId || customers[0]?.id || '');
  const [kind, setKind] = useState<'discount' | 'debt_add'>('discount');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');

  const selected = customers.find((c) => c.id === customerId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!selected || !num || num <= 0) return;
    const rate = getFxRate(selected.currency, settings.fxRates);
    const delta = kind === 'discount' ? -num : num;
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('КР'),
      type: 'adjustment',
      date: nowLocalIso(),
      customerId: selected.id,
      customerName: selected.name,
      currency: selected.currency,
      fxRate: rate,
      items: [],
      subtotal: num,
      discount: kind === 'discount' ? num : 0,
      total: num,
      totalKgs: Math.round(num * rate),
      paidAmount: 0,
      paidKgs: 0,
      debtDelta: delta,
      payments: [],
      totalCostKgs: 0,
      totalWeightKg: 0,
      notes: notes.trim() || (kind === 'discount' ? 'Скидка / прощение части долга' : 'Корректировка долга (из старой тетради)'),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };
    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(`Корректировка долга для ${selected.name} сохранена`);
    onClose();
  };

  return (
    <form onSubmit={submit}>
      <ModalHeader title="Скидка / Корректировка долга" subtitle="Изменение баланса клиента без движения кассы" onClose={onClose} />
      <div className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-semibold mb-1.5">Клиент</label>
          <select className="dp-input" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.currency})</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setKind('discount')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
              kind === 'discount' ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]' : 'border-[var(--line)]'
            }`}
          >
            − Уменьшить долг (скидка)
          </button>
          <button
            type="button"
            onClick={() => setKind('debt_add')}
            className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
              kind === 'debt_add' ? 'bg-[var(--danger-bg)] border-[var(--danger-ink)] text-[var(--danger-ink)]' : 'border-[var(--line)]'
            }`}
          >
            + Добавить долг (из тетради)
          </button>
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5">Сумма ({selected?.currency || 'KGS'})</label>
          <input type="number" step="any" min="0.01" className="dp-input font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1.5">Причина / Комментарий</label>
          <input className="dp-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Например: скидка за брак или перенос остатка" />
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Сохранить</button>
      </div>
    </form>
  );
}

function PurchaseModal({
  initialSupplierId,
  prefillItems,
  documentId,
  onClose,
}: {
  initialSupplierId?: string;
  prefillItems?: PurchasePrefillItem[];
  documentId?: string;
  onClose: () => void;
}) {
  const { suppliers, products, transactions, settings, activeWallets, modules, currentStaff, notify, setQuickModal } = useApp();
  const [supplierId, setSupplierId] = useState(initialSupplierId || suppliers[0]?.id || '');
  const selectedSup = suppliers.find((s) => s.id === supplierId);
  const [currency, setCurrency] = useState<Currency>(
    modules.multiCurrency ? selectedSup?.currency || 'KGS' : 'KGS'
  );
  const [paidNow, setPaidNow] = useState('0');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [updateCost, setUpdateCost] = useState(true);
  const [dateTime, setDateTime] = useState(() => nowLocalIso().slice(0, 16));
  const [notes, setNotes] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [pickProductId, setPickProductId] = useState(products.find((p) => !p.archived)?.id || '');

  const wallets = useMemo(() => computeWalletBalances(settings, transactions), [settings, transactions]);
  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, wallets, true, modules.multiCurrency),
    [activeWallets, wallets, modules.multiCurrency]
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = products.filter((p) => !p.archived);
    if (!q) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const effectivePickId = filteredProducts.some((p) => p.id === pickProductId)
    ? pickProductId
    : filteredProducts[0]?.id || '';

  const [rows, setRows] = useState<
    { id: string; productId: string; name: string; unit: LineItem['unit']; qty: number; packMode: boolean; packQty: number; unitPrice: number; weightKg: number }[]
  >(() => {
    if (!prefillItems?.length) return [];
    return prefillItems
      .map((pi) => {
        const p = pi.productId ? products.find((x) => x.id === pi.productId) : undefined;
        if (!p && !pi.name) return null;
        return {
          id: uid('pr'),
          productId: p?.id || '',
          name: p?.name || pi.name || 'Товар',
          unit: p?.unit || pi.unit || 'шт',
          qty: pi.qty,
          packMode: Boolean(pi.packMode),
          packQty: pi.packQty || p?.packQty || 1,
          unitPrice:
            pi.unitPrice !== undefined && pi.unitPrice > 0
              ? pi.unitPrice
              : p
                ? convertCurrency(p.purchasePrice, p.purchaseCurrency, currency, settings.fxRates)
                : 0,
          weightKg: p?.weightKg || 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  });

  const addProductRow = (targetId?: string) => {
    const p = products.find((x) => x.id === (targetId || effectivePickId));
    if (!p) return;
    setRows((prev) => [
      ...prev,
      {
        id: uid('pr'),
        productId: p.id,
        name: p.name,
        unit: p.unit,
        qty: 10,
        packMode: false,
        packQty: p.packQty || 1,
        unitPrice: convertCurrency(p.purchasePrice, p.purchaseCurrency, currency, settings.fxRates),
        weightKg: p.weightKg,
      },
    ]);
  };

  const total = rows.reduce((sum, r) => sum + r.qty * r.unitPrice, 0);
  const fxRate = getFxRate(currency, settings.fxRates);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rows.length === 0) {
      notify('Добавьте хотя бы один товар в приход', 'error');
      return;
    }
    const items: LineItem[] = rows.map((r) => {
      const actualUnits = r.packMode ? r.qty * r.packQty : r.qty;
      const perUnitPrice = r.packMode && r.packQty > 0 ? r.unitPrice / r.packQty : r.unitPrice;
      const costKgs = Math.round(perUnitPrice * fxRate * 100) / 100;
      return calcLineItem({
        id: r.id,
        productId: r.productId,
        name: r.name,
        unit: r.unit,
        qty: actualUnits,
        packMode: r.packMode,
        packQty: r.packQty,
        unitPrice: Math.round(perUnitPrice * 100) / 100,
        costPriceKgs: costKgs,
        discount: 0,
        weightKg: r.weightKg,
      });
    });

    const paid = Math.max(0, Math.min(total, Number(paidNow) || 0));
    const totalKgs = Math.round(total * fxRate);
    const paidKgs = Math.round(paid * fxRate);

    const effectiveDate = dateTime && dateTime.length >= 16 ? `${dateTime.slice(0, 16)}:00` : nowLocalIso();
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber('ПХ'),
      type: 'purchase',
      date: effectiveDate,
      supplierId: selectedSup?.id,
      supplierName: selectedSup?.name || 'Разовый поставщик',
      currency,
      fxRate,
      items,
      subtotal: total,
      discount: 0,
      total,
      totalKgs,
      paidAmount: paid,
      paidKgs,
      debtDelta: Math.round((total - paid) * 100) / 100,
      payments: paid > 0 ? [{ method: payMethod, amount: paid }] : [],
      totalCostKgs: totalKgs,
      totalWeightKg: Math.round(items.reduce((a, i) => a + i.qty * i.weightKg, 0)),
      documentId,
      notes: notes.trim(),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };

    await createTransactionAtomic(tx, { updatePurchaseCost: updateCost, actorRole: currentStaff.role });
    notify(`Приход ${tx.number} на ${formatMoney(total, currency)} оприходован на склад!`);
    onClose();
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader
        title="Приход товара от поставщика"
        subtitle={
          modules.multiCurrency
            ? 'Пополнение склада с поддержкой валют KGS / USD / RUB'
            : 'Остатки и закупочные цены обновятся автоматически'
        }
        onClose={onClose}
      />
      <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
        {/* 1-tap Paper Invoice Photo OCR */}
        <button
          type="button"
          onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'purchase' })}
          className="w-full p-3.5 rounded-2xl bg-[var(--green-soft)] border border-[var(--green-border)] hover:brightness-95 text-left flex items-center gap-3 transition cursor-pointer"
        >
          <div className="w-10 h-10 rounded-xl bg-[var(--card)] text-[var(--green)] flex items-center justify-center shrink-0 border border-[var(--green-border)]">
            <Camera className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[var(--ink)]">Заполнить по фото накладной</div>
            <div className="text-xs text-[var(--ink-soft)]">
              Сфотографируйте бумажную таблицу — позиции, цены и суммы перенесутся сами
            </div>
          </div>
        </button>

        <div className={`grid grid-cols-1 ${modules.multiCurrency ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <label className="block text-xs font-semibold mb-1.5">Поставщик</label>
            <select
              className="dp-input"
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                const sup = suppliers.find((x) => x.id === e.target.value);
                if (sup && modules.multiCurrency) setCurrency(sup.currency);
              }}
            >
              <option value="">Разовый поставщик (без долга)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{modules.multiCurrency ? ` (${s.currency})` : ''}
                </option>
              ))}
            </select>
          </div>
          {modules.multiCurrency && (
            <div>
              <label className="block text-xs font-semibold mb-1.5">Валюта накладной</label>
              <select className="dp-input" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                <option value="KGS">Сом (KGS)</option>
                <option value="USD">Доллар (USD · {settings.fxRates.USD} сом)</option>
                <option value="RUB">Рубль (RUB · {settings.fxRates.RUB} сом)</option>
              </select>
            </div>
          )}
        </div>

        {/* Searchable product picker */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              className="dp-input pl-8 py-1.5 text-xs"
              placeholder="Найти товар по названию, артикулу или штрих-коду..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <select
              className="dp-input flex-1 text-xs"
              value={effectivePickId}
              onChange={(e) => setPickProductId(e.target.value)}
            >
              {filteredProducts.length === 0 ? (
                <option value="">Товары не найдены</option>
              ) : (
                filteredProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (ост: {p.stock} {p.unit})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => addProductRow()}
              disabled={!effectivePickId}
              className="px-3.5 py-2 dp-btn-primary text-xs flex items-center gap-1 shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" /> Добавить
            </button>
          </div>
        </div>

        {/* Rows */}
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.id} className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{r.name}</span>
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                  className="text-[var(--danger-ink)] p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 items-center">
                <div>
                  <label className="text-[10px] text-[var(--ink-muted)] block">
                    Кол-во ({r.packMode ? `упак ×${r.packQty}` : r.unit})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    className="dp-input py-1.5 text-xs"
                    value={r.qty}
                    onChange={(e) =>
                      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, qty: Number(e.target.value) || 0 } : x)))
                    }
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[var(--ink-muted)] block">
                    Цена за {r.packMode ? 'упак' : r.unit} ({currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="dp-input py-1.5 text-xs"
                    value={r.unitPrice}
                    onChange={(e) =>
                      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, unitPrice: Number(e.target.value) || 0 } : x)))
                    }
                  />
                </div>
                <div className="flex flex-col items-end">
                  {modules.wholesaleStroy && (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, packMode: !x.packMode } : x)))
                      }
                      className="text-[11px] font-semibold text-[var(--green)] underline cursor-pointer"
                    >
                      {r.packMode ? 'В штуках' : `Упак (×${r.packQty})`}
                    </button>
                  )}
                  <span className="text-xs font-bold tabular-nums mt-1">
                    {formatMoney(r.qty * r.unitPrice, currency)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Payment */}
        <div className="p-3.5 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] space-y-3">
          <div className="flex items-center justify-between text-sm font-bold">
            <span>Итого по приходу:</span>
            <span className="tabular-nums">
              {formatMoney(total, currency)}
              {currency !== 'KGS' && ` (≈ ${formatMoney(Math.round(total * fxRate))})`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold block mb-1">Оплатили сразу ({currency})</label>
              <input
                type="number"
                step="any"
                min="0"
                className="dp-input py-1.5 text-sm font-bold"
                value={paidNow}
                onChange={(e) => setPaidNow(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold block mb-1">Счёт оплаты</label>
              <select className="dp-input py-1.5 text-xs" value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                {walletOptions.map((m) => (
                  <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].ru}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />
              <span>Обновить закупочные цены товаров</span>
            </label>
            <span className="font-semibold text-[var(--danger-ink)]">
              В долг: {formatMoney(Math.max(0, total - (Number(paidNow) || 0)), currency)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input type="datetime-local" className="dp-input text-xs" value={dateTime} onChange={(e) => setDateTime(e.target.value)} />
          <input className="dp-input" placeholder="Комментарий к поставке" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Оприходовать на склад</button>
      </div>
    </form>
  );
}

function ReturnItemsModal({
  mode,
  initialCustomerId,
  initialSupplierId,
  onClose,
}: {
  mode: 'customer' | 'supplier';
  initialCustomerId?: string;
  initialSupplierId?: string;
  onClose: () => void;
}) {
  const { customers, suppliers, products, transactions, settings, activeWallets, modules, currentStaff, notify } = useApp();
  const walletOptions = useMemo(
    () => getSelectableWallets(activeWallets, undefined, false, modules.multiCurrency),
    [activeWallets, modules.multiCurrency]
  );
  const [customerId, setCustomerId] = useState(initialCustomerId || '');
  const [supplierId, setSupplierId] = useState(initialSupplierId || suppliers[0]?.id || '');
  const [settlement, setSettlement] = useState<'reduce_debt' | 'money'>('reduce_debt');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [dateTime, setDateTime] = useState(() => nowLocalIso().slice(0, 16));
  const [pickProductId, setPickProductId] = useState('');
  const [rows, setRows] = useState<
    { id: string; productId: string; name: string; unit: LineItem['unit']; qty: number; unitPrice: number; costPriceKgs: number; weightKg: number }[]
  >([]);

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const currency: Currency =
    mode === 'customer' ? selectedCustomer?.currency || 'KGS' : selectedSupplier?.currency || 'KGS';
  const fxRate = getFxRate(currency, settings.fxRates);

  // Suggest items previously sold to customer or purchased from supplier
  const suggestedItems = useMemo(() => {
    const map = new Map<string, { productId: string; name: string; unit: LineItem['unit']; unitPrice: number; totalQty: number }>();
    const targetType = mode === 'customer' ? 'sale' : 'purchase';
    for (const tx of transactions) {
      if (tx.deletedAt || tx.voided || tx.type !== targetType) continue;
      if (mode === 'customer' && customerId && tx.customerId !== customerId) continue;
      if (mode === 'supplier' && supplierId && tx.supplierId !== supplierId) continue;
      for (const it of tx.items) {
        if (!it.productId) continue;
        const prev = map.get(it.productId);
        map.set(it.productId, {
          productId: it.productId,
          name: it.name,
          unit: it.unit,
          unitPrice: it.unitPrice,
          totalQty: (prev?.totalQty || 0) + it.qty,
        });
      }
    }
    return Array.from(map.values()).slice(0, 10);
  }, [transactions, mode, customerId, supplierId]);

  const activeProducts = useMemo(() => products.filter((p) => !p.archived), [products]);

  const addItem = (productId: string, customPrice?: number) => {
    const p = activeProducts.find((x) => x.id === productId);
    if (!p) return;
    setRows((prev) => {
      const existing = prev.find((r) => r.productId === p.id);
      if (existing) {
        return prev.map((r) => (r.id === existing.id ? { ...r, qty: r.qty + 1 } : r));
      }
      const defaultPrice =
        customPrice ??
        (mode === 'customer'
          ? fromKgs(
              selectedCustomer?.isWholesale && p.wholesalePrice > 0 ? p.wholesalePrice : p.retailPrice,
              currency,
              settings.fxRates
            )
          : convertCurrency(p.purchasePrice, p.purchaseCurrency, currency, settings.fxRates));
      return [
        ...prev,
        {
          id: uid('ret'),
          productId: p.id,
          name: p.name,
          unit: p.unit,
          qty: 1,
          unitPrice: defaultPrice,
          costPriceKgs: getProductCostKgs(p, settings.fxRates),
          weightKg: p.weightKg,
        },
      ];
    });
  };

  const total = Math.round(rows.reduce((sum, r) => sum + r.qty * r.unitPrice, 0) * 100) / 100;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rows.length === 0 || total <= 0) {
      notify('Добавьте хотя бы один товар к возврату', 'error');
      return;
    }
    if (mode === 'customer' && settlement === 'reduce_debt' && !selectedCustomer) {
      notify('Для уменьшения долга выберите клиента (или переключите на возврат денег из кассы)', 'error');
      return;
    }
    if (mode === 'supplier' && !selectedSupplier) {
      notify('Выберите поставщика', 'error');
      return;
    }

    const items: LineItem[] = rows.map((r) =>
      calcLineItem({
        id: r.id,
        productId: r.productId,
        name: r.name,
        unit: r.unit,
        qty: r.qty,
        unitPrice: r.unitPrice,
        costPriceKgs: r.costPriceKgs,
        discount: 0,
        weightKg: r.weightKg,
      })
    );

    const totalKgs = Math.round(total * fxRate);
    const totalCostKgs = Math.round(rows.reduce((sum, r) => sum + r.costPriceKgs * r.qty, 0));
    const effectiveDate = dateTime && dateTime.length >= 16 ? `${dateTime.slice(0, 16)}:00` : nowLocalIso();

    const isMoneyRefund = settlement === 'money';
    const tx: Transaction = {
      id: uid('tx'),
      number: await nextDocNumber(mode === 'customer' ? 'ВЗ' : 'ВП'),
      type: mode === 'customer' ? 'return_customer' : 'return_supplier',
      date: effectiveDate,
      customerId: mode === 'customer' ? selectedCustomer?.id : undefined,
      customerName: mode === 'customer' ? selectedCustomer?.name || 'Розничный покупатель' : undefined,
      supplierId: mode === 'supplier' ? selectedSupplier?.id : undefined,
      supplierName: mode === 'supplier' ? selectedSupplier?.name : undefined,
      currency,
      fxRate,
      items,
      subtotal: total,
      discount: 0,
      total,
      totalKgs,
      paidAmount: isMoneyRefund ? total : 0,
      paidKgs: isMoneyRefund ? totalKgs : 0,
      debtDelta: isMoneyRefund ? 0 : -total,
      payments: isMoneyRefund ? [{ method: payMethod, amount: total }] : [],
      totalCostKgs,
      totalWeightKg: Math.round(items.reduce((a, i) => a + i.qty * i.weightKg, 0)),
      notes: notes.trim() || (mode === 'customer' ? 'Возврат товара от клиента' : 'Возврат товара поставщику'),
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      voided: false,
      createdAt: nowLocalIso(),
      updatedAt: nowLocalIso(),
    };

    await createTransactionAtomic(tx, { actorRole: currentStaff.role });
    notify(
      mode === 'customer'
        ? `Возврат ${tx.number} на ${formatMoney(total, currency)} оформлен, остатки возвращены на склад`
        : `Возврат поставщику ${tx.number} на ${formatMoney(total, currency)} оформлен, товар списан со склада`
    );
    onClose();
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader
        title={mode === 'customer' ? 'Возврат товара от клиента' : 'Возврат товара поставщику'}
        subtitle={
          mode === 'customer'
            ? 'Товар вернётся на склад, а долг уменьшится или деньги спишутся из кассы'
            : 'Товар спишется со склада, а долг поставщику уменьшится'
        }
        onClose={onClose}
      />
      <div className="p-5 space-y-4 overflow-y-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {mode === 'customer' ? (
            <div>
              <label className="block text-xs font-semibold mb-1.5">Клиент</label>
              <select className="dp-input" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Розничный покупатель (возврат из кассы)</option>
                {customers.map((c) => {
                  const bal = computeCustomerLedger(c, transactions, settings.fxRates).balance;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} {bal > 0 ? `(Долг: ${formatMoney(bal, c.currency)})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold mb-1.5">Поставщик</label>
              <select className="dp-input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
                <option value="">— Выберите поставщика —</option>
                {suppliers.map((s) => {
                  const bal = computeSupplierLedger(s, transactions, settings.fxRates).balance;
                  return (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.currency}) · Долг: {formatMoney(bal, s.currency)}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold mb-1.5">Дата и время</label>
            <input type="datetime-local" className="dp-input text-xs" value={dateTime} onChange={(e) => setDateTime(e.target.value)} />
          </div>
        </div>

        {suggestedItems.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              {mode === 'customer' ? 'Ранее проданные этому клиенту' : 'Ранее закупали у этого поставщика'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {suggestedItems.map((s) => (
                <button
                  key={s.productId}
                  type="button"
                  onClick={() => addItem(s.productId, s.unitPrice)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] hover:border-[var(--green)] text-xs font-medium cursor-pointer"
                >
                  + {s.name} ({formatMoney(s.unitPrice, currency)})
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <select
            className="dp-input flex-1 text-xs"
            value={pickProductId}
            onChange={(e) => setPickProductId(e.target.value)}
          >
            <option value="">— Выберите товар для возврата —</option>
            {activeProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (ост: {formatNumber(p.stock)} {p.unit})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              if (pickProductId) addItem(pickProductId);
            }}
            className="px-3.5 py-2 dp-btn-primary text-xs flex items-center gap-1 shrink-0"
          >
            <Plus className="w-4 h-4" /> Добавить
          </button>
        </div>

        {rows.length > 0 && (
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.id} className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{r.name}</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    className="w-20 dp-input py-1 text-xs text-center font-bold"
                    value={r.qty}
                    onChange={(e) =>
                      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, qty: Math.max(0.01, Number(e.target.value) || 0) } : x)))
                    }
                  />
                  <span className="text-[11px] text-[var(--ink-muted)]">{r.unit} ×</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="w-24 dp-input py-1 text-xs text-right font-semibold"
                    value={r.unitPrice}
                    onChange={(e) =>
                      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, unitPrice: Math.max(0, Number(e.target.value) || 0) } : x)))
                    }
                  />
                  <span className="text-xs font-extrabold tabular-nums min-w-[74px] text-right">
                    {formatMoney(r.qty * r.unitPrice, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                    className="p-1 text-[var(--danger-ink)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] space-y-3">
          <div className="flex items-center justify-between text-sm font-bold">
            <span>Сумма возврата:</span>
            <span className="tabular-nums text-[var(--green)]">{formatMoney(total, currency)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSettlement('reduce_debt')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                settlement === 'reduce_debt'
                  ? 'bg-[var(--green)] text-white border-[var(--green)]'
                  : 'bg-[var(--card)] border-[var(--line)]'
              }`}
            >
              {mode === 'customer' ? 'В счёт долга клиента' : 'В счёт нашего долга'}
            </button>
            <button
              type="button"
              onClick={() => setSettlement('money')}
              className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                settlement === 'money'
                  ? 'bg-[var(--green)] text-white border-[var(--green)]'
                  : 'bg-[var(--card)] border-[var(--line)]'
              }`}
            >
              {mode === 'customer' ? 'Выдать деньги из кассы' : 'Поставщик вернул деньги'}
            </button>
          </div>
          {settlement === 'money' && (
            <select
              className="dp-input py-1.5 text-xs"
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
            >
              {walletOptions.map((m) => (
                <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].ru}</option>
              ))}
            </select>
          )}
        </div>

        <input
          className="dp-input text-xs"
          placeholder="Причина возврата (брак, не подошёл размер, излишек...)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm flex items-center gap-1.5">
          <RotateCcw className="w-4 h-4" /> Провести возврат
        </button>
      </div>
    </form>
  );
}

interface NotebookRow {
  id: string;
  name: string;
  amount: string;
  currency: Currency;
  date: string;
  phone: string;
}

function createEmptyNotebookRow(): NotebookRow {
  return { id: uid('nb'), name: '', amount: '', currency: 'KGS', date: '', phone: '' };
}

function NotebookImportModal({
  initialMode,
  onClose,
}: {
  initialMode: 'customers' | 'suppliers';
  onClose: () => void;
}) {
  const { customers, suppliers, settings, modules, currentStaff, notify, setQuickModal } = useApp();
  const canViewSuppliers = currentStaff.role !== 'seller';
  const [kindMode, setKindMode] = useState<'customers' | 'suppliers'>(
    canViewSuppliers ? initialMode : 'customers'
  );
  const [rows, setRows] = useState<NotebookRow[]>(() =>
    Array.from({ length: 3 }, () => createEmptyNotebookRow())
  );
  const [saving, setSaving] = useState(false);

  const validRows = useMemo(
    () => rows.filter((r) => r.name.trim() && (Number(r.amount) || 0) !== 0),
    [rows]
  );

  const totalKgs = useMemo(
    () =>
      validRows.reduce(
        (sum, r) => sum + toKgs(Number(r.amount) || 0, r.currency, settings.fxRates),
        0
      ),
    [validRows, settings.fxRates]
  );

  const updateRow = (idx: number, patch: Partial<NotebookRow>) => {
    setRows((prev) => {
      const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      // Auto-append a fresh row when user starts typing in the last row
      if (idx === next.length - 1 && (patch.name || patch.amount)) {
        next.push(createEmptyNotebookRow());
      }
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validRows.length === 0) {
      notify('Заполните хотя бы одну строку (Имя и Сумма долга)', 'error');
      return;
    }
    setSaving(true);
    try {
      const now = nowLocalIso();
      const today = todayIsoDate();
      let imported = 0;

      for (const row of validRows) {
        const cleanName = row.name.trim();
        const amt = Number(row.amount) || 0;
        if (!cleanName || amt === 0) continue;

        if (kindMode === 'customers') {
          const existing = customers.find((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase());
          if (existing) {
            const rate = getFxRate(existing.currency, settings.fxRates);
            const amtInExisting = convertCurrency(amt, row.currency, existing.currency, settings.fxRates);
            const tx: Transaction = {
              id: uid('tx'),
              number: await nextDocNumber('КР'),
              type: 'adjustment',
              date: row.date && row.date <= today ? `${row.date}T12:00:00` : now,
              customerId: existing.id,
              customerName: existing.name,
              currency: existing.currency,
              fxRate: rate,
              items: [],
              subtotal: amtInExisting,
              discount: 0,
              total: amtInExisting,
              totalKgs: Math.round(amtInExisting * rate),
              paidAmount: 0,
              paidKgs: 0,
              debtDelta: amtInExisting,
              payments: [],
              totalCostKgs: 0,
              totalWeightKg: 0,
              notes: row.date ? `Перенос из тетради (${formatDateRu(row.date)})` : 'Перенос долга из тетради',
              staffId: currentStaff.id,
              staffName: currentStaff.name,
              voided: false,
              createdAt: now,
              updatedAt: now,
            };
            await createTransactionAtomic(tx, { actorRole: currentStaff.role });
          } else {
            const cust: Customer = {
              id: uid('cus'),
              name: cleanName,
              phone: row.phone.trim(),
              address: '',
              notes: row.date && row.date <= today ? `Перенос из тетради от ${formatDateRu(row.date)}` : 'Перенос из тетради',
              currency: row.currency,
              creditLimit: 0,
              dueDate: row.date && row.date > today ? row.date : undefined,
              isWholesale: false,
              isChain: false,
              branches: [],
              openingBalance: amt,
              createdById: currentStaff.id,
              createdAt: now,
              updatedAt: now,
            };
            await saveEntity('customers', cust, {
              actorName: currentStaff.name,
              actorRole: currentStaff.role,
              action: 'notebook_import_customer',
              summary: `Перенос долга из тетради: ${cust.name} · ${formatMoney(amt, cust.currency)}`,
            });
          }
        } else {
          const existing = suppliers.find((s) => s.name.trim().toLowerCase() === cleanName.toLowerCase());
          if (existing) {
            const rate = getFxRate(existing.currency, settings.fxRates);
            const amtInExisting = convertCurrency(amt, row.currency, existing.currency, settings.fxRates);
            const tx: Transaction = {
              id: uid('tx'),
              number: await nextDocNumber('КР'),
              type: 'adjustment',
              date: row.date && row.date <= today ? `${row.date}T12:00:00` : now,
              supplierId: existing.id,
              supplierName: existing.name,
              currency: existing.currency,
              fxRate: rate,
              items: [],
              subtotal: amtInExisting,
              discount: 0,
              total: amtInExisting,
              totalKgs: Math.round(amtInExisting * rate),
              paidAmount: 0,
              paidKgs: 0,
              debtDelta: amtInExisting,
              payments: [],
              totalCostKgs: 0,
              totalWeightKg: 0,
              notes: row.date ? `Перенос долга из тетради (${formatDateRu(row.date)})` : 'Перенос долга из тетради',
              staffId: currentStaff.id,
              staffName: currentStaff.name,
              voided: false,
              createdAt: now,
              updatedAt: now,
            };
            await createTransactionAtomic(tx, { actorRole: currentStaff.role });
          } else {
            const sup: Supplier = {
              id: uid('sup'),
              name: cleanName,
              phone: row.phone.trim(),
              address: '',
              notes: row.date ? `Перенос из тетради (${formatDateRu(row.date)})` : 'Перенос из тетради',
              currency: row.currency,
              openingBalance: amt,
              createdAt: now,
              updatedAt: now,
            };
            await saveEntity('suppliers', sup, {
              actorName: currentStaff.name,
              actorRole: currentStaff.role,
              action: 'notebook_import_supplier',
              summary: `Перенос долга поставщику из тетради: ${sup.name} · ${formatMoney(amt, sup.currency)}`,
            });
          }
        }
        imported++;
      }

      notify(`Перенесено записей: ${imported} на сумму ${formatMoney(totalKgs)}`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col flex-1 overflow-hidden">
      <ModalHeader
        title="Перенос долгов из тетради"
        subtitle="Внесите список старых долгов за минуту — без кассовых операций и привязки к товарам"
        onClose={onClose}
      />
      <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
        {/* Prominent Camera Photo Scan Button (up to 5 notebook pages) */}
        <button
          type="button"
          onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'notebook', notebookKind: kindMode })}
          className="w-full py-3.5 px-4 rounded-2xl bg-[var(--green)] hover:bg-[var(--green-hover)] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-xs cursor-pointer transition"
        >
          <Camera className="w-5 h-5" />
          <span>Сфотографировать страницы тетради (до 5 фото)</span>
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex rounded-xl border border-[var(--line)] overflow-hidden text-xs font-bold">
            <button
              type="button"
              onClick={() => setKindMode('customers')}
              className={`px-3.5 py-2 cursor-pointer ${
                kindMode === 'customers' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
              }`}
            >
              Мне должны (клиенты)
            </button>
            {canViewSuppliers && (
              <button
                type="button"
                onClick={() => setKindMode('suppliers')}
                className={`px-3.5 py-2 cursor-pointer ${
                  kindMode === 'suppliers' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
                }`}
              >
                Я должен (поставщики)
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, createEmptyNotebookRow()])}
            className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Добавить строку
          </button>
        </div>

        {/* Mobile Stacked Cards (zero horizontal scroll on phones!) */}
        <div className="sm:hidden space-y-2.5">
          {rows.map((r, idx) => (
            <div key={r.id} className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--ink-muted)]">Запись #{idx + 1}</span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                    className="p-1 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <input
                className="dp-input py-2.5 text-sm font-semibold"
                placeholder={kindMode === 'customers' ? 'Имя клиента (напр. Азамат)' : 'Название поставщика'}
                value={r.name}
                onChange={(e) => updateRow(idx, { name: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-semibold text-[var(--ink-muted)] block mb-0.5">
                    Сумма (минус = аванс)
                  </label>
                  <input
                    type="number"
                    step="any"
                    className="dp-input py-2 text-sm font-bold tabular-nums"
                    placeholder="0"
                    value={r.amount}
                    onChange={(e) => updateRow(idx, { amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-[var(--ink-muted)] block mb-0.5">Дата долга</label>
                  <input
                    type="date"
                    className="dp-input py-2 text-xs"
                    value={r.date}
                    onChange={(e) => updateRow(idx, { date: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  className="dp-input py-2 text-xs flex-1"
                  placeholder="Телефон (+996...)"
                  value={r.phone}
                  onChange={(e) => updateRow(idx, { phone: e.target.value })}
                />
                {modules.multiCurrency && (
                  <select
                    className="dp-input py-2 text-xs w-20"
                    value={r.currency}
                    onChange={(e) => updateRow(idx, { currency: e.target.value as Currency })}
                  >
                    <option value="KGS">сом</option>
                    <option value="USD">$</option>
                    <option value="RUB">₽</option>
                  </select>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden sm:block overflow-x-auto border border-[var(--line)] rounded-xl">
          <table className="w-full text-xs">
            <thead className="bg-[var(--surface-soft)] text-[var(--ink-muted)] border-b border-[var(--line)]">
              <tr>
                <th className="text-left px-2.5 py-2 font-semibold">#</th>
                <th className="text-left px-2 py-2 font-semibold">
                  {kindMode === 'customers' ? 'Имя клиента *' : 'Поставщик *'}
                </th>
                <th className="text-right px-2 py-2 font-semibold">Сумма долга *</th>
                {modules.multiCurrency && <th className="text-left px-2 py-2 font-semibold">Валюта</th>}
                <th className="text-left px-2 py-2 font-semibold">Дата / срок</th>
                <th className="text-left px-2 py-2 font-semibold">Телефон</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.map((r, idx) => (
                <tr key={r.id}>
                  <td className="px-2.5 py-1.5 text-[var(--ink-muted)] tabular-nums">{idx + 1}</td>
                  <td className="px-1.5 py-1.5">
                    <input
                      className="dp-input py-1.5 text-xs min-w-[140px]"
                      placeholder={kindMode === 'customers' ? 'Азамат (прораб)' : 'ОсОО Снабжение'}
                      value={r.name}
                      onChange={(e) => updateRow(idx, { name: e.target.value })}
                    />
                  </td>
                  <td className="px-1.5 py-1.5">
                    <input
                      type="number"
                      step="any"
                      className="dp-input py-1.5 text-xs text-right font-bold tabular-nums w-28"
                      placeholder="0 (или -аванс)"
                      value={r.amount}
                      onChange={(e) => updateRow(idx, { amount: e.target.value })}
                    />
                  </td>
                  {modules.multiCurrency && (
                    <td className="px-1.5 py-1.5">
                      <select
                        className="dp-input py-1.5 text-xs w-20"
                        value={r.currency}
                        onChange={(e) => updateRow(idx, { currency: e.target.value as Currency })}
                      >
                        <option value="KGS">сом</option>
                        <option value="USD">$</option>
                        <option value="RUB">₽</option>
                      </select>
                    </td>
                  )}
                  <td className="px-1.5 py-1.5">
                    <input
                      type="date"
                      className="dp-input py-1.5 text-xs w-32"
                      value={r.date}
                      onChange={(e) => updateRow(idx, { date: e.target.value })}
                    />
                  </td>
                  <td className="px-1.5 py-1.5">
                    <input
                      className="dp-input py-1.5 text-xs w-32"
                      placeholder="+996..."
                      value={r.phone}
                      onChange={(e) => updateRow(idx, { phone: e.target.value })}
                    />
                  </td>
                  <td className="px-1.5 py-1.5 text-center">
                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                        className="p-1 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-3 rounded-xl bg-[var(--green-soft)] border border-[var(--green-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 font-medium">
            <BookOpen className="w-4 h-4 text-[var(--green)]" />
            Если имя уже есть в базе — долг аккуратно добавится к его балансу без дублей.
          </span>
          <strong className="text-sm text-[var(--green)] tabular-nums">
            К переносу: {validRows.length} · {formatMoney(totalKgs)}
          </strong>
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" disabled={saving} className="px-5 py-2 dp-btn-primary text-sm flex items-center gap-1.5">
          <Check className="w-4 h-4" /> {saving ? 'Сохраняем...' : `Сохранить долги (${validRows.length})`}
        </button>
      </div>
    </form>
  );
}

function StaffPinSwitcher({
  staff,
  currentStaffId,
  onSwitch,
  onClose,
}: {
  staff: { id: string; name: string; role: keyof typeof ROLE_PRESETS; pin: string; active: boolean }[];
  currentStaffId: string;
  onSwitch: (id: string) => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState(currentStaffId);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const target = staff.find((s) => s.id === selectedId);
    if (!target) return;
    if (target.pin && pin !== target.pin) {
      setErr('Неверный PIN-код');
      return;
    }
    onSwitch(target.id);
  };

  return (
    <form onSubmit={handleConfirm}>
      <ModalHeader title="Смена сотрудника (быстрый PIN)" subtitle="Каждая продажа фиксирует имя продавца в аудите" onClose={onClose} />
      <div className="p-5 space-y-4">
        <div className="space-y-2">
          {staff
            .filter((s) => s.active)
            .map((s) => (
              <button
                type="button"
                key={s.id}
                onClick={() => {
                  setSelectedId(s.id);
                  setErr('');
                }}
                className={`w-full flex items-center justify-between p-3 rounded-xl border text-left cursor-pointer ${
                  selectedId === s.id
                    ? 'bg-[var(--green-soft)] border-[var(--green)]'
                    : 'border-[var(--line)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <div>
                  <div className="font-semibold text-sm">{s.name}</div>
                  <div className="text-xs text-[var(--ink-muted)]">{ROLE_PRESETS[s.role]?.labelRu}</div>
                </div>
                {s.id === currentStaffId && (
                  <span className="text-[11px] font-bold text-[var(--green)] px-2 py-0.5 rounded-full bg-[var(--card)]">
                    Активен
                  </span>
                )}
              </button>
            ))}
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1.5 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Введите PIN-код сотрудника
          </label>
          <input
            type="password"
            inputMode="numeric"
            maxLength={8}
            className="dp-input text-center text-lg tracking-[6px] font-bold"
            placeholder="••••"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setErr('');
            }}
            autoFocus
          />
          {err && <p className="text-xs text-[var(--danger-ink)] mt-1.5">{err}</p>}
        </div>
      </div>
      <div className="px-5 py-3.5 border-t border-[var(--line)] flex justify-end gap-2 bg-[var(--surface-soft)]">
        <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
        <button type="submit" className="px-5 py-2 dp-btn-primary text-sm">Войти под сотрудником</button>
      </div>
    </form>
  );
}
