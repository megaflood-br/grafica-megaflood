import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, CheckCircle2, AlertCircle, X } from 'lucide-react';
import type {
  AdminStatus,
  AppData,
  CartItem,
  EvolutionStatusInfo,
  StoreSettings,
} from './types';
import { Storefront, type PublicProduct } from './components/Storefront';
import { MaintenancePage } from './components/MaintenancePage';
import { WhatsAppWidget } from './components/WhatsAppWidget';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AdminDashboard } from './components/admin/AdminDashboard';

const CART_STORAGE_KEY = 'primeim_cart_v1';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

function isAdminPath(pathname = window.location.pathname): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  return normalized === '/admin';
}

export default function App() {
  const [view, setView] = useState<'store' | 'admin'>(() =>
    typeof window !== 'undefined' && isAdminPath() ? 'admin' : 'store'
  );
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogProducts, setCatalogProducts] = useState<PublicProduct[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [assistantName, setAssistantName] = useState('Clara — Atendente PrimeIM');
  const [greetingMessage, setGreetingMessage] = useState(
    'Olá! Posso informar preços, prazos, endereço de retirada ou anotar seu pedido agora mesmo.'
  );

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  // WhatsApp widget
  const [waOpen, setWaOpen] = useState(false);
  const [waInitialPrompt, setWaInitialPrompt] = useState<string | undefined>(undefined);

  // Admin auth (token strictly held in React memory, never in localStorage)
  const [adminToken, setAdminToken] = useState<string>('');
  const adminTokenRef = useRef<string>('');
  useEffect(() => {
    adminTokenRef.current = adminToken;
  }, [adminToken]);
  const [adminStatus, setAdminStatus] = useState<AdminStatus>({ mode: 'unclaimed', authenticated: false });
  const [adminData, setAdminData] = useState<AppData | null>(null);
  const [evolutionStatus, setEvolutionStatus] = useState<EvolutionStatusInfo>({
    configured: false,
    hasUrl: false,
    hasApiKey: false,
    hasInstanceName: false,
    hasWebhookSecret: false,
    instanceNameMasked: '',
    webhookPath: '/api/whatsapp/webhook',
  });
  const [loadingAdmin, setLoadingAdmin] = useState(false);

  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    if (!storeSettings) return;
    document.title = storeSettings.seoTitle?.trim() || `${storeSettings.storeName} — Gráfica Online`;

    const upsertMeta = (name: string, content: string) => {
      if (!content) return;
      let el = document.querySelector(`meta[name="${name}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.name = name;
        document.head.appendChild(el);
      }
      el.content = content;
    };

    if (storeSettings.seoDescription?.trim()) {
      upsertMeta('description', storeSettings.seoDescription.trim());
    }
    if (storeSettings.metaKeywords?.trim()) {
      upsertMeta('keywords', storeSettings.metaKeywords.trim());
    }

    if (storeSettings.faviconUrl?.trim()) {
      let iconEl = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
      if (!iconEl) {
        iconEl = document.createElement('link');
        iconEl.rel = 'icon';
        document.head.appendChild(iconEl);
      }
      iconEl.href = storeSettings.faviconUrl.trim();
    }
  }, [storeSettings]);

  const fetchPublicCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/public/catalog');
      if (!res.ok) throw new Error('Falha ao carregar catálogo');
      const json = (await res.json()) as {
        products: PublicProduct[];
        settings: StoreSettings;
        assistantName: string;
        greetingMessage: string;
      };
      setCatalogProducts(json.products || []);
      setStoreSettings(json.settings);
      setAssistantName(json.assistantName || 'Clara — Atendente PrimeIM');
      setGreetingMessage(json.greetingMessage || '');
    } catch {
      showToast('Erro ao carregar o catálogo do servidor.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  }, [showToast]);

  const fetchAdminBootstrap = useCallback(
    async (token: string) => {
      setLoadingAdmin(true);
      try {
        const res = await fetch('/api/admin/bootstrap', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          setAdminToken('');
          setAdminStatus((prev) => ({ ...prev, authenticated: false }));
          return;
        }
        const json = (await res.json()) as { data: AppData; evolutionStatus: EvolutionStatusInfo };
        setAdminData(json.data);
        setEvolutionStatus(json.evolutionStatus);
      } catch {
        showToast('Erro ao carregar painel administrativo.', 'error');
      } finally {
        setLoadingAdmin(false);
      }
    },
    [showToast]
  );

  const checkAdminStatus = useCallback(
    async (token: string) => {
      try {
        const res = await fetch('/api/admin/status', {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        const json = (await res.json()) as AdminStatus;
        setAdminStatus(json);
        if (json.authenticated && token) {
          await fetchAdminBootstrap(token);
        }
      } catch {
        showToast('Erro ao verificar status administrativo.', 'error');
      }
    },
    [fetchAdminBootstrap, showToast]
  );

  useEffect(() => {
    fetchPublicCatalog();
  }, [fetchPublicCatalog]);

  useEffect(() => {
    if (isAdminPath()) {
      void checkAdminStatus(adminTokenRef.current);
    }
    const handlePopState = () => {
      if (isAdminPath()) {
        setView('admin');
        void checkAdminStatus(adminTokenRef.current);
      } else {
        setView('store');
        void fetchPublicCatalog();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [checkAdminStatus, fetchPublicCatalog]);

  function handleBackToStore() {
    if (typeof window !== 'undefined' && isAdminPath()) {
      window.history.pushState({}, '', '/');
    }
    setView('store');
    fetchPublicCatalog();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleAuthenticated(token: string, mode: 'env' | 'claimed') {
    setAdminToken(token);
    setAdminStatus({ mode, authenticated: true });
    fetchAdminBootstrap(token);
  }

  function handleLogout() {
    if (typeof window !== 'undefined' && isAdminPath()) {
      window.history.pushState({}, '', '/');
    }
    setAdminToken('');
    setAdminData(null);
    setAdminStatus((prev) => ({ ...prev, authenticated: false }));
    setView('store');
    fetchPublicCatalog();
  }

  if (loadingCatalog || !storeSettings) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-[#1351B4]" />
        <p className="text-sm font-medium text-slate-600">Carregando vitrine da gráfica...</p>
      </div>
    );
  }

  return (
    <>
      {view === 'admin' ? (
        !adminStatus.authenticated || !adminToken ? (
          <AdminAuthGate
            status={adminStatus}
            storeName={storeSettings.storeName}
            onAuthenticated={handleAuthenticated}
            onBackToStore={handleBackToStore}
          />
        ) : loadingAdmin && !adminData ? (
          <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-[#1351B4]" />
            <span className="text-sm text-slate-600">Carregando painel...</span>
          </div>
        ) : adminData ? (
          <AdminDashboard
            data={adminData}
            evolutionStatus={evolutionStatus}
            authToken={adminToken}
            onDataChange={(next) => {
              setAdminData(next);
              setStoreSettings(next.settings);
            }}
            onRefreshBootstrap={() => fetchAdminBootstrap(adminToken)}
            onBackToStore={handleBackToStore}
            onLogout={handleLogout}
            onToast={showToast}
          />
        ) : null
      ) : storeSettings.maintenanceMode ? (
        <MaintenancePage
          settings={storeSettings}
          onOpenWhatsApp={(prompt) => {
            setWaInitialPrompt(prompt);
            setWaOpen(true);
          }}
        />
      ) : (
        <Storefront
          products={catalogProducts}
          settings={storeSettings}
          cart={cart}
          onAddToCart={(item) => setCart((prev) => [...prev, item])}
          onRemoveFromCart={(key) => setCart((prev) => prev.filter((it) => it.key !== key))}
          onClearCart={() => setCart([])}
          onOpenWhatsApp={(prompt) => {
            setWaInitialPrompt(prompt);
            setWaOpen(true);
          }}
          onToast={showToast}
        />
      )}

      {/* WhatsApp Virtual Attendant Drawer */}
      <WhatsAppWidget
        open={waOpen}
        onClose={() => {
          setWaOpen(false);
          setWaInitialPrompt(undefined);
        }}
        assistantName={assistantName}
        greetingMessage={greetingMessage}
        storeName={storeSettings.storeName}
        initialPrompt={waInitialPrompt}
        onOrderCreated={(code) => showToast(`Pedido ${code} registrado pela atendente virtual!`)}
      />

      {/* Toast Notifications */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-[60] max-w-sm rounded-lg shadow-lg border px-4 py-3 flex items-start gap-2.5 text-sm ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
          role="status"
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" />
          )}
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 shrink-0"
            aria-label="Fechar notificação"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
