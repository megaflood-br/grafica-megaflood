import { useState } from 'react';
import {
  BarChart3,
  Package,
  FileSpreadsheet,
  ClipboardList,
  MessageCircle,
  Settings,
  Store,
  LogOut,
  Menu,
  X,
  Wrench,
} from 'lucide-react';
import type { AppData, EvolutionStatusInfo } from '../../types';
import { OverviewReports } from './OverviewReports';
import { ProductsManager } from './ProductsManager';
import { CsvMarginsManager } from './CsvMarginsManager';
import { OrdersManager } from './OrdersManager';
import { WhatsAppManager } from './WhatsAppManager';
import { StoreSettingsManager } from './StoreSettingsManager';

type AdminTab = 'overview' | 'products' | 'csv' | 'orders' | 'whatsapp' | 'settings';

const NAV_ITEMS: Array<{ key: AdminTab; label: string; icon: typeof BarChart3 }> = [
  { key: 'overview', label: 'Relatórios', icon: BarChart3 },
  { key: 'orders', label: 'Pedidos', icon: ClipboardList },
  { key: 'products', label: 'Produtos', icon: Package },
  { key: 'csv', label: 'CSV e Margens', icon: FileSpreadsheet },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'settings', label: 'Configurações', icon: Settings },
];

interface AdminDashboardProps {
  data: AppData;
  evolutionStatus: EvolutionStatusInfo;
  authToken: string;
  onDataChange: (next: AppData) => void;
  onRefreshBootstrap: () => void;
  onBackToStore: () => void;
  onLogout: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function AdminDashboard({
  data,
  evolutionStatus,
  authToken,
  onDataChange,
  onRefreshBootstrap,
  onBackToStore,
  onLogout,
  onToast,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.key === tab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar (240px desktop, drawer on mobile) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[240px] bg-[#081F40] text-blue-100 flex flex-col shrink-0 transition-transform duration-200 lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between">
          {data.settings.logoUrl ? (
            <img
              src={data.settings.logoUrl}
              alt={data.settings.storeName}
              className="h-8 max-w-[165px] object-contain brightness-0 invert"
            />
          ) : (
            <span className="text-base font-extrabold text-white font-display truncate">
              {data.settings.storeName}
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-blue-200 hover:text-white"
            aria-label="Fechar menu lateral"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1351B4] text-white'
                    : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1">
          <button
            type="button"
            onClick={onBackToStore}
            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium text-blue-100/85 hover:bg-white/10 hover:text-white whitespace-nowrap"
          >
            <Store className="w-4 h-4 shrink-0" />
            <span>Ver vitrine</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-medium text-blue-100/75 hover:bg-white/10 hover:text-white whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sair do painel</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Abrir menu lateral"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>Painel</span>
              <span aria-hidden="true"> / </span>
              <span className="font-semibold text-[#0B2D5B]">{currentNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToStore}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2D5B] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Store className="w-3.5 h-3.5" />
            Abrir loja
          </button>
        </header>

        {data.settings.maintenanceMode && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 no-print">
            <div className="inline-flex items-center gap-2 font-medium">
              <Wrench className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>
                <strong>Modo manutenção ativo:</strong> a vitrine pública está temporariamente oculta para os clientes.
              </span>
            </div>
            {tab !== 'settings' && (
              <button
                type="button"
                onClick={() => setTab('settings')}
                className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 whitespace-nowrap"
              >
                Gerenciar em Configurações
              </button>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {tab === 'overview' && (
            <OverviewReports
              orders={data.orders}
              products={data.products}
              authToken={authToken}
              onToast={onToast}
            />
          )}

          {tab === 'products' && (
            <ProductsManager
              products={data.products}
              margins={data.margins}
              authToken={authToken}
              onProductsChange={(products) => onDataChange({ ...data, products })}
              onToast={onToast}
            />
          )}

          {tab === 'csv' && (
            <CsvMarginsManager
              products={data.products}
              margins={data.margins}
              csvImports={data.csvImports}
              authToken={authToken}
              onDataUpdated={(patch) => onDataChange({ ...data, ...patch })}
              onToast={onToast}
            />
          )}

          {tab === 'orders' && (
            <OrdersManager
              orders={data.orders}
              products={data.products}
              settings={data.settings}
              dispatchLogs={data.dispatchLogs}
              autoNotifyDefault={data.whatsappConfig.autoNotifyOnStatusChange}
              authToken={authToken}
              onDataUpdated={(patch) => onDataChange({ ...data, ...patch })}
              onToast={onToast}
            />
          )}

          {tab === 'whatsapp' && (
            <WhatsAppManager
              whatsappConfig={data.whatsappConfig}
              conversations={data.conversations}
              evolutionStatus={evolutionStatus}
              authToken={authToken}
              onConfigUpdated={(whatsappConfig) => onDataChange({ ...data, whatsappConfig })}
              onRefreshBootstrap={onRefreshBootstrap}
              onToast={onToast}
            />
          )}

          {tab === 'settings' && (
            <StoreSettingsManager
              settings={data.settings}
              authToken={authToken}
              onSettingsUpdated={(settings) => onDataChange({ ...data, settings })}
              onToast={onToast}
            />
          )}
        </main>
      </div>
    </div>
  );
}
