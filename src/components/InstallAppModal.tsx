import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import type { PwaInstallState } from '../hooks/usePwaInstall';

export function openInChromeAndroidUrl(): string {
  if (typeof window === 'undefined') return '/';
  const hostPath = `${window.location.host}${window.location.pathname}${window.location.search}`;
  return `intent://${hostPath}#Intent;scheme=https;package=com.android.chrome;end`;
}

export function InAppBrowserBanner({ pwa }: { pwa: PwaInstallState }) {
  const [copied, setCopied] = useState(false);
  if (!pwa.isInAppBrowser || pwa.isStandalone) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="no-print bg-[#1e3a8a] text-white px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <ExternalLink className="w-4 h-4 text-[#38bdf8] shrink-0" />
        <span className="leading-snug">
          Вы открыли Esep внутри мессенджера. Чтобы установить на телефон и войти через Google — откройте в{' '}
          <strong>{pwa.isIos ? 'Safari' : 'Chrome'}</strong>.
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {pwa.isAndroid && (
          <a
            href={openInChromeAndroidUrl()}
            className="px-2.5 py-1.5 rounded-lg bg-white text-[#1e3a8a] font-bold text-[11px]"
          >
            Открыть в Chrome
          </a>
        )}
        <button
          type="button"
          onClick={() => void copyLink()}
          className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Скопировано' : 'Ссылка'}
        </button>
      </div>
    </div>
  );
}

export function InstallAppModal({
  pwa,
  onInstalledToast,
}: {
  pwa: PwaInstallState;
  onInstalledToast?: (msg: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  if (!pwa.guideOpen) return null;

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleNativeClick = async () => {
    const res = await pwa.triggerInstall();
    if (res === 'accepted') {
      onInstalledToast?.('Esep установлен на телефон!');
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
      onClick={() => pwa.setGuideOpen(false)}
    >
      <div
        className="w-full sm:max-w-md dp-card rounded-b-none sm:rounded-2xl overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between bg-[var(--surface-soft)]">
          <div className="flex items-center gap-3">
            <img src="/icons/icon-192.png" alt="Esep" className="w-10 h-10 rounded-xl shadow-xs" />
            <div>
              <h3 className="font-bold text-base leading-tight">Установить Esep на телефон</h3>
              <p className="text-[11px] text-[var(--ink-muted)]">Работает как обычное приложение и без интернета</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => pwa.setGuideOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {pwa.isInAppBrowser ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn-border)] text-[var(--warn-ink)] leading-relaxed">
                Сейчас сайт открыт внутри <strong>WhatsApp / Telegram / Instagram</strong>. Встроенный браузер не
                разрешает устанавливать приложения.
              </div>
              {pwa.isAndroid ? (
                <a
                  href={openInChromeAndroidUrl()}
                  className="w-full py-3 dp-btn-primary text-sm flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" /> Открыть в Google Chrome
                </a>
              ) : (
                <div className="p-3.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)] space-y-1.5">
                  <div className="font-bold">На iPhone:</div>
                  <p className="text-[var(--ink-soft)]">
                    Нажмите значок компаса / <strong>⋯</strong> в углу экрана и выберите <strong>«Открыть в Safari»</strong>.
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => void copyUrl()}
                className="w-full py-2.5 dp-btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-4 h-4 text-[var(--success-ink)]" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Ссылка скопирована — вставьте в браузер' : 'Скопировать ссылку'}
              </button>
            </div>
          ) : pwa.hasNativePrompt ? (
            <div className="space-y-3">
              <p className="text-[var(--ink-soft)] leading-relaxed">
                Иконка <strong>Esep</strong> появится на рабочем столе телефона. Занимает меньше 2 МБ и открывается мгновенно даже без интернета.
              </p>
              <button
                type="button"
                onClick={() => void handleNativeClick()}
                className="w-full py-3 dp-btn-primary text-sm flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> Установить Esep
              </button>
            </div>
          ) : pwa.isIos ? (
            <div className="space-y-3">
              <p className="text-[var(--ink-soft)]">
                На iPhone установка делается за 3 секунды прямо из Safari:
              </p>
              <ol className="space-y-2.5">
                <li className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <span className="w-6 h-6 rounded-full bg-[var(--green)] text-white font-bold flex items-center justify-center shrink-0">1</span>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-1.5">
                      Нажмите «Поделиться» <Share className="w-4 h-4 text-[var(--green)]" />
                    </div>
                    <div className="text-[var(--ink-muted)] mt-0.5">Кнопка со стрелкой вверх внизу экрана Safari</div>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <span className="w-6 h-6 rounded-full bg-[var(--green)] text-white font-bold flex items-center justify-center shrink-0">2</span>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-1.5">
                      Выберите «На экран „Домой“» <PlusSquare className="w-4 h-4 text-[var(--green)]" />
                    </div>
                    <div className="text-[var(--ink-muted)] mt-0.5">Пролистайте список действий чуть ниже</div>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <span className="w-6 h-6 rounded-full bg-[var(--green)] text-white font-bold flex items-center justify-center shrink-0">3</span>
                  <div className="flex-1">
                    <div className="font-bold">Нажмите «Добавить»</div>
                    <div className="text-[var(--ink-muted)] mt-0.5">Готово — открывайте Esep с рабочего стола</div>
                  </div>
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[var(--ink-soft)]">
                Чтобы добавить <strong>Esep</strong> как приложение на главный экран:
              </p>
              <ol className="space-y-2.5">
                <li className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <span className="w-6 h-6 rounded-full bg-[var(--green)] text-white font-bold flex items-center justify-center shrink-0">1</span>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-1.5">
                      Нажмите меню браузера <MoreVertical className="w-4 h-4 text-[var(--green)]" />
                    </div>
                    <div className="text-[var(--ink-muted)] mt-0.5">Три точки в правом верхнем углу Chrome / браузера</div>
                  </div>
                </li>
                <li className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--line)]">
                  <span className="w-6 h-6 rounded-full bg-[var(--green)] text-white font-bold flex items-center justify-center shrink-0">2</span>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-1.5">
                      Выберите «Установить приложение» <Smartphone className="w-4 h-4 text-[var(--green)]" />
                    </div>
                    <div className="text-[var(--ink-muted)] mt-0.5">Или «Добавить на главный экран»</div>
                  </div>
                </li>
              </ol>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--line)] flex justify-end bg-[var(--surface-soft)]">
          <button
            type="button"
            onClick={() => pwa.setGuideOpen(false)}
            className="px-4 py-2 dp-btn-secondary text-xs font-semibold"
          >
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}
