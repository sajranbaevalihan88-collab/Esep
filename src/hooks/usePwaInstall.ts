import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __esepDeferredPrompt?: BeforeInstallPromptEvent | null;
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function detectEnvironment() {
  if (typeof navigator === 'undefined') {
    return { isIos: false, isAndroid: false, isInAppBrowser: false };
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isInAppBrowser =
    /Telegram|TGWebView|WhatsApp|Instagram|FBAN|FBAV|TikTok|Bytedance|Line|; wv\)/i.test(ua);
  return { isIos, isAndroid, isInAppBrowser };
}

export interface PwaInstallState {
  isStandalone: boolean;
  isIos: boolean;
  isAndroid: boolean;
  isInAppBrowser: boolean;
  hasNativePrompt: boolean;
  canShowInstall: boolean;
  guideOpen: boolean;
  setGuideOpen: (open: boolean) => void;
  triggerInstall: () => Promise<'accepted' | 'dismissed' | 'guide'>;
}

export function usePwaInstall(): PwaInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (typeof window !== 'undefined' ? window.__esepDeferredPrompt || null : null)
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [guideOpen, setGuideOpen] = useState(false);

  const env = detectEnvironment();

  useEffect(() => {
    const syncPrompt = () => {
      if (window.__esepDeferredPrompt) {
        setDeferredPrompt(window.__esepDeferredPrompt);
      }
    };

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const bip = e as BeforeInstallPromptEvent;
      window.__esepDeferredPrompt = bip;
      setDeferredPrompt(bip);
    };

    const onInstalled = () => {
      window.__esepDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsStandalone(true);
      setGuideOpen(false);
    };

    syncPrompt();
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('esep-install-ready', syncPrompt);
    window.addEventListener('appinstalled', onInstalled);

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onMqChange = () => setIsStandalone(detectStandalone());
    mq?.addEventListener?.('change', onMqChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('esep-install-ready', syncPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', onMqChange);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'guide'> => {
    const promptObj = deferredPrompt || window.__esepDeferredPrompt;
    if (promptObj && !env.isInAppBrowser) {
      try {
        await promptObj.prompt();
        const choice = await promptObj.userChoice;
        window.__esepDeferredPrompt = null;
        setDeferredPrompt(null);
        return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
      } catch {
        setGuideOpen(true);
        return 'guide';
      }
    }
    setGuideOpen(true);
    return 'guide';
  }, [deferredPrompt, env.isInAppBrowser]);

  return {
    isStandalone,
    isIos: env.isIos,
    isAndroid: env.isAndroid,
    isInAppBrowser: env.isInAppBrowser,
    hasNativePrompt: Boolean(deferredPrompt),
    canShowInstall: !isStandalone,
    guideOpen,
    setGuideOpen,
    triggerInstall,
  };
}
