import Dexie, { type Table } from 'dexie';
import type {
  AuditEntry,
  CashDayClose,
  CatalogOrder,
  Customer,
  DocumentItem,
  Product,
  Quote,
  StaffMember,
  StocktakeSession,
  StoreSettings,
  Supplier,
  SyncEntityType,
  SyncMetaRecord,
  SyncOutboxItem,
  Transaction,
} from '../types/domain';
import { nowLocalIso, uid } from '../utils/finance';

class EsepDB extends Dexie {
  products!: Table<Product, string>;
  customers!: Table<Customer, string>;
  suppliers!: Table<Supplier, string>;
  transactions!: Table<Transaction, string>;
  quotes!: Table<Quote, string>;
  orders!: Table<CatalogOrder, string>;
  documents!: Table<DocumentItem, string>;
  stocktakes!: Table<StocktakeSession, string>;
  cashDayCloses!: Table<CashDayClose, string>;
  staff!: Table<StaffMember, string>;
  auditLogs!: Table<AuditEntry, string>;
  settings!: Table<StoreSettings, string>;
  syncOutbox!: Table<SyncOutboxItem, number>;
  syncMeta!: Table<SyncMetaRecord, string>;

  constructor() {
    super('EsepOfflineDB');
    this.version(1).stores({
      products: 'id, name, sku, barcode, category, supplierId, archived, updatedAt',
      customers: 'id, name, phone, currency, isWholesale, updatedAt',
      suppliers: 'id, name, phone, currency, updatedAt',
      transactions: 'id, number, type, date, customerId, supplierId, voided, updatedAt',
      quotes: 'id, number, date, customerId, status, updatedAt',
      orders: 'id, number, date, status, updatedAt',
      documents: 'id, kind, date, linkedTxId, updatedAt',
      stocktakes: 'id, date, status, updatedAt',
      cashDayCloses: 'id, date, closed, updatedAt',
      staff: 'id, name, role, active, updatedAt',
      auditLogs: 'id, timestamp, entityType, entityId, updatedAt',
      settings: 'id, updatedAt',
      syncOutbox: '++id, entityType, entityId, synced, updatedAt, [entityType+entityId+synced]',
      syncMeta: 'key',
    });
    this.version(2).stores({
      syncOutbox: '++id, entityType, entityId, synced, updatedAt, [entityType+entityId+synced]',
    });
  }
}

export const db = new EsepDB();

export function getTableForEntity(entityType: SyncEntityType): Table<any, string> {
  switch (entityType) {
    case 'products':
      return db.products;
    case 'customers':
      return db.customers;
    case 'suppliers':
      return db.suppliers;
    case 'transactions':
      return db.transactions;
    case 'quotes':
      return db.quotes;
    case 'orders':
      return db.orders;
    case 'documents':
      return db.documents;
    case 'stocktakes':
      return db.stocktakes;
    case 'cashDayCloses':
      return db.cashDayCloses;
    case 'staff':
      return db.staff;
    case 'auditLogs':
      return db.auditLogs;
    case 'settings':
      return db.settings;
  }
}

export async function enqueueOutbox(
  entityType: SyncEntityType,
  entityId: string,
  op: 'upsert' | 'delete',
  payload: unknown,
  updatedAt: string
) {
  // Collapse previous unsynced outbox entry for same entity so queue stays compact
  const existing = await db.syncOutbox
    .where({ entityType, entityId, synced: 0 })
    .first();

  if (existing && existing.id !== undefined) {
    await db.syncOutbox.update(existing.id, {
      op,
      payload,
      updatedAt,
      attempts: 0,
      lastError: undefined,
    });
  } else {
    await db.syncOutbox.add({
      entityType,
      entityId,
      op,
      payload,
      updatedAt,
      synced: 0,
      attempts: 0,
    });
  }
}

export async function saveEntity<T extends { id: string; updatedAt: string }>(
  entityType: SyncEntityType,
  record: T,
  audit?: { actorName: string; actorRole: StaffMember['role']; action: string; summary: string; diff?: string }
): Promise<T> {
  const updatedAt = nowLocalIso();
  const next = { ...record, updatedAt };
  const table = getTableForEntity(entityType);

  await db.transaction('rw', [table, db.syncOutbox, db.auditLogs], async () => {
    await table.put(next);
    await enqueueOutbox(entityType, next.id, 'upsert', next, updatedAt);
    if (audit) {
      const entry: AuditEntry = {
        id: uid('aud'),
        timestamp: updatedAt,
        actorName: audit.actorName,
        actorRole: audit.actorRole,
        action: audit.action,
        entityType,
        entityId: next.id,
        summary: audit.summary,
        diff: audit.diff,
        updatedAt,
      };
      await db.auditLogs.put(entry);
      await enqueueOutbox('auditLogs', entry.id, 'upsert', entry, updatedAt);
    }
  });

  return next;
}

