import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Contrast,
  Download,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  RotateCw,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { createTransactionAtomic, nextDocNumber, saveEntity } from '../db/database';
import { UNIT_OPTIONS } from '../types/domain';
import type {
  Currency,
  Customer,
  DocumentItem,
  Product,
  Supplier,
  Transaction,
  UnitType,
} from '../types/domain';
import {
  convertCurrency,
  formatDateRu,
  formatMoney,
  getFxRate,
  nowLocalIso,
  todayIsoDate,
  toKgs,
  uid,
} from '../utils/finance';
import { exportOcrTableToExcel } from '../utils/excel';
import {
  parseRawTextByMode,
  prepareScanPageFromDataUrl,
  prepareScanPageFromFile,
  recognizeDocumentPhotos,
  updateScanPageTransform,
  type PreparedScanPage,
} from '../utils/ocrEngine';
import {
  applyCatalogMatches,
  type OcrDebtRow,
  type OcrMode,
  type OcrReceiptResult,
  type OcrTableRow,
} from '../utils/ocrParser';

export function SmartScanModal({
  initialMode = 'invoice',
  initialNotebookKind = 'customers',
  initialDocumentId,
  onClose,
}: {
  initialMode?: OcrMode;
  initialNotebookKind?: 'customers' | 'suppliers';
  initialDocumentId?: string;
  onClose: () => void;
}) {
  const {
    products,
    customers,
    suppliers,
    documents,
    settings,
    modules,
    currentStaff,
    notify,
    setPage,
    setPosPrefill,
    setQuickModal,
  } = useApp();

  const canViewSuppliers = currentStaff.role !== 'seller';
  const canEditStock = currentStaff.permissions.canEditStock;

  const [mode, setMode] = useState<OcrMode>(initialMode === 'purchase' ? 'invoice' : initialMode);
  const [preferPurchase, setPreferPurchase] = useState(initialMode === 'purchase');
  const [notebookKind, setNotebookKind] = useState<'customers' | 'suppliers'>(
    canViewSuppliers ? initialNotebookKind : 'customers'
  );

  const [pages, setPages] = useState<PreparedScanPage[]>([]);
  const [selectedPageIdx, setSelectedPageIdx] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [usedEngine, setUsedEngine] = useState<'gemini' | 'local' | 'manual' | null>(null);
  const [rawText, setRawText] = useState('');
  const [showRawText, setShowRawText] = useState(false);

  // Parsed structured states
  const [counterpartyName, setCounterpartyName] = useState('');
  const [docDate, setDocDate] = useState('');
  const [docCurrency, setDocCurrency] = useState<Currency>('KGS');
  const [tableRows, setTableRows] = useState<OcrTableRow[]>([]);
  const [debtRows, setDebtRows] = useState<OcrDebtRow[]>([]);
  const [receiptData, setReceiptData] = useState<OcrReceiptResult>({
    total: 0,
    date: '',
    category: settings.expenseCategories[0] || 'Прочее',
    note: '',
  });
  const [saving, setSaving] = useState(false);
  const [sourceDocId, setSourceDocId] = useState<string | undefined>(initialDocumentId);

  // Load existing deferred document photo if opened from "Фото без записи"
  useEffect(() => {
    if (!initialDocumentId) return;
    const doc = documents.find((d) => d.id === initialDocumentId);
    if (!doc?.imageDataUrl) return;
    let active = true;
    prepareScanPageFromDataUrl(doc.imageDataUrl, { fileName: doc.title }).then((pg) => {
      if (!active) return;
      setPages([pg]);
      setSelectedPageIdx(0);
      if (doc.ocrMode) {
        setMode(doc.ocrMode === 'purchase' ? 'invoice' : doc.ocrMode);
        setPreferPurchase(doc.ocrMode === 'purchase');
      }
      if (doc.ocrRawText) {
        setRawText(doc.ocrRawText);
      }
    });
    return () => {
      active = false;
    };
  }, [initialDocumentId, documents]);

  const activeProducts = useMemo(() => products.filter((p) => !p.archived && !p.deletedAt), [products]);
  const existingCounterparties = useMemo(
    () => (notebookKind === 'customers' ? customers : suppliers),
    [notebookKind, customers, suppliers]
  );

  // Duplicate photo protection
  const duplicateDoc = useMemo(() => {
    if (settings.ocrSettings?.preventDuplicatePhotos === false) return null;
    if (!pages.length) return null;
    const hashes = new Set(pages.map((p) => p.hash));
    return (
      documents.find(
        (d) => !d.deletedAt && d.id !== sourceDocId && d.imageHash && hashes.has(d.imageHash)
      ) || null
    );
  }, [pages, documents, settings.ocrSettings?.preventDuplicatePhotos, sourceDocId]);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (!fileList.length) return;
    const remainingSlots = Math.max(0, 5 - pages.length);
    if (remainingSlots <= 0) {
      notify('Можно загрузить до 5 страниц за один раз', 'warn');
      return;
    }
    const toLoad = fileList.slice(0, remainingSlots);
    const prepared: PreparedScanPage[] = [];
    for (const f of toLoad) {
      try {
        const pg = await prepareScanPageFromFile(f, { highContrast: true });
        prepared.push(pg);
      } catch {
        notify(`Не удалось прочитать файл ${f.name}`, 'error');
      }
    }
    if (!prepared.length) return;
    const nextPages = [...pages, ...prepared];
    setPages(nextPages);
    setSelectedPageIdx(pages.length);

    // Auto-start recognition when first photo is added in receipt mode or single camera snap
    if (pages.length === 0 && prepared.length === 1) {
      void runRecognition(nextPages, mode);
    }
  };

  const runRecognition = async (targetPages: PreparedScanPage[] = pages, targetMode: OcrMode = mode) => {
    if (!targetPages.length) {
      notify('Сначала сфотографируйте или выберите изображение', 'error');
      return;
    }
    setScanning(true);
    setProgressPct(8);
    setProgressText('Подготовка изображения...');
    try {
      const parsed = await recognizeDocumentPhotos({
        pages: targetPages,
        mode: targetMode,
        products: activeProducts,
        existingCounterparties,
        settings,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setUsedEngine(parsed.engine);
      setRawText(parsed.rawText);
      if (parsed.counterpartyName) setCounterpartyName(parsed.counterpartyName);
      if (parsed.date) setDocDate(parsed.date);
      if (parsed.currency) setDocCurrency(parsed.currency);

      if (targetMode === 'notebook') {
        setDebtRows(parsed.debts);
        if (parsed.debts.length === 0) {
          setShowRawText(true);
          notify('Строки долгов не распознаны автоматически — проверьте текст или добавьте строки ниже', 'warn');
        } else {
          notify(`Распознано строк долгов: ${parsed.debts.length}`);
        }
      } else if (targetMode === 'receipt') {
        if (parsed.receipt) {
          setReceiptData({
            total: parsed.receipt.total || 0,
            date: parsed.receipt.date || todayIsoDate(),
            category: parsed.receipt.category || settings.expenseCategories[0] || 'Прочее',
            note: parsed.receipt.note || '',
          });
        }
        if (!parsed.receipt?.total) {
          setShowRawText(true);
          notify('Итоговая сумма чека не определилась — впишите её вручную', 'warn');
        } else {
          notify(`Чек прочитан: ${formatMoney(parsed.receipt.total)}`);
        }
      } else {
        setTableRows(parsed.items);
        if (parsed.items.length === 0) {
          setShowRawText(true);
          notify('Строки таблицы не распознались автоматически — проверьте текст или добавьте вручную', 'warn');
        } else {
          notify(`Распознано позиций таблицы: ${parsed.items.length}`);
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка распознавания фото', 'error');
    } finally {
      setScanning(false);
    }
  };

  const reparseRawText = (nextMode: OcrMode = mode) => {
    if (!rawText.trim()) return;
    const parsed = parseRawTextByMode({
      rawText,
      mode: nextMode,
      products: activeProducts,
      existingCounterparties,
      settings,
      engine: usedEngine || 'manual',
    });
    if (nextMode === 'notebook') {
      setDebtRows(parsed.debts);
      notify(`Разобрано строк долгов: ${parsed.debts.length}`, 'info');
    } else if (nextMode === 'receipt') {
      if (parsed.receipt) setReceiptData(parsed.receipt);
      notify('Чек обновлён из текста', 'info');
    } else {
      setTableRows(parsed.items);
      if (parsed.counterpartyName) setCounterpartyName(parsed.counterpartyName);
      notify(`Разобрано позиций: ${parsed.items.length}`, 'info');
    }
  };

  const rotateCurrentPage = async () => {
    const pg = pages[selectedPageIdx];
    if (!pg) return;
    const updated = await updateScanPageTransform(pg, { rotateDeg: (pg.rotateDeg + 90) % 360 });
    setPages((prev) => prev.map((x, i) => (i === selectedPageIdx ? updated : x)));
  };

  const toggleContrastCurrentPage = async () => {
    const pg = pages[selectedPageIdx];
    if (!pg) return;
    const updated = await updateScanPageTransform(pg, { highContrast: !pg.highContrast });
    setPages((prev) => prev.map((x, i) => (i === selectedPageIdx ? updated : x)));
  };

  const removePage = (idx: number) => {
    setPages((prev) => prev.filter((_, i) => i !== idx));
    setSelectedPageIdx((prev) => Math.max(0, prev - 1));
  };

  const saveDocumentRecord = async (status: 'pending' | 'linked', title: string, totalVal?: number): Promise<string | undefined> => {
    const first = pages[0];
    if (!first) return sourceDocId;
    const now = nowLocalIso();
    const docId = sourceDocId || uid('doc');
    const doc: DocumentItem = {
      id: docId,
      title,
      kind: mode === 'receipt' ? 'receipt' : mode === 'notebook' ? 'notebook' : 'invoice',
      imageDataUrl: first.displayDataUrl,
      imageHash: first.hash,
      ocrMode: preferPurchase && mode === 'invoice' ? 'purchase' : mode,
      ocrRawText: rawText || undefined,
      ocrStatus: status,
      extractedTotal: totalVal,
      extractedNote: counterpartyName || receiptData.note || undefined,
      date: now,
      staffName: currentStaff.name,
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('documents', doc);
    setSourceDocId(docId);
    return docId;
  };

  // Defer photo for rush hour ("Без записи")
  const deferPhotoForLater = async () => {
    if (!pages.length) return;
    setSaving(true);
    try {
      const label =
        mode === 'notebook'
          ? 'Тетрадь (ожидает переноса)'
          : mode === 'receipt'
            ? 'Чек (ожидает записи)'
            : counterpartyName
              ? `Накладная: ${counterpartyName}`
              : 'Накладная (ожидает оформления)';
      await saveDocumentRecord('pending', label, tableTotal || receiptData.total || undefined);
      notify('Фото сохранено в «Касса → Операции → Фото без записи»', 'info');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  // Table totals
  const tableTotal = useMemo(
    () => Math.round(tableRows.reduce((s, r) => s + (r.total || r.qty * r.unitPrice || 0), 0) * 100) / 100,
    [tableRows]
  );

  const validDebtRows = useMemo(
    () => debtRows.filter((r) => r.name.trim() && r.amount !== 0),
    [debtRows]
  );
  const debtTotalKgs = useMemo(
    () => validDebtRows.reduce((s, r) => s + toKgs(r.amount, r.currency, settings.fxRates), 0),
    [validDebtRows, settings.fxRates]
  );

  // Send recognized table to POS Sale
  const sendToPosSale = async () => {
    const valid = tableRows.filter((r) => r.name.trim() && r.qty > 0);
    if (!valid.length) {
      notify('Добавьте хотя бы одну позицию в таблицу', 'error');
      return;
    }
    setSaving(true);
    try {
      const docId = await saveDocumentRecord('linked', `Накладная (продажа): ${counterpartyName || formatMoney(tableTotal)}`, tableTotal);
      // Match customer if counterpartyName matches an existing customer
      const matchedCust = counterpartyName
        ? customers.find((c) => c.name.toLowerCase().includes(counterpartyName.toLowerCase()))
        : undefined;

      setPosPrefill({
        customerId: matchedCust?.id,
        documentId: docId,
        ocrPhoto: pages[0]?.displayDataUrl,
        ocrNote: counterpartyName ? `По фото: ${counterpartyName}` : 'Заполнено по фото таблицы',
        ocrItems: valid.map((r) => {
          const actualQty = r.packMode && (r.packQty || 1) > 1 ? r.qty * (r.packQty || 1) : r.qty;
          const perUnit =
            r.packMode && (r.packQty || 1) > 1 ? Math.round((r.unitPrice / (r.packQty || 1)) * 100) / 100 : r.unitPrice;
          return {
            productId: r.matchedProductId,
            name: r.name.trim(),
            unit: r.unit,
            qty: actualQty,
            unitPrice: perUnit,
          };
        }),
      });
      onClose();
      setPage('pos');
      notify(`Перенесено в продажу: ${valid.length} поз.`);
    } finally {
      setSaving(false);
    }
  };

  // Send recognized table to Supplier Purchase (auto-creating missing catalog products if checked!)
  const sendToPurchase = async () => {
    const valid = tableRows.filter((r) => r.name.trim() && r.qty > 0);
    if (!valid.length) {
      notify('Добавьте хотя бы одну позицию в таблицу', 'error');
      return;
    }
    setSaving(true);
    try {
      const now = nowLocalIso();
      const prefillItems: {
        productId?: string;
        name: string;
        unit: UnitType;
        qty: number;
        unitPrice: number;
        packMode?: boolean;
        packQty?: number;
      }[] = [];

      let createdCount = 0;
      for (const r of valid) {
        let productId = r.matchedProductId;
        if (!productId && r.createNew && canEditStock) {
          const newProd: Product = {
            id: uid('prd'),
            name: r.name.trim(),
            sku: r.code.trim() || `SKU-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            barcode: '',
            category: settings.productCategories[0] || 'Общее',
            unit: r.unit,
            retailPrice: Math.round((r.unitPrice * 1.25) * 100) / 100,
            wholesalePrice: Math.round((r.unitPrice * 1.15) * 100) / 100,
            purchasePrice: r.unitPrice,
            purchaseCurrency: docCurrency,
            stock: 0,
            reservedStock: 0,
            minStock: 5,
            packQty: r.packQty || 1,
            weightKg: 0,
            aliases: '',
            showInCatalog: false,
            catalogOrder: products.length + createdCount + 1,
            archived: false,
            createdAt: now,
            updatedAt: now,
          };
          await saveEntity('products', newProd, {
            actorName: currentStaff.name,
            actorRole: currentStaff.role,
            action: 'ocr_create_product',
            summary: `Создан товар по фото накладной: ${newProd.name}`,
          });
          productId = newProd.id;
          createdCount++;
        }
        prefillItems.push({
          productId,
          name: r.name.trim(),
          unit: r.unit,
          qty: r.qty,
          unitPrice: r.unitPrice,
          packMode: r.packMode,
          packQty: r.packQty,
        });
      }

      const docId = await saveDocumentRecord(
        'linked',
        `Приход по фото: ${counterpartyName || formatMoney(tableTotal, docCurrency)}`,
        tableTotal
      );
      const matchedSup = counterpartyName
        ? suppliers.find((s) => s.name.toLowerCase().includes(counterpartyName.toLowerCase()))
        : undefined;

      notify(
        createdCount > 0
          ? `Создано новых товаров: ${createdCount}. Открыт приход с ${prefillItems.length} поз.`
          : `Перенесено в приход: ${prefillItems.length} поз.`
      );
      setQuickModal({
        kind: 'purchase',
        supplierId: matchedSup?.id,
        prefillItems,
        documentId: docId,
      });
    } finally {
      setSaving(false);
    }
  };

  // Bulk-add recognized rows directly as new Stock products
  const saveRowsAsNewProducts = async () => {
    const valid = tableRows.filter((r) => r.name.trim());
    if (!valid.length || !canEditStock) return;
    setSaving(true);
    try {
      const now = nowLocalIso();
      let count = 0;
      for (const r of valid) {
        const prod: Product = {
          id: uid('prd'),
          name: r.name.trim(),
          sku: r.code.trim() || `SKU-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          barcode: '',
          category: settings.productCategories[0] || 'Общее',
          unit: r.unit,
          retailPrice: r.unitPrice,
          wholesalePrice: 0,
          purchasePrice: Math.round(r.unitPrice * 0.8),
          purchaseCurrency: docCurrency,
          stock: Math.max(0, r.qty),
          reservedStock: 0,
          minStock: 5,
          packQty: r.packQty || 1,
          weightKg: 0,
          aliases: '',
          showInCatalog: false,
          catalogOrder: products.length + count + 1,
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
        await saveEntity('products', prod, {
          actorName: currentStaff.name,
          actorRole: currentStaff.role,
          action: 'ocr_import_product',
          summary: `Импорт товара по фото таблицы: ${prod.name}`,
        });
        count++;
      }
      await saveDocumentRecord('linked', `Импорт товаров по фото (${count} поз.)`, tableTotal);
      notify(`Добавлено товаров на склад: ${count}`);
      onClose();
      setPage('stock');
    } finally {
      setSaving(false);
    }
  };

  // Save scanned notebook debts directly (supports negative advance!)
  const saveNotebookDebts = async () => {
    if (!validDebtRows.length) {
      notify('Нет строк для сохранения', 'error');
      return;
    }
    setSaving(true);
    try {
      const now = nowLocalIso();
      const today = todayIsoDate();
      let savedCount = 0;

      for (const row of validDebtRows) {
        const cleanName = row.name.trim();
        const amt = Number(row.amount) || 0;
        if (!cleanName || amt === 0) continue;

        if (notebookKind === 'customers') {
          const existing =
            customers.find((c) => c.id === row.matchedEntityId) ||
            customers.find((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase());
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
              subtotal: Math.abs(amtInExisting),
              discount: amtInExisting < 0 ? Math.abs(amtInExisting) : 0,
              total: Math.abs(amtInExisting),
              totalKgs: Math.round(Math.abs(amtInExisting) * rate),
              paidAmount: 0,
              paidKgs: 0,
              debtDelta: amtInExisting,
              payments: [],
              totalCostKgs: 0,
              totalWeightKg: 0,
              notes: row.note || (row.date ? `Из тетради по фото (${formatDateRu(row.date)})` : 'Из тетради по фото'),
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
              notes: row.note || (row.date ? `Из тетради по фото (${formatDateRu(row.date)})` : 'Из тетради по фото'),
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
              action: 'ocr_notebook_customer',
              summary: `Из тетради по фото: ${cust.name} · ${formatMoney(amt, cust.currency)}`,
            });
          }
        } else {
          const existing =
            suppliers.find((s) => s.id === row.matchedEntityId) ||
            suppliers.find((s) => s.name.trim().toLowerCase() === cleanName.toLowerCase());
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
              subtotal: Math.abs(amtInExisting),
              discount: amtInExisting < 0 ? Math.abs(amtInExisting) : 0,
              total: Math.abs(amtInExisting),
              totalKgs: Math.round(Math.abs(amtInExisting) * rate),
              paidAmount: 0,
              paidKgs: 0,
              debtDelta: amtInExisting,
              payments: [],
              totalCostKgs: 0,
              totalWeightKg: 0,
              notes: row.note || 'Из тетради по фото',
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
              notes: row.note || 'Из тетради по фото',
              currency: row.currency,
              openingBalance: amt,
              createdAt: now,
              updatedAt: now,
            };
            await saveEntity('suppliers', sup, {
              actorName: currentStaff.name,
              actorRole: currentStaff.role,
              action: 'ocr_notebook_supplier',
              summary: `Долг поставщику из тетради по фото: ${sup.name} · ${formatMoney(amt, sup.currency)}`,
            });
          }
        }
        savedCount++;
      }

      await saveDocumentRecord('linked', `Тетрадь долгов (${savedCount} записей)`, debtTotalKgs);
      notify(`Перенесено долгов из тетради: ${savedCount} на ${formatMoney(debtTotalKgs)}`);
      onClose();
      setPage('customers', { tab: notebookKind });
    } finally {
      setSaving(false);
    }
  };

  // Send parsed receipt straight into ExpenseForm
  const openInExpenseModal = async () => {
    const docId = await saveDocumentRecord(
      'linked',
      `Чек: ${receiptData.category} (${formatMoney(receiptData.total)})`,
      receiptData.total
    );
    setQuickModal({
      kind: 'expense',
      documentId: docId,
      prefillAmount: receiptData.total > 0 ? receiptData.total : undefined,
      prefillCategory: receiptData.category,
      prefillDate: receiptData.date,
      prefillNote: receiptData.note,
      prefillPhoto: pages[0]?.displayDataUrl,
    });
  };

  const addEmptyTableRow = () => {
    setTableRows((prev) => [
      ...prev,
      { id: uid('ocr'), code: '', name: '', qty: 1, unit: 'шт', unitPrice: 0, total: 0, createNew: true },
    ]);
  };

  const addEmptyDebtRow = () => {
    setDebtRows((prev) => [
      ...prev,
      { id: uid('dbt'), name: '', amount: 0, currency: 'KGS', date: '', phone: '', note: '' },
    ]);
  };

  const activePage = pages[selectedPageIdx];

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--green-soft)] text-[var(--green)] flex items-center justify-center shrink-0">
            <Camera className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-sm sm:text-base truncate">Сканер таблиц и бумажных записей</h3>
            <p className="text-[11px] text-[var(--ink-muted)] truncate">
              Фото с камеры переводится в текст и цифры — проверьте и сохраните
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-xl hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
          aria-label="Закрыть"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-[var(--line)] bg-[var(--card)] shrink-0">
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
          <button
            type="button"
            onClick={() => {
              setMode('invoice');
              if (rawText && tableRows.length === 0) reparseRawText('invoice');
            }}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === 'invoice' ? 'bg-[var(--green)] text-white shadow-xs' : 'text-[var(--ink-soft)]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Таблица</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('notebook');
              if (rawText && debtRows.length === 0) reparseRawText('notebook');
            }}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === 'notebook' ? 'bg-[var(--green)] text-white shadow-xs' : 'text-[var(--ink-soft)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Тетрадь</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('receipt');
              if (rawText && !receiptData.total) reparseRawText('receipt');
            }}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === 'receipt' ? 'bg-[var(--green)] text-white shadow-xs' : 'text-[var(--ink-soft)]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Чек</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {/* Camera & Gallery Capture Controls */}
        <div className="grid grid-cols-2 gap-2.5">
          <label className="min-h-[52px] px-3 py-3 rounded-xl bg-[var(--green)] hover:bg-[var(--green-hover)] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs cursor-pointer transition">
            <Camera className="w-4 h-4 shrink-0" />
            <span>Снять камерой</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleFiles}
            />
          </label>
          <label className="min-h-[52px] px-3 py-3 rounded-xl border border-[var(--control-border)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] text-[var(--ink)] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition">
            <ImagePlus className="w-4 h-4 text-[var(--green)] shrink-0" />
            <span>Галерея ({pages.length}/5)</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFiles}
            />
          </label>
        </div>

        {/* Duplicate Photo Warning */}
        {duplicateDoc && (
          <div className="p-3 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] text-[var(--warn-ink)] text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Внимание — возможно дубль!</strong> Это фото уже загружалось ({formatDateRu(duplicateDoc.date, true)} — «{duplicateDoc.title}»). Проверьте, чтобы не провести запись дважды.
            </div>
          </div>
        )}

        {/* Loaded Photo Preview + Transform Tools */}
        {pages.length > 0 && activePage && (
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] overflow-hidden">
            <div className="relative bg-slate-950/90 flex items-center justify-center max-h-56 overflow-hidden">
              <img
                src={activePage.highContrast ? activePage.ocrDataUrl : activePage.displayDataUrl}
                alt="Фото документа"
                className="max-h-56 w-auto object-contain"
              />
              {scanning && (
                <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center text-white p-4 gap-2.5">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
                  <div className="text-xs sm:text-sm font-bold text-center">{progressText || 'Распознаём...'}</div>
                  <div className="w-48 h-2 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-all duration-300"
                      style={{ width: `${Math.max(8, progressPct)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Page thumbs + rotate/contrast + Run OCR */}
            <div className="p-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {pages.map((pg, idx) => (
                  <div key={pg.id} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedPageIdx(idx)}
                      className={`w-10 h-10 rounded-lg overflow-hidden border-2 cursor-pointer ${
                        idx === selectedPageIdx ? 'border-[var(--green)]' : 'border-transparent opacity-70'
                      }`}
                    >
                      <img src={pg.displayDataUrl} alt="" className="w-full h-full object-cover" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removePage(idx)}
                      className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] cursor-pointer"
                      aria-label="Удалить страницу"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void rotateCurrentPage()}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--line)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  title="Повернуть фото на 90°"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 90°
                </button>
                <button
                  type="button"
                  onClick={() => void toggleContrastCurrentPage()}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    activePage.highContrast
                      ? 'bg-[var(--green-soft)] border-[var(--green-border)] text-[var(--green)]'
                      : 'bg-[var(--card)] border-[var(--line)]'
                  }`}
                  title="Чёрно-белый контраст убирает клетки тетради и улучшает чтение"
                >
                  <Contrast className="w-3.5 h-3.5" /> Контраст
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void runRecognition(pages, mode)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--green)] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {scanning ? 'Читаем...' : 'Распознать'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Engine badge + Defer Photo button */}
        {pages.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
            <span className="flex items-center gap-1.5">
              {usedEngine === 'gemini'
                ? 'Распознано через ИИ-зрение (высокая точность почерка)'
                : usedEngine === 'local'
                  ? 'Распознано встроенным офлайн-сканером · проверьте цифры ниже'
                  : 'Фото само по себе не меняет долг — только после сохранения'}
            </span>
            <button
              type="button"
              onClick={() => void deferPhotoForLater()}
              disabled={saving}
              className="text-[var(--green)] font-semibold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" /> Отложить на потом
            </button>
          </div>
        )}

        {/* MODE 1: TABLE / INVOICE (Sale or Purchase) */}
        {mode === 'invoice' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 min-w-[220px]">
                <input
                  className="dp-input py-2 text-xs"
                  placeholder="Клиент или поставщик из шапки (необяз.)"
                  value={counterpartyName}
                  onChange={(e) => setCounterpartyName(e.target.value)}
                />
                {modules.multiCurrency && (
                  <select
                    className="dp-input py-2 text-xs"
                    value={docCurrency}
                    onChange={(e) => setDocCurrency(e.target.value as Currency)}
                  >
                    <option value="KGS">Валюта: Сом (KGS)</option>
                    <option value="USD">Валюта: USD</option>
                    <option value="RUB">Валюта: RUB</option>
                  </select>
                )}
              </div>
              <button
                type="button"
                onClick={addEmptyTableRow}
                className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Строка
              </button>
            </div>

            {tableRows.length === 0 ? (
              <div className="p-5 rounded-2xl border border-dashed border-[var(--control-border)] text-center space-y-2">
                <FileSpreadsheet className="w-7 h-7 mx-auto text-[var(--ink-muted)] opacity-60" />
                <div className="text-xs font-semibold">Сфотографируйте бумажную таблицу или накладную</div>
                <p className="text-[11px] text-[var(--ink-muted)] max-w-sm mx-auto">
                  Каждая строка перенесётся в поля «Название · Кол-во · Цена · Сумма». После проверки одним нажатием можно отправить в Продажу, Приход или Excel.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {tableRows.map((row, idx) => {
                  const matchedProd = activeProducts.find((p) => p.id === row.matchedProductId);
                  return (
                    <div
                      key={row.id}
                      className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <span className="text-[11px] font-bold text-[var(--ink-muted)] pt-2 w-5 shrink-0 tabular-nums">
                          {idx + 1}.
                        </span>
                        <div className="flex-1 space-y-1.5 min-w-0">
                          <div className="flex gap-1.5">
                            {row.code && (
                              <input
                                className="dp-input py-1.5 text-[11px] font-mono w-24 shrink-0"
                                value={row.code}
                                placeholder="Код"
                                onChange={(e) =>
                                  setTableRows((prev) =>
                                    prev.map((x) => (x.id === row.id ? { ...x, code: e.target.value } : x))
                                  )
                                }
                              />
                            )}
                            <input
                              className="dp-input py-1.5 text-xs font-semibold flex-1"
                              placeholder="Название товара"
                              value={row.name}
                              onChange={(e) => {
                                const nextName = e.target.value;
                                setTableRows((prev) =>
                                  prev.map((x) => (x.id === row.id ? { ...x, name: nextName } : x))
                                );
                              }}
                            />
                          </div>

                          {/* Catalog match linker */}
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <select
                              className="dp-input py-1 text-[11px] flex-1 min-w-[160px]"
                              value={row.matchedProductId || '__new__'}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__new__') {
                                  setTableRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id
                                        ? { ...x, matchedProductId: undefined, createNew: true, packMode: false }
                                        : x
                                    )
                                  );
                                } else {
                                  const prod = activeProducts.find((p) => p.id === val);
                                  setTableRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id
                                        ? {
                                            ...x,
                                            matchedProductId: val,
                                            createNew: false,
                                            unit: prod?.unit || x.unit,
                                            packQty: prod?.packQty || 1,
                                            unitPrice: x.unitPrice > 0 ? x.unitPrice : prod?.retailPrice || 0,
                                            total:
                                              x.total > 0
                                                ? x.total
                                                : Math.round(x.qty * (prod?.retailPrice || 0) * 100) / 100,
                                          }
                                        : x
                                    )
                                  );
                                }
                              }}
                            >
                              <option value="__new__">+ Новый товар (не связан со складом)</option>
                              {activeProducts.map((p) => (
                                <option key={p.id} value={p.id}>
                                  ✓ Склад: {p.name} ({p.stock} {p.unit})
                                </option>
                              ))}
                            </select>

                            {matchedProd && matchedProd.packQty > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setTableRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, packMode: !x.packMode, packQty: matchedProd.packQty } : x
                                    )
                                  )
                                }
                                className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                  row.packMode
                                    ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]'
                                    : 'bg-[var(--card)] border-[var(--line)]'
                                }`}
                              >
                                {row.packMode
                                  ? `Упак ×${matchedProd.packQty} (= ${row.qty * matchedProd.packQty} ${matchedProd.unit})`
                                  : `В упаковках (×${matchedProd.packQty})`}
                              </button>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setTableRows((prev) => prev.filter((x) => x.id !== row.id))}
                          className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer shrink-0"
                          aria-label="Удалить строку"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Numeric row: Qty | Unit | Price | Total */}
                      <div className="grid grid-cols-4 gap-1.5 pl-7">
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block mb-0.5">Кол-во</label>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            className="dp-input py-1.5 text-xs font-bold tabular-nums text-center"
                            value={row.qty}
                            onChange={(e) => {
                              const qty = Math.max(0, Number(e.target.value) || 0);
                              setTableRows((prev) =>
                                prev.map((x) =>
                                  x.id === row.id
                                    ? { ...x, qty, total: Math.round(qty * x.unitPrice * 100) / 100 }
                                    : x
                                )
                              );
                            }}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block mb-0.5">Ед.</label>
                          <select
                            className="dp-input py-1.5 text-xs"
                            value={row.unit}
                            onChange={(e) =>
                              setTableRows((prev) =>
                                prev.map((x) => (x.id === row.id ? { ...x, unit: e.target.value as UnitType } : x))
                              )
                            }
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block mb-0.5">Цена</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="dp-input py-1.5 text-xs font-semibold tabular-nums text-right"
                            value={row.unitPrice}
                            onChange={(e) => {
                              const unitPrice = Math.max(0, Number(e.target.value) || 0);
                              setTableRows((prev) =>
                                prev.map((x) =>
                                  x.id === row.id
                                    ? { ...x, unitPrice, total: Math.round(x.qty * unitPrice * 100) / 100 }
                                    : x
                                )
                              );
                            }}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block mb-0.5">Сумма</label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="dp-input py-1.5 text-xs font-extrabold tabular-nums text-right text-[var(--green)]"
                            value={row.total}
                            onChange={(e) => {
                              const total = Math.max(0, Number(e.target.value) || 0);
                              setTableRows((prev) =>
                                prev.map((x) =>
                                  x.id === row.id
                                    ? {
                                        ...x,
                                        total,
                                        unitPrice: x.qty > 0 ? Math.round((total / x.qty) * 100) / 100 : total,
                                      }
                                    : x
                                )
                              );
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* MODE 2: DEBT NOTEBOOK (Customers or Suppliers, supports negative advances!) */}
        {mode === 'notebook' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-xl border border-[var(--line)] overflow-hidden text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setNotebookKind('customers')}
                  className={`px-3 py-2 cursor-pointer ${
                    notebookKind === 'customers' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
                  }`}
                >
                  Мне должны
                </button>
                {canViewSuppliers && (
                  <button
                    type="button"
                    onClick={() => setNotebookKind('suppliers')}
                    className={`px-3 py-2 cursor-pointer ${
                      notebookKind === 'suppliers' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
                    }`}
                  >
                    Я должен
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={addEmptyDebtRow}
                className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Вписать строку
              </button>
            </div>

            {debtRows.length === 0 ? (
              <div className="p-5 rounded-2xl border border-dashed border-[var(--control-border)] text-center space-y-2">
                <BookOpen className="w-7 h-7 mx-auto text-[var(--ink-muted)] opacity-60" />
                <div className="text-xs font-semibold">Сфотографируйте страницы тетради с долгами</div>
                <p className="text-[11px] text-[var(--ink-muted)] max-w-sm mx-auto">
                  Можно загрузить до 5 страниц за раз. Если перед суммой поставить минус (например <code>-500</code>), запишется как аванс.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {debtRows.map((row) => (
                  <div
                    key={row.id}
                    className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          row.matchedEntityId
                            ? 'bg-[var(--green-soft)] text-[var(--green)]'
                            : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {row.matchedEntityId ? 'Уже есть в базе (прибавится к долгу)' : 'Новый контакт'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDebtRows((prev) => prev.filter((x) => x.id !== row.id))}
                        className="p-1 text-[var(--ink-muted)] hover:text-[var(--danger-ink)] cursor-pointer"
                        aria-label="Убрать строку"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--ink-muted)] block mb-1">
                        {notebookKind === 'customers' ? 'Имя клиента' : 'Поставщик'}
                      </label>
                      <input
                        className="dp-input py-2 text-sm font-semibold"
                        placeholder="Например: Бакыт (прораб)"
                        value={row.name}
                        onChange={(e) =>
                          setDebtRows((prev) =>
                            prev.map((x) => (x.id === row.id ? { ...x, name: e.target.value } : x))
                          )
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-[var(--ink-muted)] block mb-1">
                          Сумма (минус = аванс)
                        </label>
                        <input
                          type="number"
                          step="any"
                          className="dp-input py-2 text-sm font-bold tabular-nums"
                          value={row.amount || ''}
                          placeholder="0"
                          onChange={(e) =>
                            setDebtRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, amount: Number(e.target.value) || 0 } : x))
                            )
                          }
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-[var(--ink-muted)] block mb-1">
                          Дата долга
                        </label>
                        <input
                          type="date"
                          className="dp-input py-2 text-xs"
                          value={row.date}
                          onChange={(e) =>
                            setDebtRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, date: e.target.value } : x))
                            )
                          }
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        className="dp-input py-2 text-xs"
                        placeholder="Телефон (+996...)"
                        value={row.phone}
                        onChange={(e) =>
                          setDebtRows((prev) =>
                            prev.map((x) => (x.id === row.id ? { ...x, phone: e.target.value } : x))
                          )
                        }
                      />
                      {modules.multiCurrency && (
                        <select
                          className="dp-input py-2 text-xs"
                          value={row.currency}
                          onChange={(e) =>
                            setDebtRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, currency: e.target.value as Currency } : x))
                            )
                          }
                        >
                          <option value="KGS">Сом (KGS)</option>
                          <option value="USD">Доллар (USD)</option>
                          <option value="RUB">Рубль (RUB)</option>
                        </select>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MODE 3: EXPENSE RECEIPT */}
        {mode === 'receipt' && (
          <div className="space-y-3 p-4 rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Сумма чека, сом</label>
                <input
                  type="number"
                  step="any"
                  className="dp-input text-lg font-extrabold tabular-nums"
                  placeholder="0"
                  value={receiptData.total || ''}
                  onChange={(e) => setReceiptData((p) => ({ ...p, total: Number(e.target.value) || 0 }))}
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Категория расхода</label>
                <select
                  className="dp-input"
                  value={receiptData.category}
                  onChange={(e) => setReceiptData((p) => ({ ...p, category: e.target.value }))}
                >
                  {settings.expenseCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Дата чека</label>
                <input
                  type="date"
                  className="dp-input text-xs"
                  value={receiptData.date}
                  onChange={(e) => setReceiptData((p) => ({ ...p, date: e.target.value }))}
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Комментарий</label>
                <input
                  className="dp-input text-xs"
                  placeholder="За что оплатили"
                  value={receiptData.note}
                  onChange={(e) => setReceiptData((p) => ({ ...p, note: e.target.value }))}
                />
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Raw OCR Text Editor / Manual Text Paste */}
        <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRawText((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[var(--ink-soft)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Распознанный текст (можно поправить или вставить список)
            </span>
            {showRawText ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {showRawText && (
            <div className="p-3 pt-0 space-y-2 border-t border-[var(--line)]">
              <textarea
                rows={5}
                className="dp-input text-xs font-mono leading-relaxed mt-2"
                placeholder={
                  mode === 'notebook'
                    ? 'Например:\nАзамат прораб 15000\nБакыт +996555112233 2500\nМээрим -500 аванс'
                    : 'Например:\nЦемент М400 | 10 меш | 480 | 4800\nАрматура 12мм | 25 шт | 340 | 8500'
                }
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => reparseRawText(mode)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Переразобрать в таблицу
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Thumb-Zone Footer */}
      <div className="px-4 sm:px-5 py-3 border-t border-[var(--line)] bg-[var(--surface-soft)] pb-[calc(12px+env(safe-area-inset-bottom))] shrink-0 space-y-2">
        {mode === 'invoice' && (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--ink-muted)]">
                Позиций: <strong className="text-[var(--ink)]">{tableRows.length}</strong>
                {docDate ? ` · ${formatDateRu(docDate)}` : ''}
              </span>
              <span className="text-sm font-extrabold tabular-nums text-[var(--green)]">
                Итого: {formatMoney(tableTotal, docCurrency)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              <button
                type="button"
                disabled={saving || tableRows.length === 0}
                onClick={() => void (preferPurchase && canViewSuppliers ? sendToPurchase() : sendToPosSale())}
                className="col-span-2 sm:flex-1 py-2.5 px-4 dp-btn-primary text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {preferPurchase && canViewSuppliers ? (
                  <>
                    <Truck className="w-4 h-4" /> В приход на склад
                  </>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4" /> В продажу (корзина)
                  </>
                )}
              </button>
              {canViewSuppliers && (
                <button
                  type="button"
                  disabled={saving || tableRows.length === 0}
                  onClick={() => void (preferPurchase ? sendToPosSale() : sendToPurchase())}
                  className="py-2.5 px-3 dp-btn-secondary text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {preferPurchase ? (
                    <>
                      <ShoppingCart className="w-3.5 h-3.5 text-[var(--green)]" /> В продажу
                    </>
                  ) : (
                    <>
                      <Truck className="w-3.5 h-3.5 text-[var(--green)]" /> В приход
                    </>
                  )}
                </button>
              )}
              {canEditStock && (
                <button
                  type="button"
                  disabled={saving || tableRows.length === 0}
                  onClick={() => void saveRowsAsNewProducts()}
                  className="py-2.5 px-3 dp-btn-secondary text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  title="Создать позиции на складе как новые товары"
                >
                  <Boxes className="w-3.5 h-3.5 text-[var(--green)]" /> На склад
                </button>
              )}
              <button
                type="button"
                disabled={tableRows.length === 0}
                onClick={() => void exportOcrTableToExcel(tableRows, counterpartyName || 'Таблица')}
                className="py-2.5 px-3 dp-btn-secondary text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                title="Скачать таблицу в Excel"
              >
                <Download className="w-3.5 h-3.5" /> Excel
              </button>
            </div>
          </>
        )}

        {mode === 'notebook' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs">
              К переносу: <strong>{validDebtRows.length}</strong> строк на{' '}
              <strong className="text-sm text-[var(--green)] tabular-nums">{formatMoney(debtTotalKgs)}</strong>
            </div>
            <button
              type="button"
              disabled={saving || validDebtRows.length === 0}
              onClick={() => void saveNotebookDebts()}
              className="w-full sm:w-auto py-2.5 px-5 dp-btn-primary text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Сохраняем...' : `Сохранить долги (${validDebtRows.length})`}
            </button>
          </div>
        )}

        {mode === 'receipt' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-xs text-[var(--ink-muted)]">
              Сумма чека: <strong className="text-sm text-[var(--ink)]">{formatMoney(receiptData.total)}</strong>
            </div>
            <button
              type="button"
              onClick={() => void openInExpenseModal()}
              className="w-full sm:w-auto py-2.5 px-5 dp-btn-primary text-sm font-bold flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" /> Заполнить расход
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Keep applyCatalogMatches referenced if needed by external consumers
export { applyCatalogMatches };
