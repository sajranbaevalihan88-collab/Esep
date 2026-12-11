import React, { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, ShoppingBag, ShoppingCart } from 'lucide-react';
import { formatMoney } from '../utils/finance';

interface PublicProduct {
  id: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  retailPrice: number;
  stock: number;
  weightKg: number;
  photoDataUrl?: string;
}

export function PublicCatalogView({ storeKey }: { storeKey: string }) {
  const sourceParam = new URLSearchParams(window.location.search).get('src') || 'catalog';
  const [loading, setLoading] = useState(true);
  const [store, setStore] = useState<{ storeName: string; phone: string; address: string; catalogIntro: string } | null>(null);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [address, setAddress] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/catalog/public?storeKey=${encodeURIComponent(storeKey)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) {
          setStore(data.store);
          setProducts(data.products || []);
        }
      })
      .finally(() => setLoading(false));
  }, [storeKey]);

  const cartItems = products
    .filter((p) => (cart[p.id] || 0) > 0)
    .map((p) => ({
      id: `oi_${p.id}`,
      productId: p.id,
      name: p.name,
      unit: p.unit,
      qty: cart[p.id],
      unitPrice: p.retailPrice,
      costPriceKgs: 0,
      discount: 0,
      total: p.retailPrice * cart[p.id],
      weightKg: p.weightKg,
    }));

  const total = cartItems.reduce((a, b) => a + b.total, 0);

  const submitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyerName.trim() || cartItems.length === 0) return;
    const resp = await fetch('/api/catalog/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeKey,
        source: sourceParam,
        buyerName: buyerName.trim(),
        buyerPhone: buyerPhone.trim(),
        address: address.trim(),
        items: cartItems,
        total,
      }),
    });
    const data = await resp.json();
    if (data.ok) {
      setSubmittedOrder(data.order?.number || 'OK');
      setCart({});
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm">Загрузка каталога...</div>;
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#0f172a] pb-16">
      <div className="bg-[#0f172a] text-white px-5 py-7">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#38bdf8] mb-1">
              <ShoppingBag className="w-4 h-4" /> КАТАЛОГ ТОВАРОВ
            </div>
            <h1 className="text-2xl font-extrabold">{store?.storeName || 'Каталог магазина'}</h1>
            {store?.catalogIntro && <p className="text-xs text-white/80 mt-1">{store.catalogIntro}</p>}
            {store?.phone && <p className="text-xs text-white/75 mt-1">{store.address} · {store.phone}</p>}
          </div>
          <a href="/" className="px-3 py-1.5 rounded-lg bg-white/15 text-xs font-semibold hover:bg-white/25">
            Вход в Esep
          </a>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 mt-6 space-y-6">
        {submittedOrder ? (
          <div className="dp-card p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-[#2563eb] mx-auto" />
            <h2 className="text-xl font-extrabold">Заказ {submittedOrder} отправлен!</h2>
            <p className="text-sm text-[var(--ink-soft)]">
              Менеджер увидит ваш заказ сразу после синхронизации и свяжется с вами.
            </p>
            <button onClick={() => setSubmittedOrder(null)} className="px-4 py-2 dp-btn-primary text-sm">
              Сделать ещё заказ
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {products.map((p) => {
                const qty = cart[p.id] || 0;
                return (
                  <div key={p.id} className="dp-card p-4 flex flex-col justify-between gap-3">
                    <div>
                      {p.photoDataUrl && (
                        <img
                          src={p.photoDataUrl}
                          alt={p.name}
                          className="w-full h-36 object-cover rounded-xl mb-2.5 border border-[var(--line)]"
                        />
                      )}
                      <div className="text-[11px] text-[var(--ink-muted)]">{p.category}</div>
                      <div className="font-bold text-sm mt-0.5">{p.name}</div>
                      <div className="text-xs text-[var(--ink-muted)] mt-1">В наличии: {p.stock} {p.unit}</div>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
                      <div className="font-extrabold text-[#2563eb] tabular-nums">
                        {formatMoney(p.retailPrice)} <span className="text-xs font-normal">/{p.unit}</span>
                      </div>
                      {qty === 0 ? (
                        <button
                          onClick={() => setCart((c) => ({ ...c, [p.id]: 1 }))}
                          className="px-3 py-1.5 dp-btn-primary text-xs"
                        >
                          В корзину
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setCart((c) => ({ ...c, [p.id]: Math.max(0, (c[p.id] || 0) - 1) }))}
                            className="w-7 h-7 rounded-lg border flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-bold text-xs w-6 text-center">{qty}</span>
                          <button
                            onClick={() => setCart((c) => ({ ...c, [p.id]: (c[p.id] || 0) + 1 }))}
                            className="w-7 h-7 rounded-lg border flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {cartItems.length > 0 && (
              <form onSubmit={submitOrder} className="dp-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-base flex items-center gap-2">
                    <ShoppingCart className="w-5 h-5 text-[#2563eb]" /> Оформление заказа ({cartItems.length} поз.)
                  </h2>
                  <div className="text-lg font-extrabold text-[#2563eb]">{formatMoney(total)}</div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input className="dp-input" placeholder="Ваше имя *" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required />
                  <input className="dp-input" placeholder="Телефон / WhatsApp *" value={buyerPhone} onChange={(e) => setBuyerPhone(e.target.value)} required />
                  <input className="dp-input" placeholder="Адрес доставки" value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <button type="submit" className="w-full py-3 dp-btn-primary text-sm">
                  Отправить заказ в магазин ({formatMoney(total)})
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
