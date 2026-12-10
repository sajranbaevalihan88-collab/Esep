import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  Database,
  Download,
  FileSpreadsheet,
  History,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Store,
  Upload,
  Users,
  Wifi,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { exportFullBackupJson, importFullBackupJson, saveEntity } from '../db/database';
import { resetToBlankStore, ROLE_PRESETS, seedDemoStore } from '../db/seed';
import { syncEngine } from '../sync/syncEngine';
import {
  clearRuntimeFirebaseConfig,
  getActiveFirebaseConfig,
  isFirebaseConfigured,
  saveRuntimeFirebaseConfig,
  type FirebaseConfigData,
} from '../services/firebase';
import type { StaffMember, UserRole } from '../types/domain';
import { formatDateRu, nowLocalIso, uid } from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';

export function SettingsPage() {
  const {
    settings,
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
    toggleSimulatedOffline,
    updateSettings,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'sync' | 'shop' | 'invoices' | 'staff' | 'audit'>('sync');

  // Local editable states
  const [storeName, setStoreName] = useState(settings.storeName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [usdRate, setUsdRate] = useState(String(settings.fxRates.USD));
  const [rubRate, setRubRate] = useState(String(settings.fxRates.RUB));

  const [mbank, setMbank] = useState(settings.paymentDetails.mbank);
  const [optima, setOptima] = useState(settings.paymentDetails.optima);
  const [odengi, setOdengi] = useState(settings.paymentDetails.odengi);
  const [waSaleTpl, setWaSaleTpl] = useState(settings.invoiceSettings.whatsappSaleTemplate);
  const [waDebtTpl, setWaDebtTpl] = useState(settings.invoiceSettings.whatsappDebtTemplate);

  const [serverUrl, setServerUrl] = useState(settings.syncConfig.serverUrl);
  const [storeKey, setStoreKey] = useState(settings.syncConfig.storeKey);
  const [deviceName, setDeviceName] = useState(settings.syncConfig.deviceName);
  const [fbConfigText, setFbConfigText] = useState(() => {
    const cfg = getActiveFirebaseConfig();
    return cfg ? JSON.stringify(cfg, null, 2) : '';
  });
  const [fbReady, setFbReady] = useState(() => isFirebaseConfigured());

  // Keep form inputs synced whenever settings change remotely or via reset/demo seed
  useEffect(() => {
    setStoreName(settings.storeName);
    setPhone(settings.phone);
    setAddress(settings.address);
    setUsdRate(String(settings.fxRates.USD));
    setRubRate(String(settings.fxRates.RUB));
    setMbank(settings.paymentDetails.mbank);
    setOptima(settings.paymentDetails.optima);
    setOdengi(settings.paymentDetails.odengi);
    setWaSaleTpl(settings.invoiceSettings.whatsappSaleTemplate);
    setWaDebtTpl(settings.invoiceSettings.whatsappDebtTemplate);
    setServerUrl(settings.syncConfig.serverUrl);
    setStoreKey(settings.syncConfig.storeKey);
    setDeviceName(settings.syncConfig.deviceName);
  }, [settings.updatedAt]);

  // New staff form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('seller');
  const [newStaffPin, setNewStaffPin] = useState('4444');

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
    notify('Настройки магазина и курсы валют сохранены!');
  };

  const refreshOnlineFx = async () => {
    const res = await syncEngine.fetchOnlineFxRates();
    if (res.ok && res.USD && res.RUB) {
      setUsdRate(String(res.USD));
      setRubRate(String(res.RUB));
      notify(`Курсы обновлены онлайн: $ = ${res.USD} сом, ₽ = ${res.RUB} сом (${res.source})`);
    } else {
      notify(res.error || 'Не удалось обновить курсы (нет интернета)', 'warn');
    }
  };

  const saveInvoiceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      paymentDetails: { ...settings.paymentDetails, mbank, optima, odengi },
      invoiceSettings: {
        ...settings.invoiceSettings,
        whatsappSaleTemplate: waSaleTpl,
        whatsappDebtTemplate: waDebtTpl,
      },
    });
    notify('Реквизиты и шаблоны WhatsApp сохранены!');
  };

  const saveSyncConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      syncConfig: {
        ...settings.syncConfig,
        serverUrl: serverUrl.trim(),
        storeKey: storeKey.trim() || 'stroy-alatoo-main',
        deviceName: deviceName.trim() || 'Моё устройство',
      },
    });
    notify('Параметры синхронизации сохранены!');
    void triggerSync(false);
  };

  const handlePullSnapshot = async () => {
    const res = await syncEngine.pullFullSnapshot();
    if (res.ok) {
      notify(`Загружено ${res.pulled} записей с сервера!`, 'success');
    } else {
      notify(res.error || 'Ошибка загрузки с сервера', 'error');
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
    notify('Полная резервная копия JSON скачана!');
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importFullBackupJson(text);
      notify(`Импортировано и объединено ${res.importedRecords} записей!`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ошибка импорта файла', 'error');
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
    notify(`Сотрудник ${rec.name} добавлен (PIN: ${rec.pin})`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Настройки и Синхронизация</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          Офлайн-хранилище IndexedDB + двусторонняя синхронизация с сервером (SQLite), курсы валют, роли и аудит
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'sync', label: 'Синхронизация и Офлайн', icon: Wifi },
            { id: 'shop', label: 'Магазин и Валюты', icon: Store },
            { id: 'invoices', label: 'Оплата и Накладные', icon: FileSpreadsheet },
            { id: 'staff', label: 'Сотрудники и Роли', icon: Users },
            { id: 'audit', label: `Журнал аудита (${auditLogs.length})`, icon: History },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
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

      {/* TAB: SYNC & OFFLINE */}
      {tab === 'sync' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[var(--green)]" />
                Статус офлайн-синхронизации
              </h2>
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  syncState.serverReachable && !syncState.simulatedOffline
                    ? 'bg-[var(--success-bg)] text-[var(--success-ink)]'
                    : 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                }`}
              >
                {syncState.simulatedOffline
                  ? 'Симуляция ОФЛАЙН'
                  : syncState.serverReachable
                    ? 'Сервер на связи'
                    : 'Локальный режим'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                <div className="text-[var(--ink-muted)]">В очереди на отправку</div>
                <div className="text-xl font-extrabold tabular-nums mt-0.5">{syncState.pendingCount}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                <div className="text-[var(--ink-muted)]">Версия сервера (seq)</div>
                <div className="text-xl font-extrabold tabular-nums mt-0.5">#{syncState.lastSyncSeq}</div>
              </div>
            </div>

            <div className="text-xs text-[var(--ink-soft)] space-y-1">
              <div>
                Последняя синхронизация:{' '}
                <strong>{syncState.lastSyncAt ? formatDateRu(syncState.lastSyncAt, true) : 'ещё не выполнялась'}</strong>
              </div>
              {syncState.lastError && (
                <div className="text-[var(--danger-ink)]">Последнее сообщение: {syncState.lastError}</div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void triggerSync(false)}
                disabled={syncState.syncing}
                className="px-4 py-2.5 dp-btn-primary text-xs flex items-center gap-1.5"
              >
                <RefreshCw className={`w-4 h-4 ${syncState.syncing ? 'animate-spin' : ''}`} />
                Синхронизировать сейчас
              </button>
              <button
                onClick={() => void handlePullSnapshot()}
                className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
              >
                <CloudDownload className="w-4 h-4 text-[var(--green)]" />
                Загрузить всё с сервера
              </button>
              <button
                onClick={() => void toggleSimulatedOffline()}
                className="px-3.5 py-2.5 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
              >
                <CloudOff className="w-4 h-4 text-[var(--warn-ink)]" />
                {syncState.simulatedOffline ? 'Выключить тест офлайн' : 'Тест работы без интернета'}
              </button>
            </div>

            <form onSubmit={saveSyncConfig} className="pt-4 border-t border-[var(--line)] space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Адрес сервера синхронизации (оставьте пустым для текущего адреса)
                </label>
                <input
                  className="dp-input text-xs"
                  placeholder="По умолчанию текущий сервер (или https://your-sync-server.com)"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Ключ магазина (Store Key)</label>
                  <input className="dp-input text-xs font-mono" value={storeKey} onChange={(e) => setStoreKey(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Имя этого устройства</label>
                  <input className="dp-input text-xs" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
                </div>
              </div>
              <button type="submit" className="px-4 py-2 dp-btn-secondary text-xs font-bold">
                Сохранить и подключиться
              </button>
            </form>
          </div>

          {/* Backups & Offline File Exchange & Reset */}
          <div className="dp-card p-5 space-y-4">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Database className="w-5 h-5 text-[var(--green)]" />
              Резервные копии и автономный обмен
            </h2>
            <p className="text-xs text-[var(--ink-soft)] leading-relaxed">
              Все ваши данные хранятся прямо в браузере (IndexedDB). Даже при полном отсутствии интернета вы можете работать неделями, а когда интернет появится — новые данные автоматически выгрузятся на сервер и подтянутся на телефон или другой компьютер с тем же <strong>Ключом магазина</strong>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                onClick={() => void handleDownloadJsonBackup()}
                className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer"
              >
                <Download className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Скачать JSON-бэкап</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Вся база в 1 файл</div>
                </div>
              </button>

              <label className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer">
                <Upload className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Загрузить / Объединить JSON</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Слияние без потери свежих записей</div>
                </div>
                <input type="file" accept=".json" className="hidden" onChange={handleImportJsonBackup} />
              </label>

              <button
                onClick={() =>
                  exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })
                }
                className="p-3.5 rounded-xl border border-[var(--line)] hover:bg-[var(--surface-hover)] text-left flex items-center gap-3 cursor-pointer sm:col-span-2"
              >
                <FileSpreadsheet className="w-5 h-5 text-[var(--green)] shrink-0" />
                <div>
                  <div className="text-xs font-bold">Полная выгрузка в Excel (.xlsx)</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">
                    Склад + Клиенты и долги + Поставщики + Все операции (отдельные листы)
                  </div>
                </div>
              </button>
            </div>

            <div className="pt-4 border-t border-[var(--line)] space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[var(--green)]" />
                  Аккаунт и облако Firebase (Google вход + Firestore)
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    fbReady ? 'bg-[var(--success-bg)] text-[var(--success-ink)]' : 'bg-[var(--warn-bg)] text-[var(--warn-ink)]'
                  }`}
                >
                  {fbReady ? 'Firebase подключён' : 'Не подключён'}
                </span>
              </div>
              {authSession && (
                <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold truncate">{authSession.displayName}</div>
                    <div className="text-[11px] text-[var(--ink-muted)] truncate">
                      {authSession.email} ·{' '}
                      {authSession.provider === 'firebase_google'
                        ? 'Google (Firebase)'
                        : authSession.provider === 'firebase_email'
                          ? 'Email (Firebase)'
                          : 'Локальный офлайн-аккаунт'}
                    </div>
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
              <textarea
                rows={4}
                className="dp-input font-mono text-[11px]"
                placeholder='Вставьте firebaseConfig JSON из Firebase Console (apiKey, authDomain, projectId, appId)'
                value={fbConfigText}
                onChange={(e) => setFbConfigText(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const raw = fbConfigText.trim();
                      const s = raw.indexOf('{');
                      const eIdx = raw.lastIndexOf('}');
                      const body = raw
                        .slice(s, eIdx + 1)
                        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
                        .replace(/'/g, '"')
                        .replace(/,\s*}/g, '}');
                      const parsed = JSON.parse(body) as Partial<FirebaseConfigData>;
                      if (!parsed.apiKey || !parsed.authDomain || !parsed.projectId || !parsed.appId) {
                        throw new Error('Нужны поля apiKey, authDomain, projectId, appId');
                      }
                      saveRuntimeFirebaseConfig({
                        apiKey: parsed.apiKey,
                        authDomain: parsed.authDomain,
                        projectId: parsed.projectId,
                        storageBucket: parsed.storageBucket,
                        messagingSenderId: parsed.messagingSenderId,
                        appId: parsed.appId,
                      });
                      setFbReady(true);
                      notify('Конфигурация Firebase сохранена! Выйдите и войдите через Google для облачной синхронизации.');
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Ошибка JSON Firebase', 'error');
                    }
                  }}
                  className="px-3.5 py-1.5 dp-btn-primary text-xs"
                >
                  Подключить Firebase
                </button>
                {fbReady && (
                  <button
                    type="button"
                    onClick={() => {
                      clearRuntimeFirebaseConfig();
                      setFbReady(isFirebaseConfigured());
                      setFbConfigText('');
                      notify('Локальный конфиг Firebase очищен', 'info');
                    }}
                    className="px-3 py-1.5 dp-btn-secondary text-xs"
                  >
                    Сбросить ключи
                  </button>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--line)] space-y-2.5">
              <div className="text-xs font-bold text-[var(--ink-muted)]">Демо-данные / Чистый старт</div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={async () => {
                    if (!window.confirm('Очистить демо-данные и начать пустую тетрадь для вашего магазина?')) return;
                    await resetToBlankStore(storeName, currentStaff.name);
                    notify('База очищена — можно вести учёт вашего магазина!', 'info');
                  }}
                  className="px-3.5 py-2 rounded-xl border border-[var(--danger-ink)]/40 text-[var(--danger-ink)] text-xs font-bold hover:bg-[var(--danger-bg)] cursor-pointer"
                >
                  Очистить и начать свой магазин
                </button>
                <button
                  onClick={async () => {
                    await seedDemoStore(settings.syncConfig);
                    notify('Загружен демонстрационный магазин «СтройБаза Ала-Тоо»', 'success');
                  }}
                  className="px-3.5 py-2 dp-btn-secondary text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Загрузить демо-базу
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: SHOP & FX */}
      {tab === 'shop' && (
        <form onSubmit={saveShopSettings} className="dp-card p-5 max-w-2xl space-y-4">
          <h2 className="font-bold text-base">Профиль магазина и Курсы валют</h2>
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
            <label className="block text-xs font-semibold mb-1">Адрес магазина / склада</label>
            <input className="dp-input" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>

          <div className="p-4 rounded-xl bg-[var(--green-wash)] border border-[var(--green-border)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--green)]">Курсы валют (для расчёта закупки и долгов)</div>
              <button
                type="button"
                onClick={() => void refreshOnlineFx()}
                className="px-3 py-1 rounded-lg bg-[var(--green)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Обновить онлайн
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

          <button type="submit" className="px-5 py-2.5 dp-btn-primary text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> Сохранить настройки
          </button>
        </form>
      )}

      {/* TAB: INVOICES & PAYMENT DETAILS */}
      {tab === 'invoices' && (
        <form onSubmit={saveInvoiceSettings} className="dp-card p-5 max-w-2xl space-y-4">
          <h2 className="font-bold text-base">Реквизиты приёма оплаты и Шаблоны WhatsApp</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">MBank</label>
              <input className="dp-input" value={mbank} onChange={(e) => setMbank(e.target.value)} />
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

          <div>
            <label className="block text-xs font-semibold mb-1">
              Шаблон WhatsApp после продажи (переменные: {'{клиент}, {номер}, {дата}, {сумма}, {оплачено}, {долг}, {магазин}, {mbank}'})
            </label>
            <textarea rows={4} className="dp-input text-xs" value={waSaleTpl} onChange={(e) => setWaSaleTpl(e.target.value)} />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Шаблон напоминания о долге</label>
            <textarea rows={3} className="dp-input text-xs" value={waDebtTpl} onChange={(e) => setWaDebtTpl(e.target.value)} />
          </div>

          <button type="submit" className="px-5 py-2.5 dp-btn-primary text-sm">
            Сохранить шаблоны
          </button>
        </form>
      )}

      {/* TAB: STAFF & ROLES */}
      {tab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--green)]" /> Сотрудники и права доступа
            </h2>
            <div className="divide-y divide-[var(--line)]">
              {staff.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-sm">{s.name}</div>
                    <div className="text-[var(--ink-muted)]">
                      {ROLE_PRESETS[s.role]?.labelRu} · PIN: <code className="font-mono font-bold">{s.pin}</code>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {s.permissions.canViewCostProfit && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--green-soft)] text-[var(--green)] text-[10px]">
                          Видит прибыль
                        </span>
                      )}
                      {s.permissions.canVoid && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--warn-bg)] text-[var(--warn-ink)] text-[10px]">
                          Отмена чеков
                        </span>
                      )}
                      {s.permissions.canSellCredit && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-soft)] border border-[var(--line)] text-[10px]">
                          Продажа в долг
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      void saveEntity('staff', {
                        ...s,
                        permissions: { ...s.permissions, canViewCostProfit: !s.permissions.canViewCostProfit },
                      })
                    }
                    className="px-2.5 py-1 dp-btn-secondary text-[11px]"
                  >
                    {s.permissions.canViewCostProfit ? 'Скрыть прибыль' : 'Открыть прибыль'}
                  </button>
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
                <label className="block text-xs font-semibold mb-1">PIN-код входа</label>
                <input className="dp-input font-mono font-bold" value={newStaffPin} onChange={(e) => setNewStaffPin(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Телефон</label>
              <input className="dp-input" value={newStaffPhone} onChange={(e) => setNewStaffPhone(e.target.value)} />
            </div>
            <button type="submit" className="px-4 py-2.5 dp-btn-primary text-xs flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Добавить сотрудника
            </button>
          </form>
        </div>
      )}

      {/* TAB: AUDIT LOG */}
      {tab === 'audit' && (
        <div className="dp-card overflow-hidden">
          <div className="p-4 border-b border-[var(--line)] bg-[var(--surface-soft)]">
            <div className="font-bold text-sm">Журнал всех изменений (защита от злоупотреблений)</div>
            <div className="text-xs text-[var(--ink-muted)]">Фиксирует кто, когда и что изменил или отменил</div>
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
              <div className="p-8 text-center text-xs text-[var(--ink-muted)]">Записей аудита пока нет</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
