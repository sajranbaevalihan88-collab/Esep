import type {
  Currency,
  Customer,
  LineItem,
  PaymentMethod,
  Product,
  StoreSettings,
  Supplier,
  Transaction,
} from '../types/domain';

export const CURRENCY_SYMBOLS: Record<Currency, string> = {
  KGS: 'сом',
  USD: '$',
  RUB: '₽',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, { ru: string; ky: string; short: string }> = {
  cash: { ru: 'Наличные (Касса)', ky: 'Накталай (Касса)', short: 'Нал' },
  mbank: { ru: 'MBank', ky: 'MBank', short: 'MBank' },
  optima: { ru: 'Optima Bank', ky: 'Optima Bank', short: 'Optima' },
  odengi: { ru: 'О!Деньги', ky: 'О!Деньги', short: 'О!Деньги' },
  card: { ru: 'Элкарт / Visa', ky: 'Карта', short: 'Карта' },
  usd_cash: { ru: 'Касса USD ($)', ky: 'USD Касса ($)', short: 'USD' },
};

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nowLocalIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

export function dateKey(iso: string): string {
  return iso.slice(0, 10);
}

export function formatMoney(amount: number, currency: Currency = 'KGS', compact = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const rounded = currency === 'KGS' ? Math.round(safe) : Math.round(safe * 100) / 100;
  if (compact && Math.abs(rounded) >= 1_000_000) {
    const val = (rounded / 1_000_000).toFixed(1).replace('.0', '');
    return currency === 'USD' ? `$${val}M` : `${val}M ${CURRENCY_SYMBOLS[currency]}`;
  }
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: currency === 'KGS' ? 0 : rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: currency === 'KGS' ? 0 : 2,
  }).format(rounded);
  if (currency === 'USD') return `$${formatted}`;
  return `${formatted} ${CURRENCY_SYMBOLS[currency]}`;
}

export function formatNumber(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(n);
}

export function formatDateRu(iso: string, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dateStr = d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  if (!withTime) return dateStr;
  const timeStr = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
}

export function getFxRate(currency: Currency, fxRates: { USD: number; RUB: number }): number {
  if (currency === 'USD') return fxRates.USD || 87.45;
  if (currency === 'RUB') return fxRates.RUB || 0.94;
  return 1;
}

export function toKgs(amount: number, currency: Currency, fxRates: { USD: number; RUB: number }): number {
  return Math.round(amount * getFxRate(currency, fxRates) * 100) / 100;
}

export function fromKgs(amountKgs: number, currency: Currency, fxRates: { USD: number; RUB: number }): number {
  const rate = getFxRate(currency, fxRates);
  if (currency === 'KGS' || !rate) return Math.round(amountKgs * 100) / 100;
  return Math.round((amountKgs / rate) * 100) / 100;
}

export function convertCurrency(
  amount: number,
  from: Currency,
  to: Currency,
  fxRates: { USD: number; RUB: number }
): number {
  if (from === to) return Math.round(amount * 100) / 100;
  const kgs = toKgs(amount, from, fxRates);
  return fromKgs(kgs, to, fxRates);
}

export function getProductCostKgs(product: Product, fxRates: { USD: number; RUB: number }): number {
  return toKgs(product.purchasePrice, product.purchaseCurrency, fxRates);
}

export function getProductMargin(product: Product, fxRates: { USD: number; RUB: number }) {
  const costKgs = getProductCostKgs(product, fxRates);
  const profitKgs = product.retailPrice - costKgs;
  const marginPct = product.retailPrice > 0 ? (profitKgs / product.retailPrice) * 100 : 0;
  const markupPct = costKgs > 0 ? (profitKgs / costKgs) * 100 : 0;
  return {
    costKgs,
    profitKgs,
    marginPct: Math.round(marginPct * 10) / 10,
    markupPct: Math.round(markupPct * 10) / 10,
    belowCost: costKgs > 0 && product.retailPrice < costKgs,
  };
}

export interface RunningLedgerRow {
  tx: Transaction;
  delta: number;
  balanceAfter: number;
}

