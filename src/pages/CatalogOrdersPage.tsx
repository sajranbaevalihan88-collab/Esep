import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Copy,
  Eye,
  EyeOff,
  MessageCircle,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveEntity } from '../db/database';
import type { CatalogOrder } from '../types/domain';
import {
  buildWhatsAppUrl,
  calcLineItem,
  formatDateRu,
  formatMoney,
  getProductCostKgs,
  nowLocalIso,
  uid,
} from '../utils/finance';

export function CatalogOrdersPage() {
  const {
    products,
    orders,
    settings,
    updateSettings,
    setPage,
    setPosPrefill,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'orders' | 'catalog'>('orders');
  const [qrUrl, setQrUrl] = useState('');
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [address, setAddress] = useState('');
  const [pickProductId, setPickProductId] = useState(products[0]?.id || '');
  const [pickQty, setPickQty] = useState('5');

  const catalogUrl = `${window.location.origin}/?catalog=1&store=${encodeURIComponent(
    settings.syncConfig.storeKey || 'stroy-alatoo-main'
  )}`;

  useEffect(() => {
    QRCode.toDataURL(catalogUrl, { width: 180, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [catalogUrl]);

  const activeProducts = products.filter((p) => !p.archived);
  const visibleCount = activeProducts.filter((p) => p.showInCatalog).length;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(catalogUrl);
      notify('Ссылка на витрину скопирована!');
    } catch {
      notify(catalogUrl, 'info');
    }
  };

  const createManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = products.find((x) => x.id === pickProductId);
    if (!buyerName.trim() || !p) return;
    const qty = Math.max(1, Number(pickQty) || 1);
    const item = calcLineItem({
      id: uid('oi'),
      productId: p.id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      qty,
      unitPrice: p.retailPrice,
      costPriceKgs: getProductCostKgs(p, settings.fxRates),
      discount: 0,
      weightKg: p.weightKg,
    });
    const now = nowLocalIso();
    const order: CatalogOrder = {
      id: uid('ord'),
      number: `ЗК-${String(orders.length + 1).padStart(4, '0')}`,
      date: now,
      buyerName: buyerName.trim(),
      buyerPhone: buyerPhone.trim(),
      address: address.trim(),
      source: 'whatsapp',
      items: [item],
      total: item.total,
      notes: '',
      status: 'new',
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('orders', order);
    notify(`Заказ ${order.number} добавлен!`);
    setShowNewOrder(false);
    setBuyerName('');
    setBuyerPhone('');
    setAddress('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Онлайн-каталог и Заказы</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            Делитесь витриной с клиентами — заказы автоматически приходят в приложение при синхронизации и превращаются в продажу в 1 клик
          </p>
        </div>
        <button
          onClick={() => setShowNewOrder((v) => !v)}
          className="px-4 py-2 dp-btn-primary text-xs sm:text-sm flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Добавить заказ
        </button>
      </div>

      {/* Shareable Storefront Banner */}
      <div className="dp-card p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-2 flex-1">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[var(--green)]" />
            <h2 className="font-bold text-base">Витрина для клиентов ({visibleCount} из {activeProducts.length} товаров)</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="text-xs px-3 py-1.5 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] break-all">
              {catalogUrl}
            </code>
            <button onClick={() => void copyLink()} className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1">
              <Copy className="w-3.5 h-3.5" /> Копировать
            </button>
            <a
              href={buildWhatsAppUrl('', `Каталог товаров «${settings.storeName}» с актуальными ценами:\n${catalogUrl}`)}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-xl bg-[#25d366] text-white text-xs font-bold flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" /> В WhatsApp
            </a>
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={settings.catalogEnabled}
              onChange={(e) => void updateSettings({ catalogEnabled: e.target.checked })}
            />
            <span>Каталог открыт для приёма заказов</span>
          </label>
        </div>

        {qrUrl && (
          <div className="text-center shrink-0">
            <img src={qrUrl} alt="QR каталога" className="w-24 h-24 rounded-xl border border-[var(--line)] bg-white p-1" />
            <div className="text-[10px] text-[var(--ink-muted)] mt-1">QR-код витрины</div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => setTab('orders')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            tab === 'orders' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)] border border-[var(--line)]'
          }`}
        >
          Входящие заказы ({orders.length})
        </button>
        <button
          onClick={() => setTab('catalog')}
          className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
            tab === 'catalog' ? 'bg-[var(--green)] text-white' : 'bg-[var(--card)] border border-[var(--line)]'
          }`}
        >
          Товары в каталоге ({visibleCount})
        </button>
      </div>

      {showNewOrder && (
        <form onSubmit={createManualOrder} className="dp-card p-5 space-y-3">
          <div className="font-bold text-sm">Новый заказ / заявка на доставку</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input className="dp-input" placeholder="Имя покупателя *" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required />
            <input className="dp-input" placeholder="Телефон" value={buyerPhone} onChange={(e) => setBuyerPhone(e.target.value)} />
            <input className="dp-input" placeholder="Адрес доставки" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="dp-input flex-1 min-w-[200px]" value={pickProductId} onChange={(e) => setPickProductId(e.target.value)}>
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({formatMoney(p.retailPrice)})</option>
              ))}
            </select>
            <input type="number" min="1" className="dp-input w-24" value={pickQty} onChange={(e) => setPickQty(e.target.value)} />
            <button type="submit" className="px-4 py-2 dp-btn-primary text-xs">Создать заказ</button>
          </div>
        </form>
      )}

      {tab === 'orders' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {orders
            .slice()
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((o) => (
              <div key={o.id} className="dp-card p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--line)]">
                        {o.number}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                          o.status === 'new'
                            ? 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                            : o.status === 'converted'
                              ? 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                              : 'bg-[var(--surface-soft)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {o.status === 'new' ? 'Новый заказ' : o.status === 'converted' ? 'Оформлен в продажу' : o.status}
                      </span>
                    </div>
                    <h3 className="font-bold text-base mt-1">{o.buyerName}</h3>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {o.buyerPhone} {o.address ? `· ${o.address}` : ''} · {formatDateRu(o.date, true)}
                    </div>
                  </div>
                  <div className="font-extrabold text-lg text-[var(--green)] tabular-nums">
                    {formatMoney(o.total)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-1 text-xs">
                  {o.items.map((it) => (
                    <div key={it.id} className="flex justify-between">
                      <span>{it.name}</span>
                      <span className="font-semibold tabular-nums">
                        {it.qty} {it.unit} · {formatMoney(it.total)}
                      </span>
                    </div>
                  ))}
                </div>
                {o.notes && <div className="text-xs text-[var(--ink-soft)]">{o.notes}</div>}

                {o.status !== 'converted' && (
                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--line)]">
                    <button
                      onClick={() => {
                        setPosPrefill({ orderId: o.id });
                        setPage('pos');
                        notify(`Заказ ${o.number} загружен в Кассу!`, 'info');
                      }}
                      className="px-4 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
                    >
                      Сделать продажу <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
        </div>
      ) : (
        <div className="dp-card divide-y divide-[var(--line)]">
          {activeProducts.map((p) => (
            <div key={p.id} className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm">{p.name}</div>
                <div className="text-xs text-[var(--ink-muted)]">
                  {formatMoney(p.retailPrice)} / {p.unit} · Остаток: {p.stock}
                </div>
              </div>
              <button
                onClick={() => void saveEntity('products', { ...p, showInCatalog: !p.showInCatalog })}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  p.showInCatalog
                    ? 'bg-[var(--green-soft)] text-[var(--green)] border border-[var(--green-border)]'
                    : 'bg-[var(--surface-soft)] text-[var(--ink-muted)] border border-[var(--line)]'
                }`}
              >
                {p.showInCatalog ? (
                  <>
                    <Eye className="w-3.5 h-3.5" /> Виден в каталоге
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> Скрыт
                  </>
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
