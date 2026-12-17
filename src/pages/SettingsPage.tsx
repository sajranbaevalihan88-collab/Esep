import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Cloud,
  CloudDownload,
  Database,
  Download,
  FileSpreadsheet,
  HelpCircle,
  History,
  KeyRound,
  LogOut,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  Shield,
  Sliders,
  Smartphone,
  Store,
  Sun,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { exportFullBackupJson, importFullBackupJson, saveEntity } from '../db/database';
import { resetToBlankStore, ROLE_PRESETS } from '../db/seed';
import { syncEngine } from '../sync/syncEngine';
import type { PaymentMethod, StaffMember, UserRole } from '../types/domain';
import {
  fillMessageTemplate,
  formatDateRu,
  nowLocalIso,
  PAYMENT_METHOD_LABELS,
  uid,
} from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';
import { compressImageFile } from '../utils/image';

const FAQ_ITEMS = [
  {
    q: 'Как установить Esep на телефон?',
    a: 'Откройте сайт в Google Chrome (Android) или Safari (iPhone) и нажмите «Установить». Если ссылка открылась внутри WhatsApp или Telegram — сначала откройте её в обычном браузере.',
  },
  {
    q: 'Как перенести бумажную таблицу, накладную или тетрадь по фото?',
    a: 'Нажмите значок камеры («Сканер по фото») на Главной, в Продаже, Приходе, Расходе или в «Переносе тетради». Сфотографируйте страницу — текст и цифры перенесутся в редактируемую таблицу. Работает сразу без интернета; для сложного почерка можно подключить ключ Gemini в «Настройки → Модули и счета».',
  },
  {
    q: 'Как перенести старые долги из бумажной тетради?',
    a: 'Откройте «Клиенты и долги» и нажмите кнопку «Из тетради». Впишите имена и суммы в таблицу — всё сохранится одним нажатием без лишних движений по кассе.',
  },
  {
    q: 'Как исправить ошибку в уже оформленной продаже?',
    a: 'В разделе «Касса → Операции» или в карточке клиента нажмите значок карандаша на нужной продаже. Чек откроется в кассе — исправьте и сохраните, склад и долг пересчитаются сами.',
  },
  {
    q: 'Как включить сметы, оптовые цены, валюты или онлайн-витрину?',
    a: 'Перейдите в «Настройки → Модули и счета» и включите нужные тумблеры. Все функции сразу появятся в меню.',
  },
  {
    q: 'Как добавить свой QR-код MBank / Optima на накладную?',
    a: 'В разделе «Настройки → Оплата и накладные» загрузите картинку вашего банковского QR — она автоматически будет печататься на чеках и накладных.',
  },
  {
    q: 'Что делать, если пропал интернет?',
    a: 'Продолжайте работать как обычно: продажи, склад и долги сохраняются на устройстве. Как только появится связь, все записи автоматически загрузятся в облако.',
  },
];