export function computeCustomerLedger(
  customer: Customer,
  transactions: Transaction[],
  fxRates: { USD: number; RUB: number }
) {
  const related = transactions
    .filter((t) => !t.deletedAt && !t.voided && t.customerId === customer.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  let running = customer.openingBalance || 0;
  const history: RunningLedgerRow[] = [];
  let totalSales = 0;
  let totalPaid = 0;
  let lastSaleDate: string | null = null;
  let lastDebtIncreaseDate: string | null = null;

  for (const tx of related) {
    const delta = tx.debtDelta || 0;
    running = Math.round((running + delta) * 100) / 100;
    history.push({ tx, delta, balanceAfter: running });
    if (tx.type === 'sale') {
      totalSales += tx.total;
      totalPaid += tx.paidAmount || 0;
      lastSaleDate = tx.date;
      if (delta > 0) lastDebtIncreaseDate = tx.date;
    } else if (tx.type === 'payment_in') {
      totalPaid += tx.paidAmount;
    }
  }

  const balance = running;
  const balanceKgs = toKgs(balance, customer.currency, fxRates);
  const today = todayIsoDate();
  let overdueDays = 0;
  if (balance > 0 && customer.dueDate && customer.dueDate < today) {
    overdueDays = Math.floor((Date.parse(today) - Date.parse(customer.dueDate)) / 86_400_000);
  } else if (balance > 0 && lastDebtIncreaseDate) {
    const daysSince = Math.floor((Date.parse(today) - Date.parse(dateKey(lastDebtIncreaseDate))) / 86_400_000);
    if (daysSince > 14 && !customer.dueDate) {
      overdueDays = daysSince - 14;
    }
  }

  return {
    balance,
    balanceKgs,
    totalSales,
    totalPaid,
    lastSaleDate,
    overdueDays,
    isOverdue: overdueDays > 0 && balance > 0,
    isOverLimit: customer.creditLimit > 0 && balance > customer.creditLimit,
    history: history.reverse(),
  };
}

export function computeSupplierLedger(
  supplier: Supplier,
  transactions: Transaction[],
  fxRates: { USD: number; RUB: number }
) {
  const related = transactions
    .filter((t) => !t.deletedAt && !t.voided && t.supplierId === supplier.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  let running = supplier.openingBalance || 0;
  const history: RunningLedgerRow[] = [];
  let totalPurchased = 0;
  let totalPaid = 0;

  for (const tx of related) {
    const delta = tx.debtDelta || 0;
    running = Math.round((running + delta) * 100) / 100;
    history.push({ tx, delta, balanceAfter: running });
    if (tx.type === 'purchase') totalPurchased += tx.total;
    if (tx.type === 'payment_out') totalPaid += tx.paidAmount;
  }

  return {
    balance: running,
    balanceKgs: toKgs(running, supplier.currency, fxRates),
    totalPurchased,
    totalPaid,
    history: history.reverse(),
  };
}

export function computeWalletBalances(
  settings: StoreSettings,
  transactions: Transaction[]
): Record<PaymentMethod, number> {
  const balances: Record<PaymentMethod, number> = {
    cash: settings.walletsOpening?.cash || 0,
    mbank: settings.walletsOpening?.mbank || 0,
    optima: settings.walletsOpening?.optima || 0,
    odengi: settings.walletsOpening?.odengi || 0,
    card: settings.walletsOpening?.card || 0,
    usd_cash: settings.walletsOpening?.usd_cash || 0,
  };

  for (const tx of transactions) {
    if (tx.deletedAt || tx.voided) continue;

    if (tx.type === 'transfer') {
      if (tx.transferFrom && tx.transferTo) {
        balances[tx.transferFrom] = (balances[tx.transferFrom] || 0) - tx.total;
        balances[tx.transferTo] = (balances[tx.transferTo] || 0) + tx.total;
      }
      continue;
    }

    if (tx.type === 'cash_withdrawal') {
      const m = tx.payments[0]?.method || 'cash';
      balances[m] = (balances[m] || 0) - tx.total;
      continue;
    }

    const isInflow = tx.type === 'sale' || tx.type === 'payment_in' || tx.type === 'return_supplier';
    const isOutflow =
      tx.type === 'purchase' ||
      tx.type === 'payment_out' ||
      tx.type === 'expense' ||
      tx.type === 'return_customer';

    for (const split of tx.payments || []) {
      // Wallet-native amount: usd_cash stores USD, all other wallets store KGS
      const rawAmt = split.amount || 0;
      const amtInWallet =
        split.method === 'usd_cash'
          ? tx.currency === 'USD'
            ? rawAmt
            : Math.round((rawAmt / (settings.fxRates.USD || 87.45)) * 100) / 100
          : tx.currency === 'KGS'
            ? rawAmt
            : Math.round(rawAmt * (tx.fxRate || getFxRate(tx.currency, settings.fxRates)));
      if (isInflow) {
        balances[split.method] = Math.round(((balances[split.method] || 0) + amtInWallet) * 100) / 100;
      } else if (isOutflow) {
        balances[split.method] = Math.round(((balances[split.method] || 0) - amtInWallet) * 100) / 100;
      }
    }
  }

  return balances;
}

export function computePeriodMetrics(
  transactions: Transaction[],
  settings: StoreSettings,
  startDate: string,
  endDate: string
) {
  let salesTotalKgs = 0;
  let salesCreditKgs = 0;
  let salesCount = 0;
  let purchasesTotalKgs = 0;
  let cashInKgs = 0;
  let drawerCashInKgs = 0;
  let transferInKgs = 0;
  let cashOutSuppliersKgs = 0;
  let drawerCashOutSuppliersKgs = 0;
  let transferOutSuppliersKgs = 0;
  let expensesKgs = 0;
  let cashExpensesKgs = 0;
  let cashRefundsKgs = 0;
  let withdrawalsKgs = 0;
  let cashWithdrawalsKgs = 0;
  let cashTransferNetKgs = 0;
  let cogsKgs = 0;
  let customerNewDebtKgs = 0;
  let customerDebtPaidKgs = 0;
  let supplierNewDebtKgs = 0;
  let supplierDebtPaidKgs = 0;

  const active = transactions.filter(
    (t) => !t.deletedAt && !t.voided && dateKey(t.date) >= startDate && dateKey(t.date) <= endDate
  );

  for (const tx of active) {
    const rate = tx.fxRate || getFxRate(tx.currency, settings.fxRates);

    if (tx.type === 'sale') {
      salesTotalKgs += tx.totalKgs;
      salesCount++;
      cogsKgs += tx.totalCostKgs || 0;
      if (tx.debtDelta > 0) {
        const dKgs = tx.debtDelta * rate;
        salesCreditKgs += dKgs;
        customerNewDebtKgs += dKgs;
      }
      for (const p of tx.payments) {
        const pKgs =
          p.method === 'usd_cash'
            ? p.amount * settings.fxRates.USD
            : tx.currency === 'KGS'
              ? p.amount
              : p.amount * rate;
        if (p.method === 'cash' || p.method === 'usd_cash') cashInKgs += pKgs;
        else transferInKgs += pKgs;
        if (p.method === 'cash') drawerCashInKgs += pKgs;
      }
    } else if (tx.type === 'payment_in') {
      customerDebtPaidKgs += tx.paidKgs;
      for (const p of tx.payments) {
        const pKgs =
          p.method === 'usd_cash'
            ? p.amount * settings.fxRates.USD
            : tx.currency === 'KGS'
              ? p.amount
              : p.amount * rate;
        if (p.method === 'cash' || p.method === 'usd_cash') cashInKgs += pKgs;
        else transferInKgs += pKgs;
        if (p.method === 'cash') drawerCashInKgs += pKgs;
      }
    } else if (tx.type === 'purchase') {
      purchasesTotalKgs += tx.totalKgs;
      if (tx.debtDelta > 0) {
        supplierNewDebtKgs += tx.debtDelta * rate;
      }
      for (const p of tx.payments) {
        const pKgs =
          p.method === 'usd_cash'
            ? p.amount * settings.fxRates.USD
            : tx.currency === 'KGS'
              ? p.amount
              : p.amount * rate;
        if (p.method === 'cash' || p.method === 'usd_cash') cashOutSuppliersKgs += pKgs;
        else transferOutSuppliersKgs += pKgs;
        if (p.method === 'cash') drawerCashOutSuppliersKgs += pKgs;
      }
    } else if (tx.type === 'payment_out') {
      supplierDebtPaidKgs += tx.paidKgs;
      for (const p of tx.payments) {
        const pKgs =
          p.method === 'usd_cash'
            ? p.amount * settings.fxRates.USD
            : tx.currency === 'KGS'
              ? p.amount
              : p.amount * rate;
        if (p.method === 'cash' || p.method === 'usd_cash') cashOutSuppliersKgs += pKgs;
        else transferOutSuppliersKgs += pKgs;
        if (p.method === 'cash') drawerCashOutSuppliersKgs += pKgs;
      }
    } else if (tx.type === 'expense') {
      expensesKgs += tx.totalKgs;
      for (const p of tx.payments) {
        if (p.method === 'cash') cashExpensesKgs += p.amount;
      }
    } else if (tx.type === 'cash_withdrawal') {
      withdrawalsKgs += tx.totalKgs;
      const m = tx.payments[0]?.method || 'cash';
      if (m === 'cash') cashWithdrawalsKgs += tx.total;
    } else if (tx.type === 'transfer') {
      if (tx.transferTo === 'cash') cashTransferNetKgs += tx.total;
      if (tx.transferFrom === 'cash') cashTransferNetKgs -= tx.total;
    } else if (tx.type === 'return_customer') {
      salesTotalKgs -= tx.totalKgs;
      cogsKgs -= tx.totalCostKgs || 0;
      if (tx.debtDelta < 0) customerDebtPaidKgs += Math.abs(tx.debtDelta * rate);
      for (const p of tx.payments) {
        if (p.method === 'cash') {
          const pKgs = tx.currency === 'KGS' ? p.amount : p.amount * rate;
          cashRefundsKgs += pKgs;
        }
      }
    } else if (tx.type === 'return_supplier') {
      if (tx.debtDelta < 0) supplierDebtPaidKgs += Math.abs(tx.debtDelta * rate);
      for (const p of tx.payments) {
        if (p.method === 'cash') {
          const pKgs = tx.currency === 'KGS' ? p.amount : p.amount * rate;
          drawerCashInKgs += pKgs;
        }
      }
    }
  }

  const grossProfitKgs = salesTotalKgs - cogsKgs;
  const netProfitKgs = grossProfitKgs - expensesKgs;
  const totalReceivedKgs = cashInKgs + transferInKgs;

  return {
    count: active.length,
    salesCount,
    salesTotalKgs: Math.round(salesTotalKgs),
    salesCreditKgs: Math.round(salesCreditKgs),
    purchasesTotalKgs: Math.round(purchasesTotalKgs),
    cashInKgs: Math.round(cashInKgs),
    drawerCashInKgs: Math.round(drawerCashInKgs),
    transferInKgs: Math.round(transferInKgs),
    totalReceivedKgs: Math.round(totalReceivedKgs),
    cashOutSuppliersKgs: Math.round(cashOutSuppliersKgs),
    drawerCashOutSuppliersKgs: Math.round(drawerCashOutSuppliersKgs),
    transferOutSuppliersKgs: Math.round(transferOutSuppliersKgs),
    expensesKgs: Math.round(expensesKgs),
    cashExpensesKgs: Math.round(cashExpensesKgs),
    cashRefundsKgs: Math.round(cashRefundsKgs),
    withdrawalsKgs: Math.round(withdrawalsKgs),
    cashWithdrawalsKgs: Math.round(cashWithdrawalsKgs),
    cashTransferNetKgs: Math.round(cashTransferNetKgs),
    cogsKgs: Math.round(cogsKgs),
    grossProfitKgs: Math.round(grossProfitKgs),
    netProfitKgs: Math.round(netProfitKgs),
    customerNewDebtKgs: Math.round(customerNewDebtKgs),
    customerDebtPaidKgs: Math.round(customerDebtPaidKgs),
    customerNetDebtDeltaKgs: Math.round(customerNewDebtKgs - customerDebtPaidKgs),
    supplierNewDebtKgs: Math.round(supplierNewDebtKgs),
    supplierDebtPaidKgs: Math.round(supplierDebtPaidKgs),
    supplierNetDebtDeltaKgs: Math.round(supplierNewDebtKgs - supplierDebtPaidKgs),
  };
}

export function buildDailySeries(transactions: Transaction[], settings: StoreSettings, days = 14) {
  const series: { date: string; label: string; sales: number; profit: number; expenses: number }[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const m = computePeriodMetrics(transactions, settings, iso, iso);
    series.push({
      date: iso,
      label: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`,
      sales: m.salesTotalKgs,
      profit: m.netProfitKgs,
      expenses: m.expensesKgs,
    });
  }
  return series;
}

export function computeFullAnalytics(
  products: Product[],
  customers: Customer[],
  transactions: Transaction[],
  settings: StoreSettings
) {
  const activeProducts = products.filter((p) => !p.deletedAt && !p.archived);
  const activeSales = transactions.filter((t) => !t.deletedAt && !t.voided && t.type === 'sale');

  const nowMs = Date.now();
  const dayMs = 86_400_000;

  // Revenue & qty sold per product
  const prodStats = new Map<
    string,
    { revenue: number; profit: number; qty: number; qty14d: number; lastSoldMs: number }
  >();

  for (const tx of activeSales) {
    const txMs = Date.parse(tx.date) || nowMs;
    const is14d = nowMs - txMs <= 14 * dayMs;
    for (const item of tx.items) {
      if (!item.productId) continue;
      const cur = prodStats.get(item.productId) || {
        revenue: 0,
        profit: 0,
        qty: 0,
        qty14d: 0,
        lastSoldMs: 0,
      };
      cur.revenue += item.total * (tx.fxRate || 1);
      cur.profit += item.total * (tx.fxRate || 1) - item.costPriceKgs * item.qty;
      cur.qty += item.qty;
      if (is14d) cur.qty14d += item.qty;
      if (txMs > cur.lastSoldMs) cur.lastSoldMs = txMs;
      prodStats.set(item.productId, cur);
    }
  }

  // ABC analysis
  const ranked = activeProducts
    .map((p) => {
      const s = prodStats.get(p.id) || { revenue: 0, profit: 0, qty: 0, qty14d: 0, lastSoldMs: 0 };
      const margin = getProductMargin(p, settings.fxRates);
      return {
        product: p,
        ...s,
        costKgs: margin.costKgs,
        marginPct: margin.marginPct,
        belowCost: margin.belowCost,
        stockValueCost: Math.max(0, p.stock) * margin.costKgs,
        stockValueRetail: Math.max(0, p.stock) * p.retailPrice,
        abc: 'C' as 'A' | 'B' | 'C',
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const totalRev = ranked.reduce((acc, r) => acc + r.revenue, 0);
  let cumulative = 0;
  for (const r of ranked) {
    const prevShare = totalRev > 0 ? cumulative / totalRev : 1;
    cumulative += r.revenue;
    if (r.revenue === 0) r.abc = 'C';
    else if (prevShare < 0.8) r.abc = 'A';
    else if (prevShare < 0.95) r.abc = 'B';
    else r.abc = 'C';
  }

  // Dead stock (stock > 0 and no sale in 30 days, excluding services)
  const deadStock = ranked.filter(
    (r) => !r.product.isService && r.product.stock > 0 && (r.lastSoldMs === 0 || nowMs - r.lastSoldMs > 30 * dayMs)
  );
  const frozenCapitalKgs = deadStock.reduce((acc, r) => acc + r.stockValueCost, 0);

  // Below cost
  const belowCostItems = ranked.filter((r) => r.belowCost);

  // Smart Reorder suggestions (excluding services)
  const reorderList = ranked
    .filter((r) => !r.product.isService)
    .map((r) => {
      const forecast14d = Math.ceil(r.qty14d * 1.25);
      const target = Math.max(r.product.minStock * 2, forecast14d, r.product.minStock);
      const suggestedOrder = Math.max(0, Math.ceil(target - r.product.stock));
      const isLow = r.product.stock <= r.product.minStock || (r.qty14d > 0 && r.product.stock < r.qty14d * 0.5);
      return {
        ...r,
        forecast14d,
        suggestedOrder: isLow ? Math.max(suggestedOrder, r.product.packQty || 1) : 0,
        isLow,
      };
    })
    .filter((r) => r.isLow);

  // Debtor aging
  const aging = { fresh: 0, medium: 0, overdue: 0, totalDebtKgs: 0 };
  const topCustomers = customers
    .filter((c) => !c.deletedAt)
    .map((c) => {
      const ledger = computeCustomerLedger(c, transactions, settings.fxRates);
      if (ledger.balanceKgs > 0) {
        aging.totalDebtKgs += ledger.balanceKgs;
        if (ledger.overdueDays > 30) aging.overdue += ledger.balanceKgs;
        else if (ledger.overdueDays > 0) aging.medium += ledger.balanceKgs;
        else aging.fresh += ledger.balanceKgs;
      }
      return { customer: c, ...ledger };
    })
    .sort((a, b) => b.totalSales - a.totalSales);

  // Seller performance
  const sellerMap = new Map<
    string,
    { staffId: string; staffName: string; salesCount: number; salesTotal: number; collected: number; creditIssued: number }
  >();
  for (const tx of transactions) {
    if (tx.deletedAt || tx.voided) continue;
    if (tx.type !== 'sale' && tx.type !== 'payment_in') continue;
    const key = tx.staffId || 'owner';
    const cur = sellerMap.get(key) || {
      staffId: key,
      staffName: tx.staffName || 'Владелец',
      salesCount: 0,
      salesTotal: 0,
      collected: 0,
      creditIssued: 0,
    };
    if (tx.type === 'sale') {
      cur.salesCount++;
      cur.salesTotal += tx.totalKgs;
      cur.collected += tx.paidKgs;
      if (tx.debtDelta > 0) cur.creditIssued += tx.debtDelta * (tx.fxRate || 1);
    } else if (tx.type === 'payment_in') {
      cur.collected += tx.paidKgs;
    }
    sellerMap.set(key, cur);
  }

  return {
    ranked,
    deadStock,
    frozenCapitalKgs: Math.round(frozenCapitalKgs),
    belowCostItems,
    reorderList,
    aging,
    topCustomers,
    sellers: Array.from(sellerMap.values()).sort((a, b) => b.salesTotal - a.salesTotal),
    totalInventoryCostKgs: Math.round(ranked.reduce((a, r) => a + r.stockValueCost, 0)),
    totalInventoryRetailKgs: Math.round(ranked.reduce((a, r) => a + r.stockValueRetail, 0)),
  };
}

export function cleanPhoneForWhatsApp(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) return '996' + digits.slice(1);
  if (digits.length === 9) return '996' + digits;
  return digits;
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const cleaned = cleanPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function fillMessageTemplate(
  template: string,
  vars: Record<string, string | number>
): string {
  const lines = template.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    let hadEmptyPlaceholder = false;
    let hadNonEmptyPlaceholder = false;
    const replaced = line.replace(/\{([^}]+)\}/g, (_, key: string) => {
      const val = vars[key.trim()];
      if (val === undefined) return `{${key}}`;
      const str = String(val).trim();
      if (!str) {
        hadEmptyPlaceholder = true;
        return '';
      }
      hadNonEmptyPlaceholder = true;
      return str;
    });
    if (hadEmptyPlaceholder && !hadNonEmptyPlaceholder && /:\s*\.?$/.test(replaced.trim())) {
      continue;
    }
    out.push(replaced);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function calcLineItem(
  base: Omit<LineItem, 'total'> & { discount?: number }
): LineItem {
  const gross = base.qty * base.unitPrice;
  const disc = Math.max(0, Math.min(gross, base.discount || 0));
  return {
    ...base,
    discount: disc,
    total: Math.round((gross - disc) * 100) / 100,
  };
}

/**
 * Extracts polite first name for WhatsApp greetings so internal notes
 * like "Нурлан (прораб, Дордой)" become "Нурлан".
 */
export function extractFirstName(fullName: string): string {
  const cleaned = (fullName || '').replace(/\([^)]*\)/g, '').trim();
  if (!cleaned) return 'Клиент';
  const lower = cleaned.toLowerCase();
  if (lower.startsWith('осоо') || lower.startsWith('ип ') || lower.startsWith('магазин') || lower.startsWith('тд ')) {
    return cleaned;
  }
  return cleaned.split(/\s+/)[0] || cleaned;
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nextFridayIso(): string {
  const d = new Date();
  const day = d.getDay(); // 0 Sun .. 5 Fri .. 6 Sat
  const diff = (5 - day + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildMonthCalendar(
  transactions: Transaction[],
  settings: StoreSettings,
  yearMonth: string // YYYY-MM
) {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const monthIdx = (Number(mStr) || new Date().getMonth() + 1) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  // Monday-first weekday offset (0 = Mon ... 6 = Sun)
  const leadingBlanks = (firstDay.getDay() + 6) % 7;

  const days: { date: string; day: number; sales: number; profit: number; count: number }[] = [];
  let maxSales = 0;
  let bestDay: { date: string; sales: number } | null = null;
  let activeDays = 0;
  let totalSales = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const m = computePeriodMetrics(transactions, settings, iso, iso);
    days.push({ date: iso, day: d, sales: m.salesTotalKgs, profit: m.netProfitKgs, count: m.salesCount });
    totalSales += m.salesTotalKgs;
    if (m.salesCount > 0 || m.salesTotalKgs > 0) {
      activeDays++;
    }
    if (m.salesTotalKgs > maxSales) {
      maxSales = m.salesTotalKgs;
      bestDay = { date: iso, sales: m.salesTotalKgs };
    }
  }

  return {
    year,
    monthIdx,
    leadingBlanks,
    days,
    maxSales,
    bestDay,
    avgSales: activeDays > 0 ? Math.round(totalSales / activeDays) : 0,
    totalSales,
    activeDays,
  };
}
