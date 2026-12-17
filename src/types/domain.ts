export type Currency = 'KGS' | 'USD' | 'RUB';

export type PaymentMethod = 'cash' | 'mbank' | 'optima' | 'odengi' | 'card' | 'usd_cash';

export type UnitType =
  | 'шт'
  | 'м'
  | 'м²'
  | 'м³'
  | 'кг'
  | 'т'
  | 'л'
  | 'упак'
  | 'пачка'
  | 'рулон'
  | 'мешок'
  | 'лист'
  | 'компл'
  | 'пара';

export const UNIT_OPTIONS: UnitType[] = [
  'шт',
  'мешок',
  'упак',
  'м',
  'м²',
  'м³',
  'кг',
  'т',
  'л',
  'рулон',
  'лист',
  'пачка',
  'компл',
  'пара',
];

export type UserRole = 'owner' | 'manager' | 'senior_seller' | 'seller' | 'accountant';

export interface RolePermissions {
  canVoid: boolean;
  canSellNegative: boolean;
  canSellCredit: boolean;
  canViewCostProfit: boolean;
  canViewAllCustomers: boolean;
  canEditStock: boolean;
  canManageSettings: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  pin: string;
  active: boolean;
  permissions: RolePermissions;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: UnitType;
  retailPrice: number;
  wholesalePrice: number;
  purchasePrice: number;
  purchaseCurrency: Currency;
  stock: number;
  reservedStock: number;
  minStock: number;
  packQty: number;
  weightKg: number;
  aliases: string;
  isService?: boolean;
  supplierId?: string;
  showInCatalog: boolean;
  catalogOrder: number;
  photoDataUrl?: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface CustomerBranch {
  id: string;
  name: string;
  address?: string;
  foremanName?: string;
  phone?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  currency: Currency;
  creditLimit: number;
  dueDate?: string;
  isWholesale: boolean;
  isChain: boolean;
  branches: CustomerBranch[];
  photoDataUrl?: string;
  openingBalance: number;
  createdById?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  currency: Currency;
  openingBalance: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface LineItem {
  id: string;
  productId?: string;
  name: string;
  sku?: string;
  unit: UnitType;
  qty: number;
  deliveredQty?: number;
  packMode?: boolean;
  packQty?: number;
  unitPrice: number;
  costPriceKgs: number;
  discount: number;
  total: number;
  weightKg: number;
}

export interface PaymentSplit {
  method: PaymentMethod;
  amount: number;
  reference?: string;
}

export type TransactionType =
  | 'sale'
  | 'purchase'
  | 'payment_in'
  | 'payment_out'
  | 'expense'
  | 'adjustment'
  | 'return_customer'
  | 'return_supplier'
  | 'transfer'
  | 'cash_withdrawal';

export interface Transaction {
  id: string;
  number: string;
  type: TransactionType;
  date: string;
  customerId?: string;
  customerName?: string;
  branchName?: string;
  supplierId?: string;
  supplierName?: string;
  currency: Currency;
  fxRate: number;
  items: LineItem[];
  subtotal: number;
  discount: number;
  total: number;
  totalKgs: number;
  paidAmount: number;
  paidKgs: number;
  debtDelta: number;
  payments: PaymentSplit[];
  transferFrom?: PaymentMethod;
  transferTo?: PaymentMethod;
  expenseCategory?: string;
  totalCostKgs: number;
  totalWeightKg: number;
  deliveryStatus?: 'delivered' | 'partial' | 'stored';
  documentId?: string;
  quoteId?: string;
  notes: string;
  staffId: string;
  staffName: string;
  voided: boolean;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface Quote {
  id: string;
  number: string;
  title: string;
  date: string;
  validUntil: string;
  customerId?: string;
  customerName: string;
  branchName?: string;
  items: LineItem[];
  subtotal: number;
  discount: number;
  total: number;
  totalWeightKg: number;
  notes: string;
  status: 'draft' | 'sent' | 'converted' | 'cancelled';
  convertedTxId?: string;
  staffId: string;
  staffName: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface CatalogOrder {
  id: string;
  number: string;
  date: string;
  buyerName: string;
  buyerPhone: string;
  address: string;
  source: 'catalog' | 'whatsapp' | 'instagram' | 'telegram' | '2gis' | 'tiktok' | 'manual';
  items: LineItem[];
  total: number;
  notes: string;
  status: 'new' | 'confirmed' | 'converted' | 'cancelled';
  convertedTxId?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  kind: 'invoice' | 'receipt' | 'notebook' | 'other';
  imageDataUrl: string;
  imageHash?: string;
  ocrMode?: 'invoice' | 'purchase' | 'notebook' | 'receipt';
  ocrRawText?: string;
  ocrStatus?: 'pending' | 'parsed' | 'linked';
  extractedTotal?: number;
  extractedNote?: string;
  linkedTxId?: string;
  date: string;
  staffName: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface StocktakeEntry {
  productId: string;
  productName: string;
  unit: UnitType;
  expectedQty: number;
  actualQty: number;
  costPriceKgs: number;
}

export interface StocktakeSession {
  id: string;
  date: string;
  title: string;
  status: 'in_progress' | 'completed';
  entries: StocktakeEntry[];
  totalDiffValueKgs: number;
  staffName: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface CashDayClose {
  id: string; // YYYY-MM-DD
  date: string;
  openingCash: number;
  expectedCash: number;
  actualCash: number;
  discrepancy: number;
  walletSnapshots: Record<PaymentMethod, number>;
  closed: boolean;
  closedAt?: string;
  closedBy?: string;
  notes?: string;
  updatedAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  diff?: string;
  updatedAt: string;
}

export interface SyncConfig {
  enabled: boolean;
  serverUrl: string;
  storeKey: string;
  deviceName: string;
  autoSyncSeconds: number;
  simulatedOffline: boolean;
}

export interface StoreSettings {
  id: 'main';
  onboardingCompleted?: boolean;
  storeName: string;
  businessType: 'stroy' | 'shop' | 'wholesale' | 'grocery' | 'clothing' | 'cafe';
  phone: string;
  address: string;
  baseCurrency: Currency;
  timezone: string;
  fxRates: {
    USD: number;
    RUB: number;
    updatedAt: string;
  };
  walletsOpening: Record<PaymentMethod, number>;
  paymentDetails: {
    mbank: string;
    optima: string;
    odengi: string;
    card: string;
    qrDataUrl?: string;
  };
  invoiceSettings: {
    sellerSignature: string;
    sellerPhone: string;
    showDebtAfter: boolean;
    showAddress: boolean;
    showWeight: boolean;
    showQr: boolean;
    autoPrintAfterSale?: boolean;
    whatsappSaleTemplate: string;
    whatsappDebtTemplate: string;
  };
  modules?: {
    wholesaleStroy: boolean;
    multiCurrency: boolean;
  };
  ocrSettings?: {
    shopAliases?: string;
    preventDuplicatePhotos?: boolean;
    geminiApiKey?: string;
  };
  activeWallets?: PaymentMethod[];
  expenseCategories: string[];
  productCategories: string[];
  language: 'ru' | 'ky';
  viewMode: 'full' | 'simple';
  theme: 'light' | 'dark';
  catalogEnabled: boolean;
  catalogIntro: string;
  syncConfig: SyncConfig;
  updatedAt: string;
}

export type SyncEntityType =
  | 'products'
  | 'customers'
  | 'suppliers'
  | 'transactions'
  | 'quotes'
  | 'orders'
  | 'documents'
  | 'stocktakes'
  | 'cashDayCloses'
  | 'staff'
  | 'auditLogs'
  | 'settings';

export interface SyncOutboxItem {
  id?: number;
  entityType: SyncEntityType;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  updatedAt: string;
  synced: 0 | 1;
  attempts: number;
  lastError?: string;
}

export interface SyncMetaRecord {
  key: string;
  value: unknown;
}

export interface SyncChangeEnvelope {
  seq?: number;
  storeKey: string;
  deviceId: string;
  entityType: SyncEntityType;
  entityId: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  updatedAt: string;
}

export interface SyncStateSnapshot {
  isOnline: boolean;
  serverReachable: boolean;
  simulatedOffline: boolean;
  syncing: boolean;
  syncBackend: 'firebase' | 'server' | 'local';
  pendingCount: number;
  lastSyncAt: string | null;
  lastSyncSeq: number;
  lastError: string | null;
  lastPulledCount: number;
  lastPushedCount: number;
}

export type AppPage =
  | 'dashboard'
  | 'pos'
  | 'customers'
  | 'stock'
  | 'cashbox'
  | 'quotes'
  | 'catalog'
  | 'settings';