export function SettingsPage() {
  const {
    settings,
    modules,
    activeWallets,
    products,
    customers,
    suppliers,
    transactions,
    staff,
    auditLogs,
    currentStaff,
    authSession,
    logoutAccount,
    syncState,
    triggerSync,
    updateSettings,
    setQuickModal,
    notify,
    pwa,
  } = useApp();

  const canManage = currentStaff.permissions.canManageSettings;
  const [tab, setTab] = useState<'shop' | 'modules' | 'invoices' | 'staff' | 'backup' | 'audit' | 'help'>(
    canManage ? 'shop' : 'help'
  );

  const [storeName, setStoreName] = useState(settings.storeName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [usdRate, setUsdRate] = useState(String(settings.fxRates.USD));
  const [rubRate, setRubRate] = useState(String(settings.fxRates.RUB));

  const [mbank, setMbank] = useState(settings.paymentDetails.mbank);
  const [optima, setOptima] = useState(settings.paymentDetails.optima);
  const [odengi, setOdengi] = useState(settings.paymentDetails.odengi);
  const [qrDataUrl, setQrDataUrl] = useState(settings.paymentDetails.qrDataUrl || '');
  const [sellerSignature, setSellerSignature] = useState(settings.invoiceSettings.sellerSignature || '');
  const [showDebtAfter, setShowDebtAfter] = useState(settings.invoiceSettings.showDebtAfter);
  const [showAddress, setShowAddress] = useState(settings.invoiceSettings.showAddress);
  const [showWeight, setShowWeight] = useState(settings.invoiceSettings.showWeight);
  const [showQr, setShowQr] = useState(settings.invoiceSettings.showQr);
  const [waSaleTpl, setWaSaleTpl] = useState(settings.invoiceSettings.whatsappSaleTemplate);
  const [waDebtTpl, setWaDebtTpl] = useState(settings.invoiceSettings.whatsappDebtTemplate);

  const [shopAliases, setShopAliases] = useState(settings.ocrSettings?.shopAliases || '');
  const [preventDuplicatePhotos, setPreventDuplicatePhotos] = useState(
    settings.ocrSettings?.preventDuplicatePhotos !== false
  );
  const [geminiApiKey, setGeminiApiKey] = useState(settings.ocrSettings?.geminiApiKey || '');

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('seller');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [editingPinValue, setEditingPinValue] = useState('');

  useEffect(() => {
    setStoreName(settings.storeName);
    setPhone(settings.phone);
    setAddress(settings.address);
    setUsdRate(String(settings.fxRates.USD));
    setRubRate(String(settings.fxRates.RUB));
    setMbank(settings.paymentDetails.mbank);
    setOptima(settings.paymentDetails.optima);
    setOdengi(settings.paymentDetails.odengi);
    setQrDataUrl(settings.paymentDetails.qrDataUrl || '');
    setSellerSignature(settings.invoiceSettings.sellerSignature || '');
    setShowDebtAfter(settings.invoiceSettings.showDebtAfter);
    setShowAddress(settings.invoiceSettings.showAddress);
    setShowWeight(settings.invoiceSettings.showWeight);
    setShowQr(settings.invoiceSettings.showQr);
    setWaSaleTpl(settings.invoiceSettings.whatsappSaleTemplate);
    setWaDebtTpl(settings.invoiceSettings.whatsappDebtTemplate);
  }, [settings.updatedAt]);

  const invoicesDirty =
    mbank !== settings.paymentDetails.mbank ||
    optima !== settings.paymentDetails.optima ||
    odengi !== settings.paymentDetails.odengi ||
    qrDataUrl !== (settings.paymentDetails.qrDataUrl || '') ||
    sellerSignature !== (settings.invoiceSettings.sellerSignature || '') ||
    showDebtAfter !== settings.invoiceSettings.showDebtAfter ||
    showAddress !== settings.invoiceSettings.showAddress ||
    showWeight !== settings.invoiceSettings.showWeight ||
    showQr !== settings.invoiceSettings.showQr ||
    waSaleTpl !== settings.invoiceSettings.whatsappSaleTemplate ||
    waDebtTpl !== settings.invoiceSettings.whatsappDebtTemplate;

  const saveShopSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      storeName: storeName.trim() || 'Мой магазин',
      phone: phone.trim(),
      address: address.trim(),
      fxRates: {
        USD: Number(usdRate) || 87.45,
        RUB: Number(rubRate) || 0.94,
        updatedAt: nowLocalIso(),
      },
    });
    notify('Настройки магазина сохранены');
  };

  const refreshOnlineFx = async () => {
    const res = await syncEngine.fetchOnlineFxRates();
    if (res.ok && res.USD && res.RUB) {
      setUsdRate(String(res.USD));
      setRubRate(String(res.RUB));
      notify(`Курсы обновлены: $ ${res.USD} · ₽ ${res.RUB}`);
    } else {
      notify(res.error || 'Не удалось обновить курсы', 'warn');
    }
  };

  const toggleWallet = async (method: PaymentMethod) => {
    const exists = activeWallets.includes(method);
    if (exists && activeWallets.length <= 1) {
      notify('Должен оставаться активным хотя бы один счёт', 'warn');
      return;
    }
    const next = exists
      ? activeWallets.filter((m) => m !== method)
      : [...activeWallets, method];
    await updateSettings({ activeWallets: next });
  };

  const saveInvoiceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      paymentDetails: {
        ...settings.paymentDetails,
        mbank: mbank.trim(),
        optima: optima.trim(),
        odengi: odengi.trim(),
        qrDataUrl: qrDataUrl || undefined,
      },
      invoiceSettings: {
        ...settings.invoiceSettings,
        sellerSignature: sellerSignature.trim(),
        showDebtAfter,
        showAddress,
        showWeight,
        showQr,
        whatsappSaleTemplate: waSaleTpl,
        whatsappDebtTemplate: waDebtTpl,
      },
    });
    notify('Реквизиты и настройки накладной сохранены');
  };

  const handlePullSnapshot = async () => {
    const res = await syncEngine.pullFullSnapshot();
    if (res.ok) {
      notify(`Обновлено записей: ${res.pulled}`, 'success');
    } else {
      notify(res.error || 'Не удалось загрузить данные', 'error');
    }
  };

  const handleDownloadJsonBackup = async () => {
    const raw = await exportFullBackupJson();
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `esep-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Резервная копия скачана');
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importFullBackupJson(text);
      notify(`Восстановлено записей: ${res.importedRecords}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка файла копии', 'error');
    }
    e.target.value = '';
  };

  const addStaffMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;
    const now = nowLocalIso();
    const rec: StaffMember = {
      id: uid('stf'),
      name: newStaffName.trim(),
      phone: newStaffPhone.trim(),
      role: newStaffRole,
      pin: newStaffPin.trim() || '0000',
      active: true,
      permissions: ROLE_PRESETS[newStaffRole].permissions,
      createdAt: now,
      updatedAt: now,
    };
    await saveEntity('staff', rec, {
      actorName: currentStaff.name,
      actorRole: currentStaff.role,
      action: 'create_staff',
      summary: `Добавлен сотрудник: ${rec.name} (${ROLE_PRESETS[rec.role].labelRu})`,
    });
    setNewStaffName('');
    setNewStaffPhone('');
    setNewStaffPin('');
    notify(`Сотрудник ${rec.name} добавлен`);
  };

  const availableTabs = canManage
    ? ([
        { id: 'shop', label: 'Магазин', icon: Store },
        { id: 'modules', label: 'Модули и счета', icon: Sliders },
        { id: 'invoices', label: 'Оплата и чеки', icon: FileSpreadsheet },
        { id: 'staff', label: 'Сотрудники', icon: Users },
        { id: 'backup', label: 'Облако и копии', icon: Database },
        { id: 'audit', label: `Журнал (${auditLogs.length})`, icon: History },
        { id: 'help', label: 'Помощь', icon: HelpCircle },
      ] as const)
    : ([{ id: 'help', label: 'Профиль и помощь', icon: HelpCircle }] as const);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Настройки</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            {canManage
              ? 'Профиль магазина, модули, счета, реквизиты, сотрудники и мобильное приложение'
              : `Сотрудник: ${currentStaff.name} (${ROLE_PRESETS[currentStaff.role]?.labelRu})`}
          </p>
        </div>

        {/* Language & Theme live cleanly in Settings */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void updateSettings({ language: settings.language === 'ru' ? 'ky' : 'ru' })
            }
            className="px-3 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-xs font-bold text-[var(--green)] cursor-pointer"
          >
            {settings.language === 'ru' ? 'Язык: Русский' : 'Тил: Кыргызча'}
          </button>
          <button
            type="button"
            onClick={() =>
              void updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            className="px-3 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] hover:bg-[var(--surface-hover)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {settings.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{settings.theme === 'dark' ? 'Светлая' : 'Тёмная'}</span>
          </button>
        </div>
      </div>

      {/* Mobile App Install Card (always visible here for phone/desktop clarity) */}
      <div className="dp-card p-4 flex flex-wrap items-center justify-between gap-3 bg-[var(--green-wash)] border-[var(--green-border)]">
        <div className="flex items-center gap-3 min-w-0">
          <img src="/icons/icon-192.png" alt="Esep" className="w-10 h-10 rounded-xl shrink-0" />
          <div className="min-w-0">
            <div className="font-bold text-sm flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-[var(--green)] shrink-0" />
              <span>Мобильное приложение Esep</span>
            </div>
            <div className="text-xs text-[var(--ink-soft)]">
              {pwa.isStandalone
                ? 'Установлено на это устройство и работает без интернета'
                : 'Установите иконку на рабочий стол телефона для работы без интернета'}
            </div>
          </div>
        </div>
        {pwa.isStandalone ? (
          <span className="px-3 py-1.5 rounded-xl bg-[var(--success-bg)] text-[var(--success-ink)] text-xs font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Установлено
          </span>
        ) : (
          <button
            type="button"
            onClick={async () => {
              const res = await pwa.triggerInstall();
              if (res === 'accepted') notify('Esep установлен на телефон!');
            }}
            className="px-4 py-2 dp-btn-primary text-xs flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" /> Установить на телефон
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {availableTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--green)] text-white'
                  : 'bg-[var(--card)] border border-[var(--line)] text-[var(--ink-soft)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB: SHOP */}
      {canManage && tab === 'shop' && (
        <form onSubmit={saveShopSettings} className="dp-card p-5 max-w-2xl space-y-4">
          <h2 className="font-bold text-base">Данные магазина</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Название магазина</label>
              <input className="dp-input" value={storeName} onChange={(e) => setStoreName(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Телефон / WhatsApp</label>
              <input className="dp-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Адрес</label>
            <input className="dp-input" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>

          {modules.multiCurrency && (
            <div className="p-4 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--green)]">Курсы валют</div>
                <button
                  type="button"
                  onClick={() => void refreshOnlineFx()}
                  className="px-3 py-1 rounded-lg bg-[var(--green)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Обновить курс
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">1 USD ($) в сомах</label>
                  <input type="number" step="0.01" className="dp-input font-bold" value={usdRate} onChange={(e) => setUsdRate(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">1 RUB (₽) в сомах</label>
                  <input type="number" step="0.001" className="dp-input font-bold" value={rubRate} onChange={(e) => setRubRate(e.target.value)} />
                </div>
              </div>
            </div>
          )}

          <button type="submit" className="px-5 py-2.5 dp-btn-primary text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> Сохранить
          </button>
        </form>
      )}

      {/* TAB: MODULES & ACTIVE WALLETS */}
      {canManage && tab === 'modules' && (
        <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-4">
            <div>
              <h2 className="font-bold text-base">Дополнительные модули</h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Включайте только то, чем реально пользуетесь — лишнее не будет мешать в меню и на кассе.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] cursor-pointer">
                <div>
                  <div className="text-sm font-bold">Стройбаза и Опт</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Сметы и КП, оптовые цены, калькулятор м², хранение / отгрузка частями, объекты/прорабы и вес груза
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 accent-[var(--green)]"
                  checked={modules.wholesaleStroy}
                  onChange={(e) =>
                    void updateSettings({
                      modules: { ...modules, wholesaleStroy: e.target.checked },
                    })
                  }
                />
              </label>

              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] cursor-pointer">
                <div>
                  <div className="text-sm font-bold">Валюты USD и RUB</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Закупки у поставщиков и долги в долларах и рублях, автопересчёт маржи и касса USD
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 accent-[var(--green)]"
                  checked={modules.multiCurrency}
                  onChange={(e) =>
                    void updateSettings({
                      modules: { ...modules, multiCurrency: e.target.checked },
                    })
                  }
                />
              </label>

              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] cursor-pointer">
                <div>
                  <div className="text-sm font-bold">Онлайн-витрина и заказы</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Публичный каталог товаров по ссылке с QR-кодом и приём заявок от клиентов
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 accent-[var(--green)]"
                  checked={modules.catalog}
                  onChange={(e) => void updateSettings({ catalogEnabled: e.target.checked })}
                />
              </label>

              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] cursor-pointer">
                <div>
                  <div className="text-sm font-bold">Сразу открывать печать после продажи</div>
                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                    Удобно для опта и стройбаз. Если выключить — продажа оформляется без задержки с кнопкой «Чек» в уведомлении
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="mt-1 w-4 h-4 accent-[var(--green)]"
                  checked={modules.autoPrintAfterSale}
                  onChange={(e) =>
                    void updateSettings({
                      invoiceSettings: {
                        ...settings.invoiceSettings,
                        autoPrintAfterSale: e.target.checked,
                      },
                    })
                  }
                />
              </label>
            </div>
          </div>

          <div className="dp-card p-5 space-y-4">
            <div>
              <h2 className="font-bold text-base">Активные счета и кассы</h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Выберите способы оплаты, которыми вы пользуетесь. Остальные не будут загромождать экран.
              </p>
            </div>

            <div className="space-y-2">
              {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[])
                .filter((m) => modules.multiCurrency || m !== 'usd_cash')
                .map((m) => {
                  const active = activeWallets.includes(m);
                  return (
                    <label
                      key={m}
                      className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--green-soft)] border-[var(--green-border)]'
                          : 'bg-[var(--surface-soft)] border-[var(--line)]'
                      }`}
                    >
                      <span className="text-sm font-semibold">{PAYMENT_METHOD_LABELS[m].ru}</span>
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-[var(--green)]"
                        checked={active}
                        onChange={() => void toggleWallet(m)}
                      />
                    </label>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Photo Table / Invoice Scanner Settings */}
        <div className="dp-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-base flex items-center gap-2">
                <Camera className="w-4 h-4 text-[var(--green)]" />
                <span>Сканер бумажных таблиц, накладных и чеков</span>
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Встроенное распознавание текста и цифр работает сразу и без интернета.
              </p>
            </div>
          </div>

          <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] cursor-pointer">
            <div>
              <div className="text-sm font-bold">Не принимать одно фото дважды</div>
              <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                Предупредит, если эту же страницу накладной или тетради уже сканировали раньше
              </div>
            </div>
            <input
              type="checkbox"
              className="mt-1 w-4 h-4 accent-[var(--green)]"
              checked={preventDuplicatePhotos}
              onChange={(e) => {
                setPreventDuplicatePhotos(e.target.checked);
                void updateSettings({
                  ocrSettings: {
                    ...settings.ocrSettings,
                    shopAliases,
                    geminiApiKey,
                    preventDuplicatePhotos: e.target.checked,
                  },
                });
              }}
            />
          </label>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                Как ваш магазин написан в накладных (через запятую)
              </label>
              <input
                className="dp-input text-xs"
                placeholder={`Напр.: ${settings.storeName}, ИП Иванов, СтройМаркет`}
                value={shopAliases}
                onChange={(e) => setShopAliases(e.target.value)}
              />
              <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                Чтобы сканер отличал ваш магазин от имени клиента или поставщика
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Ключ Gemini Vision (необязательно — для сложного рукописного почерка)
              </label>
              <input
                type="password"
                className="dp-input text-xs font-mono"
                placeholder="AIza... (можно оставить пустым)"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
              />
              <p className="text-[11px] text-[var(--ink-muted)] mt-1">
                Если оставить пустым — используется бесплатный встроенный офлайн-сканер
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={async () => {
                await updateSettings({
                  ocrSettings: {
                    shopAliases: shopAliases.trim(),
                    preventDuplicatePhotos,
                    geminiApiKey: geminiApiKey.trim(),
                  },
                });
                notify('Настройки сканера сохранены');
              }}
              className="px-4 py-2 dp-btn-primary text-xs font-bold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Сохранить настройки сканера
            </button>
          </div>
        </div>
        </div>
      )}

      {/* TAB: INVOICES & PAYMENT DETAILS */}
      {canManage && tab === 'invoices' && (
        <form onSubmit={saveInvoiceSettings} className="dp-card p-5 max-w-2xl space-y-5">
          <h2 className="font-bold text-base">Реквизиты оплаты, QR и накладные</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">MBank</label>
              <input className="dp-input" placeholder="+996 ..." value={mbank} onChange={(e) => setMbank(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Optima Bank</label>
              <input className="dp-input" value={optima} onChange={(e) => setOptima(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">О!Деньги</label>
              <input className="dp-input" value={odengi} onChange={(e) => setOdengi(e.target.value)} />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex flex-wrap items-center gap-4">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR оплаты"
                className="w-24 h-24 object-contain rounded-xl border border-[var(--line)] bg-white p-1 shrink-0"
              />
            ) : (
              <div className="w-24 h-24 rounded-xl border border-dashed border-[var(--control-border)] bg-[var(--card)] flex flex-col items-center justify-center text-[var(--ink-muted)] text-[10px] shrink-0">
                <QrCode className="w-6 h-6 mb-1" />
                <span>Нет QR</span>
              </div>
            )}
            <div className="flex-1 min-w-[200px] space-y-2">
              <div className="text-xs font-bold">QR-код для оплаты (MBank / Optima / ЭЛКАРТ)</div>
              <p className="text-[11px] text-[var(--ink-muted)]">
                Загрузите скриншот вашего банковского QR — он автоматически напечатается на накладных A4 и чеках 80мм.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-1.5 dp-btn-secondary text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[var(--green)]" />
                  {qrDataUrl ? 'Заменить QR' : 'Загрузить QR-картинку'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const dataUrl = await compressImageFile(file, {
                        maxDim: 680,
                        quality: 0.92,
                        mimeType: 'image/png',
                      });
                      setQrDataUrl(dataUrl);
                    }}
                  />
                </label>
                {qrDataUrl && (
                  <button
                    type="button"
                    onClick={() => setQrDataUrl('')}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--danger-ink)] hover:bg-[var(--danger-bg)] flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Удалить
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-3">
            <div className="text-xs font-bold">Отображение полей в печатной накладной</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={showDebtAfter} onChange={(e) => setShowDebtAfter(e.target.checked)} />
                <span>Показывать общий долг клиента</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={showAddress} onChange={(e) => setShowAddress(e.target.checked)} />
                <span>Показывать адрес покупателя</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={showWeight} onChange={(e) => setShowWeight(e.target.checked)} />
                <span>Показывать общий вес груза</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} />
                <span>Печатать QR-код для оплаты</span>
              </label>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Подпись продавца (строка «Отпустил»)</label>
              <input
                className="dp-input text-xs"
                placeholder="Например: ОсОО СтройБаза / ИП Иванов"
                value={sellerSignature}
                onChange={(e) => setSellerSignature(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              Текст накладной в WhatsApp (переменные: {'{клиент}, {номер}, {дата}, {сумма}, {оплачено}, {долг}, {магазин}, {mbank}'})
            </label>
            <textarea rows={4} className="dp-input text-xs" value={waSaleTpl} onChange={(e) => setWaSaleTpl(e.target.value)} />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Текст напоминания о долге</label>
            <textarea rows={3} className="dp-input text-xs" value={waDebtTpl} onChange={(e) => setWaDebtTpl(e.target.value)} />
            <div className="mt-2 p-3 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] text-[11px] text-[var(--ink-soft)] whitespace-pre-line">
              <div className="font-bold text-[var(--green)] mb-1">Пример сообщения в WhatsApp:</div>
              {fillMessageTemplate(waDebtTpl, {
                клиент: 'Нурлан',
                магазин: storeName || settings.storeName,
                долг: '12 500 сом',
                mbank: mbank || phone || '',
              })}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button type="submit" className="px-5 py-2.5 dp-btn-primary text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> Сохранить
            </button>
            {invoicesDirty && (
              <span className="text-xs font-semibold text-[var(--warn-ink)]">
                Есть несохранённые изменения
              </span>
            )}
          </div>
        </form>
      )}

      {/* TAB: STAFF & ROLES (PINs never shown in plaintext) */}
      {canManage && tab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--green)]" /> Сотрудники и права доступа
            </h2>
            <div className="divide-y divide-[var(--line)]">
              {staff.map((s) => (
                <div key={s.id} className="py-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{s.name}</div>
                      <div className="text-[var(--ink-muted)]">
                        {ROLE_PRESETS[s.role]?.labelRu} · PIN: <span className="font-mono tracking-widest">••••</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPinId(editingPinId === s.id ? null : s.id);
                          setEditingPinValue('');
                        }}
                        className="px-2.5 py-1 dp-btn-secondary text-[11px] flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" /> PIN
                      </button>
                      {s.role !== 'owner' && (
                        <button
                          type="button"
                          onClick={() =>
                            void saveEntity('staff', {
                              ...s,
                              permissions: {
                                ...s.permissions,
                                canViewCostProfit: !s.permissions.canViewCostProfit,
                              },
                            })
                          }
                          className="px-2.5 py-1 dp-btn-secondary text-[11px]"
                        >
                          {s.permissions.canViewCostProfit ? 'Скрыть прибыль' : 'Открыть прибыль'}
                        </button>
                      )}
                    </div>
                  </div>
                  {editingPinId === s.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        className="dp-input py-1.5 text-xs flex-1"
                        placeholder="Новый PIN (4–8 цифр)"
                        value={editingPinValue}
                        onChange={(e) => setEditingPinValue(e.target.value)}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!editingPinValue.trim()) return;
                          await saveEntity('staff', { ...s, pin: editingPinValue.trim() });
                          setEditingPinId(null);
                          setEditingPinValue('');
                          notify(`PIN-код для ${s.name} обновлён`);
                        }}
                        className="px-3 py-1.5 dp-btn-primary text-xs"
                      >
                        Сохранить
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addStaffMember} className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-base">Добавить сотрудника</h2>
            <div>
              <label className="block text-xs font-semibold mb-1">Имя *</label>
              <input className="dp-input" value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Роль</label>
                <select className="dp-input" value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as UserRole)}>
                  {(Object.keys(ROLE_PRESETS) as UserRole[]).map((r) => (
                    <option key={r} value={r}>{ROLE_PRESETS[r].labelRu}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">PIN-код *</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  className="dp-input font-mono font-bold"
                  placeholder="4444"
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Телефон</label>
              <input className="dp-input" value={newStaffPhone} onChange={(e) => setNewStaffPhone(e.target.value)} />
            </div>
            <button type="submit" className="px-4 py-2.5 dp-btn-primary text-xs flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Добавить
            </button>
          </form>
        </div>
      )}

      {/* TAB: SYNC & BACKUPS */}
      {canManage && tab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[var(--green)]" />
                Аккаунт и синхронизация
              </h2>
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  syncState.serverReachable
                    ? 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                    : 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                }`}
              >
                {syncState.serverReachable ? 'В сети' : 'Офлайн'}
              </span>
            </div>

            {authSession && (
              <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold truncate">{authSession.displayName}</div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate">{authSession.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void logoutAccount()}
                  className="px-3 py-1.5 rounded-lg border border-[var(--danger-ink)]/40 text-[var(--danger-ink)] text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" /> Выйти
                </button>
              </div>
            )}

            <div className="text-xs text-[var(--ink-soft)] space-y-1">
              <div>
                Неотправленных записей: <strong>{syncState.pendingCount}</strong>
              </div>
              <div>
                Последняя синхронизация:{' '}
                <strong>{syncState.lastSyncAt ? formatDateRu(syncState.lastSyncAt, true) : 'ещё не выполнялась'}</strong>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void triggerSync(false)}
                disabled={syncState.syncing}
                className="px-4 py-2.5 dp-btn-primary text-xs flex items-center gap-1.5"
              >
                <RefreshCw className={`w-4 h-4 ${syncState.syncing ? 'animate-spin' : ''}`} />
                Синхронизировать
              </button>
              <button
                onClick={() => void handlePullSnapshot()}
                className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
              >
                <CloudDownload className="w-4 h-4 text-[var(--green)]" />
                Загрузить из облака
              </button>
            </div>
          </div>

          <div className="dp-card p-5 space-y-4">
            <h2 className="font-bold text-base">Экспорт и резервные копии</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                onClick={() => void handleDownloadJsonBackup()}
                className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer"
              >
                <Download className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Скачать копию</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Файл JSON</div>
                </div>
              </button>

              <label className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer">
                <Upload className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Восстановить</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Загрузить JSON</div>
                </div>
                <input type="file" accept=".json" className="hidden" onChange={handleImportJsonBackup} />
              </label>

              <button
                onClick={() =>
                  void exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })
                }
                className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer sm:col-span-2"
              >
                <FileSpreadsheet className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Выгрузить всё в Excel (.xlsx)</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    Склад, клиенты, поставщики и операции
                  </div>
                </div>
              </button>
            </div>

            <div className="pt-4 border-t border-[var(--line)]">
              <button
                onClick={async () => {
                  if (!window.confirm('Удалить все товары, клиентов и операции в этом магазине?')) return;
                  await resetToBlankStore(storeName, currentStaff.name);
                  notify('Данные магазина очищены', 'info');
                }}
                className="px-3.5 py-2 rounded-xl border border-[var(--danger-ink)]/40 text-[var(--danger-ink)] text-xs font-bold hover:bg-[var(--danger-bg)] cursor-pointer"
              >
                Очистить все записи магазина
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: AUDIT LOG */}
      {canManage && tab === 'audit' && (
        <div className="dp-card overflow-hidden">
          <div className="p-4 border-b border-[var(--line)] bg-[var(--surface-soft)]">
            <div className="font-bold text-sm">Журнал действий</div>
            <div className="text-xs text-[var(--ink-muted)]">История изменений и отмен</div>
          </div>
          <div className="divide-y divide-[var(--line)] max-h-[560px] overflow-y-auto">
            {auditLogs.map((a) => (
              <div key={a.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{a.actorName}</span>{' '}
                  <span className="text-[var(--ink-muted)]">({ROLE_PRESETS[a.actorRole]?.labelRu || a.actorRole})</span>
                  <div className="text-[var(--ink)] mt-0.5">{a.summary}</div>
                </div>
                <div className="text-[11px] text-[var(--ink-muted)] font-mono">
                  {formatDateRu(a.timestamp, true)}
                </div>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="p-8 text-center text-xs text-[var(--ink-muted)]">Записей пока нет</div>
            )}
          </div>
        </div>
      )}

      {/* TAB: HELP & PROFILE */}
      {tab === 'help' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-base">Частые вопросы</h2>
            <div className="space-y-2.5 text-xs">
              {FAQ_ITEMS.map((item) => (
                <div key={item.q} className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-1">
                  <div className="font-bold text-[var(--ink)]">{item.q}</div>
                  <p className="text-[var(--ink-soft)] leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="dp-card p-5 space-y-4 h-fit">
            <h2 className="font-bold text-base">Текущая смена и аккаунт</h2>
            {staff.length > 1 && (
              <button
                type="button"
                onClick={() => setQuickModal({ kind: 'staff_switch' })}
                className="w-full py-2.5 px-4 dp-btn-secondary text-xs font-bold flex items-center justify-center gap-2"
              >
                <Users className="w-4 h-4 text-[var(--green)]" />
                Сменить сотрудника ({currentStaff.name})
              </button>
            )}
            {authSession && (
              <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold truncate">{authSession.displayName}</div>
                  <div className="text-[11px] text-[var(--ink-muted)] truncate">{authSession.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void logoutAccount()}
                  className="px-3 py-1.5 rounded-lg border border-[var(--danger-ink)]/40 text-[var(--danger-ink)] text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" /> Выйти
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
