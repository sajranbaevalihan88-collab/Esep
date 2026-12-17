import type { Customer, Product, StoreSettings, Supplier, Transaction, UnitType } from '../types/domain';
import { UNIT_OPTIONS } from '../types/domain';
import { computeCustomerLedger, computeSupplierLedger, formatDateRu, nowLocalIso, uid } from './finance';

export async function exportFullExcelWorkbook(params: {
  settings: StoreSettings;
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  transactions: Transaction[];
}) {
  const XLSX = await import('xlsx');
  const { settings, products, customers, suppliers, transactions } = params;
  const wb = XLSX.utils.book_new();

  // 1. Products
  const prodRows = products
    .filter((p) => !p.deletedAt)
    .map((p) => ({
      Код: p.sku,
      Штрихкод: p.barcode,
      Название: p.name,
      Категория: p.category,
      Единица: p.unit,
      Остаток: p.stock,
      'На хранении': p.reservedStock || 0,
      'Мин. остаток': p.minStock,
      'Цена розн. (сом)': p.retailPrice,
      'Цена опт. (сом)': p.wholesalePrice,
      'Закупка': p.purchasePrice,
      'Валюта закупки': p.purchaseCurrency,
      'В упаковке': p.packQty,
      'Вес 1 шт (кг)': p.weightKg,
      Статус: p.archived ? 'Архив' : 'Активен',
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prodRows), 'Склад');

  // 2. Customers
  const custRows = customers
    .filter((c) => !c.deletedAt)
    .map((c) => {
      const ledger = computeCustomerLedger(c, transactions, settings.fxRates);
      return {
        Имя: c.name,
        Телефон: c.phone,
        Валюта: c.currency,
        'Текущий долг': ledger.balance,
        'Долг в сомах': Math.round(ledger.balanceKgs),
        'Лимит долга': c.creditLimit,
        'Срок оплаты': c.dueDate || '',
        'Просрочка (дн)': ledger.overdueDays,
        'Оптовик': c.isWholesale ? 'Да' : 'Нет',
        Адрес: c.address,
        Заметка: c.notes,
      };
    });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(custRows), 'Клиенты и долги');

  // 3. Suppliers
  const supRows = suppliers
    .filter((s) => !s.deletedAt)
    .map((s) => {
      const ledger = computeSupplierLedger(s, transactions, settings.fxRates);
      return {
        Поставщик: s.name,
        Телефон: s.phone,
        Валюта: s.currency,
        'Наш долг': ledger.balance,
        'Долг в сомах': Math.round(ledger.balanceKgs),
        Адрес: s.address,
        Заметка: s.notes,
      };
    });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(supRows), 'Поставщики');

  // 4. Transactions
  const txRows = transactions
    .filter((t) => !t.deletedAt)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => ({
      Номер: t.number,
      Дата: formatDateRu(t.date, true),
      Тип: t.type,
      Контрагент: t.customerName || t.supplierName || t.expenseCategory || '—',
      Объект: t.branchName || '',
      Валюта: t.currency,
      Сумма: t.total,
      'Сумма (сом)': t.totalKgs,
      Оплачено: t.paidAmount,
      'В долг / Изм. долга': t.debtDelta,
      'Себестоимость (сом)': t.totalCostKgs,
      'Вес (кг)': t.totalWeightKg,
      Сотрудник: t.staffName,
      Статус: t.voided ? `ОТМЕНЕНО (${t.voidReason || ''})` : 'Активно',
      Комментарий: t.notes,
    }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Все операции');

  const safeName = (settings.storeName || 'esep').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  const datePart = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${safeName}_Esep_${datePart}.xlsx`);
}

export async function downloadProductsTemplateExcel() {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const sample = [
    {
      Название: 'Цемент М400 50кг',
      Код: 'CEM-400',
      Штрихкод: '4700010004001',
      Категория: 'Цемент и сухие смеси',
      Единица: 'мешок',
      'Цена розн.': 460,
      'Цена опт.': 435,
      Закупка: 385,
      Валюта: 'KGS',
      Остаток: 100,
      'Мин. остаток': 20,
      'В упаковке': 40,
      'Вес кг': 50,
    },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sample), 'Товары');
  XLSX.writeFile(wb, 'Esep_Шаблон_Склад.xlsx');
}

export async function parseProductsFromExcel(file: File): Promise<Product[]> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  const now = nowLocalIso();

  const imported: Product[] = [];
  for (const r of rows) {
    const name = String(r['Название'] || r['name'] || r['Товар'] || '').trim();
    if (!name) continue;
    const rawUnit = String(r['Единица'] || r['unit'] || 'шт').trim() as UnitType;
    const unit: UnitType = UNIT_OPTIONS.includes(rawUnit) ? rawUnit : 'шт';
    const rawCur = String(r['Валюта'] || r['Валюта закупки'] || 'KGS').toUpperCase();
    const purchaseCurrency = rawCur === 'USD' || rawCur === 'RUB' ? rawCur : 'KGS';

    imported.push({
      id: uid('prd'),
      name,
      sku: String(r['Код'] || r['SKU'] || '').trim() || `SKU-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      barcode: String(r['Штрихкод'] || r['barcode'] || '').trim(),
      category: String(r['Категория'] || 'Общее').trim(),
      unit,
      retailPrice: Number(r['Цена розн.'] || r['Цена розн. (сом)'] || r['Цена'] || 0) || 0,
      wholesalePrice: Number(r['Цена опт.'] || r['Цена опт. (сом)'] || 0) || 0,
      purchasePrice: Number(r['Закупка'] || r['Цена закупки'] || 0) || 0,
      purchaseCurrency,
      stock: Number(r['Остаток'] || 0) || 0,
      reservedStock: 0,
      minStock: Number(r['Мин. остаток'] || 5) || 5,
      packQty: Number(r['В упаковке'] || 1) || 1,
      weightKg: Number(r['Вес кг'] || r['Вес 1 шт (кг)'] || 0) || 0,
      aliases: '',
      showInCatalog: true,
      catalogOrder: imported.length + 1,
      archived: false,
      createdAt: now,
      updatedAt: now,
    });
  }
  return imported;
}

export async function exportOcrTableToExcel(
  rows: { code?: string; name: string; qty: number; unit: string; unitPrice: number; total: number }[],
  title = 'Таблица'
) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const data = rows.map((r, idx) => ({
    '№': idx + 1,
    Код: r.code || '',
    Наименование: r.name,
    'Кол-во': r.qty,
    'Ед. изм.': r.unit,
    Цена: r.unitPrice,
    Сумма: r.total,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Распознано');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Esep_${title}_${stamp}.xlsx`);
}