export async function softDeleteEntity(
  entityType: SyncEntityType,
  id: string,
  audit?: { actorName: string; actorRole: StaffMember['role']; summary: string }
) {
  const updatedAt = nowLocalIso();
  const table = getTableForEntity(entityType);

  await db.transaction('rw', [table, db.syncOutbox, db.auditLogs], async () => {
    const existing = await table.get(id);
    if (!existing) return;
    const deleted = { ...existing, deletedAt: updatedAt, updatedAt };
    await table.put(deleted);
    await enqueueOutbox(entityType, id, 'upsert', deleted, updatedAt);
    if (audit) {
      const entry: AuditEntry = {
        id: uid('aud'),
        timestamp: updatedAt,
        actorName: audit.actorName,
        actorRole: audit.actorRole,
        action: 'delete',
        entityType,
        entityId: id,
        summary: audit.summary,
        updatedAt,
      };
      await db.auditLogs.put(entry);
      await enqueueOutbox('auditLogs', entry.id, 'upsert', entry, updatedAt);
    }
  });
}

export async function nextDocNumber(prefix: string): Promise<string> {
  const count = await db.transactions.count();
  return `${prefix}-${String(count + 1).padStart(4, '0')}`;
}

export async function createTransactionAtomic(
  tx: Transaction,
  options?: {
    updatePurchaseCost?: boolean;
    actorRole?: StaffMember['role'];
  }
): Promise<Transaction> {
  const updatedAt = nowLocalIso();
  const record: Transaction = { ...tx, createdAt: tx.createdAt || updatedAt, updatedAt };

  await db.transaction(
    'rw',
    [db.transactions, db.products, db.documents, db.quotes, db.orders, db.syncOutbox, db.auditLogs],
    async () => {
      await db.transactions.put(record);
      await enqueueOutbox('transactions', record.id, 'upsert', record, updatedAt);

      // Stock movements
      if (record.items.length > 0) {
        for (const item of record.items) {
          if (!item.productId) continue;
          const product = await db.products.get(item.productId);
          if (!product || product.isService) continue;

          let nextStock = product.stock;
          let nextReserved = product.reservedStock || 0;
          let nextPurchasePrice = product.purchasePrice;
          let nextPurchaseCurrency = product.purchaseCurrency;

          if (record.type === 'sale') {
            nextStock = Math.round((product.stock - item.qty) * 1000) / 1000;
            const delivered = item.deliveredQty ?? item.qty;
            const storedDelta = Math.max(0, item.qty - delivered);
            if (storedDelta > 0) {
              nextReserved = Math.round((nextReserved + storedDelta) * 1000) / 1000;
            }
          } else if (record.type === 'purchase') {
            nextStock = Math.round((product.stock + item.qty) * 1000) / 1000;
            if (options?.updatePurchaseCost && item.unitPrice > 0) {
              nextPurchasePrice = item.unitPrice;
              nextPurchaseCurrency = record.currency;
            }
          } else if (record.type === 'return_customer') {
            nextStock = Math.round((product.stock + item.qty) * 1000) / 1000;
          } else if (record.type === 'return_supplier') {
            nextStock = Math.round((product.stock - item.qty) * 1000) / 1000;
          }

          const updatedProduct: Product = {
            ...product,
            stock: nextStock,
            reservedStock: nextReserved,
            purchasePrice: nextPurchasePrice,
            purchaseCurrency: nextPurchaseCurrency,
            updatedAt,
          };
          await db.products.put(updatedProduct);
          await enqueueOutbox('products', updatedProduct.id, 'upsert', updatedProduct, updatedAt);
        }
      }

      // Link document if provided
      if (record.documentId) {
        const doc = await db.documents.get(record.documentId);
        if (doc) {
          const updatedDoc = { ...doc, linkedTxId: record.id, updatedAt };
          await db.documents.put(updatedDoc);
          await enqueueOutbox('documents', updatedDoc.id, 'upsert', updatedDoc, updatedAt);
        }
      }

      // Mark quote converted if linked
      if (record.quoteId) {
        const q = await db.quotes.get(record.quoteId);
        if (q) {
          const updatedQ: Quote = { ...q, status: 'converted', convertedTxId: record.id, updatedAt };
          await db.quotes.put(updatedQ);
          await enqueueOutbox('quotes', updatedQ.id, 'upsert', updatedQ, updatedAt);
        }
      }

      const audit: AuditEntry = {
        id: uid('aud'),
        timestamp: updatedAt,
        actorName: record.staffName,
        actorRole: options?.actorRole || 'owner',
        action: `create_${record.type}`,
        entityType: 'transactions',
        entityId: record.id,
        summary: `${record.number} · ${record.customerName || record.supplierName || record.expenseCategory || 'Операция'} · ${record.totalKgs} сом`,
        updatedAt,
      };
      await db.auditLogs.put(audit);
      await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
    }
  );

  return record;
}

