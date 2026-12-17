import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Barcode,
  Calculator,
  Calendar,
  Camera,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Minus,
  Package,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Tag,
  Trash2,
  UserPlus,
  Weight,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createTransactionAtomic,
  nextDocNumber,
  replaceSaleAtomic,
  saveEntity,
} from '../db/database';
import { UNIT_OPTIONS } from '../types/domain';
import type {
  Customer,
  LineItem,
  PaymentMethod,
  PaymentSplit,
  Product,
  Quote,
  Transaction,
  UnitType,
} from '../types/domain';
import {
  calcLineItem,
  computeCustomerLedger,
  formatMoney,
  formatNumber,
  fromKgs,
  getFxRate,
  getProductCostKgs,
  nowLocalIso,
  PAYMENT_METHOD_LABELS,
  uid,
} from '../utils/finance';
import { compressImageFile } from '../utils/image';

export function PosPage() {
  const {
    products,
    customers,
    transactions,
    quotes,
    orders,
    settings,
    modules,
    activeWallets,
    currentStaff,
    notify,
    setPrintPayload,
    setQuickModal,
    posPrefill,
    setPosPrefill,
  } = useApp();

  // Mobile segmented switcher (Catalog vs Cart) so cart is never buried below products on phones!
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [customerId, setCustomerId] = useState<string>('');
  const [branchName, setBranchName] = useState<string>('');
  const [priceTier, setPriceTier] = useState<'retail' | 'wholesale'>('retail');
  const [cart, setCart] = useState<LineItem[]>([]);
  const [receiptDiscount, setReceiptDiscount] = useState<string>('0');
  const [showReceiptDiscount, setShowReceiptDiscount] = useState(false);
  const [notes, setNotes] = useState<string>('');
  const [saleDateTime, setSaleDateTime] = useState<string>(() => nowLocalIso().slice(0, 16));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [partialDeliveryMode, setPartialDeliveryMode] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [openDiscountItemId, setOpenDiscountItemId] = useState<string | null>(null);
  const [editingTotalItemId, setEditingTotalItemId] = useState<string | null>(null);
  const [editingTotalDraft, setEditingTotalDraft] = useState<string>('');
  const [showMargin, setShowMargin] = useState(false);

  // Inline custom free-amount line item (replaces old separate "Быстрая сумма" tab!)
  const [showCustomLine, setShowCustomLine] = useState(false);
  const [customLineName, setCustomLineName] = useState('');
  const [customLineAmount, setCustomLineAmount] = useState('');

  const skipPriceRecalcRef = useRef(false);
  const skipAutoPaySyncRef = useRef(false);

  // Split payments
  const [payments, setPayments] = useState<PaymentSplit[]>([{ method: 'cash', amount: 0 }]);
  const [autoFullPay, setAutoFullPay] = useState<'cash' | 'mbank' | 'credit' | 'custom'>('cash');

  // Inline quick customer creation
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustWholesale, setNewCustWholesale] = useState(false);

  // Inline quick product creation (when scanned/searched item not found)
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdBarcode, setNewProdBarcode] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdCost, setNewProdCost] = useState('');
  const [newProdStock, setNewProdStock] = useState('10');
  const [newProdUnit, setNewProdUnit] = useState<UnitType>('шт');

  // Compressed photo attachment & linked OCR document
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [linkedDocId, setLinkedDocId] = useState<string | undefined>(undefined);
  const [linkedQuoteId, setLinkedQuoteId] = useState<string | undefined>(undefined);
  const [linkedOrderId, setLinkedOrderId] = useState<string | undefined>(undefined);

  // Camera barcode scanner
  const [scannerOpen, setScannerOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Construction Area/Pack Calculator (only when wholesaleStroy module enabled)
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcArea, setCalcArea] = useState('35');
  const [calcPackArea, setCalcPackArea] = useState('1.44');
  const [calcMarginPct, setCalcMarginPct] = useState('10');

  const resetForm = () => {
    setEditingTx(null);
    setCart([]);
    setReceiptDiscount('0');
    setShowReceiptDiscount(false);
    setNotes('');
    setPhotoDataUrl('');
    setLinkedDocId(undefined);
    setPartialDeliveryMode(false);
    setLinkedQuoteId(undefined);
    setLinkedOrderId(undefined);
    setOpenDiscountItemId(null);
    setEditingTotalItemId(null);
    setShowCustomLine(false);
    setCustomLineName('');
    setCustomLineAmount('');
    setShowDatePicker(false);
    setSaleDateTime(nowLocalIso().slice(0, 16));
    setAutoFullPay('cash');
    setMobileTab('catalog');
  };

  // Handle prefill from Edit Sale, Quote, Catalog Order, or Customer
  useEffect(() => {
    if (!posPrefill) return;
    if (posPrefill.editTxId) {
      const tx = transactions.find((x) => x.id === posPrefill.editTxId);
      if (tx && tx.type === 'sale') {
        const cust = customers.find((c) => c.id === tx.customerId);
        if (cust && (cust.isWholesale || cust.currency !== 'KGS')) {
          skipPriceRecalcRef.current = true;
        }
        skipAutoPaySyncRef.current = true;
        setEditingTx(tx);
        setCustomerId(tx.customerId || '');
        if (cust) {
          setPriceTier(cust.isWholesale ? 'wholesale' : 'retail');
        }
        setBranchName(tx.branchName || '');
        setSaleDateTime(tx.date ? tx.date.slice(0, 16) : nowLocalIso().slice(0, 16));
        setShowDatePicker(true);
        setReceiptDiscount(String(tx.discount || 0));
        setShowReceiptDiscount((tx.discount || 0) > 0);
        setNotes(tx.notes || '');
        setLinkedQuoteId(tx.quoteId);
        if (tx.items.length > 0) {
          setCart(tx.items.map((it) => ({ ...it })));
          setPartialDeliveryMode(tx.deliveryStatus === 'partial' || tx.deliveryStatus === 'stored');
        } else {
          // Legacy amount-only sale becomes 1 clean free-amount line item
          setCart([
            calcLineItem({
              id: uid('li'),
              name: tx.notes || 'Продажа без товара',
              unit: 'шт',
              qty: 1,
              deliveredQty: 1,
              unitPrice: tx.subtotal || tx.total,
              costPriceKgs: 0,
              discount: 0,
              weightKg: 0,
            }),
          ]);
        }
        if (tx.payments.length === 0) {
          setAutoFullPay('credit');
          setPayments([]);
        } else {
          setAutoFullPay('custom');
          setPayments(tx.payments.map((p) => ({ ...p })));
        }
        setMobileTab('cart');
      }
    } else if (posPrefill.quoteId) {
      const q = quotes.find((x) => x.id === posPrefill.quoteId);
      if (q) {
        setEditingTx(null);
        setCustomerId(q.customerId || '');
        setBranchName(q.branchName || '');
        setCart(q.items.map((it) => ({ ...it, deliveredQty: it.qty })));
        setReceiptDiscount(String(q.discount || 0));
        setShowReceiptDiscount((q.discount || 0) > 0);
        setNotes(`По смете ${q.number}: ${q.title}`);
        setLinkedQuoteId(q.id);
        setMobileTab('cart');
      }
    } else if (posPrefill.orderId) {
      const o = orders.find((x) => x.id === posPrefill.orderId);
      if (o) {
        setEditingTx(null);
        setCart(o.items.map((it) => ({ ...it, deliveredQty: it.qty })));
        setNotes(`По заказу ${o.number} (${o.buyerName}, ${o.buyerPhone})`);
        setLinkedOrderId(o.id);
        setMobileTab('cart');
      }
    } else if (posPrefill.ocrItems && posPrefill.ocrItems.length > 0) {
      setEditingTx(null);
      if (posPrefill.customerId) setCustomerId(posPrefill.customerId);
      if (posPrefill.ocrPhoto) setPhotoDataUrl(posPrefill.ocrPhoto);
      if (posPrefill.documentId) setLinkedDocId(posPrefill.documentId);
      if (posPrefill.ocrNote) setNotes(posPrefill.ocrNote);
      const nextCart: LineItem[] = posPrefill.ocrItems.map((it) => {
        const prod = it.productId ? products.find((p) => p.id === it.productId) : undefined;
        return calcLineItem({
          id: uid('li'),
          productId: prod?.id,
          name: prod?.name || it.name,
          sku: prod?.sku,
          unit: prod?.unit || it.unit,
          qty: Math.max(0.01, it.qty),
          deliveredQty: Math.max(0.01, it.qty),
          unitPrice: it.unitPrice > 0 ? it.unitPrice : prod?.retailPrice || 0,
          costPriceKgs: prod ? getProductCostKgs(prod, settings.fxRates) : 0,
          discount: 0,
          weightKg: prod?.weightKg || 0,
        });
      });
      setCart(nextCart);
      setMobileTab('cart');
    } else if (posPrefill.customerId) {
      setCustomerId(posPrefill.customerId);
    }
    setPosPrefill(null);
  }, [posPrefill, transactions, customers, quotes, orders, products, settings.fxRates, setPosPrefill]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId),
    [customers, customerId]
  );

  const saleCurrency = modules.multiCurrency ? selectedCustomer?.currency || 'KGS' : 'KGS';
  const saleFxRate = getFxRate(saleCurrency, settings.fxRates);

  useEffect(() => {
    if (selectedCustomer) {
      setPriceTier(modules.wholesaleStroy && selectedCustomer.isWholesale ? 'wholesale' : 'retail');
      if (selectedCustomer.branches.length > 0 && !branchName) {
        setBranchName(selectedCustomer.branches[0].name);
      }
    } else {
      setPriceTier('retail');
      setBranchName('');
    }
  }, [selectedCustomer, modules.wholesaleStroy]);

  // Recalculate cart unit prices only when currency or retail/wholesale tier actually changes
  const prevPricingRef = useRef({ currency: saleCurrency, tier: priceTier });
  useEffect(() => {
    const changed =
      prevPricingRef.current.currency !== saleCurrency ||
      prevPricingRef.current.tier !== priceTier;
    prevPricingRef.current = { currency: saleCurrency, tier: priceTier };
    if (!changed) return;
    if (skipPriceRecalcRef.current) {
      skipPriceRecalcRef.current = false;
      return;
    }
    setCart((prev) => {
      if (prev.length === 0) return prev;
      return prev.map((item) => {
        if (!item.productId) return item;
        const p = products.find((x) => x.id === item.productId);
        if (!p) return item;
        const baseKgs =
          priceTier === 'wholesale' && p.wholesalePrice > 0 ? p.wholesalePrice : p.retailPrice;
        const nextPrice = fromKgs(baseKgs, saleCurrency, settings.fxRates);
        return calcLineItem({ ...item, unitPrice: nextPrice });
      });
    });
  }, [saleCurrency, priceTier]);

  const customerLedger = useMemo(
    () =>
      selectedCustomer
        ? computeCustomerLedger(selectedCustomer, transactions, settings.fxRates)
        : null,
    [selectedCustomer, transactions, settings.fxRates]
  );

  const activeProducts = useMemo(() => products.filter((p) => !p.archived), [products]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    activeProducts.forEach((p) => set.add(p.category || 'Общее'));
    return ['all', ...Array.from(set)];
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.aliases.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, categoryFilter, search]);

  const addProductToCart = (product: Product, addQty = 1) => {
    const unitPriceKgs =
      priceTier === 'wholesale' && product.wholesalePrice > 0
        ? product.wholesalePrice
        : product.retailPrice;
    const unitPrice = fromKgs(unitPriceKgs, saleCurrency, settings.fxRates);
    const costKgs = getProductCostKgs(product, settings.fxRates);

    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        const nextQty = Math.round((existing.qty + addQty) * 1000) / 1000;
        return prev.map((i) =>
          i.id === existing.id
            ? calcLineItem({
                ...i,
                qty: nextQty,
                deliveredQty: partialDeliveryMode ? i.deliveredQty : nextQty,
              })
            : i
        );
      }
      return [
        ...prev,
        calcLineItem({
          id: uid('li'),
          productId: product.id,
          name: product.name,
          sku: product.sku,
          unit: product.unit,
          qty: addQty,
          deliveredQty: addQty,
          packMode: false,
          packQty: product.packQty || 1,
          unitPrice,
          costPriceKgs: costKgs,
          discount: 0,
          weightKg: product.weightKg,
        }),
      ];
    });
  };

  const addCustomAmountLine = () => {
    const amt = Math.max(0, Number(customLineAmount) || 0);
    if (amt <= 0) {
      notify('Укажите сумму', 'error');
      return;
    }
    setCart((prev) => [
      ...prev,
      calcLineItem({
        id: uid('li'),
        name: customLineName.trim() || 'Товар / услуга',
        unit: 'шт',
        qty: 1,
        deliveredQty: 1,
        unitPrice: amt,
        costPriceKgs: 0,
        discount: 0,
        weightKg: 0,
      }),
    ]);
    setCustomLineName('');
    setCustomLineAmount('');
    setShowCustomLine(false);
    setMobileTab('cart');
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && search.trim()) {
      const exact = activeProducts.find(
        (p) =>
          p.barcode === search.trim() ||
          p.sku.toLowerCase() === search.trim().toLowerCase()
      );
      if (exact) {
        e.preventDefault();
        addProductToCart(exact, 1);
        setSearch('');
        notify(`Добавлено: ${exact.name}`, 'info');
      } else if (filteredProducts.length === 1) {
        e.preventDefault();
        addProductToCart(filteredProducts[0], 1);
        setSearch('');
      }
    }
  };

  const toggleScanner = () => {
    if (scannerOpen) {
      setScannerOpen(false);
      return;
    }
    if (typeof window !== 'undefined' && !('BarcodeDetector' in window)) {
      notify(
        'Камера-сканер недоступна в этом браузере (например Safari на iPhone). Введите штрихкод в поиск или используйте USB-сканер.',
        'warn'
      );
      return;
    }
    setScannerOpen(true);
  };

  useEffect(() => {
    if (!scannerOpen) return;
    let stream: MediaStream | null = null;
    let stop = false;

    const startScan = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        if (Detector) {
          const detector = new Detector({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code'] });
          const tick = async () => {
            if (stop || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes.length > 0) {
                const raw = codes[0].rawValue;
                const found = activeProducts.find((p) => p.barcode === raw || p.sku === raw);
                if (found) {
                  addProductToCart(found, 1);
                  notify(`Сканирован: ${found.name}`, 'success');
                  setScannerOpen(false);
                  return;
                } else {
                  setSearch(raw);
                  notify(`Штрихкод ${raw} не найден на складе`, 'warn');
                  setScannerOpen(false);
                  return;
                }
              }
            } catch {
              // ignore frame detect error
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }
      } catch {
        notify('Камера недоступна — введите штрихкод в поиск или используйте USB-сканер', 'warn');
        setScannerOpen(false);
      }
    };

    void startScan();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scannerOpen]);

  const subtotal = Math.round(cart.reduce((sum, i) => sum + i.total, 0) * 100) / 100;
  const discNum = Math.max(0, Math.min(subtotal, Number(receiptDiscount) || 0));
  const total = Math.round((subtotal - discNum) * 100) / 100;
  const totalKgs = Math.round(total * saleFxRate);
  const totalCostKgs = Math.round(cart.reduce((sum, i) => sum + i.costPriceKgs * i.qty, 0));
  const totalWeightKg = Math.round(cart.reduce((sum, i) => sum + i.weightKg * i.qty, 0) * 10) / 10;

  useEffect(() => {
    if (skipAutoPaySyncRef.current) {
      skipAutoPaySyncRef.current = false;
      return;
    }
    if (autoFullPay === 'cash') {
      setPayments([{ method: saleCurrency === 'USD' ? 'usd_cash' : 'cash', amount: total }]);
    } else if (autoFullPay === 'mbank') {
      setPayments([{ method: 'mbank', amount: total }]);
    } else if (autoFullPay === 'credit') {
      setPayments([]);
    }
  }, [total, autoFullPay, saleCurrency]);

  const paidTotal = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const debtDelta = Math.max(0, Math.round((total - paidTotal) * 100) / 100);
  const changeDue = Math.max(0, Math.round((paidTotal - total) * 100) / 100);

  const willExceedLimit =
    selectedCustomer &&
    selectedCustomer.creditLimit > 0 &&
    debtDelta > 0 &&
    (customerLedger?.balance || 0) + debtDelta > selectedCustomer.creditLimit;

  const createQuickCustomer = async () => {
    if (!newCustName.trim()) return;
    const now = nowLocalIso();
    const cust: Customer = {
      id: uid('cus'),
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: '',
      notes: '',
      currency: 'KGS',
      creditLimit: 0,
      isWholesale: newCustWholesale,
      isChain: false,
      branches: [],
      openingBalance: 0,
      createdById: currentStaff.id,
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('customers', cust, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'create_customer',
      summary: `Быстрое добавление клиента: ${cust.name}`,
    });
    setCustomerId(cust.id);
    setShowNewCustomer(false);
    setNewCustName('');
    setNewCustPhone('');
    notify(`Клиент «${cust.name}» создан и выбран!`);
  };

  const createQuickProduct = async () => {
    if (!newProdName.trim()) {
      notify('Укажите название товара', 'error');
      return;
    }
    const retailPrice = Math.max(0, Number(newProdPrice) || 0);
    const purchasePrice = Math.max(0, Number(newProdCost) || 0);
    const stock = Math.max(0, Number(newProdStock) || 0);
    const now = nowLocalIso();
    const skuCode = newProdBarcode.trim() || `SKU-${String(products.length + 1).padStart(4, '0')}`;
    const prod: Product = {
      id: uid('prd'),
      name: newProdName.trim(),
      sku: skuCode,
      barcode: newProdBarcode.trim(),
      category: settings.productCategories[0] || 'Общее',
      unit: newProdUnit,
      retailPrice,
      wholesalePrice: retailPrice,
      purchasePrice,
      purchaseCurrency: 'KGS',
      stock,
      reservedStock: 0,
      minStock: 2,
      packQty: 1,
      weightKg: 0,
      aliases: '',
      showInCatalog: modules.catalog,
      catalogOrder: products.length + 1,
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('products', prod, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'create_product',
      summary: `Быстрое создание товара на кассе: ${prod.name}`,
    });
    addProductToCart(prod, 1);
    setShowNewProduct(false);
    setNewProdName('');
    setNewProdBarcode('');
    setNewProdPrice('');
    setNewProdCost('');
    setNewProdStock('10');
    setSearch('');
    notify(`Товар «${prod.name}» создан и добавлен в корзину`);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file, { maxDim: 960, quality: 0.78 });
    setPhotoDataUrl(compressed);
    notify('Фото прикреплено к продаже', 'info');
  };

  const finalizeSale = async () => {
    if (total <= 0) {
      notify('Добавьте товары или свободную сумму', 'error');
      return;
    }
    if (debtDelta > 0 && !selectedCustomer) {
      notify('Для продажи в долг выберите клиента (или нажмите «Новый клиент»)', 'error');
      return;
    }
    if (debtDelta > 0 && !currentStaff.permissions.canSellCredit) {
      notify('У вашей роли нет права продавать в долг', 'error');
      return;
    }

    if (!currentStaff.permissions.canSellNegative) {
      for (const item of cart) {
        if (!item.productId) continue;
        const prod = products.find((p) => p.id === item.productId);
        if (prod?.isService) continue;
        const prevQty = editingTx
          ? editingTx.items.filter((x) => x.productId === item.productId).reduce((s, x) => s + x.qty, 0)
          : 0;
        const available = (prod?.stock || 0) + prevQty;
        if (prod && item.qty > available) {
          notify(
            `Недостаточно товара «${prod.name}» на складе (доступно ${formatNumber(available)} ${prod.unit}).`,
            'error'
          );
          return;
        }
      }
    }

    const currency = saleCurrency;
    const fxRate = saleFxRate;
    const actualPaid = Math.min(total, paidTotal);
    const cleanedSplits: PaymentSplit[] = payments
      .filter((p) => p.amount > 0)
      .map((p, idx) =>
        idx === 0 && changeDue > 0 ? { ...p, amount: Math.max(0, p.amount - changeDue) } : p
      );

    let docId: string | undefined = linkedDocId || editingTx?.documentId;
    if (photoDataUrl && !docId) {
      docId = uid('doc');
      await saveEntity('documents', {
        id: docId,
        title: `Фото накладной · ${selectedCustomer?.name || 'Розница'} (${formatMoney(total, currency)})`,
        kind: 'invoice',
        imageDataUrl: photoDataUrl,
        ocrStatus: 'linked',
        extractedTotal: total,
        date: nowLocalIso(),
        staffName: currentStaff.name,
        createdAt: nowLocalIso(),
        updatedAt: nowLocalIso(),
      });
    }

    const itemsToSave: LineItem[] = cart.map((i) => ({
      ...i,
      deliveredQty: partialDeliveryMode ? (i.deliveredQty ?? i.qty) : i.qty,
    }));

    const hasStored =
      partialDeliveryMode &&
      itemsToSave.some((i) => (i.deliveredQty ?? i.qty) < i.qty);
    const allStored =
      partialDeliveryMode &&
      itemsToSave.length > 0 &&
      itemsToSave.every((i) => (i.deliveredQty ?? 0) === 0);

    const effectiveDate =
      showDatePicker && saleDateTime && saleDateTime.length >= 16
        ? `${saleDateTime.slice(0, 16)}:00`
        : editingTx
          ? editingTx.date
          : nowLocalIso();

    const tx: Transaction = {
      id: editingTx ? editingTx.id : uid('tx'),
      number: editingTx ? editingTx.number : await nextDocNumber('ПР'),
      type: 'sale',
      date: effectiveDate,
      customerId: selectedCustomer?.id,
      customerName: selectedCustomer?.name || 'Розничный покупатель',
      branchName: branchName || undefined,
      currency,
      fxRate,
      items: itemsToSave,
      subtotal,
      discount: discNum,
      total,
      totalKgs: Math.round(total * fxRate),
      paidAmount: actualPaid,
      paidKgs: Math.round(actualPaid * fxRate),
      debtDelta,
      payments: cleanedSplits,
      totalCostKgs,
      totalWeightKg,
      deliveryStatus: allStored ? 'stored' : hasStored ? 'partial' : 'delivered',
      documentId: docId,
      quoteId: linkedQuoteId,
      notes: notes.trim(),
      staffId: editingTx ? editingTx.staffId : currentStaff.id,
      staffName: editingTx ? editingTx.staffName : currentStaff.name,
      voided: false,
      createdAt: editingTx ? editingTx.createdAt : nowLocalIso(),
      updatedAt: nowLocalIso(),
    };

    const saved = editingTx
      ? await replaceSaleAtomic(editingTx.id, tx, currentStaff)
      : await createTransactionAtomic(tx, { actorRole: currentStaff.role });

    if (!editingTx && linkedOrderId) {
      const ord = orders.find((o) => o.id === linkedOrderId);
      if (ord) {
        await saveEntity('orders', { ...ord, status: 'converted', convertedTxId: saved.id });
      }
    }

    const msg = editingTx
      ? `Продажа ${saved.number} обновлена (${formatMoney(saved.total, saved.currency)})`
      : `Продажа ${saved.number} · ${formatMoney(saved.total, saved.currency)}`;

    resetForm();

    if (modules.autoPrintAfterSale) {
      notify(msg);
      setPrintPayload({ kind: 'transaction', tx: saved, format: 'a4' });
    } else {
      notify(msg, 'success', {
        label: 'Чек / WA',
        onClick: () => setPrintPayload({ kind: 'transaction', tx: saved, format: 'receipt' }),
      });
    }
  };

  const saveAsQuote = async () => {
    if (cart.length === 0) {
      notify('Добавьте товары в корзину, чтобы сохранить смету', 'error');
      return;
    }
    const now = nowLocalIso();
    const validUntil = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const quote: Quote = {
      id: uid('qt'),
      number: `КП-${String(quotes.length + 1).padStart(4, '0')}`,
      title: notes.trim() || `Смета для ${selectedCustomer?.name || 'клиента'}`,
      date: now,
      validUntil,
      customerId: selectedCustomer?.id,
      customerName: selectedCustomer?.name || 'Клиент (КП)',
      branchName: branchName || undefined,
      items: cart,
      subtotal,
      discount: discNum,
      total,
      totalWeightKg,
      notes: notes.trim(),
      status: 'sent',
      staffId: currentStaff.id,
      staffName: currentStaff.name,
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('quotes', quote, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'create_quote',
      summary: `Создана смета ${quote.number} на ${formatMoney(quote.total)}`,
    });
    notify(`Смета ${quote.number} сохранена!`);
    setPrintPayload({ kind: 'quote', quote });
  };

  const splitWalletChoices: PaymentMethod[] =
    activeWallets.length > 0 ? activeWallets : ['cash', 'mbank'];

  return (
    <div className="space-y-4">
      {editingTx && (
        <div className="p-3.5 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] text-[var(--warn-ink)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold">
            <Edit3 className="w-4 h-4 shrink-0" />
            <span>
              Исправление продажи <strong>{editingTx.number}</strong> · остатки и долг пересчитаются автоматически
            </span>
          </div>
          <button
            type="button"
            onClick={resetForm}
            className="px-2.5 py-1 rounded-lg bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] font-semibold hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" /> Отменить
          </button>
        </div>
      )}

      {/* Header + Mobile Segmented Switch (Товары | Корзина) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            {editingTx ? `Исправление ${editingTx.number}` : 'Новая продажа'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'invoice' })}
            className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] hover:brightness-95 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            title="Сфотографировать бумажную накладную или таблицу — позиции добавятся в корзину"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>По фото</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCustomLine((v) => !v);
              setMobileTab('cart');
            }}
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--green)]" />
            <span>Сумма</span>
          </button>

          {/* Mobile Catalog / Cart Switcher */}
          <div className="flex xl:hidden rounded-xl border border-[var(--line)] bg-[var(--card)] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setMobileTab('catalog')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                mobileTab === 'catalog' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
              }`}
            >
              Товары
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1 ${
                mobileTab === 'cart' ? 'bg-[var(--green)] text-white' : 'text-[var(--ink-soft)]'
              }`}
            >
              <span>Корзина</span>
              {cart.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    mobileTab === 'cart' ? 'bg-white/25 text-white' : 'bg-[var(--green)] text-white'
                  }`}
                >
                  {cart.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT: Product Catalog */}
        <div className={`xl:col-span-7 space-y-3 ${mobileTab === 'cart' ? 'hidden xl:block' : 'block'}`}>
          <div className="dp-card p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  className="dp-input pl-9"
                  placeholder="Поиск товара или штрихкод..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                />
              </div>
              <button
                type="button"
                onClick={toggleScanner}
                className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                title="Сканер штрихкодов"
              >
                <Barcode className="w-4 h-4 text-[var(--green)]" />
                <span className="hidden sm:inline">Сканер</span>
              </button>
              {modules.wholesaleStroy && (
                <>
                  <button
                    type="button"
                    onClick={() => setCalcOpen((v) => !v)}
                    className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 rounded-xl border cursor-pointer ${
                      calcOpen
                        ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]'
                        : 'dp-btn-secondary'
                    }`}
                    title="Строй-калькулятор площади"
                  >
                    <Calculator className="w-4 h-4 text-[var(--green)]" />
                    <span className="hidden sm:inline">м²</span>
                  </button>
                  <div className="flex rounded-xl border border-[var(--control-border)] overflow-hidden text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setPriceTier('retail')}
                      className={`px-2.5 py-2 cursor-pointer ${
                        priceTier === 'retail' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
                      }`}
                    >
                      Розн.
                    </button>
                    <button
                      type="button"
                      onClick={() => setPriceTier('wholesale')}
                      className={`px-2.5 py-2 cursor-pointer ${
                        priceTier === 'wholesale' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)]'
                      }`}
                    >
                      Опт
                    </button>
                  </div>
                </>
              )}
            </div>

            {scannerOpen && (
              <div className="rounded-xl overflow-hidden border border-[var(--green)] bg-black relative">
                <video ref={videoRef} className="w-full max-h-[220px] object-cover" muted playsInline />
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-xs text-white bg-black/60 px-3 py-1.5 rounded-lg">
                  <span>Наведите камеру на штрихкод</span>
                  <button onClick={() => setScannerOpen(false)} className="underline font-bold cursor-pointer">
                    Закрыть
                  </button>
                </div>
              </div>
            )}

            {modules.wholesaleStroy && calcOpen && (
              <div className="p-3.5 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-2 text-xs">
                <div className="font-bold text-[var(--green)]">Калькулятор площади и упаковок</div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-[var(--ink-muted)] block">Площадь (м²)</label>
                    <input type="number" step="any" className="dp-input py-1 text-xs font-bold" value={calcArea} onChange={(e) => setCalcArea(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--ink-muted)] block">В 1 упак. (м²)</label>
                    <input type="number" step="any" className="dp-input py-1 text-xs font-bold" value={calcPackArea} onChange={(e) => setCalcPackArea(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--ink-muted)] block">Запас (%)</label>
                    <input type="number" step="1" className="dp-input py-1 text-xs font-bold" value={calcMarginPct} onChange={(e) => setCalcMarginPct(e.target.value)} />
                  </div>
                </div>
                {(() => {
                  const area = Math.max(0, Number(calcArea) || 0);
                  const pack = Math.max(0.01, Number(calcPackArea) || 1);
                  const withMargin = area * (1 + Math.max(0, Number(calcMarginPct) || 0) / 100);
                  const packs = Math.ceil(withMargin / pack);
                  const exactArea = Math.round(packs * pack * 100) / 100;
                  return (
                    <div className="pt-1 text-xs">
                      С запасом: <strong>{formatNumber(withMargin, 2)} м²</strong> →{' '}
                      <strong className="text-[var(--green)]">{packs} упак.</strong> ({exactArea} м²)
                    </div>
                  );
                })()}
              </div>
            )}

            {categories.length > 2 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      categoryFilter === cat
                        ? 'bg-[var(--green)] text-white'
                        : 'bg-[var(--surface-soft)] border border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {cat === 'all' ? `Все (${activeProducts.length})` : cat}
                  </button>
                ))}
              </div>
            )}

            {/* Mobile 2-column grid without scroll-trap; desktop scrollable 3-column grid */}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 xl:max-h-[560px] xl:overflow-y-auto xl:pr-1">
              {filteredProducts.map((p) => {
                const baseKgs =
                  priceTier === 'wholesale' && p.wholesalePrice > 0 ? p.wholesalePrice : p.retailPrice;
                const displayPrice = fromKgs(baseKgs, saleCurrency, settings.fxRates);
                const low = p.stock <= p.minStock;
                const inCart = cart.find((i) => i.productId === p.id);

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p, 1)}
                    className={`p-2.5 sm:p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                      inCart
                        ? 'bg-[var(--green-soft)] border-[var(--green)] shadow-xs'
                        : 'bg-[var(--surface-soft)] border-[var(--line)] hover:border-[var(--green-border)] hover:bg-[var(--card)]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {p.photoDataUrl && (
                        <img
                          src={p.photoDataUrl}
                          alt=""
                          className="w-10 h-10 rounded-lg object-cover border border-[var(--line)] shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <span
                          className={`inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                            p.stock <= 0
                              ? 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
                              : low
                                ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                                : 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                          }`}
                        >
                          {formatNumber(p.stock)} {p.unit}
                        </span>
                        <div className="font-semibold text-xs sm:text-[13px] leading-snug mt-1 line-clamp-2">
                          {p.name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-end justify-between gap-1 pt-1 border-t border-[var(--line)]/70">
                      <div className="font-extrabold text-xs sm:text-sm text-[var(--green)] tabular-nums truncate">
                        {formatMoney(displayPrice, saleCurrency)}
                      </div>
                      {inCart ? (
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--green)] text-white text-xs font-bold tabular-nums shrink-0">
                          ×{formatNumber(inCart.qty)}
                        </span>
                      ) : (
                        <span className="w-7 h-7 rounded-lg bg-[var(--card)] border border-[var(--line)] flex items-center justify-center text-[var(--green)] shrink-0">
                          <Plus className="w-4 h-4" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {filteredProducts.length === 0 && (
                <div className="col-span-2 lg:col-span-3 p-5 rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface-soft)] text-center space-y-3">
                  <div className="text-sm font-semibold text-[var(--ink-soft)]">
                    {search.trim()
                      ? `Товар «${search.trim()}» не найден`
                      : 'На складе пока нет товаров'}
                  </div>
                  {!showNewProduct ? (
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const q = search.trim();
                          const looksLikeCode = /^[0-9A-Za-z-]{4,}$/.test(q);
                          setNewProdBarcode(looksLikeCode ? q : '');
                          setNewProdName(looksLikeCode ? '' : q);
                          setShowNewProduct(true);
                        }}
                        className="px-4 py-2 dp-btn-primary text-xs inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" /> Создать товар и добавить в чек
                      </button>
                    </div>
                  ) : (
                    <div className="max-w-md mx-auto text-left p-3.5 rounded-xl bg-[var(--card)] border border-[var(--line)] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">Быстрое создание товара</span>
                        <button
                          type="button"
                          onClick={() => setShowNewProduct(false)}
                          className="p-1 text-[var(--ink-muted)] cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <input
                        className="dp-input py-1.5 text-xs"
                        placeholder="Название товара *"
                        value={newProdName}
                        onChange={(e) => setNewProdName(e.target.value)}
                        autoFocus
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          className="dp-input py-1.5 text-xs"
                          placeholder="Штрихкод"
                          value={newProdBarcode}
                          onChange={(e) => setNewProdBarcode(e.target.value)}
                        />
                        <select
                          className="dp-input py-1.5 text-xs"
                          value={newProdUnit}
                          onChange={(e) => setNewProdUnit(e.target.value as UnitType)}
                        >
                          {UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block">Цена</label>
                          <input
                            type="number"
                            step="any"
                            className="dp-input py-1 text-xs font-bold"
                            placeholder="0"
                            value={newProdPrice}
                            onChange={(e) => setNewProdPrice(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block">Закуп</label>
                          <input
                            type="number"
                            step="any"
                            className="dp-input py-1 text-xs"
                            placeholder="0"
                            value={newProdCost}
                            onChange={(e) => setNewProdCost(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-[var(--ink-muted)] block">Остаток</label>
                          <input
                            type="number"
                            step="any"
                            className="dp-input py-1 text-xs"
                            value={newProdStock}
                            onChange={(e) => setNewProdStock(e.target.value)}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void createQuickProduct()}
                        className="w-full py-2 dp-btn-primary text-xs"
                      >
                        Создать и добавить
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Cart & Checkout */}
        <div
          className={`xl:col-span-5 dp-card p-4 sm:p-5 space-y-4 xl:sticky xl:top-[72px] ${
            mobileTab === 'catalog' ? 'hidden xl:block' : 'block'
          }`}
        >
          {/* Customer Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Покупатель
              </label>
              <button
                type="button"
                onClick={() => setShowNewCustomer((v) => !v)}
                className="text-xs font-semibold text-[var(--green)] flex items-center gap-1 hover:underline cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {showNewCustomer ? 'Скрыть' : 'Новый клиент'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              {selectedCustomer?.photoDataUrl && (
                <img
                  src={selectedCustomer.photoDataUrl}
                  alt={selectedCustomer.name}
                  className="w-9 h-9 rounded-full object-cover border border-[var(--line)] shrink-0"
                />
              )}
              <select
                className="dp-input font-medium flex-1"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                <option value="">Розничный покупатель</option>
                {customers.map((c) => {
                  const bal = computeCustomerLedger(c, transactions, settings.fxRates).balance;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} {modules.wholesaleStroy && c.isWholesale ? '★ ОПТ' : ''}{' '}
                      {bal > 0 ? `· долг ${formatMoney(bal, c.currency)}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {modules.wholesaleStroy && selectedCustomer && selectedCustomer.branches.length > 0 && (
              <select
                className="dp-input text-xs py-2"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
              >
                <option value="">Основной счёт (без объекта)</option>
                {selectedCustomer.branches.map((b) => (
                  <option key={b.id} value={b.name}>
                    Объект: {b.name} {b.foremanName ? `(прораб: ${b.foremanName})` : ''}
                  </option>
                ))}
              </select>
            )}

            {showNewCustomer && (
              <div className="p-3 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-2">
                <input
                  className="dp-input py-1.5 text-xs"
                  placeholder="Имя клиента или компании *"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                />
                <div className="flex gap-2">
                  <input
                    className="dp-input py-1.5 text-xs flex-1"
                    placeholder="Телефон (+996...)"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                  />
                  {modules.wholesaleStroy && (
                    <label className="flex items-center gap-1 text-xs font-medium px-2">
                      <input
                        type="checkbox"
                        checked={newCustWholesale}
                        onChange={(e) => setNewCustWholesale(e.target.checked)}
                      />
                      Опт
                    </label>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void createQuickCustomer()}
                  className="w-full py-2 dp-btn-primary text-xs"
                >
                  Создать и выбрать
                </button>
              </div>
            )}
          </div>

          {/* Inline Custom Free-Amount Form */}
          {showCustomLine && (
            <div className="p-3 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--green)]">
                <span>Свободная сумма (без склада)</span>
                <button type="button" onClick={() => setShowCustomLine(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  className="dp-input py-1.5 text-xs"
                  placeholder="За что (напр. доставка, мелочь)"
                  value={customLineName}
                  onChange={(e) => setCustomLineName(e.target.value)}
                />
                <input
                  type="number"
                  step="any"
                  min="1"
                  className="dp-input py-1.5 text-xs font-bold"
                  placeholder={`Сумма (${saleCurrency})`}
                  value={customLineAmount}
                  onChange={(e) => setCustomLineAmount(e.target.value)}
                  autoFocus
                />
              </div>
              <button
                type="button"
                onClick={addCustomAmountLine}
                className="w-full py-2 dp-btn-primary text-xs"
              >
                Добавить в чек
              </button>
            </div>
          )}

          {/* Cart Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
                <ShoppingCart className="w-3.5 h-3.5" />
                Корзина ({cart.length})
              </span>
              {modules.wholesaleStroy && (
                <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer text-[var(--ink-soft)]">
                  <input
                    type="checkbox"
                    checked={partialDeliveryMode}
                    onChange={(e) => setPartialDeliveryMode(e.target.checked)}
                  />
                  <span>Хранение</span>
                </label>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="p-5 rounded-xl border border-dashed border-[var(--line)] text-center text-xs text-[var(--ink-muted)]">
                Выберите товары или нажмите «Свободная сумма»
              </div>
            ) : (
              <div className="space-y-2 xl:max-h-[280px] xl:overflow-y-auto xl:pr-1">
                {cart.map((item) => {
                  const prod = products.find((p) => p.id === item.productId);
                  const overStock = prod && item.qty > prod.stock;
                  const isEditingTotal = editingTotalItemId === item.id;
                  return (
                    <div key={item.id} className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold leading-snug">{item.name}</div>
                          {overStock && (
                            <div className="text-[10px] text-[var(--warn-ink)] font-semibold">
                              На складе: {formatNumber(prod.stock)} {prod.unit}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenDiscountItemId((cur) => (cur === item.id ? null : item.id))
                            }
                            className={`p-1.5 rounded-md cursor-pointer ${
                              item.discount > 0
                                ? 'text-[var(--green)] bg-[var(--green-soft)]'
                                : 'text-[var(--ink-muted)] hover:bg-[var(--surface-hover)]'
                            }`}
                            title="Скидка на позицию"
                          >
                            <Tag className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((x) => x.id !== item.id))}
                            className="text-[var(--danger-ink)] p-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Mobile-safe wrapped row: qty controls + price × clickable total pill */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? calcLineItem({
                                        ...x,
                                        qty: Math.max(0.1, Math.round((x.qty - 1) * 100) / 100),
                                        deliveredQty: Math.min(x.deliveredQty ?? x.qty, Math.max(0.1, x.qty - 1)),
                                      })
                                    : x
                                )
                              )
                            }
                            className="w-9 h-9 rounded-lg border border-[var(--control-border)] bg-[var(--card)] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            className="w-16 text-center dp-input py-1.5 px-1 text-xs font-bold tabular-nums"
                            value={item.qty}
                            onChange={(e) => {
                              const v = Math.max(0.01, Number(e.target.value) || 0);
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? calcLineItem({
                                        ...x,
                                        qty: v,
                                        deliveredQty: partialDeliveryMode ? Math.min(x.deliveredQty ?? v, v) : v,
                                      })
                                    : x
                                )
                              );
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? calcLineItem({
                                        ...x,
                                        qty: Math.round((x.qty + 1) * 100) / 100,
                                        deliveredQty: partialDeliveryMode
                                          ? x.deliveredQty
                                          : Math.round((x.qty + 1) * 100) / 100,
                                      })
                                    : x
                                )
                              )
                            }
                            className="w-9 h-9 rounded-lg border border-[var(--control-border)] bg-[var(--card)] flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                          <span className="text-[11px] text-[var(--ink-muted)] ml-0.5">{item.unit}</span>
                        </div>

                        <div className="flex items-center gap-1.5 ml-auto">
                          <input
                            type="number"
                            step="any"
                            className="w-20 text-right dp-input py-1.5 px-2 text-xs tabular-nums"
                            value={Math.round(item.unitPrice * 100) / 100}
                            onChange={(e) => {
                              const price = Math.max(0, Number(e.target.value) || 0);
                              setCart((prev) =>
                                prev.map((x) => (x.id === item.id ? calcLineItem({ ...x, unitPrice: price }) : x))
                              );
                            }}
                            title="Цена за единицу"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingTotal) {
                                setEditingTotalItemId(null);
                              } else {
                                setEditingTotalItemId(item.id);
                                setEditingTotalDraft(String(item.total));
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--green-border)] text-xs font-extrabold text-[var(--green)] tabular-nums cursor-pointer hover:bg-[var(--green-soft)]"
                            title="Нажмите, чтобы вписать круглую сумму по строке"
                          >
                            {formatMoney(item.total, saleCurrency)}
                          </button>
                        </div>
                      </div>

                      {/* Tap total to type round haggle total */}
                      {isEditingTotal && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)] text-xs">
                          <span className="text-[var(--ink-muted)] text-[11px]">Округлить сумму строки:</span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              className="w-24 text-right dp-input py-1 px-2 text-xs font-bold tabular-nums"
                              value={editingTotalDraft}
                              onChange={(e) => setEditingTotalDraft(e.target.value)}
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const desired = Math.max(0, Number(editingTotalDraft) || 0);
                                setCart((prev) =>
                                  prev.map((x) => {
                                    if (x.id !== item.id) return x;
                                    const nextUnitPrice =
                                      x.qty > 0 ? Math.round((desired / x.qty) * 10000) / 10000 : 0;
                                    return {
                                      ...x,
                                      unitPrice: nextUnitPrice,
                                      discount: 0,
                                      total: Math.round(desired * 100) / 100,
                                    };
                                  })
                                );
                                setEditingTotalItemId(null);
                              }}
                              className="px-2.5 py-1 dp-btn-primary text-[11px]"
                            >
                              ОК
                            </button>
                          </div>
                        </div>
                      )}

                      {(openDiscountItemId === item.id || item.discount > 0) && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)] text-[11px]">
                          <span className="text-[var(--ink-muted)]">Скидка ({saleCurrency}):</span>
                          <div className="flex items-center gap-1.5">
                            {[5, 10].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id
                                        ? calcLineItem({
                                            ...x,
                                            discount: Math.round((x.qty * x.unitPrice * pct) / 100),
                                          })
                                        : x
                                    )
                                  )
                                }
                                className="px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--line)] hover:border-[var(--green)] text-[10px] font-bold cursor-pointer"
                              >
                                −{pct}%
                              </button>
                            ))}
                            <input
                              type="number"
                              step="any"
                              min="0"
                              className="w-20 text-right dp-input py-0.5 px-1.5 text-xs font-semibold tabular-nums"
                              value={item.discount || 0}
                              onChange={(e) => {
                                const d = Math.max(0, Number(e.target.value) || 0);
                                setCart((prev) =>
                                  prev.map((x) => (x.id === item.id ? calcLineItem({ ...x, discount: d }) : x))
                                );
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {partialDeliveryMode && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)] text-[11px]">
                          <span className="text-[var(--warn-ink)] font-semibold flex items-center gap-1">
                            <Package className="w-3.5 h-3.5" /> Выдано сейчас:
                          </span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max={item.qty}
                              className="w-16 dp-input py-0.5 px-1.5 text-xs text-right font-bold"
                              value={item.deliveredQty ?? item.qty}
                              onChange={(e) => {
                                const d = Math.max(0, Math.min(item.qty, Number(e.target.value) || 0));
                                setCart((prev) =>
                                  prev.map((x) => (x.id === item.id ? { ...x, deliveredQty: d } : x))
                                );
                              }}
                            />
                            <span className="text-[var(--ink-muted)]">
                              (хранение: {formatNumber(item.qty - (item.deliveredQty ?? item.qty))})
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Totals Box */}
          <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowReceiptDiscount((v) => !v)}
                className="text-[var(--green)] font-semibold hover:underline cursor-pointer"
              >
                {showReceiptDiscount || discNum > 0 ? 'Скидка на чек:' : '+ Скидка на чек'}
              </button>
              <div className="flex items-center gap-2">
                {currentStaff.permissions.canViewCostProfit && totalKgs > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowMargin((v) => !v)}
                    className="p-1 rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] cursor-pointer flex items-center gap-1 text-[11px]"
                    title="Показать / скрыть прибыль по чеку"
                  >
                    {showMargin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>Маржа</span>
                  </button>
                )}
              </div>
            </div>

            {(showReceiptDiscount || discNum > 0) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-soft)]">Сумма скидки ({saleCurrency}):</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="w-28 text-right dp-input py-1 text-xs font-bold tabular-nums"
                  value={receiptDiscount}
                  onChange={(e) => setReceiptDiscount(e.target.value)}
                />
              </div>
            )}

            {modules.wholesaleStroy && totalWeightKg > 0 && (
              <div className="flex items-center justify-between text-[var(--ink-soft)]">
                <span className="flex items-center gap-1">
                  <Weight className="w-3.5 h-3.5 text-[var(--green)]" /> Вес груза:
                </span>
                <strong className="tabular-nums">
                  {formatNumber(totalWeightKg, 1)} кг ({formatNumber(totalWeightKg / 1000, 2)} т)
                </strong>
              </div>
            )}

            {showMargin && currentStaff.permissions.canViewCostProfit && totalKgs > 0 && (
              <div className="flex items-center justify-between text-[var(--success-ink)]">
                <span>Прибыль по чеку:</span>
                <strong className="tabular-nums">
                  {formatMoney(totalKgs - totalCostKgs)} ({totalKgs > 0 ? Math.round(((totalKgs - totalCostKgs) / totalKgs) * 100) : 0}%)
                </strong>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-lg font-extrabold">
              <span>ИТОГО:</span>
              <div className="text-right">
                <span className="text-[var(--green)] tabular-nums">
                  {formatMoney(total, saleCurrency)}
                </span>
                {saleCurrency !== 'KGS' && (
                  <div className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                    ≈ {formatMoney(totalKgs)}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Payment Methods */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'cash', label: 'Наличные' },
                  { id: 'mbank', label: 'MBank' },
                  { id: 'credit', label: 'В долг' },
                  { id: 'custom', label: 'Смешанная' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setAutoFullPay(opt.id);
                    if (opt.id === 'custom' && payments.length === 0) {
                      setPayments([{ method: splitWalletChoices[0] || 'cash', amount: Math.round(total / 2) }]);
                    }
                  }}
                  className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    autoFullPay === opt.id
                      ? 'bg-[var(--green)] text-white border-[var(--green)]'
                      : 'bg-[var(--card)] border-[var(--control-border)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {autoFullPay === 'custom' && (
              <div className="space-y-2 p-3 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)]">
                {payments.map((split, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      className="dp-input py-1.5 text-xs flex-1"
                      value={split.method}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, method: e.target.value as PaymentMethod } : x))
                        )
                      }
                    >
                      {Array.from(new Set([...splitWalletChoices, split.method])).map((m) => (
                        <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m].ru}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="dp-input py-1.5 text-xs font-bold w-28 text-right tabular-nums"
                      value={split.amount}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, amount: Number(e.target.value) || 0 } : x))
                        )
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-[var(--danger-ink)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setPayments((prev) => [
                      ...prev,
                      {
                        method: splitWalletChoices.includes('mbank') ? 'mbank' : splitWalletChoices[0] || 'cash',
                        amount: Math.max(0, debtDelta),
                      },
                    ])
                  }
                  className="text-xs font-bold text-[var(--green)] flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Добавить способ оплаты
                </button>
              </div>
            )}

            <div className="flex items-center justify-between text-xs px-1">
              <span>
                Оплачено: <strong className="text-[var(--success-ink)] tabular-nums">{formatMoney(paidTotal, saleCurrency)}</strong>
              </span>
              {changeDue > 0 ? (
                <span className="text-[var(--green)] font-bold">Сдача: {formatMoney(changeDue, saleCurrency)}</span>
              ) : debtDelta > 0 ? (
                <span className="text-[var(--danger-ink)] font-bold tabular-nums">
                  В долг: {formatMoney(debtDelta, saleCurrency)}
                </span>
              ) : (
                <span className="text-[var(--ink-muted)]">Оплачено полностью</span>
              )}
            </div>

            {willExceedLimit && (
              <div className="p-2.5 rounded-xl bg-[var(--danger-bg)] text-[var(--danger-ink)] text-xs flex items-center gap-2 font-medium">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Превышение лимита долга ({formatMoney(selectedCustomer.creditLimit, selectedCustomer.currency)})!
                </span>
              </div>
            )}
          </div>

          {/* Note + compact Date & Photo attachment icons */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                className="dp-input text-xs flex-1"
                placeholder="Комментарий (необязательно)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowDatePicker((v) => !v)}
                className={`p-2.5 rounded-xl border cursor-pointer shrink-0 ${
                  showDatePicker
                    ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]'
                    : 'border-[var(--control-border)] bg-[var(--card)] text-[var(--ink-muted)]'
                }`}
                title="Указать другую дату и время продажи"
              >
                <Calendar className="w-4 h-4" />
              </button>
              <label
                className={`p-2.5 rounded-xl border cursor-pointer shrink-0 ${
                  photoDataUrl
                    ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]'
                    : 'border-[var(--control-border)] bg-[var(--card)] text-[var(--ink-muted)]'
                }`}
                title="Прикрепить фото накладной"
              >
                {photoDataUrl ? <Camera className="w-4 h-4" /> : <Paperclip className="w-4 h-4" />}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handlePhotoUpload}
                />
              </label>
            </div>

            {showDatePicker && (
              <input
                type="datetime-local"
                className="dp-input text-xs"
                value={saleDateTime}
                onChange={(e) => setSaleDateTime(e.target.value)}
              />
            )}

            {photoDataUrl && (
              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <img src={photoDataUrl} alt="" className="w-10 h-10 rounded-lg object-cover border border-[var(--line)] shrink-0" />
                  <span className="truncate font-medium">Фото прикреплено к операции</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoDataUrl('')}
                  className="p-1 text-[var(--danger-ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void finalizeSale()}
              className="flex-1 py-3 px-4 dp-btn-primary text-sm flex items-center justify-center gap-2 shadow-md"
            >
              <Check className="w-4 h-4 text-white" />
              {editingTx ? 'Сохранить изменения' : 'Оформить продажу'}
            </button>
            {modules.wholesaleStroy && !editingTx && (
              <button
                type="button"
                onClick={() => void saveAsQuote()}
                className="py-3 px-3 dp-btn-secondary text-xs font-bold flex items-center gap-1"
                title="Сохранить как смету / КП"
              >
                <Calculator className="w-4 h-4 text-[var(--green)]" />
                <span className="hidden sm:inline">Смета</span>
              </button>
            )}
            {(cart.length > 0 || notes || editingTx) && (
              <button
                type="button"
                onClick={resetForm}
                className="py-3 px-3 dp-btn-secondary text-xs font-semibold flex items-center gap-1 text-[var(--ink-muted)]"
                title="Очистить"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Floating Mobile Sticky Cart Bar when browsing products on phone */}
      {mobileTab === 'catalog' && cart.length > 0 && (
        <div className="no-print xl:hidden fixed left-3 right-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-35">
          <button
            type="button"
            onClick={() => setMobileTab('cart')}
            className="w-full px-4 py-3 rounded-2xl bg-[#0f172a] text-white shadow-xl flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-xs">
              <span className="px-2 py-0.5 rounded-lg bg-[#2563eb] font-extrabold tabular-nums">
                {cart.length}
              </span>
              <span className="font-semibold">В корзине</span>
            </div>
            <div className="flex items-center gap-2 text-sm font-extrabold tabular-nums">
              <span>{formatMoney(total, saleCurrency)}</span>
              <ArrowRight className="w-4 h-4 text-[#38bdf8]" />
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
