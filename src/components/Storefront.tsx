import { useMemo, useState } from 'react';
import {
  Search,
  ShoppingCart,
  MapPin,
  Clock,
  CreditCard,
  MessageCircle,
  X,
  Trash2,
  CheckCircle2,
  Truck,
  Store,
  Menu,
  ArrowRight,
  Loader2,
  Phone,
  Package,
} from 'lucide-react';
import type {
  CartItem,
  OrderStatus,
  ProductCategory,
  ProductSpecs,
  StoreSettings,
} from '../types';
import { ORDER_STATUS_LABELS, PRODUCT_CATEGORIES } from '../types';
import {
  formatBRL,
  formatDateBR,
  formatTierVariationLabel,
  getTierEffectiveAttr,
  getTierVariationSummary,
  type VariationAttrKey,
} from '../lib/pricing';
import { HERO_IMAGE_URL } from '../lib/seedData';
import { getCategoryIcon, getTrustIcon } from '../lib/icons';
import { ImageWithFallback } from './ImageWithFallback';

export interface PublicProductTier {
  id?: string;
  quantity: number;
  salePrice: number;
  colors?: string;
  finishing?: string;
  paper?: string;
  size?: string;
  productionDays?: string;
  label?: string;
  sku?: string;
}

export interface PublicProduct {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  shortDescription: string;
  description: string;
  imageUrl: string;
  specs: ProductSpecs;
  featured: boolean;
  active: boolean;
  updatedAt: string;
  tiers: PublicProductTier[];
}

interface TrackedOrder {
  code: string;
  customerName: string;
  deliveryMethod: 'retirada' | 'entrega';
  paymentMethod: string;
  total: number;
  deliveryFee: number;
  status: OrderStatus;
  statusLabel: string;
  createdAt: string;
  updatedAt: string;
  items: Array<{ name: string; quantity: number; unitTotalPrice: number; variationLabel?: string }>;
  history: Array<{ status: OrderStatus; statusLabel: string; at: string; note: string }>;
}

interface StorefrontProps {
  products: PublicProduct[];
  settings: StoreSettings;
  cart: CartItem[];
  onAddToCart: (item: CartItem) => void;
  onRemoveFromCart: (key: string) => void;
  onClearCart: () => void;
  onOpenWhatsApp: (initialPrompt?: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const TRACK_STEPS: OrderStatus[] = [
  'aguardando_pagamento',
  'arte_em_conferencia',
  'em_producao',
  'pronto_retirada',
  'entregue',
];

export function Storefront({
  products,
  settings,
  cart,
  onAddToCart,
  onRemoveFromCart,
  onClearCart,
  onOpenWhatsApp,
  onToast,
}: StorefrontProps) {
  const [showAnnouncement, setShowAnnouncement] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeView, setActiveView] = useState<'catalog' | 'track'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [visibleCount, setVisibleCount] = useState(24);

  // Product configurator modal
  const [activeProduct, setActiveProduct] = useState<PublicProduct | null>(null);
  const [selectedTierIdx, setSelectedTierIdx] = useState(0);
  const [artworkNote, setArtworkNote] = useState('');

  // Cart & Checkout drawer
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutName, setCheckoutName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<'retirada' | 'entrega'>('retirada');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(
    settings.paymentMethods.find((m) => m.enabled)?.name || 'PIX (Aprovação Imediata)'
  );
  const [checkoutNotes, setCheckoutNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<{
    code: string;
    total: number;
    whatsappSent: boolean;
    deliveryMethod: 'retirada' | 'entrega';
    paymentMethod: string;
  } | null>(null);

  // Order tracking state
  const [trackInput, setTrackInput] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackedOrders, setTrackedOrders] = useState<TrackedOrder[] | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'Todos' || p.category === selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q) ||
        p.specs.paper.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  const enabledPayments = settings.paymentMethods.filter((m) => m.enabled);
  const cartSubtotal = cart.reduce((acc, it) => acc + it.salePrice, 0);
  const cartDeliveryFee =
    cart.length > 0 && deliveryMethod === 'entrega' && cartSubtotal < settings.freeDeliveryAbove
      ? settings.deliveryFee
      : 0;
  const cartTotal = cartSubtotal + cartDeliveryFee;

  const headerColor = settings.headerColor || '#0B2D5B';
  const primaryColor = settings.primaryColor || '#1351B4';
  const accentColor = settings.accentColor || '#FF5A1F';
  const trustBadges =
    Array.isArray(settings.trustBadges) && settings.trustBadges.length > 0
      ? settings.trustBadges.slice(0, 4)
      : [
          {
            icon: 'store' as const,
            title: 'Retirada sem frete',
            subtitle: `${settings.pickupAddress.neighborhood}, ${settings.pickupAddress.city}/${settings.pickupAddress.state}`,
          },
          {
            icon: 'clock' as const,
            title: 'Horário de retirada',
            subtitle: settings.hours.weekdays,
          },
          {
            icon: 'card' as const,
            title: 'Pagamento facilitado',
            subtitle: enabledPayments.slice(0, 3).map((m) => m.name.split(' (')[0]).join(' · '),
          },
          {
            icon: 'whatsapp' as const,
            title: 'Status pelo WhatsApp',
            subtitle: 'Avisos automáticos da produção à retirada',
          },
        ];

