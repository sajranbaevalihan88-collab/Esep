import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { CommandPalette } from './components/CommandPalette';
import { QuickModals } from './components/QuickModals';
import { PrintInvoiceModal } from './components/PrintInvoiceModal';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { QuotesPage } from './pages/QuotesPage';
import { StockPage } from './pages/StockPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CashboxPage } from './pages/CashboxPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { CatalogOrdersPage } from './pages/CatalogOrdersPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { RemindersPage } from './pages/RemindersPage';
import { SettingsPage } from './pages/SettingsPage';
import { PublicCatalogView } from './pages/PublicCatalogView';

function AppShell() {
  const { ready, authSession, setAuthSession, page, notify } = useApp();

  if (!ready) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f6f7f4] text-[#1e5948] gap-3">
        <img src="/icon.svg" alt="Esep" className="w-12 h-12 rounded-2xl animate-pulse" />
        <div className="text-sm font-bold">Загрузка локальной базы Esep...</div>
      </div>
    );
  }

  if (!authSession) {
    return (
      <AuthPage
        onAuthenticated={(session, opts) => {
          setAuthSession(session);
          notify(
            opts?.isNewRegistration
              ? `Добро пожаловать в Esep, ${session.displayName}!`
              : `С возвращением, ${session.displayName}!`,
            'success'
          );
        }}
      />
    );
  }

  return (
    <>
      <Layout>
        {page === 'dashboard' && <DashboardPage />}
        {page === 'pos' && <PosPage />}
        {page === 'quotes' && <QuotesPage />}
        {page === 'stock' && <StockPage />}
        {page === 'customers' && <CustomersPage />}
        {page === 'suppliers' && <SuppliersPage />}
        {page === 'transactions' && <TransactionsPage />}
        {page === 'cashbox' && <CashboxPage />}
        {page === 'analytics' && <AnalyticsPage />}
        {page === 'catalog' && <CatalogOrdersPage />}
        {page === 'documents' && <DocumentsPage />}
        {page === 'remind' && <RemindersPage />}
        {page === 'settings' && <SettingsPage />}
      </Layout>
      <CommandPalette />
      <QuickModals />
      <PrintInvoiceModal />
    </>
  );
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('catalog') === '1') {
    return <PublicCatalogView storeKey={params.get('store') || 'stroy-alatoo-main'} />;
  }

  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