export async function voidTransactionAtomic(
  txId: string,
  reason: string,
  actor: StaffMember
): Promise<void> {
  const updatedAt = nowLocalIso();

  await db.transaction('rw', [db.transactions, db.products, db.syncOutbox, db.auditLogs], async () => {
    const tx = await db.transactions.get(txId);
    if (!tx || tx.voided) return;

    const voidedTx: Transaction = {
      ...tx,
      voided: true,
      voidReason: reason || 'Отменено вручную',
      voidedAt: updatedAt,
      voidedBy: actor.name,
      updatedAt,
    };
    await db.transactions.put(voidedTx);
    await enqueueOutbox('transactions', voidedTx.id, 'upsert', voidedTx, updatedAt);

    // Reverse stock changes
    for (const item of tx.items) {
      if (!item.productId) continue;
      const product = await db.products.get(item.productId);
      if (!product || product.isService) continue;

      let nextStock = product.stock;
      let nextReserved = product.reservedStock || 0;

      if (tx.type === 'sale') {
        nextStock = Math.round((product.stock + item.qty) * 1000) / 1000;
        const delivered = item.deliveredQty ?? item.qty;
        const storedDelta = Math.max(0, item.qty - delivered);
        if (storedDelta > 0) {
          nextReserved = Math.max(0, Math.round((nextReserved - storedDelta) * 1000) / 1000);
        }
      } else if (tx.type === 'purchase') {
        nextStock = Math.round((product.stock - item.qty) * 1000) / 1000;
      } else if (tx.type === 'return_customer') {
        nextStock = Math.round((product.stock - item.qty) * 1000) / 1000;
      } else if (tx.type === 'return_supplier') {
        nextStock = Math.round((product.stock + item.qty) * 1000) / 1000;
      }

      const updatedProduct: Product = {
        ...product,
        stock: nextStock,
        reservedStock: nextReserved,
        updatedAt,
      };
      await db.products.put(updatedProduct);
      await enqueueOutbox('products', updatedProduct.id, 'upsert', updatedProduct, updatedAt);
    }

    const audit: AuditEntry = {
      id: uid('aud'),
      timestamp: updatedAt,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'void_transaction',
      entityType: 'transactions',
      entityId: tx.id,
      summary: `Отмена ${tx.number} (${tx.totalKgs} сом): ${reason}`,
      updatedAt,
    };
    await db.auditLogs.put(audit);
    await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
  });
}

