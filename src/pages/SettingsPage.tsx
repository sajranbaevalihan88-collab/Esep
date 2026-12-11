import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  Database,
  Download,
  FileSpreadsheet,
  History,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  Shield,
  Store,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { exportFullBackupJson, importFullBackupJson, saveEntity } from '../db/database';
import { resetToBlankStore, ROLE_PRESETS } from '../db/seed';
import { syncEngine } from '../sync/syncEngine';
import type { StaffMember, UserRole } from '../types/domain';
import { fillMessageTemplate, formatDateRu, nowLocalIso, uid } from '../utils/finance';
import { exportFullExcelWorkbook } from '../utils/excel';
import { compressImageFile } from '../utils/image';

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
    updateSettings,
    notify,
  } = useApp();

  const [tab, setTab] = useState<'shop' | 'invoices' | 'staff' | 'backup' | 'audit'>('shop');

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

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<UserRole>('seller');
  const [newStaffPin, setNewStaffPin] = useState('4444');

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
    notify(`Сотрудник ${rec.name} добавлен`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">Настройки</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          Профиль магазина, курсы валют, реквизиты, сотрудники и резервные копии
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'shop', label: 'Магазин и валюты', icon: Store },
            { id: 'invoices', label: 'Оплата и накладные', icon: FileSpreadsheet },
            { id: 'staff', label: 'Сотрудники', icon: Users },
            { id: 'backup', label: 'Синхронизация и копии', icon: Database },
            { id: 'audit', label: `Журнал (${auditLogs.length})`, icon: History },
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

      {/* TAB: SHOP & FX */}
      {tab === 'shop' && (
        <form onSubmit={saveShopSettings} className="dp-card p-5 max-w-2xl space-y-4">
          <h2 className="font-bold text-base">Данные магазина и курсы валют</h2>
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

          <button type="submit" className="px-5 py-2.5 dp-btn-primary text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> Сохранить
          </button>
        </form>
      )}

      {/* TAB: INVOICES & PAYMENT DETAILS */}
      {tab === 'invoices' && (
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

          {/* Real Bank QR Sticker Upload */}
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

          {/* Invoice field visibility + signature */}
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
                mbank: mbank || phone || '+996 555 000 000',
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

      {/* TAB: STAFF & ROLES */}
      {tab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="dp-card p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--green)]" /> Сотрудники и доступ
            </h2>
            <div className="divide-y divide-[var(--line)]">
              {staff.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-sm">{s.name}</div>
                    <div className="text-[var(--ink-muted)]">
                      {ROLE_PRESETS[s.role]?.labelRu} · PIN: <code className="font-mono font-bold">{s.pin}</code>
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
                <label className="block text-xs font-semibold mb-1">PIN-код</label>
                <input className="dp-input font-mono font-bold" value={newStaffPin} onChange={(e) => setNewStaffPin(e.target.value)} />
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
      {tab === 'backup' && (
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
                  exportFullExcelWorkbook({ settings, products, customers, suppliers, transactions })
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
      {tab === 'audit' && (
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
    </div>
  );
}
