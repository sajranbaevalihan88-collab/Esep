import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Download,
  Edit3,
  History,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { compressImageFile } from '../utils/image';
import { useApp } from '../context/AppContext';
import { completeStocktakeAtomic, saveEntity } from '../db/database';
import type { Currency, Product, StocktakeSession, UnitType } from '../types/domain';
import { UNIT_OPTIONS } from '../types/domain';
import {
  buildWhatsAppUrl,
  computeFullAnalytics,
  formatDateRu,
  formatMoney,
  formatNumber,
  getProductCostKgs,
  getProductMargin,
  nowLocalIso,
  todayIsoDate,
  uid,
} from '../utils/finance';
import {
  downloadProductsTemplateExcel,
  exportFullExcelWorkbook,
  parseProductsFromExcel,
} from '../utils/excel';

export function StockPage() {
  const {
    products,
    customers,
    suppliers,
    transactions,
    stocktakes,
    settings,
    modules,
    currentStaff,
    pageIntent,
    clearPageIntent,
    setQuickModal,
    notify,
  } = useApp();

  const canEditStock = currentStaff.permissions.canEditStock;
  const [tab, setTab] = useState<'list' | 'reorder' | 'stocktake' | 'archive'>('list');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('-1');
  const [adjustReason, setAdjustReason] = useState<string>('Брак / бой при погрузке');
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (!pageIntent) return;
    if (pageIntent.tab === 'reorder' || pageIntent.tab === 'stocktake' || pageIntent.tab === 'archive') {
      setTab(pageIntent.tab);
    }
    if (pageIntent.itemId) {
      const target = products.find((p) => p.id === pageIntent.itemId);
      if (target) {
        setSearch(target.name);
        if (canEditStock) setEditingProduct(target);
      }
    }
    clearPageIntent();
  }, [pageIntent, products, canEditStock, clearPageIntent]);

  // Stocktake interactive state
  const [activeStocktake, setActiveStocktake] = useState<StocktakeSession | null>(null);

  const analytics = useMemo(
    () => computeFullAnalytics(products, customers, transactions, settings),
    [products, customers, transactions, settings]
  );

  const categories = useMemo(() => {
    const s = new Set<string>(settings.productCategories);
    products.forEach((p) => p.category && s.add(p.category));
    return ['all', ...Array.from(s)];
  }, [products, settings.productCategories]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (tab === 'archive' ? !p.archived : p.archived) return false;
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.aliases.toLowerCase().includes(q)
      );
    });
  }, [products, tab, catFilter, search]);

  const openNewProduct = () => {
    setEditingProduct({
      name: '',
      sku: '',
      barcode: '',
      category: settings.productCategories[0] || 'Общее',
      unit: 'шт',
      retailPrice: 0,
      wholesalePrice: 0,
      purchasePrice: 0,
      purchaseCurrency: 'KGS',
      stock: 0,
      reservedStock: 0,
      minStock: 10,
      packQty: 1,
      weightKg: 0,
      aliases: '',
      supplierId: suppliers[0]?.id || '',
      showInCatalog: true,
      catalogOrder: products.length + 1,
      archived: false,
    });
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const items = await parseProductsFromExcel(file);
      for (const p of items) {
        await saveEntity('products', p);
      }
      notify(`Импортировано ${items.length} товаров из Excel!`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка чтения Excel', 'error');
    }
    e.target.value = '';
  };

  const startNewStocktake = () => {
    const now = nowLocalIso();
    const active = products.filter((p) => !p.archived);
    setActiveStocktake({
      id: uid('rev'),
      date: todayIsoDate(),
      title: `Ревизия от ${todayIsoDate()}`,
      status: 'in_progress',
      entries: active.map((p) => ({
        productId: p.id,
        productName: p.name,
        unit: p.unit,
        expectedQty: p.stock,
        actualQty: p.stock,
        costPriceKgs: getProductCostKgs(p, settings.fxRates),
      })),
      totalDiffValueKgs: 0,
      staffName: currentStaff.name,
      createdAt: now,
      updatedAt: now,
    });
  };

  const finishStocktake = async () => {
    if (!activeStocktake) return;
    await completeStocktakeAtomic(activeStocktake, currentStaff);
    notify('Ревизия завершена — остатки склада обновлены и записаны в аудит!');
    setActiveStocktake(null);
  };

  // Group reorder items by supplier
  const reorderBySupplier = useMemo(() => {
    const map = new Map<string, { supplierName: string; phone: string; supplierId?: string; items: typeof analytics.reorderList }>();
    for (const r of analytics.reorderList) {
      const sup = suppliers.find((s) => s.id === r.product.supplierId);
      const key = sup?.id || 'unassigned';
      const group = map.get(key) || {
        supplierName: sup?.name || 'Поставщик не указан',
        phone: sup?.phone || '',
        supplierId: sup?.id,
        items: [],
      };
      group.items.push(r);
      map.set(key, group);
    }
    return Array.from(map.values());
  }, [analytics.reorderList, suppliers]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Склад</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            Остатки, закупочные и розничные цены, заказ поставщикам и ревизия
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canEditStock && (
            <>
              <button
                onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'purchase' })}
                className="px-3 py-2 rounded-xl bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)] hover:brightness-95 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                title="Распознать накладную или прайс по фото"
              >
                <Camera className="w-4 h-4" />
                По фото
              </button>
              <button
                onClick={() => setQuickModal({ kind: 'purchase' })}
                className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
              >
                <Truck className="w-4 h-4 text-[var(--green)]" />
                Приход
              </button>
              <label className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                Импорт
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportExcel} />
              </label>
              <button
                onClick={openNewProduct}
                className="px-3.5 py-2 dp-btn-primary text-xs sm:text-sm flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Товар
              </button>
            </>
          )}
          <button
            onClick={() =>
              void exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })
            }
            className="px-3 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Excel
          </button>
        </div>
      </div>

      {/* Valuation KPI Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)]">Активных позиций</div>
          <div className="text-xl font-extrabold mt-1 tabular-nums">
            {products.filter((p) => !p.archived).length}
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)]">Склад по закупке</div>
          <div className="text-xl font-extrabold mt-1 tabular-nums text-[var(--ink)]">
            {currentStaff.permissions.canViewCostProfit ? formatMoney(analytics.totalInventoryCostKgs) : '••••'}
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)]">Склад по розничным ценам</div>
          <div className="text-xl font-extrabold mt-1 tabular-nums text-[var(--green)]">
            {formatMoney(analytics.totalInventoryRetailKgs)}
          </div>
        </div>
        <div className="dp-card p-4">
          <div className="text-xs text-[var(--ink-muted)]">Заканчивается / Ниже мин.</div>
          <div className="text-xl font-extrabold mt-1 tabular-nums text-[var(--warn-ink)]">
            {analytics.reorderList.length} поз.
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'list', label: `Товары (${products.filter((p) => !p.archived).length})` },
            { id: 'reorder', label: `Что заказать (${analytics.reorderList.length})` },
            { id: 'stocktake', label: `Ревизия склада (${stocktakes.length})` },
            { id: 'archive', label: `Архив (${products.filter((p) => p.archived).length})` },
          ] as const
        ).map((tItem) => (
          <button
            key={tItem.id}
            onClick={() => setTab(tItem.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              tab === tItem.id
                ? 'bg-[var(--green)] text-white'
                : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            {tItem.label}
          </button>
        ))}
        <button
          onClick={downloadProductsTemplateExcel}
          className="ml-auto text-xs font-semibold text-[var(--green)] hover:underline cursor-pointer"
        >
          Скачать шаблон Excel
        </button>
      </div>

      {/* TAB: LIST / ARCHIVE */}
      {(tab === 'list' || tab === 'archive') && (
        <div className="dp-card overflow-hidden">
          <div className="p-4 border-b border-[var(--line)] flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                className="dp-input pl-9"
                placeholder="Поиск по названию, коду, штрихкоду или синониму..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="dp-input w-full sm:w-auto sm:min-w-[180px]"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'all' ? 'Все категории' : c}
                </option>
              ))}
            </select>
          </div>

          {/* Mobile Product Cards */}
          <div className="md:hidden divide-y divide-[var(--line)]">
            {filteredList.map((p) => {
              const margin = getProductMargin(p, settings.fxRates);
              const low = p.stock <= p.minStock;
              return (
                <div key={p.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {p.photoDataUrl && (
                        <img
                          src={p.photoDataUrl}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover border border-[var(--line)] shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-sm leading-snug">{p.name}</div>
                        <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                          {p.category} · {p.sku}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-bold px-2 py-0.5 rounded-lg text-xs tabular-nums ${
                        p.stock <= 0
                          ? 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
                          : low
                            ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                            : 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                      }`}
                    >
                      {formatNumber(p.stock)} {p.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs pt-1">
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="font-extrabold text-[var(--green)] text-sm">{formatMoney(p.retailPrice)}</span>
                      {currentStaff.permissions.canViewCostProfit && (
                        <span className="text-[var(--ink-muted)]">
                          Зак: {formatMoney(p.purchasePrice, p.purchaseCurrency)} ({margin.marginPct}%)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setHistoryProduct(p)}
                        className="p-2 rounded-lg bg-[var(--surface-soft)] text-[var(--green)] cursor-pointer"
                        title="История"
                      >
                        <History className="w-4 h-4" />
                      </button>
                      {canEditStock && (
                        <>
                          <button
                            onClick={() => {
                              setAdjustProduct(p);
                              setAdjustDelta('-1');
                              setAdjustReason('Списание / пересчёт');
                            }}
                            className="p-2 rounded-lg bg-[var(--surface-soft)] text-[var(--warn-ink)] cursor-pointer"
                            title="Списать"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setEditingProduct(p)}
                            className="p-2 rounded-lg bg-[var(--surface-soft)] text-[var(--ink-soft)] cursor-pointer"
                            title="Изменить"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {filteredList.length === 0 && (
              <div className="p-4">
                {products.length === 0 ? (
                  <div className="p-4 rounded-2xl border border-dashed border-[var(--control-border)] bg-[var(--surface-soft)] space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                      Пример — так будет выглядеть склад
                    </div>
                    <div className="space-y-2 opacity-65 pointer-events-none select-none text-xs">
                      <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex items-center justify-between">
                        <div>
                          <div className="font-bold">Цемент М400 50 кг</div>
                          <div className="text-[11px] text-[var(--ink-muted)]">Остаток: 120 мешок · Закуп: 410 сом</div>
                        </div>
                        <span className="font-extrabold tabular-nums">480 сом</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--line)] flex items-center justify-between">
                        <div>
                          <div className="font-bold">Доставка (услуга)</div>
                          <div className="text-[11px] text-[var(--ink-muted)]">Услуга — без учёта остатков</div>
                        </div>
                        <span className="font-extrabold tabular-nums">1 000 сом</span>
                      </div>
                    </div>
                    {canEditStock && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button onClick={openNewProduct} className="px-3.5 py-2 dp-btn-primary text-xs font-bold flex items-center gap-1.5">
                          <Plus className="w-3.5 h-3.5" /> Добавить первый товар
                        </button>
                        <button
                          onClick={() => setQuickModal({ kind: 'smart_scan', initialMode: 'purchase' })}
                          className="px-3.5 py-2 dp-btn-secondary text-xs font-bold flex items-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5 text-[var(--green)]" /> Скан накладной по фото
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-[var(--ink-muted)]">Товары не найдены</div>
                )}
              </div>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--surface-soft)] text-[11px] uppercase text-[var(--ink-muted)]">
                  <th className="py-3 px-4">Товар / Код</th>
                  <th className="py-3 px-3">Категория</th>
                  <th className="py-3 px-3 text-right">Остаток</th>
                  <th className="py-3 px-3 text-right">Розница</th>
                  <th className="py-3 px-3 text-right">Опт</th>
                  {currentStaff.permissions.canViewCostProfit && (
                    <>
                      <th className="py-3 px-3 text-right">Закупка</th>
                      <th className="py-3 px-3 text-right">Маржа</th>
                    </>
                  )}
                  <th className="py-3 px-4 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredList.map((p) => {
                  const margin = getProductMargin(p, settings.fxRates);
                  const low = p.stock <= p.minStock;
                  return (
                    <tr key={p.id} className="hover:bg-[var(--surface-hover)]/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {p.photoDataUrl && (
                            <img
                              src={p.photoDataUrl}
                              alt=""
                              className="w-9 h-9 rounded-lg object-cover border border-[var(--line)] shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                              <span>{p.name}</span>
                              {margin.belowCost && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--danger-bg)] text-[var(--danger-ink)]">
                                  Ниже себестоимости!
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)]">
                              {p.sku} {p.barcode ? `· ${p.barcode}` : ''} {p.weightKg > 0 ? `· ${p.weightKg} кг/${p.unit}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-[var(--ink-soft)]">{p.category}</td>
                      <td className="py-3 px-3 text-right tabular-nums">
                        <span
                          className={`inline-block font-bold px-2 py-0.5 rounded-lg text-xs ${
                            p.stock <= 0
                              ? 'bg-[var(--danger-bg)] text-[var(--danger-ink)]'
                              : low
                                ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                                : 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                          }`}
                        >
                          {formatNumber(p.stock)} {p.unit}
                        </span>
                        {p.reservedStock > 0 && (
                          <div className="text-[10px] text-[var(--warn-ink)] mt-0.5">
                            + {formatNumber(p.reservedStock)} на хранении
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums">
                        {formatMoney(p.retailPrice)}
                      </td>
                      <td className="py-3 px-3 text-right text-xs text-[var(--ink-soft)] tabular-nums">
                        {p.wholesalePrice > 0 ? formatMoney(p.wholesalePrice) : '—'}
                      </td>
                      {currentStaff.permissions.canViewCostProfit && (
                        <>
                          <td className="py-3 px-3 text-right text-xs tabular-nums">
                            <div>{formatMoney(p.purchasePrice, p.purchaseCurrency)}</div>
                            {p.purchaseCurrency !== 'KGS' && (
                              <div className="text-[10px] text-[var(--ink-muted)]">
                                ≈ {formatMoney(Math.round(margin.costKgs))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right text-xs tabular-nums">
                            <span className={margin.belowCost ? 'text-[var(--danger-ink)] font-bold' : 'text-[var(--success-ink)] font-semibold'}>
                              {margin.marginPct}%
                            </span>
                          </td>
                        </>
                      )}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canEditStock && (
                          <button
                            onClick={() => {
                              setAdjustProduct(p);
                              setAdjustDelta('-1');
                              setAdjustReason('Списание / бой / пересчёт');
                            }}
                            className="p-1.5 rounded-lg hover:bg-[var(--surface-soft)] text-[var(--warn-ink)] cursor-pointer"
                            title="Списать / скорректировать остаток"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => setHistoryProduct(p)}
                          className="p-1.5 rounded-lg hover:bg-[var(--surface-soft)] text-[var(--green)] cursor-pointer"
                          title="История движений товара"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        {canEditStock && (
                          <>
                            <button
                              onClick={() => setEditingProduct(p)}
                              className="p-1.5 rounded-lg hover:bg-[var(--surface-soft)] text-[var(--ink-soft)] cursor-pointer"
                              title="Редактировать"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() =>
                                void saveEntity('products', { ...p, archived: !p.archived }).then(() =>
                                  notify(p.archived ? 'Товар восстановлен из архива' : 'Товар перемещён в архив', 'info')
                                )
                              }
                              className="p-1.5 rounded-lg hover:bg-[var(--surface-soft)] text-[var(--ink-muted)] cursor-pointer"
                              title={p.archived ? 'Восстановить' : 'В архив'}
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: SMART REORDER */}
      {tab === 'reorder' && (
        <div className="space-y-4">
          {reorderBySupplier.length === 0 ? (
            <div className="dp-card p-10 text-center text-sm text-[var(--ink-muted)]">
              Все товары в достаточном количестве!
            </div>
          ) : (
            reorderBySupplier.map((group) => {
              const waLines = group.items
                .map((r, i) => `${i + 1}. ${r.product.name} — ${r.suggestedOrder} ${r.product.unit}`)
                .join('\n');
              const waMsg = `Салам! Заказ от «${settings.storeName}»:\n${waLines}\n\nПодскажите наличие и сумму, спасибо!`;

              return (
                <div key={group.supplierName} className="dp-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-base flex items-center gap-2">
                        <ShoppingBag className="w-4 h-4 text-[var(--green)]" />
                        {group.supplierName}
                      </h3>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {group.items.length} позиций ниже минимального остатка или с высоким спросом за 14 дней
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <a
                        href={buildWhatsAppUrl(group.phone, waMsg)}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3.5 py-2 rounded-xl bg-[#25d366] text-white text-xs font-bold flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Заказать в WhatsApp
                      </a>
                      <button
                        onClick={() =>
                          setQuickModal({
                            kind: 'purchase',
                            supplierId: group.supplierId,
                            prefillItems: group.items.map((r) => ({
                              productId: r.product.id,
                              qty: r.suggestedOrder,
                            })),
                          })
                        }
                        className="px-3.5 py-2 dp-btn-primary text-xs"
                      >
                        Оформить приход
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--line)] text-xs">
                    {group.items.map((r) => (
                      <div key={r.product.id} className="py-2 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-sm">{r.product.name}</div>
                          <div className="text-[var(--ink-muted)]">
                            Остаток: <strong className="text-[var(--danger-ink)]">{r.product.stock}</strong> · Мин: {r.product.minStock} · Продано за 14д: {r.qty14d} {r.product.unit}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-extrabold text-[var(--green)] text-sm">
                            Заказать: {r.suggestedOrder} {r.product.unit}
                          </div>
                          <div className="text-[var(--ink-muted)]">
                            ≈ {formatMoney(Math.round(r.suggestedOrder * r.costKgs))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB: STOCKTAKE / INVENTORY AUDIT */}
      {tab === 'stocktake' && (
        <div className="space-y-4">
          {!activeStocktake ? (
            <div className="dp-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-base flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-[var(--green)]" />
                    Ревизия / Пересчёт склада
                  </h2>
                  <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Пересчитайте фактические остатки на складе — система покажет недостачу или излишек в штуках и сомах.
                  </p>
                </div>
                {canEditStock && (
                  <button onClick={startNewStocktake} className="px-4 py-2.5 dp-btn-primary text-sm">
                    Начать новую ревизию
                  </button>
                )}
              </div>

              {stocktakes.length > 0 && (
                <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] pt-2">
                  {stocktakes.map((st) => (
                    <div key={st.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-semibold">{st.title}</div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          Провёл: {st.staffName} · Позиций: {st.entries.length}
                        </div>
                      </div>
                      <div
                        className={`font-bold tabular-nums ${
                          st.totalDiffValueKgs < 0
                            ? 'text-[var(--danger-ink)]'
                            : st.totalDiffValueKgs > 0
                              ? 'text-[var(--success-ink)]'
                              : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        Расхождение: {st.totalDiffValueKgs > 0 ? '+' : ''}
                        {formatMoney(st.totalDiffValueKgs)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="dp-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-base">{activeStocktake.title}</h2>
                  <p className="text-xs text-[var(--ink-muted)]">Введите фактическое количество по каждой позиции</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setActiveStocktake(null)} className="px-4 py-2 dp-btn-secondary text-xs">
                    Отмена
                  </button>
                  <button onClick={() => void finishStocktake()} className="px-4 py-2 dp-btn-primary text-xs">
                    Провести и обновить склад
                  </button>
                </div>
              </div>

              {/* Mobile Stocktake Cards */}
              <div className="md:hidden divide-y divide-[var(--line)] border border-[var(--line)] rounded-xl overflow-hidden">
                {activeStocktake.entries.map((entry, idx) => {
                  const diff = Math.round((entry.actualQty - entry.expectedQty) * 100) / 100;
                  return (
                    <div key={entry.productId} className="p-3 bg-[var(--card)] space-y-2">
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <span className="font-bold">{entry.productName}</span>
                        <span className="text-[var(--ink-muted)] shrink-0">
                          Учёт: {entry.expectedQty} {entry.unit}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveStocktake((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entries: prev.entries.map((x, i) =>
                                        i === idx ? { ...x, actualQty: Math.max(0, x.actualQty - 1) } : x
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="w-9 h-9 rounded-lg border border-[var(--control-border)] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="number"
                            step="any"
                            className="w-20 text-center dp-input py-1.5 font-bold tabular-nums"
                            value={entry.actualQty}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              setActiveStocktake((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entries: prev.entries.map((x, i) =>
                                        i === idx ? { ...x, actualQty: val } : x
                                      ),
                                    }
                                  : null
                              );
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setActiveStocktake((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      entries: prev.entries.map((x, i) =>
                                        i === idx ? { ...x, actualQty: x.actualQty + 1 } : x
                                      ),
                                    }
                                  : null
                              )
                            }
                            className="w-9 h-9 rounded-lg border border-[var(--control-border)] flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                        <span
                          className={`text-xs font-extrabold tabular-nums ${
                            diff < 0 ? 'text-[var(--danger-ink)]' : diff > 0 ? 'text-[var(--success-ink)]' : 'text-[var(--ink-muted)]'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff} {entry.unit}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[11px] uppercase text-[var(--ink-muted)] text-left">
                      <th className="py-2 px-3">Товар</th>
                      <th className="py-2 px-3 text-right">По учёту</th>
                      <th className="py-2 px-3 text-right">Фактически</th>
                      <th className="py-2 px-3 text-right">Разница</th>
                      <th className="py-2 px-3 text-right">Сумма (по закупке)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {activeStocktake.entries.map((entry, idx) => {
                      const diff = Math.round((entry.actualQty - entry.expectedQty) * 100) / 100;
                      const diffVal = Math.round(diff * entry.costPriceKgs);
                      return (
                        <tr key={entry.productId}>
                          <td className="py-2 px-3 font-medium">{entry.productName}</td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {entry.expectedQty} {entry.unit}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              step="any"
                              className="w-24 text-right dp-input py-1 text-sm font-bold tabular-nums"
                              value={entry.actualQty}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                setActiveStocktake((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        entries: prev.entries.map((x, i) =>
                                          i === idx ? { ...x, actualQty: val } : x
                                        ),
                                      }
                                    : null
                                );
                              }}
                            />
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-bold tabular-nums ${
                              diff < 0 ? 'text-[var(--danger-ink)]' : diff > 0 ? 'text-[var(--success-ink)]' : ''
                            }`}
                          >
                            {diff > 0 ? '+' : ''}
                            {diff} {entry.unit}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums">
                            {diffVal > 0 ? '+' : ''}
                            {formatMoney(diffVal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* QUICK STOCK WRITE-OFF / ADJUSTMENT MODAL */}
      {adjustProduct && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md dp-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Списание / Корректировка остатка</h3>
              <button onClick={() => setAdjustProduct(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-[var(--ink-soft)]">
              <strong>{adjustProduct.name}</strong> · Сейчас на складе:{' '}
              <strong>{formatNumber(adjustProduct.stock)} {adjustProduct.unit}</strong>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Изменение (минус — списать, плюс — добавить)
              </label>
              <input
                type="number"
                step="any"
                className="dp-input font-bold text-base"
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(e.target.value)}
                autoFocus
              />
              <div className="text-[11px] text-[var(--ink-muted)] mt-1">
                Станет на складе:{' '}
                <strong>
                  {formatNumber(Math.round((adjustProduct.stock + (Number(adjustDelta) || 0)) * 100) / 100)}{' '}
                  {adjustProduct.unit}
                </strong>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Причина (запишется в аудит)</label>
              <input className="dp-input" value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setAdjustProduct(null)} className="px-4 py-2 dp-btn-secondary text-sm">
                Отмена
              </button>
              <button
                onClick={async () => {
                  const delta = Number(adjustDelta) || 0;
                  if (delta === 0) return;
                  const nextStock = Math.round((adjustProduct.stock + delta) * 1000) / 1000;
                  await saveEntity(
                    'products',
                    { ...adjustProduct, stock: nextStock },
                    {
                      actorName: currentStaff.name,
                      actorRole: currentStaff.role,
                      action: 'stock_adjust',
                      summary: `Склад (${adjustProduct.name}): ${delta > 0 ? '+' : ''}${delta} ${adjustProduct.unit} → ${nextStock} (${adjustReason})`,
                    }
                  );
                  notify(`Остаток «${adjustProduct.name}» обновлён: ${nextStock} ${adjustProduct.unit}`);
                  setAdjustProduct(null);
                }}
                className="px-5 py-2 dp-btn-primary text-sm"
              >
                Применить
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRODUCT MOVEMENT HISTORY MODAL */}
      {historyProduct && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-xl dp-card overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
              <div>
                <h3 className="font-bold text-base">Движение товара · {historyProduct.sku}</h3>
                <p className="text-xs text-[var(--ink-muted)]">{historyProduct.name}</p>
              </div>
              <button onClick={() => setHistoryProduct(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto divide-y divide-[var(--line)] text-xs">
              {transactions
                .filter((tx) => !tx.voided && tx.items.some((i) => i.productId === historyProduct.id))
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((tx) => {
                  const li = tx.items.find((i) => i.productId === historyProduct.id)!;
                  const isIn = tx.type === 'purchase' || tx.type === 'return_customer';
                  return (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">
                          {tx.number} · {tx.customerName || tx.supplierName || tx.type}
                        </div>
                        <div className="text-[var(--ink-muted)]">
                          {formatDateRu(tx.date, true)} · {tx.staffName}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className={`font-extrabold ${isIn ? 'text-[var(--success-ink)]' : 'text-[var(--danger-ink)]'}`}>
                          {isIn ? '+' : '−'}
                          {formatNumber(li.qty)} {li.unit}
                        </div>
                        <div className="text-[var(--ink-muted)]">{formatMoney(li.total, tx.currency)}</div>
                      </div>
                    </div>
                  );
                })}
              {transactions.filter((tx) => !tx.voided && tx.items.some((i) => i.productId === historyProduct.id)).length === 0 && (
                <div className="py-8 text-center text-[var(--ink-muted)]">Движений по этому товару пока нет</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {editingProduct && (
        <ProductEditorModal
          initial={editingProduct}
          categories={categories.filter((c) => c !== 'all')}
          suppliers={suppliers}
          onClose={() => setEditingProduct(null)}
          onSaved={(keepOpen) => {
            if (keepOpen) openNewProduct();
            else setEditingProduct(null);
          }}
        />
      )}
    </div>
  );
}

function ProductEditorModal({
  initial,
  categories,
  suppliers,
  onClose,
  onSaved,
}: {
  initial: Partial<Product>;
  categories: string[];
  suppliers: { id: string; name: string }[];
  onClose: () => void;
  onSaved: (keepOpen: boolean) => void;
}) {
  const { currentStaff, settings, modules, notify } = useApp();
  const [form, setForm] = useState<Partial<Product>>(initial);
  const [showMore, setShowMore] = useState(Boolean(initial.id));

  const save = async (keepOpen: boolean) => {
    if (!form.name?.trim()) {
      notify('Укажите название товара', 'error');
      return;
    }
    const now = nowLocalIso();
    const record: Product = {
      id: form.id || uid('prd'),
      name: form.name.trim(),
      sku: form.sku?.trim() || `SKU-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      barcode: form.barcode?.trim() || '',
      category: form.category?.trim() || 'Общее',
      unit: (form.unit as UnitType) || 'шт',
      retailPrice: Number(form.retailPrice) || 0,
      wholesalePrice: Number(form.wholesalePrice) || 0,
      purchasePrice: Number(form.purchasePrice) || 0,
      purchaseCurrency: (form.purchaseCurrency as Currency) || 'KGS',
      stock: Number(form.stock) || 0,
      reservedStock: Number(form.reservedStock) || 0,
      minStock: Number(form.minStock) || 0,
      packQty: Number(form.packQty) || 1,
      weightKg: Number(form.weightKg) || 0,
      aliases: form.aliases?.trim() || '',
      isService: Boolean(form.isService),
      supplierId: form.supplierId || undefined,
      showInCatalog: form.showInCatalog ?? true,
      catalogOrder: Number(form.catalogOrder) || 1,
      photoDataUrl: form.photoDataUrl,
      archived: Boolean(form.archived),
      createdAt: form.createdAt || now,
      updatedAt: now,
    };

    await saveEntity('products', record, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: form.id ? 'update_product' : 'create_product',
      summary: `${form.id ? 'Изменён' : 'Добавлен'} товар: ${record.name} (${record.retailPrice} сом)`,
    });
    notify(`Товар «${record.name}» сохранён`);
    onSaved(keepOpen);
  };

  const previewMargin = getProductMargin(
    {
      ...(form as Product),
      retailPrice: Number(form.retailPrice) || 0,
      purchasePrice: Number(form.purchasePrice) || 0,
      purchaseCurrency: (form.purchaseCurrency as Currency) || 'KGS',
    },
    settings.fxRates
  );

  return (
    <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 backdrop-blur-xs">
      <div className="w-full sm:max-w-2xl dp-card rounded-b-none sm:rounded-b-2xl rounded-t-2xl overflow-hidden max-h-[94dvh] sm:max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
          <h3 className="font-bold text-base">{form.id ? 'Редактировать товар' : 'Новый товар на склад'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* 5 Essential Fields always visible */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Название товара *</label>
              <input
                className="dp-input"
                placeholder="Например: Цемент М400 50кг"
                value={form.name || ''}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Ед. измерения</label>
              <select
                className="dp-input"
                value={form.unit || 'шт'}
                onChange={(e) => setForm({ ...form, unit: e.target.value as UnitType })}
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Цена продажи</label>
              <input
                type="number"
                step="any"
                className="dp-input font-bold"
                value={form.retailPrice ?? 0}
                onChange={(e) => setForm({ ...form, retailPrice: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Цена закупки</label>
              <input
                type="number"
                step="any"
                className="dp-input"
                value={form.purchasePrice ?? 0}
                onChange={(e) => setForm({ ...form, purchasePrice: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Остаток</label>
              <input
                type="number"
                step="any"
                className="dp-input font-bold"
                value={form.stock ?? 0}
                onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink-soft)] cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-[var(--green)]"
              checked={Boolean(form.isService)}
              onChange={(e) => setForm({ ...form, isService: e.target.checked })}
            />
            <span>Услуга — без учёта остатков на складе (доставка, резка, монтаж...)</span>
          </label>

          <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
            <span>Себестоимость: <strong>{formatMoney(Math.round(previewMargin.costKgs))}</strong></span>
            <span className={previewMargin.belowCost ? 'text-[var(--danger-ink)] font-bold flex items-center gap-1' : 'text-[var(--success-ink)] font-bold'}>
              {previewMargin.belowCost && <AlertTriangle className="w-3.5 h-3.5" />}
              Прибыль: {formatMoney(Math.round(previewMargin.profitKgs))} ({previewMargin.marginPct}%)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-xs font-bold text-[var(--green)] flex items-center gap-1 cursor-pointer"
          >
            {showMore ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {showMore ? 'Скрыть доп. параметры' : 'Ещё параметры (категория, штрихкод, фото, мин. остаток...)'}
          </button>

          {showMore && (
            <div className="space-y-4 pt-2 border-t border-[var(--line)]">
              <div className="flex items-center gap-3">
                {form.photoDataUrl ? (
                  <img
                    src={form.photoDataUrl}
                    alt=""
                    className="w-14 h-14 rounded-xl object-cover border border-[var(--line)] shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-center text-[var(--ink-muted)] shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[var(--green)]" />
                    {form.photoDataUrl ? 'Сменить фото' : 'Загрузить фото'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const dataUrl = await compressImageFile(file, { maxDim: 480, quality: 0.78 });
                        setForm((prev) => ({ ...prev, photoDataUrl: dataUrl }));
                      }}
                    />
                  </label>
                  {form.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, photoDataUrl: undefined }))}
                      className="text-xs text-[var(--danger-ink)] hover:underline cursor-pointer"
                    >
                      Убрать
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Категория</label>
                  <input
                    list="dp-cats"
                    className="dp-input"
                    value={form.category || ''}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  />
                  <datalist id="dp-cats">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Код (SKU)</label>
                  <input
                    className="dp-input"
                    placeholder="CEM-400"
                    value={form.sku || ''}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Штрихкод</label>
                  <input
                    className="dp-input"
                    placeholder="470001..."
                    value={form.barcode || ''}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Мин. остаток</label>
                  <input
                    type="number"
                    step="any"
                    className="dp-input"
                    value={form.minStock ?? 0}
                    onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                  />
                </div>
                {modules.wholesaleStroy && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Цена опт (сом)</label>
                    <input
                      type="number"
                      step="any"
                      className="dp-input"
                      value={form.wholesalePrice ?? 0}
                      onChange={(e) => setForm({ ...form, wholesalePrice: Number(e.target.value) })}
                    />
                  </div>
                )}
                {modules.multiCurrency && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Валюта закупки</label>
                    <select
                      className="dp-input"
                      value={form.purchaseCurrency || 'KGS'}
                      onChange={(e) => setForm({ ...form, purchaseCurrency: e.target.value as Currency })}
                    >
                      <option value="KGS">сом (KGS)</option>
                      <option value="USD">$ (USD)</option>
                      <option value="RUB">₽ (RUB)</option>
                    </select>
                  </div>
                )}
                {modules.wholesaleStroy && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold mb-1">В упаковке ({form.unit})</label>
                      <input
                        type="number"
                        step="any"
                        className="dp-input"
                        value={form.packQty ?? 1}
                        onChange={(e) => setForm({ ...form, packQty: Number(e.target.value) })}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Вес 1 ед., кг</label>
                      <input
                        type="number"
                        step="any"
                        className="dp-input"
                        value={form.weightKg ?? 0}
                        onChange={(e) => setForm({ ...form, weightKg: Number(e.target.value) })}
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Поставщик</label>
                  <select
                    className="dp-input"
                    value={form.supplierId || ''}
                    onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  >
                    <option value="">Не указан</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Другие названия (для поиска)</label>
                  <input
                    className="dp-input"
                    placeholder="Через запятую: кафель, плитка..."
                    value={form.aliases || ''}
                    onChange={(e) => setForm({ ...form, aliases: e.target.value })}
                  />
                </div>
              </div>

              {modules.catalog && (
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.showInCatalog ?? true}
                    onChange={(e) => setForm({ ...form, showInCatalog: e.target.checked })}
                  />
                  <span>Показывать в онлайн-витрине для клиентов</span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--line)] flex flex-wrap justify-end gap-2 bg-[var(--surface-soft)]">
          <button type="button" onClick={onClose} className="px-4 py-2 dp-btn-secondary text-sm">Отмена</button>
          {!form.id && (
            <button type="button" onClick={() => void save(true)} className="px-4 py-2 dp-btn-secondary text-sm font-semibold">
              Сохранить и добавить ещё
            </button>
          )}
          <button type="button" onClick={() => void save(false)} className="px-5 py-2 dp-btn-primary text-sm">
            Сохранить товар
          </button>
        </div>
      </div>
    </div>
  );
}