export async function replaceSaleAtomic(
  oldTxId: string,
  updatedTx: Transaction,
  actor: StaffMember
): Promise<Transaction> {
  const updatedAt = nowLocalIso();

  await db.transaction('rw', [db.transactions, db.products, db.syncOutbox, db.auditLogs], async () => {
    const oldTx = await db.transactions.get(oldTxId);
    if (!oldTx) throw new Error('Исходная продажа не найдена');

    // 1. Reverse old stock deltas
    if (!oldTx.voided) {
      for (const item of oldTx.items) {
        if (!item.productId) continue;
        const product = await db.products.get(item.productId);
        if (!product || product.isService) continue;
        const delivered = item.deliveredQty ?? item.qty;
        const storedDelta = Math.max(0, item.qty - delivered);
        const restored: Product = {
          ...product,
          stock: Math.round((product.stock + item.qty) * 1000) / 1000,
          reservedStock: Math.max(0, Math.round(((product.reservedStock || 0) - storedDelta) * 1000) / 1000),
          updatedAt,
        };
        await db.products.put(restored);
      }
    }

    // 2. Apply new stock deltas
    for (const item of updatedTx.items) {
      if (!item.productId) continue;
      const product = await db.products.get(item.productId);
      if (!product || product.isService) continue;
      const delivered = item.deliveredQty ?? item.qty;
      const storedDelta = Math.max(0, item.qty - delivered);
      const nextProd: Product = {
        ...product,
        stock: Math.round((product.stock - item.qty) * 1000) / 1000,
        reservedStock: Math.round(((product.reservedStock || 0) + storedDelta) * 1000) / 1000,
        updatedAt,
      };
      await db.products.put(nextProd);
      await enqueueOutbox('products', nextProd.id, 'upsert', nextProd, updatedAt);
    }

    // Also enqueue any old product that was removed from the edited sale
    for (const item of oldTx.items) {
      if (!item.productId) continue;
      const stillPresent = updatedTx.items.some((x) => x.productId === item.productId);
      if (!stillPresent) {
        const prod = await db.products.get(item.productId);
        if (prod) await enqueueOutbox('products', prod.id, 'upsert', prod, updatedAt);
      }
    }

    const finalTx: Transaction = {
      ...updatedTx,
      id: oldTx.id,
      number: oldTx.number,
      createdAt: oldTx.createdAt,
      updatedAt,
    };
    await db.transactions.put(finalTx);
    await enqueueOutbox('transactions', finalTx.id, 'upsert', finalTx, updatedAt);

    const audit: AuditEntry = {
      id: uid('aud'),
      timestamp: updatedAt,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'edit_sale',
      entityType: 'transactions',
      entityId: finalTx.id,
      summary: `Исправлена продажа ${finalTx.number}: ${oldTx.totalKgs} → ${finalTx.totalKgs} сом`,
      updatedAt,
    };
    await db.auditLogs.put(audit);
    await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
  });

  return (await db.transactions.get(oldTxId))!;
}

export async function bulkChangeTransactionDateAtomic(
  txIds: string[],
  newDateYmd: string,
  actor: StaffMember
): Promise<number> {
  if (!txIds.length || !newDateYmd) return 0;
  const updatedAt = nowLocalIso();
  let count = 0;

  await db.transaction('rw', [db.transactions, db.syncOutbox, db.auditLogs], async () => {
    for (const id of txIds) {
      const tx = await db.transactions.get(id);
      if (!tx) continue;
      const timePart = tx.date.length > 10 ? tx.date.slice(10) : 'T12:00:00';
      const next: Transaction = { ...tx, date: `${newDateYmd}${timePart}`, updatedAt };
      await db.transactions.put(next);
      await enqueueOutbox('transactions', next.id, 'upsert', next, updatedAt);
      count++;
    }
    if (count > 0) {
      const audit: AuditEntry = {
        id: uid('aud'),
        timestamp: updatedAt,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'bulk_date_change',
        entityType: 'transactions',
        entityId: txIds[0],
        summary: `Массовая смена даты (${count} записей) → ${newDateYmd}`,
        updatedAt,
      };
      await db.auditLogs.put(audit);
      await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
    }
  });
  return count;
}

export async function deliverStoredItemsAtomic(
  txId: string,
  deliveredMap: Record<string, number>,
  actor: StaffMember
): Promise<void> {
  const updatedAt = nowLocalIso();

  await db.transaction('rw', [db.transactions, db.products, db.syncOutbox, db.auditLogs], async () => {
    const tx = await db.transactions.get(txId);
    if (!tx || tx.voided) return;

    let allDelivered = true;
    const nextItems = [];
    for (const item of tx.items) {
      const prevDelivered = item.deliveredQty ?? item.qty;
      const addNow = Math.max(0, Math.min(item.qty - prevDelivered, deliveredMap[item.id] || 0));
      const nextDelivered = Math.round((prevDelivered + addNow) * 1000) / 1000;
      if (nextDelivered < item.qty) allDelivered = false;

      if (addNow > 0 && item.productId) {
        const product = await db.products.get(item.productId);
        if (product) {
          const updatedProduct: Product = {
            ...product,
            reservedStock: Math.max(0, Math.round(((product.reservedStock || 0) - addNow) * 1000) / 1000),
            updatedAt,
          };
          await db.products.put(updatedProduct);
          await enqueueOutbox('products', updatedProduct.id, 'upsert', updatedProduct, updatedAt);
        }
      }
      nextItems.push({ ...item, deliveredQty: nextDelivered });
    }

    const updatedTx: Transaction = {
      ...tx,
      items: nextItems,
      deliveryStatus: allDelivered ? 'delivered' : 'partial',
      updatedAt,
    };
    await db.transactions.put(updatedTx);
    await enqueueOutbox('transactions', updatedTx.id, 'upsert', updatedTx, updatedAt);

    const audit: AuditEntry = {
      id: uid('aud'),
      timestamp: updatedAt,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'partial_delivery',
      entityType: 'transactions',
      entityId: tx.id,
      summary: `Отгрузка со склада по ${tx.number} (${allDelivered ? 'выдано полностью' : 'частично'})`,
      updatedAt,
    };
    await db.auditLogs.put(audit);
    await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
  });
}

