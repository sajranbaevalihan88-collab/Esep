import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { CommandPalette } from './components/CommandPalette';
import { QuickModals } from './components/QuickModals';
import { PrintInvoiceModal } from './components/PrintInvoiceModal';
import { InstallAppModal } from './components/InstallAppModal';
import { AuthPage } from './pages/AuthPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { QuotesPage } from './pages/QuotesPage';
import { StockPage } from './pages/StockPage';
import { CustomersPage } from './pages/CustomersPage';
import { CashboxPage } from './pages/CashboxPage';
import { CatalogOrdersPage } from './pages/CatalogOrdersPage';
import { SettingsPage } from './pages/SettingsPage';
import { PublicCatalogView } from './pages/PublicCatalogView';

function AppShell() {
  const {
    ready,
    accountLoading,
    needsOnboarding,
    authSession,
    setAuthSession,
    page,
    notify,
    pwa,
  } = useApp();

  if (!ready || accountLoading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#f8fafc] text-[#2563eb] gap-3">
        <img src="/icons/icon-192.png" alt="Esep" className="w-12 h-12 rounded-2xl animate-pulse" />
        <div className="text-sm font-semibold text-[#475569]">Загрузка...</div>
      </div>
    );
  }

  if (!authSession) {
    return (
      <>
        <AuthPage
          onAuthenticated={(session) => {
            setAuthSession(session);
            notify(`Добро пожаловать, ${session.displayName}!`, 'success');
          }}
        />
        <InstallAppModal pwa={pwa} onInstalledToast={(m) => notify(m, 'success')} />
      </>
    );
  }

  if (needsOnboarding) {
    return (
      <>
        <OnboardingPage />
        <InstallAppModal pwa={pwa} onInstalledToast={(m) => notify(m, 'success')} />
      </>
    );
  }

  return (
    <>
      <Layout>
        {page === 'dashboard' && <DashboardPage />}
        {page === 'pos' && <PosPage />}
        {page === 'customers' && <CustomersPage />}
        {page === 'stock' && <StockPage />}
        {page === 'cashbox' && <CashboxPage />}
        {page === 'quotes' && <QuotesPage />}
        {page === 'catalog' && <CatalogOrdersPage />}
        {page === 'settings' && <SettingsPage />}
      </Layout>
      <CommandPalette />
      <QuickModals />
      <PrintInvoiceModal />
      <InstallAppModal pwa={pwa} onInstalledToast={(m) => notify(m, 'success')} />
    </>
  );
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('catalog') === '1') {
    return <PublicCatalogView storeKey={params.get('store') || 'default-store'} />;
  }

  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