  const fullAddress = [
    [settings.pickupAddress.street, settings.pickupAddress.number].filter(Boolean).join(', '),
    settings.pickupAddress.complement,
    settings.pickupAddress.neighborhood,
    [settings.pickupAddress.city, settings.pickupAddress.state].filter(Boolean).join('/'),
    settings.pickupAddress.zipCode ? `CEP ${settings.pickupAddress.zipCode}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  function openProduct(product: PublicProduct) {
    setActiveProduct(product);
    setSelectedTierIdx(0);
    setArtworkNote('');
  }

  const activeVariationAttrs = useMemo(() => {
    if (!activeProduct) return [];
    return getTierVariationSummary(activeProduct.tiers, activeProduct.specs).attrs;
  }, [activeProduct]);

  const activeTier: PublicProductTier | undefined = activeProduct
    ? activeProduct.tiers[selectedTierIdx] || activeProduct.tiers[0]
    : undefined;

  const matchingQtyTierEntries = useMemo(() => {
    if (!activeProduct) return [];
    const current = activeProduct.tiers[selectedTierIdx] || activeProduct.tiers[0];
    if (!current || activeVariationAttrs.length === 0) {
      return activeProduct.tiers.map((tier, idx) => ({ tier, idx }));
    }
    return activeProduct.tiers
      .map((tier, idx) => ({ tier, idx }))
      .filter(({ tier }) =>
        activeVariationAttrs.every(
          (attr) =>
            getTierEffectiveAttr(tier, activeProduct.specs, attr.key).toLowerCase() ===
            getTierEffectiveAttr(current, activeProduct.specs, attr.key).toLowerCase()
        )
      );
  }, [activeProduct, selectedTierIdx, activeVariationAttrs]);

  function handleSelectVariationAttr(attrKey: VariationAttrKey, value: string) {
    if (!activeProduct) return;
    const current = activeProduct.tiers[selectedTierIdx] || activeProduct.tiers[0];
    const targetNorm = value.trim().toLowerCase();
    const candidates = activeProduct.tiers
      .map((tier, idx) => ({ tier, idx }))
      .filter(
        ({ tier }) =>
          getTierEffectiveAttr(tier, activeProduct.specs, attrKey).toLowerCase() === targetNorm
      );
    if (candidates.length === 0) return;

    // Score candidates to preserve as many other selected attributes and the same quantity as possible
    let best = candidates[0];
    let bestScore = -1;
    for (const cand of candidates) {
      let score = 0;
      if (current) {
        for (const attr of activeVariationAttrs) {
          if (attr.key === attrKey) continue;
          if (
            getTierEffectiveAttr(cand.tier, activeProduct.specs, attr.key).toLowerCase() ===
            getTierEffectiveAttr(current, activeProduct.specs, attr.key).toLowerCase()
          ) {
            score += 4;
          }
        }
        if (cand.tier.quantity === current.quantity) score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    setSelectedTierIdx(best.idx);
  }

  function handleAddActiveProduct() {
    if (!activeProduct || !activeTier) return;
    const variationLabel = formatTierVariationLabel(activeTier) || undefined;
    onAddToCart({
      key: `${activeProduct.id}-${activeTier.id || selectedTierIdx}-${Date.now()}`,
      productId: activeProduct.id,
      tierId: activeTier.id,
      sku: activeTier.sku || activeProduct.sku,
      name: activeProduct.name,
      category: activeProduct.category,
      imageUrl: activeProduct.imageUrl,
      quantity: activeTier.quantity,
      costPrice: 0,
      salePrice: activeTier.salePrice,
      artworkNote: artworkNote.trim(),
      finishing: activeTier.finishing || activeProduct.specs.finishing,
      colors: activeTier.colors,
      paper: activeTier.paper,
      size: activeTier.size,
      label: activeTier.label,
      variationLabel,
    });
    setActiveProduct(null);
    setCartOpen(true);
    onToast(
      `${activeProduct.name} (${activeTier.quantity} un${variationLabel ? ` · ${variationLabel}` : ''}) adicionado ao carrinho.`
    );
  }

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0 || submittingOrder) return;
    setSubmittingOrder(true);
    try {
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: checkoutName.trim(),
          customerPhone: checkoutPhone.trim(),
          customerEmail: checkoutEmail.trim(),
          deliveryMethod,
          deliveryAddress: deliveryMethod === 'entrega' ? deliveryAddress.trim() : undefined,
          paymentMethod,
          notes: checkoutNotes.trim(),
          items: cart.map((it) => ({
            productId: it.productId,
            tierId: it.tierId,
            quantity: it.quantity,
            colors: it.colors,
            finishing: it.finishing,
            paper: it.paper,
            size: it.size,
            label: it.label,
            artworkNote: it.artworkNote,
          })),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        order?: {
          code: string;
          total: number;
          whatsappSent: boolean;
          deliveryMethod: 'retirada' | 'entrega';
          paymentMethod: string;
        };
      };
      if (!res.ok || !json.order) {
        onToast(json.error || 'Não foi possível finalizar o pedido.', 'error');
        return;
      }
      setConfirmedOrder(json.order);
      onClearCart();
      onToast(`Pedido ${json.order.code} confirmado!`);
    } catch {
      onToast('Erro de rede ao enviar pedido.', 'error');
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleTrackSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = trackInput.trim();
    if (!q) return;
    setTrackingLoading(true);
    setTrackError(null);
    setTrackedOrders(null);
    try {
      const res = await fetch(`/api/public/track?query=${encodeURIComponent(q)}`);
      const json = (await res.json()) as { orders?: TrackedOrder[]; error?: string };
      if (!res.ok) {
        setTrackError(json.error || 'Não foi possível buscar o pedido.');
        return;
      }
      setTrackedOrders(json.orders || []);
    } catch {
      setTrackError('Erro de conexão ao consultar o pedido.');
    } finally {
      setTrackingLoading(false);
    }
  }

  function jumpToCatalog() {
    setActiveView('catalog');
    setMobileMenuOpen(false);
    setTimeout(() => {
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    }, 40);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] text-[#0F172A]">
      {/* Slim announcement strip (≤ 36px) */}
      {settings.announcementEnabled && showAnnouncement && (
        <div className="bg-[#081F40] text-blue-50 text-xs px-4 py-2 flex items-center justify-between gap-4">
          <p className="truncate mx-auto">{settings.announcementText}</p>
          <button
            type="button"
            onClick={() => setShowAnnouncement(false)}
            className="text-blue-200 hover:text-white shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Logo or Wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg sm:text-xl font-extrabold tracking-tight font-display whitespace-nowrap shrink-0 flex items-center"
            style={{ color: headerColor }}
          >
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={settings.storeName}
                className="h-9 max-w-[180px] object-contain"
              />
            ) : (
              settings.storeName
            )}
          </button>

          {/* Zone 2: 4 single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={jumpToCatalog}
              className={`hover:text-[#0B2D5B] transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'catalog' ? 'text-[#0B2D5B] underline underline-offset-8 decoration-2 decoration-[#1351B4]' : ''
              }`}
            >
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('track');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`hover:text-[#0B2D5B] transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'track' ? 'text-[#0B2D5B] underline underline-offset-8 decoration-2 decoration-[#1351B4]' : ''
              }`}
            >
              Rastrear
            </button>
            <button
              type="button"
              onClick={() => onOpenWhatsApp()}
              className="hover:text-[#0B2D5B] transition-colors whitespace-nowrap shrink-0"
            >
              Atendimento
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setConfirmedOrder(null);
                setCartOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-white text-sm font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              style={{ backgroundColor: primaryColor }}
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">Carrinho ({cart.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2.5 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Abrir menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu dropdown */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-col gap-1">
            <button
              type="button"
              onClick={jumpToCatalog}
              className="text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('track');
                setMobileMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Rastrear Pedido
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenWhatsApp();
              }}
              className="text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Atendimento WhatsApp
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {activeView === 'track' ? (
          <section className="max-w-[900px] mx-auto px-4 sm:px-6 py-12">
            <div className="mb-8">
              <p className="text-xs font-medium text-[#1351B4] mb-1.5">Acompanhamento em tempo real</p>
              <h1 className="text-3xl font-bold text-[#0B2D5B] font-display">Rastrear Pedido</h1>
              <p className="text-sm text-slate-600 mt-2">
                Digite o código do pedido (ex.: <span className="font-mono text-slate-900">IM-1045</span>) ou o número do WhatsApp informado na compra.
              </p>
            </div>

            <form onSubmit={handleTrackSubmit} className="flex flex-col sm:flex-row gap-3 mb-8">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={trackInput}
                  onChange={(e) => setTrackInput(e.target.value)}
                  placeholder="Ex: IM-1045 ou 11988123401"
                  className="w-full bg-white border border-slate-300 rounded-lg pl-10 pr-4 py-3 text-sm text-slate-900 focus:border-[#1351B4]"
                />
              </div>
              <button
                type="submit"
                disabled={trackingLoading}
                className="px-6 py-3 rounded-lg bg-[#FF5A1F] hover:bg-[#E04810] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2"
              >
                {trackingLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                Consultar status
              </button>
            </form>

            {trackError && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-4 py-3 text-sm mb-6">
                {trackError}
              </div>
            )}

            {trackedOrders && trackedOrders.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                <Package className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-800">Nenhum pedido encontrado</p>
                <p className="text-xs text-slate-500 mt-1">
                  Confira o código ou fale diretamente com nossa atendente no WhatsApp.
                </p>
              </div>
            )}

            {trackedOrders && trackedOrders.length > 0 && (
              <div className="space-y-6">
                {trackedOrders.map((ord) => {
                  const activeStepIdx =
                    ord.status === 'em_entrega'
                      ? 3
                      : ord.status === 'cancelado'
                      ? -1
                      : TRACK_STEPS.indexOf(ord.status);

                  return (
                    <div key={ord.code} className="bg-white border border-slate-200 rounded-xl p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
                        <div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-[#0B2D5B]">{ord.code}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDateBR(ord.createdAt)}</span>
                          </div>
                          <h2 className="text-lg font-bold text-[#0B2D5B] mt-1">{ord.customerName}</h2>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {ord.deliveryMethod === 'retirada' ? 'Retirada na loja' : 'Entrega'} · {ord.paymentMethod}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-slate-500">Status atual</p>
                          <p className="text-sm font-bold text-[#1351B4] mt-0.5">{ord.statusLabel}</p>
                          <p className="text-base font-bold text-slate-900 tabular-nums mt-1">{formatBRL(ord.total)}</p>
                        </div>
                      </div>

                      {ord.status !== 'cancelado' && (
                        <div className="py-6 grid grid-cols-2 sm:grid-cols-5 gap-3">
                          {TRACK_STEPS.map((st, idx) => {
                            const done = idx <= activeStepIdx;
                            return (
                              <div key={st} className="flex flex-col gap-1.5">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    done ? 'bg-[#1351B4]' : 'bg-slate-200'
                                  }`}
                                />
                                <span
                                  className={`text-xs leading-snug ${
                                    done ? 'font-semibold text-[#0B2D5B]' : 'text-slate-400'
                                  }`}
                                >
                                  {ORDER_STATUS_LABELS[st]}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-700 mb-2">Itens do pedido</h3>
                          <ul className="space-y-1.5">
                            {ord.items.map((it, i) => (
                              <li key={i} className="flex justify-between gap-2 text-sm text-slate-700">
                                <span className="truncate">
                                  {it.quantity} un · {it.name}
                                  {it.variationLabel ? (
                                    <span className="text-xs text-slate-500"> ({it.variationLabel})</span>
                                  ) : null}
                                </span>
                                <span className="tabular-nums font-medium shrink-0">
                                  {formatBRL(it.unitTotalPrice)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <h3 className="text-xs font-semibold text-slate-700 mb-2">Histórico de atualizações</h3>
                          <ul className="space-y-2">
                            {ord.history.map((h, i) => (
                              <li key={i} className="text-xs text-slate-600">
                                <span className="font-semibold text-slate-800">{h.statusLabel}</span>
                                <span aria-hidden="true"> · </span>
                                <span className="tabular-nums">{formatDateBR(h.at)}</span>
                                {h.note && <p className="text-slate-500 mt-0.5">{h.note}</p>}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <>
            {/* Hero Split — balanced 2-column with items-stretch */}
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 lg:py-12">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center">
                    <p className="text-xs font-semibold mb-3" style={{ color: primaryColor }}>
                      {settings.heroBadge || 'Impressão offset e digital sob demanda'}
                    </p>
                    <h1
                      className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold leading-[1.12] tracking-tight font-display"
                      style={{ textWrap: 'balance', color: headerColor }}
                    >
                      {settings.heroTitle || 'Impressos profissionais com preço direto e retirada rápida'}
                    </h1>
                    <p className="text-base text-slate-600 mt-4 max-w-xl leading-relaxed">
                      {settings.tagline}
                    </p>

                    {Array.isArray(settings.storeTags) && settings.storeTags.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {settings.storeTags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-[#F6F8FB] border border-slate-200"
                            style={{ color: headerColor }}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Quick Search Bar */}
                    <div className="mt-6 relative max-w-lg">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setVisibleCount(24);
                          if (e.target.value.length === 1) {
                            setSelectedCategory('Todos');
                          }
                        }}
                        placeholder="Busque por cartão de visita, folder, adesivo, banner..."
                        className="w-full bg-[#F6F8FB] border border-slate-200 focus:border-[#1351B4] focus:bg-white rounded-lg pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-500 transition-colors"
                      />
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={jumpToCatalog}
                        className="px-6 py-3 rounded-lg text-white text-sm font-semibold transition-opacity hover:opacity-90 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                        style={{ backgroundColor: accentColor }}
                      >
                        {settings.ctaPrimaryLabel || 'Ver catálogo completo'}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWhatsApp('Olá! Gostaria de um orçamento rápido.')}
                        className="px-5 py-3 rounded-lg border border-slate-300 hover:border-slate-500 text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                        style={{ color: headerColor }}
                      >
                        <MessageCircle className="w-4 h-4 text-[#16A34A]" />
                        {settings.ctaSecondaryLabel || 'Orçar no WhatsApp'}
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-6">
                    <ImageWithFallback
                      src={settings.heroImageUrl || HERO_IMAGE_URL}
                      alt="Catálogo de impressos profissionais: cartões de visita, folders e adesivos"
                      className="w-full h-64 sm:h-80 lg:h-full min-h-[300px] rounded-xl border border-slate-200"
                    />
                  </div>
                </div>

                {/* 4-column Trust Strip below Hero split */}
                <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {trustBadges.map((badge, idx) => {
                    const Icon = getTrustIcon(badge.icon);
                    return (
                      <div key={idx} className="flex items-start gap-3">
                        <Icon className="w-5 h-5 mt-0.5 shrink-0" style={{ color: primaryColor }} />
                        <div>
                          <p className="text-sm font-semibold" style={{ color: headerColor }}>
                            {badge.title}
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">{badge.subtitle}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Featured Catalog Section */}
            <section id="catalogo" className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold font-display" style={{ color: headerColor }}>
                    Catálogo de Produtos
                  </h2>
                  <p className="text-sm text-slate-600 mt-1 tabular-nums">
                    {filteredProducts.length} produto{filteredProducts.length === 1 ? '' : 's'} disponíveis com cálculo instantâneo por tiragem
                  </p>
                </div>

                {/* Interactive Category Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {['Todos', ...PRODUCT_CATEGORIES].map((cat) => {
                    const CatIcon = cat === 'Todos' ? null : getCategoryIcon(settings.categoryIcons?.[cat as ProductCategory]);
                    const isSelected = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat);
                          setVisibleCount(24);
                        }}
                        className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                          isSelected
                            ? 'text-white'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-slate-400'
                        }`}
                        style={isSelected ? { backgroundColor: headerColor } : undefined}
                      >
                        {CatIcon && <CatIcon className="w-3.5 h-3.5 shrink-0" />}
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                  <p className="text-base font-semibold text-slate-800">Nenhum produto encontrado</p>
                  <p className="text-sm text-slate-500 mt-1">
                    Tente limpar a busca ou escolher outra categoria.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('Todos');
                    }}
                    className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1351B4] text-white"
                  >
                    Mostrar todos os produtos
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filteredProducts.slice(0, visibleCount).map((product) => {
                    const lowest = product.tiers.length
                      ? [...product.tiers].sort((a, b) => a.salePrice - b.salePrice)[0]
                      : undefined;
                    const varSummary = getTierVariationSummary(product.tiers, product.specs);
                    return (
                      <article
                        key={product.id}
                        className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-[#1351B4]/50 hover:shadow-md transition-all duration-150"
                      >
                        <button
                          type="button"
                          onClick={() => openProduct(product)}
                          className="text-left focus-visible:outline-2 focus-visible:outline-[#1351B4]"
                        >
                          <ImageWithFallback
                            src={product.imageUrl}
                            alt={product.name}
                            category={product.category}
                            className="aspect-[4/3] w-full border-b border-slate-100"
                            imgClassName="group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        </button>

                        <div className="p-5 flex-1 flex flex-col">
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1.5">
                            <span>{product.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{product.specs.productionDays}</span>
                          </div>

                          <h3
                            className="text-base font-bold leading-snug line-clamp-2 font-display"
                            style={{ color: headerColor }}
                          >
                            <button
                              type="button"
                              onClick={() => openProduct(product)}
                              className="text-left hover:opacity-80 transition-opacity"
                            >
                              {product.name}
                            </button>
                          </h3>

                          <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">
                            {product.shortDescription || product.description}
                          </p>

                          <div className="mt-auto pt-4 flex items-end justify-between gap-3 border-t border-slate-100 mt-4">
                            <div>
                              <p className="text-[11px] text-slate-500">
                                A partir de ({lowest?.quantity ?? 1} un)
                                {varSummary.attrs.length > 0 ? ` · ${product.tiers.length} opções` : ''}
                              </p>
                              <p
                                className="text-lg font-extrabold tabular-nums leading-tight"
                                style={{ color: accentColor }}
                              >
                                {formatBRL(lowest?.salePrice ?? 0)}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => openProduct(product)}
                              className="px-3.5 py-2 rounded-lg text-white text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                              style={{ backgroundColor: headerColor }}
                            >
                              Configurar
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                  </div>
                  {filteredProducts.length > visibleCount && (
                    <div className="mt-8 text-center">
                      <p className="text-xs text-slate-500 mb-3 tabular-nums">
                        Exibindo {visibleCount.toLocaleString('pt-BR')} de{' '}
                        {filteredProducts.length.toLocaleString('pt-BR')} produtos
                      </p>
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + 24)}
                        className="px-6 py-2.5 rounded-lg border border-slate-300 bg-white hover:border-[#0B2D5B] text-[#0B2D5B] text-sm font-semibold transition-colors"
                      >
                        Carregar mais produtos
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Pickup & Payment Info Band */}
            <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-16">
              <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
                <div>
                  <div className="flex items-center gap-2 text-[#0B2D5B] font-semibold text-sm mb-2">
                    <MapPin className="w-4 h-4 text-[#1351B4]" />
                    <span>Endereço de Retirada</span>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">{fullAddress}</p>
                  {settings.pickupAddress.reference && (
                    <p className="text-xs text-slate-500 mt-1">{settings.pickupAddress.reference}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-2 text-[#0B2D5B] font-semibold text-sm mb-2">
                    <Clock className="w-4 h-4 text-[#1351B4]" />
                    <span>Horário e Contato</span>
                  </div>
                  <p className="text-sm text-slate-700">{settings.hours.weekdays}</p>
                  <p className="text-sm text-slate-700 mt-0.5">{settings.hours.saturday}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{settings.hours.sunday}</p>
                  <p className="text-sm font-medium text-[#0B2D5B] mt-2 inline-flex items-center gap-1.5 tabular-nums">
                    <Phone className="w-3.5 h-3.5 text-[#1351B4]" />
                    {settings.phone}
                  </p>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-[#0B2D5B] font-semibold text-sm mb-2">
                    <CreditCard className="w-4 h-4 text-[#1351B4]" />
                    <span>Formas de Pagamento</span>
                  </div>
                  <ul className="space-y-1">
                    {enabledPayments.map((pm) => (
                      <li key={pm.id} className="text-sm text-slate-700">
                        {pm.name}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500 mt-2">
                    Entrega local por {formatBRL(settings.deliveryFee)} (grátis acima de{' '}
                    {formatBRL(settings.freeDeliveryAbove)}).
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="text-blue-100/80 border-t border-slate-800" style={{ backgroundColor: headerColor }}>
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <p className="font-bold text-white text-sm font-display">{settings.storeName}</p>
            <p className="mt-1">
              {settings.email} · Tel. {settings.phone} · CNPJ {settings.cnpj}
            </p>
            {settings.footerText && <p className="mt-1 text-blue-100/70">{settings.footerText}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {settings.instagramUrl && (
              <a
                href={settings.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Instagram
              </a>
            )}
            {settings.facebookUrl && (
              <a
                href={settings.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Facebook
              </a>
            )}
            {settings.websiteUrl && (
              <a
                href={settings.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors"
              >
                Site
              </a>
            )}
            <button type="button" onClick={jumpToCatalog} className="hover:text-white transition-colors">
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('track');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-white transition-colors"
            >
              Rastrear Pedido
            </button>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Button */}
      <button
        type="button"
        onClick={() => onOpenWhatsApp()}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold shadow-lg transition-transform hover:scale-[1.03]"
        aria-label="Abrir atendente virtual WhatsApp"
      >
        <MessageCircle className="w-5 h-5" />
        <span className="hidden sm:inline">Atendente WhatsApp</span>
      </button>

      {/* Product Configurator Modal (Contiguous PDP) */}
      {activeProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
          role="dialog"
          aria-label={`Configurar ${activeProduct.name}`}
        >
          <div className="bg-white w-full max-w-4xl max-h-[92vh] rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div className="text-xs text-slate-500">
                <span>{activeProduct.category}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono">{activeTier?.sku || activeProduct.sku}</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                aria-label="Fechar produto"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-6 p-6 bg-[#F6F8FB] border-b md:border-b-0 md:border-r border-slate-200">
                <ImageWithFallback
                  src={activeProduct.imageUrl}
                  alt={activeProduct.name}
                  category={activeProduct.category}
                  className="aspect-[4/3] w-full rounded-lg border border-slate-200"
                />
                <div className="mt-5">
                  <h4 className="text-xs font-semibold text-[#0B2D5B] mb-2.5">Ficha técnica</h4>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    <div>
                      <dt className="text-slate-500">Papel / Material</dt>
                      <dd className="font-medium text-slate-900">
                        {activeTier?.paper || activeProduct.specs.paper}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Impressão / Cores</dt>
                      <dd className="font-medium text-slate-900">
                        {activeTier?.colors || activeProduct.specs.colors}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Acabamento</dt>
                      <dd className="font-medium text-slate-900">
                        {activeTier?.finishing || activeProduct.specs.finishing}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Formato</dt>
                      <dd className="font-medium text-slate-900">
                        {activeTier?.size || activeProduct.specs.size}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Prazo de produção</dt>
                      <dd className="font-medium text-slate-900">
                        {activeTier?.productionDays || activeProduct.specs.productionDays}
                      </dd>
                    </div>
                    {activeTier?.label && (
                      <div>
                        <dt className="text-slate-500">Opção</dt>
                        <dd className="font-medium text-slate-900">{activeTier.label}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>

              <div className="md:col-span-6 p-6 flex flex-col">
                <h2 className="text-xl sm:text-2xl font-bold text-[#0B2D5B] font-display leading-snug">
                  {activeProduct.name}
                </h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{activeProduct.description}</p>

                {activeVariationAttrs.length > 0 && (
                  <div className="mt-5 space-y-4">
                    {activeVariationAttrs.map((attr) => {
                      const selectedVal = activeTier
                        ? getTierEffectiveAttr(activeTier, activeProduct.specs, attr.key)
                        : '';
                      return (
                        <div key={attr.key}>
                          <p className="text-xs font-semibold text-slate-700 mb-2">{attr.label}</p>
                          <div className="flex flex-wrap gap-2">
                            {attr.values.map((val) => {
                              const isSelected = val.toLowerCase() === selectedVal.toLowerCase();
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  onClick={() => handleSelectVariationAttr(attr.key, val)}
                                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                                    isSelected
                                      ? 'border-[#1351B4] bg-[#1351B4] text-white'
                                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                  }`}
                                >
                                  {val}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-5">
                  <p className="text-xs font-semibold text-slate-700 mb-2">Selecione a quantidade (tiragem)</p>
                  <div className="grid grid-cols-2 gap-2">
                    {matchingQtyTierEntries.map(({ tier, idx }) => {
                      const active = idx === selectedTierIdx;
                      const perUnit = tier.salePrice / tier.quantity;
                      return (
                        <button
                          key={tier.id || `${tier.quantity}-${idx}`}
                          type="button"
                          onClick={() => setSelectedTierIdx(idx)}
                          className={`p-3 rounded-lg border text-left transition-colors ${
                            active
                              ? 'border-[#1351B4] bg-[#1351B4]/5'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-sm font-bold text-[#0B2D5B] tabular-nums">
                            {tier.quantity.toLocaleString('pt-BR')} un
                          </p>
                          <p className="text-sm font-extrabold text-[#FF5A1F] tabular-nums">
                            {formatBRL(tier.salePrice)}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {formatBRL(perUnit)} / un
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-5">
                  <label htmlFor="art-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Observação sobre a arte (opcional)
                  </label>
                  <input
                    id="art-note"
                    type="text"
                    value={artworkNote}
                    onChange={(e) => setArtworkNote(e.target.value)}
                    placeholder="Ex: link do Canva/Drive ou 'envio pelo WhatsApp'"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                  />
                </div>

                <div className="mt-auto pt-6 space-y-2.5">
                  <div className="flex items-baseline justify-between pb-2">
                    <div>
                      <span className="text-xs text-slate-600 block">Total selecionado</span>
                      {activeTier && formatTierVariationLabel(activeTier) && (
                        <span className="text-[11px] text-slate-500">
                          {formatTierVariationLabel(activeTier)}
                        </span>
                      )}
                    </div>
                    <span className="text-2xl font-extrabold text-[#0B2D5B] tabular-nums">
                      {formatBRL(activeTier?.salePrice ?? 0)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddActiveProduct}
                    className="w-full py-3 px-4 rounded-lg bg-[#FF5A1F] hover:bg-[#E04810] text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    Adicionar ao carrinho
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!activeTier) return;
                      const varText = formatTierVariationLabel(activeTier);
                      setActiveProduct(null);
                      onOpenWhatsApp(
                        `Olá! Gostaria de confirmar o pedido de ${activeTier.quantity} un de ${activeProduct.name}${varText ? ` (${varText})` : ''} — ${activeTier.sku || activeProduct.sku}.`
                      );
                    }}
                    className="w-full py-2.5 px-4 rounded-lg border border-slate-300 hover:border-[#0B2D5B] text-[#0B2D5B] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4 text-[#16A34A]" />
                    Tirar dúvidas ou fechar pelo WhatsApp
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cart & Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0B2D5B] font-display">
                {confirmedOrder ? 'Pedido Confirmado' : `Seu Carrinho (${cart.length})`}
              </h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                aria-label="Fechar carrinho"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmedOrder ? (
              <div className="flex-1 overflow-y-auto p-6 flex flex-col justify-center text-center">
                <CheckCircle2 className="w-12 h-12 text-[#16A34A] mx-auto mb-3" />
                <h3 className="text-xl font-bold text-[#0B2D5B] font-display">
                  Pedido {confirmedOrder.code} recebido
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Total de <span className="font-bold text-slate-900 tabular-nums">{formatBRL(confirmedOrder.total)}</span> via{' '}
                  <span className="font-medium">{confirmedOrder.paymentMethod}</span>.
                </p>
                <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                  {confirmedOrder.deliveryMethod === 'retirada'
                    ? `Retirada em: ${fullAddress}`
                    : 'Você será avisado pelo WhatsApp assim que o pedido sair para entrega.'}
                </p>
                <p className="text-xs text-slate-500 mt-2">
                  {confirmedOrder.whatsappSent
                    ? 'Confirmação enviada automaticamente para o seu WhatsApp.'
                    : 'Guarde seu código para acompanhar o status na aba Rastrear.'}
                </p>
                <div className="mt-6 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTrackInput(confirmedOrder.code);
                      setCartOpen(false);
                      setActiveView('track');
                    }}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#1351B4] text-white text-sm font-semibold"
                  >
                    Acompanhar pedido {confirmedOrder.code}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartOpen(false)}
                    className="w-full py-2.5 px-4 rounded-lg border border-slate-200 text-slate-700 text-sm font-medium"
                  >
                    Continuar comprando
                  </button>
                </div>
              </div>
            ) : cart.length === 0 ? (
              <div className="flex-1 p-8 flex flex-col items-center justify-center text-center">
                <ShoppingCart className="w-10 h-10 text-slate-300 mb-3" />
                <p className="text-sm font-semibold text-slate-800">Seu carrinho está vazio</p>
                <p className="text-xs text-slate-500 mt-1">
                  Escolha um produto no catálogo e selecione a tiragem desejada.
                </p>
              </div>
            ) : (
              <form onSubmit={handleCheckoutSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Items */}
                <div className="space-y-3">
                  {cart.map((it) => (
                    <div key={it.key} className="flex gap-3 pb-3 border-b border-slate-100">
                      <ImageWithFallback
                        src={it.imageUrl}
                        alt={it.name}
                        className="w-16 h-12 rounded-md border border-slate-200 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[#0B2D5B] leading-tight line-clamp-1">
                          {it.name}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {it.quantity.toLocaleString('pt-BR')} un · {formatBRL(it.salePrice)}
                        </p>
                        {it.variationLabel && (
                          <p className="text-[11px] font-medium text-[#1351B4] mt-0.5">
                            {it.variationLabel}
                          </p>
                        )}
                        {it.artworkNote && (
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">Arte: {it.artworkNote}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveFromCart(it.key)}
                        className="p-1.5 text-slate-400 hover:text-red-600 shrink-0"
                        aria-label="Remover item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Delivery method */}
                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">Como deseja receber?</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('retirada')}
                      className={`p-3 rounded-lg border text-left text-xs font-medium flex items-center gap-2 ${
                        deliveryMethod === 'retirada'
                          ? 'border-[#1351B4] bg-[#1351B4]/5 text-[#0B2D5B]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <Store className="w-4 h-4 shrink-0" />
                      <span>Retirada (Grátis)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMethod('entrega')}
                      className={`p-3 rounded-lg border text-left text-xs font-medium flex items-center gap-2 ${
                        deliveryMethod === 'entrega'
                          ? 'border-[#1351B4] bg-[#1351B4]/5 text-[#0B2D5B]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      <Truck className="w-4 h-4 shrink-0" />
                      <span>Entrega</span>
                    </button>
                  </div>
                  {deliveryMethod === 'retirada' ? (
                    <p className="text-[11px] text-slate-500 mt-1.5">{fullAddress}</p>
                  ) : (
                    <input
                      type="text"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Endereço completo para entrega"
                      className="mt-2 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  )}
                </div>

                {/* Customer details */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Nome completo</label>
                    <input
                      type="text"
                      required
                      value={checkoutName}
                      onChange={(e) => setCheckoutName(e.target.value)}
                      placeholder="Seu nome ou empresa"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp com DDD (para status do pedido)
                    </label>
                    <input
                      type="tel"
                      required
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail (opcional)</label>
                    <input
                      type="email"
                      value={checkoutEmail}
                      onChange={(e) => setCheckoutEmail(e.target.value)}
                      placeholder="voce@empresa.com.br"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de pagamento</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      {enabledPayments.map((pm) => (
                        <option key={pm.id} value={pm.name}>
                          {pm.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Observações do pedido (opcional)
                    </label>
                    <textarea
                      rows={2}
                      value={checkoutNotes}
                      onChange={(e) => setCheckoutNotes(e.target.value)}
                      placeholder="Instruções de retirada, prazo desejado..."
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                {/* Totals */}
                <div className="pt-3 border-t border-slate-200 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatBRL(cartSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Frete / Entrega</span>
                    <span className="tabular-nums">
                      {cartDeliveryFee === 0 ? 'Grátis' : formatBRL(cartDeliveryFee)}
                    </span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#0B2D5B] pt-1.5">
                    <span>Total</span>
                    <span className="tabular-nums">{formatBRL(cartTotal)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingOrder}
                  className="w-full py-3 px-4 rounded-lg bg-[#FF5A1F] hover:bg-[#E04810] text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {submittingOrder && <Loader2 className="w-4 h-4 animate-spin" />}
                  Finalizar pedido
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