export async function completeStocktakeAtomic(
  session: StocktakeSession,
  actor: StaffMember
): Promise<void> {
  const updatedAt = nowLocalIso();

  await db.transaction('rw', [db.stocktakes, db.products, db.syncOutbox, db.auditLogs], async () => {
    let diffValue = 0;
    for (const entry of session.entries) {
      const diff = entry.actualQty - entry.expectedQty;
      diffValue += diff * entry.costPriceKgs;
      if (diff !== 0) {
        const prod = await db.products.get(entry.productId);
        if (prod) {
          const updatedProd: Product = { ...prod, stock: entry.actualQty, updatedAt };
          await db.products.put(updatedProd);
          await enqueueOutbox('products', updatedProd.id, 'upsert', updatedProd, updatedAt);
        }
      }
    }

    const doneSession: StocktakeSession = {
      ...session,
      status: 'completed',
      totalDiffValueKgs: Math.round(diffValue),
      completedAt: updatedAt,
      updatedAt,
    };
    await db.stocktakes.put(doneSession);
    await enqueueOutbox('stocktakes', doneSession.id, 'upsert', doneSession, updatedAt);

    const audit: AuditEntry = {
      id: uid('aud'),
      timestamp: updatedAt,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'stocktake_completed',
      entityType: 'stocktakes',
      entityId: doneSession.id,
      summary: `Ревизия "${doneSession.title}" проведена · расхождение ${Math.round(diffValue)} сом`,
      updatedAt,
    };
    await db.auditLogs.put(audit);
    await enqueueOutbox('auditLogs', audit.id, 'upsert', audit, updatedAt);
  });
}

export async function getOrCreateDeviceId(): Promise<string> {
  const rec = await db.syncMeta.get('deviceId');
  if (rec && typeof rec.value === 'string') return rec.value;
  const id = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  await db.syncMeta.put({ key: 'deviceId', value: id });
  return id;
}

export async function exportFullBackupJson(): Promise<string> {
  const [
    products,
    customers,
    suppliers,
    transactions,
    quotes,
    orders,
    documents,
    stocktakes,
    cashDayCloses,
    staff,
    auditLogs,
    settings,
  ] = await Promise.all([
    db.products.toArray(),
    db.customers.toArray(),
    db.suppliers.toArray(),
    db.transactions.toArray(),
    db.quotes.toArray(),
    db.orders.toArray(),
    db.documents.toArray(),
    db.stocktakes.toArray(),
    db.cashDayCloses.toArray(),
    db.staff.toArray(),
    db.auditLogs.toArray(),
    db.settings.toArray(),
  ]);

  return JSON.stringify(
    {
      app: 'Esep',
      version: '1.0.0',
      exportedAt: nowLocalIso(),
      data: {
        products,
        customers,
        suppliers,
        transactions,
        quotes,
        orders,
        documents,
        stocktakes,
        cashDayCloses,
        staff,
        auditLogs,
        settings,
      },
    },
    null,
    2
  );
}

export async function importFullBackupJson(rawJson: string): Promise<{ importedRecords: number }> {
  const parsed = JSON.parse(rawJson);
  const data = parsed?.data || parsed;
  if (!data || typeof data !== 'object') {
    throw new Error('Неверный формат файла резервной копии');
  }

  const entities: SyncEntityType[] = [
    'products',
    'customers',
    'suppliers',
    'transactions',
    'quotes',
    'orders',
    'documents',
    'stocktakes',
    'cashDayCloses',
    'staff',
    'auditLogs',
    'settings',
  ];

  let importedRecords = 0;
  const now = nowLocalIso();

  for (const entityType of entities) {
    const arr = data[entityType];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const table = getTableForEntity(entityType);
    await db.transaction('rw', [table, db.syncOutbox], async () => {
      for (const item of arr) {
        if (!item || !item.id) continue;
        const existing = await table.get(item.id);
        const itemUpdated = String(item.updatedAt || now);
        if (!existing || String(existing.updatedAt || '') <= itemUpdated) {
          await table.put(item);
          await enqueueOutbox(entityType, item.id, 'upsert', item, itemUpdated);
          importedRecords++;
        }
      }
    });
  }

  return { importedRecords };
}
