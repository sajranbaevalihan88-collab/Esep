import React, { useState } from 'react';
import {
  Building2,
  Coffee,
  Hammer,
  Package,
  Shirt,
  ShoppingBasket,
  Store,
  ArrowRight,
  LogOut,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { initializeCleanAccountStore } from '../db/seed';
import type { Currency, StoreSettings } from '../types/domain';

const BUSINESS_TYPES: {
  id: StoreSettings['businessType'];
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'stroy', label: 'Стройматериалы', desc: 'Мешки, м², вес, сметы', icon: Hammer },
  { id: 'shop', label: 'Розничный магазин', desc: 'Продажи, склад, касса', icon: Store },
  { id: 'wholesale', label: 'Оптовая торговля', desc: 'Партии, опт, валюты', icon: Package },
  { id: 'grocery', label: 'Продукты', desc: 'Быстрая касса, штрихкоды', icon: ShoppingBasket },
  { id: 'clothing', label: 'Одежда и обувь', desc: 'Остатки, скидки, возвраты', icon: Shirt },
  { id: 'cafe', label: 'Кафе / Общепит', desc: 'Касса, расходы, итог дня', icon: Coffee },
];

export function OnboardingPage() {
  const { authSession, logoutAccount, triggerSync, notify } = useApp();
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState(authSession?.displayName || '');
  const [businessType, setBusinessType] = useState<StoreSettings['businessType']>('stroy');
  const [currency, setCurrency] = useState<Currency>('KGS');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim() || !authSession) return;
    setSaving(true);
    try {
      await initializeCleanAccountStore({
        uid: authSession.uid,
        storeKey: authSession.storeKey,
        ownerName: ownerName.trim() || authSession.displayName || 'Владелец',
        storeName: storeName.trim(),
        businessType,
        phone: phone.trim(),
        baseCurrency: currency,
        onboardingCompleted: true,
      });
      void triggerSync(true);
      notify(`Магазин «${storeName.trim()}» создан!`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#f8fafc] text-[#0f172a]"
      style={{
        backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
    >
      <header className="w-full max-w-4xl mx-auto px-5 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="Esep" className="w-9 h-9 rounded-xl" />
          <span className="text-xl font-extrabold tracking-tight">Esep</span>
        </div>
        <button
          onClick={() => void logoutAccount()}
          className="flex items-center gap-1.5 text-xs font-semibold text-[#64748b] hover:text-[#0f172a] cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{authSession?.email || 'Выйти'}</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-6">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-xl bg-white border border-[#e2e8f0] rounded-2xl shadow-[0_12px_40px_rgba(15,23,42,0.08)] p-6 sm:p-8 space-y-6"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#eff6ff] text-[#2563eb] text-xs font-bold mb-2">
              <Building2 className="w-3.5 h-3.5" /> Настройка магазина
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight">Расскажите о вашем бизнесе</h1>
            <p className="text-sm text-[#64748b] mt-1">
              Мы подготовим чистый рабочий кабинет с нужными категориями и валютой.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                Название магазина или компании *
              </label>
              <input
                className="dp-input"
                placeholder="Например: Магазин Береке"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">Ваше имя</label>
              <input
                className="dp-input"
                placeholder="Как подписывать накладные"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-2">Сфера деятельности</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {BUSINESS_TYPES.map((bt) => {
                const Icon = bt.icon;
                const active = businessType === bt.id;
                return (
                  <button
                    type="button"
                    key={bt.id}
                    onClick={() => setBusinessType(bt.id)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'bg-[#eff6ff] border-[#2563eb] text-[#1e3a8a]'
                        : 'bg-white border-[#e2e8f0] hover:bg-[#f8fafc] text-[#334155]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mb-1.5 ${active ? 'text-[#2563eb]' : 'text-[#64748b]'}`} />
                    <div className="text-xs font-bold leading-tight">{bt.label}</div>
                    <div className="text-[11px] text-[#64748b] mt-0.5">{bt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">Основная валюта</label>
              <select
                className="dp-input"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
              >
                <option value="KGS">Сом (KGS)</option>
                <option value="USD">Доллар (USD)</option>
                <option value="RUB">Рубль (RUB)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                Телефон / WhatsApp (необязательно)
              </label>
              <input
                className="dp-input"
                placeholder="+996 ..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 dp-btn-primary text-sm font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
          >
            <span>{saving ? 'Создаём кабинет...' : 'Начать работу'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </main>
    </div>
  );
}
