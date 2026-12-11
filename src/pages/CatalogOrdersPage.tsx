import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Camera,
  Copy,
  Eye,
  EyeOff,
  Link2,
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
import { compressImageFile } from '../utils/image';

const UTM_CHANNELS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'telegram', label: 'Telegram' },
  { id: '2gis', label: '2ГИС' },
  { id: 'tiktok', label: 'TikTok' },
] as const;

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
  const [onlyNoPhoto, setOnlyNoPhoto] = useState(false);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [address, setAddress] = useState('');
  const [pickProductId, setPickProductId] = useState(products[0]?.id || '');
  const [pickQty, setPickQty] = useState('5');

  const catalogUrl = `${window.location.origin}/?catalog=1&store=${encodeURIComponent(
    settings.syncConfig.storeKey || 'default-store'
  )}`;

  useEffect(() => {
    QRCode.toDataURL(catalogUrl, { width: 180, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [catalogUrl]);

  const activeProducts = useMemo(
    () =>
      products
        .filter((p) => !p.archived)
        .sort((a, b) => (a.catalogOrder || 0) - (b.catalogOrder || 0)),
    [products]
  );
  const visibleCount = activeProducts.filter((p) => p.showInCatalog).length;
  const catalogList = useMemo(
    () => (onlyNoPhoto ? activeProducts.filter((p) => !p.photoDataUrl) : activeProducts),
    [activeProducts, onlyNoPhoto]
  );

  const copyLink = async (url = catalogUrl, label?: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify(label ? `Ссылка для ${label} скопирована!` : 'Ссылка на витрину скопирована!');
    } catch {
      notify(url, 'info');
    }
  };

  const setAllCatalogVisibility = async (show: boolean) => {
    for (const p of activeProducts) {
      if (p.showInCatalog !== show) {
        await saveEntity('products', { ...p, showInCatalog: show });
      }
    }
    notify(show ? 'Все товары открыты в витрине' : 'Все товары скрыты из витрины', 'info');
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

          {/* Channel UTM Links */}
          <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--ink-muted)] font-semibold flex items-center gap-1 mr-1">
              <Link2 className="w-3.5 h-3.5" /> Ссылки для каналов:
            </span>
            {UTM_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => void copyLink(`${catalogUrl}&src=${ch.id}`, ch.label)}
                className="px-2.5 py-1 rounded-lg bg-[var(--surface-soft)] border border-[var(--line)] hover:border-[var(--green)] font-semibold cursor-pointer flex items-center gap-1"
                title={`Скопировать ссылку с меткой ${ch.label}`}
              >
                <Copy className="w-3 h-3 text-[var(--green)]" /> {ch.label}
              </button>
            ))}
          </div>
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
                      {o.source && o.source !== 'catalog' && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--green-soft)] text-[var(--green)]">
                          {o.source}
                        </span>
                      )}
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
        <div className="space-y-3">
          <div className="dp-card p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void setAllCatalogVisibility(true)}
                className="px-3 py-1.5 dp-btn-secondary font-semibold flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--green)]" /> Показать все
              </button>
              <button
                type="button"
                onClick={() => void setAllCatalogVisibility(false)}
                className="px-3 py-1.5 dp-btn-secondary font-semibold flex items-center gap-1"
              >
                <EyeOff className="w-3.5 h-3.5 text-[var(--ink-muted)]" /> Скрыть все
              </button>
            </div>
            <label className="flex items-center gap-1.5 font-medium cursor-pointer text-[var(--ink-soft)]">
              <input
                type="checkbox"
                checked={onlyNoPhoto}
                onChange={(e) => setOnlyNoPhoto(e.target.checked)}
              />
              <span>Только без фото ({activeProducts.filter((p) => !p.photoDataUrl).length})</span>
            </label>
          </div>

          <div className="dp-card divide-y divide-[var(--line)]">
            {catalogList.map((p) => (
              <div key={p.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <label
                    className="w-11 h-11 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] flex items-center justify-center overflow-hidden shrink-0 cursor-pointer hover:border-[var(--green)]"
                    title="Загрузить / сменить фото товара"
                  >
                    {p.photoDataUrl ? (
                      <img src={p.photoDataUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-4 h-4 text-[var(--ink-muted)]" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const photoDataUrl = await compressImageFile(file, { maxDim: 480, quality: 0.78 });
                        await saveEntity('products', { ...p, photoDataUrl });
                        notify(`Фото обновлено: ${p.name}`);
                      }}
                    />
                  </label>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">{p.name}</div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {formatMoney(p.retailPrice)} / {p.unit} · Остаток: {p.stock}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 text-xs">
                    <span className="text-[var(--ink-muted)]">№</span>
                    <input
                      type="number"
                      className="w-14 dp-input py-1 px-1.5 text-xs text-center font-bold tabular-nums"
                      defaultValue={p.catalogOrder || 1}
                      onBlur={(e) => {
                        const val = Number(e.target.value) || 0;
                        if (val !== p.catalogOrder) {
                          void saveEntity('products', { ...p, catalogOrder: val });
                        }
                      }}
                      title="Порядок отображения в каталоге"
                    />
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
                        <Eye className="w-3.5 h-3.5" /> Виден
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" /> Скрыт
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
            {catalogList.length === 0 && (
              <div className="p-8 text-center text-xs text-[var(--ink-muted)]">
                {onlyNoPhoto ? 'У всех товаров уже есть фото!' : 'Товаров пока нет'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
