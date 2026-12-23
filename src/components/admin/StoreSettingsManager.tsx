import { useState } from 'react';
import {
  Save,
  Plus,
  Trash2,
  Loader2,
  Upload,
  Palette,
  Tags,
  Store,
  RotateCcw,
  X,
  Wrench,
} from 'lucide-react';
import type {
  PaymentMethod,
  ProductCategory,
  StoreSettings,
  TrustBadge,
  TrustBadgeIcon,
} from '../../types';
import { PRODUCT_CATEGORIES } from '../../types';
import { CATEGORY_ICON_OPTIONS, TRUST_ICON_OPTIONS } from '../../lib/icons';

interface StoreSettingsManagerProps {
  settings: StoreSettings;
  authToken: string;
  onSettingsUpdated: (settings: StoreSettings) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type SettingsTab = 'brand' | 'icons_tags' | 'store';

const DEFAULT_HEADER_COLOR = '#0B2D5B';
const DEFAULT_PRIMARY_COLOR = '#1351B4';
const DEFAULT_ACCENT_COLOR = '#FF5A1F';

function getDefaultTrustBadges(settings: StoreSettings): TrustBadge[] {
  if (Array.isArray(settings.trustBadges) && settings.trustBadges.length > 0) {
    return settings.trustBadges.slice(0, 4);
  }
  const enabledNames = settings.paymentMethods
    .filter((m) => m.enabled)
    .slice(0, 3)
    .map((m) => m.name.split(' (')[0])
    .join(' · ');
  return [
    {
      icon: 'store',
      title: 'Retirada sem frete',
      subtitle: `${settings.pickupAddress.neighborhood}, ${settings.pickupAddress.city}/${settings.pickupAddress.state}`,
    },
    {
      icon: 'clock',
      title: 'Horário de retirada',
      subtitle: settings.hours.weekdays,
    },
    {
      icon: 'card',
      title: 'Pagamento facilitado',
      subtitle: enabledNames || 'PIX, Cartão e Boleto',
    },
    {
      icon: 'whatsapp',
      title: 'Status pelo WhatsApp',
      subtitle: 'Avisos automáticos da produção à retirada',
    },
  ];
}

export function StoreSettingsManager({
  settings,
  authToken,
  onSettingsUpdated,
  onToast,
}: StoreSettingsManagerProps) {
  const [tab, setTab] = useState<SettingsTab>('brand');
  const [draft, setDraft] = useState<StoreSettings>(() => ({
    ...structuredClone(settings),
    primaryColor: settings.primaryColor || DEFAULT_PRIMARY_COLOR,
    accentColor: settings.accentColor || DEFAULT_ACCENT_COLOR,
    headerColor: settings.headerColor || DEFAULT_HEADER_COLOR,
    heroBadge: settings.heroBadge ?? 'Impressão offset e digital sob demanda',
    heroTitle: settings.heroTitle ?? 'Impressos profissionais com preço direto e retirada rápida',
    ctaPrimaryLabel: settings.ctaPrimaryLabel ?? 'Ver catálogo completo',
    ctaSecondaryLabel: settings.ctaSecondaryLabel ?? 'Orçar no WhatsApp',
    storeTags: Array.isArray(settings.storeTags) ? settings.storeTags : [],
    trustBadges: getDefaultTrustBadges(settings),
    categoryIcons: settings.categoryIcons || {},
    maintenanceMode: Boolean(settings.maintenanceMode),
    maintenanceTitle: settings.maintenanceTitle ?? 'Estamos em manutenção',
    maintenanceMessage:
      settings.maintenanceMessage ??
      'Estamos atualizando nosso catálogo e sistema para atender você ainda melhor. Voltamos em breve!',
    maintenanceEta: settings.maintenanceEta ?? '',
  }));
  const [newTagInput, setNewTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);

  function updatePayment(idx: number, patch: Partial<PaymentMethod>) {
    const next = [...draft.paymentMethods];
    next[idx] = { ...next[idx], ...patch };
    setDraft({ ...draft, paymentMethods: next });
  }

  function addPaymentMethod() {
    setDraft({
      ...draft,
      paymentMethods: [
        ...draft.paymentMethods,
        {
          id: `pm-${Date.now()}`,
          name: 'Nova forma de pagamento',
          enabled: true,
          instructions: '',
        },
      ],
    });
  }

  function handleImageUpload(
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'faviconUrl' | 'heroImageUrl',
    maxW: number,
    allowIco = false
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const isIco =
      allowIco &&
      (file.type === 'image/x-icon' ||
        file.type === 'image/vnd.microsoft.icon' ||
        file.name.toLowerCase().endsWith('.ico'));

    if (isIco) {
      if (file.size > 300_000) {
        onToast('O arquivo .ico deve ter no máximo 300 KB.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setDraft((prev) => ({ ...prev, [field]: String(reader.result) }));
        onToast('Ícone carregado!');
      };
      reader.readAsDataURL(file);
      return;
    }

    if (!file.type.startsWith('image/')) {
      onToast('Selecione uma imagem válida (PNG, JPG ou WebP).', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const mime = file.type === 'image/png' ? 'image/png' : 'image/webp';
        const dataUrl = canvas.toDataURL(mime, 0.88);
        setDraft((prev) => ({ ...prev, [field]: dataUrl }));
        onToast('Imagem carregada e otimizada.');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function addStoreTag() {
    const clean = newTagInput.trim().slice(0, 40);
    if (!clean) return;
    const current = draft.storeTags || [];
    if (current.length >= 12) {
      onToast('Você pode adicionar no máximo 12 tags de destaque.', 'error');
      return;
    }
    if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setNewTagInput('');
      return;
    }
    setDraft({ ...draft, storeTags: [...current, clean] });
    setNewTagInput('');
  }

  function updateTrustBadge(idx: number, patch: Partial<TrustBadge>) {
    const next = [...(draft.trustBadges || getDefaultTrustBadges(draft))];
    next[idx] = { ...next[idx], ...patch };
    setDraft({ ...draft, trustBadges: next });
  }

  async function handleToggleMaintenanceNow() {
    const nextEnabled = !draft.maintenanceMode;
    setTogglingMaintenance(true);
    try {
      const payload: StoreSettings = { ...draft, maintenanceMode: nextEnabled };
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { settings?: StoreSettings; error?: string };
      if (!res.ok || !json.settings) {
        onToast(json.error || 'Erro ao alterar modo manutenção.', 'error');
        return;
      }
      setDraft((prev) => ({ ...prev, maintenanceMode: Boolean(json.settings!.maintenanceMode) }));
      onSettingsUpdated(json.settings);
      onToast(
        nextEnabled
          ? 'Modo manutenção ativado! A vitrine está oculta para visitantes.'
          : 'Modo manutenção desativado! O site voltou ao ar.'
      );
    } catch {
      onToast('Erro de conexão ao alterar modo manutenção.', 'error');
    } finally {
      setTogglingMaintenance(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(draft),
      });
      const json = (await res.json()) as { settings?: StoreSettings; error?: string };
      if (!res.ok || !json.settings) {
        onToast(json.error || 'Erro ao salvar configurações.', 'error');
        return;
      }
      onSettingsUpdated(json.settings);
      onToast('Configurações da loja salvas e aplicadas no site!');
    } catch {
      onToast('Erro de conexão ao salvar.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Configurações e Visual do Site</h2>
          <p className="text-sm text-slate-600 mt-1">
            Personalize logo, favicon, cores, ícones, tags, SEO, endereço de retirada, horários e pagamentos.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Salvar alterações
        </button>
      </div>

      {/* Maintenance Mode Card */}
      <div
        className={`rounded-xl border p-5 space-y-4 transition-colors ${
          draft.maintenanceMode
            ? 'bg-amber-50 border-amber-300'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                draft.maintenanceMode ? 'bg-amber-200/70 text-amber-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Modo Manutenção</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {draft.maintenanceMode
                  ? 'Ativo agora: visitantes veem a tela de manutenção e novos pedidos no site ficam pausados. O painel /admin continua acessível.'
                  : 'Quando ativado, oculta a vitrine para visitantes e exibe uma página personalizada de aviso. O painel /admin continua funcionando normalmente.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={togglingMaintenance}
            onClick={() => void handleToggleMaintenanceNow()}
            className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors disabled:opacity-60 ${
              draft.maintenanceMode
                ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                : 'bg-amber-600 hover:bg-amber-700 text-white'
            }`}
          >
            {togglingMaintenance && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {draft.maintenanceMode ? 'Colocar site no ar' : 'Ativar manutenção'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-200/70">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Título da página
            </label>
            <input
              type="text"
              maxLength={100}
              value={draft.maintenanceTitle || ''}
              onChange={(e) => setDraft({ ...draft, maintenanceTitle: e.target.value })}
              placeholder="Estamos em manutenção"
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Previsão de retorno (opcional)
            </label>
            <input
              type="text"
              maxLength={80}
              value={draft.maintenanceEta || ''}
              onChange={(e) => setDraft({ ...draft, maintenanceEta: e.target.value })}
              placeholder="Ex: Voltamos hoje às 18h"
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Mensagem para visitantes
            </label>
            <input
              type="text"
              maxLength={400}
              value={draft.maintenanceMessage || ''}
              onChange={(e) => setDraft({ ...draft, maintenanceMessage: e.target.value })}
              placeholder="Estamos realizando melhorias. Voltamos em breve!"
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab('brand')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'brand'
              ? 'bg-[#0B2D5B] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <Palette className="w-4 h-4" />
          Logo, Cores e Capa
        </button>
        <button
          type="button"
          onClick={() => setTab('icons_tags')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'icons_tags'
              ? 'bg-[#0B2D5B] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <Tags className="w-4 h-4" />
          Ícones, Tags e SEO
        </button>
        <button
          type="button"
          onClick={() => setTab('store')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'store'
              ? 'bg-[#0B2D5B] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
          }`}
        >
          <Store className="w-4 h-4" />
          Contatos, Endereço e Pagamentos
        </button>
      </div>

      {tab === 'brand' && (
        <div className="space-y-6">
          {/* Logo, Favicon, Hero Image */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Logo, Favicon e Banner da Capa</h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Logo */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col">
                <div>
                  <p className="text-xs font-bold text-[#0B2D5B]">Logo da Gráfica</p>
                  <p className="text-[11px] text-slate-500">PNG transparente recomendado (exibe no topo e no painel).</p>
                </div>
                <div className="h-24 rounded-lg bg-[#F6F8FB] border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-3">
                  {draft.logoUrl ? (
                    <img src={draft.logoUrl} alt="Prévia da logo" className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">Usando texto: {draft.storeName}</span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-auto">
                  <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">
                    <Upload className="w-3.5 h-3.5" />
                    Subir logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageUpload(e, 'logoUrl', 480)}
                      className="hidden"
                    />
                  </label>
                  {draft.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, logoUrl: '' })}
                      className="px-2.5 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs"
                      aria-label="Remover logo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={draft.logoUrl?.startsWith('data:') ? '' : draft.logoUrl || ''}
                  onChange={(e) => setDraft({ ...draft, logoUrl: e.target.value })}
                  placeholder="Ou cole a URL https:// da logo"
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>

              {/* Favicon */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col">
                <div>
                  <p className="text-xs font-bold text-[#0B2D5B]">Ícone do Site (Favicon)</p>
                  <p className="text-[11px] text-slate-500">Aparece na aba do navegador. PNG quadrado ou .ICO.</p>
                </div>
                <div className="h-24 rounded-lg bg-[#F6F8FB] border border-dashed border-slate-300 flex items-center justify-center overflow-hidden p-3">
                  {draft.faviconUrl ? (
                    <img src={draft.faviconUrl} alt="Prévia do ícone" className="w-12 h-12 object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">Sem ícone personalizado</span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-auto">
                  <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">
                    <Upload className="w-3.5 h-3.5" />
                    Subir ícone
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/x-icon,.ico"
                      onChange={(e) => handleImageUpload(e, 'faviconUrl', 128, true)}
                      className="hidden"
                    />
                  </label>
                  {draft.faviconUrl && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, faviconUrl: '' })}
                      className="px-2.5 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs"
                      aria-label="Remover favicon"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={draft.faviconUrl?.startsWith('data:') ? '' : draft.faviconUrl || ''}
                  onChange={(e) => setDraft({ ...draft, faviconUrl: e.target.value })}
                  placeholder="Ou cole a URL https:// do ícone"
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>

              {/* Hero Banner Image */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col">
                <div>
                  <p className="text-xs font-bold text-[#0B2D5B]">Imagem da Capa (Hero)</p>
                  <p className="text-[11px] text-slate-500">Foto principal ao lado do título na página inicial.</p>
                </div>
                <div className="h-24 rounded-lg bg-[#F6F8FB] border border-dashed border-slate-300 flex items-center justify-center overflow-hidden">
                  {draft.heroImageUrl ? (
                    <img src={draft.heroImageUrl} alt="Prévia da capa" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xs text-slate-400">Usando imagem padrão</span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-auto">
                  <label className="flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">
                    <Upload className="w-3.5 h-3.5" />
                    Subir capa
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageUpload(e, 'heroImageUrl', 1200)}
                      className="hidden"
                    />
                  </label>
                  {draft.heroImageUrl && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, heroImageUrl: '' })}
                      className="px-2.5 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs"
                      aria-label="Restaurar imagem padrão"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={draft.heroImageUrl?.startsWith('data:') ? '' : draft.heroImageUrl || ''}
                  onChange={(e) => setDraft({ ...draft, heroImageUrl: e.target.value })}
                  placeholder="Ou cole a URL https:// da imagem"
                  className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Colors */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B2D5B]">Cores do Tema da Vitrine</h3>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    headerColor: DEFAULT_HEADER_COLOR,
                    primaryColor: DEFAULT_PRIMARY_COLOR,
                    accentColor: DEFAULT_ACCENT_COLOR,
                  })
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0B2D5B]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar cores padrão
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex items-center gap-3 border border-slate-200 rounded-lg p-3 cursor-pointer">
                <input
                  type="color"
                  value={draft.headerColor || DEFAULT_HEADER_COLOR}
                  onChange={(e) => setDraft({ ...draft, headerColor: e.target.value })}
                  className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <div>
                  <p className="text-xs font-semibold text-slate-800">Cor Institucional</p>
                  <p className="text-[11px] font-mono text-slate-500 uppercase">
                    {draft.headerColor || DEFAULT_HEADER_COLOR}
                  </p>
                  <p className="text-[10px] text-slate-400">Títulos, abas ativas e rodapé</p>
                </div>
              </label>

              <label className="flex items-center gap-3 border border-slate-200 rounded-lg p-3 cursor-pointer">
                <input
                  type="color"
                  value={draft.primaryColor || DEFAULT_PRIMARY_COLOR}
                  onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })}
                  className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <div>
                  <p className="text-xs font-semibold text-slate-800">Cor Primária</p>
                  <p className="text-[11px] font-mono text-slate-500 uppercase">
                    {draft.primaryColor || DEFAULT_PRIMARY_COLOR}
                  </p>
                  <p className="text-[10px] text-slate-400">Botão do carrinho e ícones</p>
                </div>
              </label>

              <label className="flex items-center gap-3 border border-slate-200 rounded-lg p-3 cursor-pointer">
                <input
                  type="color"
                  value={draft.accentColor || DEFAULT_ACCENT_COLOR}
                  onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })}
                  className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <div>
                  <p className="text-xs font-semibold text-slate-800">Cor de Destaque (CTA)</p>
                  <p className="text-[11px] font-mono text-slate-500 uppercase">
                    {draft.accentColor || DEFAULT_ACCENT_COLOR}
                  </p>
                  <p className="text-[10px] text-slate-400">Preços e botão principal</p>
                </div>
              </label>
            </div>
          </div>

          {/* Hero Copy & CTAs */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Textos da Capa (Hero) e Botões</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tag acima do título
                </label>
                <input
                  type="text"
                  value={draft.heroBadge || ''}
                  onChange={(e) => setDraft({ ...draft, heroBadge: e.target.value })}
                  placeholder="Ex: Impressão offset e digital sob demanda"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nome da gráfica
                </label>
                <input
                  type="text"
                  required
                  value={draft.storeName}
                  onChange={(e) => setDraft({ ...draft, storeName: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Título principal da capa (H1)
              </label>
              <input
                type="text"
                value={draft.heroTitle || ''}
                onChange={(e) => setDraft({ ...draft, heroTitle: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subtítulo da capa
              </label>
              <input
                type="text"
                value={draft.tagline}
                onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Texto do botão principal
                </label>
                <input
                  type="text"
                  value={draft.ctaPrimaryLabel || ''}
                  onChange={(e) => setDraft({ ...draft, ctaPrimaryLabel: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Texto do botão secundário (WhatsApp)
                </label>
                <input
                  type="text"
                  value={draft.ctaSecondaryLabel || ''}
                  onChange={(e) => setDraft({ ...draft, ctaSecondaryLabel: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-3 border-t border-slate-100">
              <div className="sm:col-span-9">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Faixa de aviso no topo do site
                </label>
                <input
                  type="text"
                  value={draft.announcementText}
                  onChange={(e) => setDraft({ ...draft, announcementText: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs font-medium text-slate-700 sm:pt-5">
                <input
                  type="checkbox"
                  checked={draft.announcementEnabled}
                  onChange={(e) => setDraft({ ...draft, announcementEnabled: e.target.checked })}
                />
                Exibir faixa no topo
              </label>
            </div>
          </div>
        </div>
      )}

      {tab === 'icons_tags' && (
        <div className="space-y-6">
          {/* 4 Trust Badges with Icons */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Ícones e Selos de Confiança da Capa (4 blocos)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Escolha o ícone e o texto exibidos logo abaixo da capa principal.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(draft.trustBadges || []).map((badge, idx) => (
                <div key={idx} className="border border-slate-200 rounded-lg p-4 space-y-2.5 bg-[#F6F8FB]/50">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ícone</label>
                      <select
                        value={badge.icon}
                        onChange={(e) => updateTrustBadge(idx, { icon: e.target.value as TrustBadgeIcon })}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                      >
                        {TRUST_ICON_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Título</label>
                      <input
                        type="text"
                        value={badge.title}
                        onChange={(e) => updateTrustBadge(idx, { title: e.target.value })}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subtítulo</label>
                    <input
                      type="text"
                      value={badge.subtitle}
                      onChange={(e) => updateTrustBadge(idx, { subtitle: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Category Icons */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Ícones das Categorias do Catálogo</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Exibidos nos botões de filtro de categoria na vitrine.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {PRODUCT_CATEGORIES.map((cat: ProductCategory) => (
                <div key={cat} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-700 truncate">{cat}</span>
                  <select
                    value={draft.categoryIcons?.[cat] || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        categoryIcons: {
                          ...(draft.categoryIcons || {}),
                          [cat]: e.target.value,
                        },
                      })
                    }
                    className="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white shrink-0"
                  >
                    {CATEGORY_ICON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Store Highlight Tags */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Tags de Destaque da Loja</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Exibidas na vitrine abaixo do subtítulo da capa (ex.: Entrega rápida, Sem pedido mínimo, PIX 5% OFF).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addStoreTag();
                  }
                }}
                placeholder="Digite uma tag e clique em Adicionar"
                className="flex-1 min-w-[220px] border border-slate-300 rounded-lg px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={addStoreTag}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B2D5B] text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar tag
              </button>
            </div>
            {(draft.storeTags || []).length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {(draft.storeTags || []).map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F6F8FB] border border-slate-200 text-xs font-medium text-[#0B2D5B]"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          storeTags: (draft.storeTags || []).filter((t) => t !== tag),
                        })
                      }
                      className="text-slate-400 hover:text-red-600"
                      aria-label={`Remover tag ${tag}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Nenhuma tag adicionada ainda.</p>
            )}
          </div>

          {/* SEO Meta Tags */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Tags de SEO (Google e Navegador)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Define o título da aba, a descrição nos buscadores e as palavras-chave.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Título da página (&lt;title&gt;)
              </label>
              <input
                type="text"
                value={draft.seoTitle || ''}
                onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
                placeholder={`${draft.storeName} — Gráfica Online`}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descrição SEO (meta description)
              </label>
              <textarea
                rows={2}
                value={draft.seoDescription || ''}
                onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
                placeholder="Ex: Impressos profissionais sob demanda: cartões de visita, panfletos, adesivos e banners com entrega rápida."
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Palavras-chave (separadas por vírgula)
              </label>
              <input
                type="text"
                value={draft.metaKeywords || ''}
                onChange={(e) => setDraft({ ...draft, metaKeywords: e.target.value })}
                placeholder="gráfica online, cartão de visita, panfletos, banners, adesivos"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'store' && (
        <div className="space-y-6">
          {/* Contacts & Socials */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Contatos, Redes Sociais e Rodapé</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone fixo / comercial</label>
                <input
                  type="text"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp da loja (com DDI 55)</label>
                <input
                  type="text"
                  value={draft.whatsapp}
                  onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail de atendimento</label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">CNPJ</label>
                <input
                  type="text"
                  value={draft.cnpj}
                  onChange={(e) => setDraft({ ...draft, cnpj: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Instagram (URL)</label>
                <input
                  type="url"
                  value={draft.instagramUrl || ''}
                  onChange={(e) => setDraft({ ...draft, instagramUrl: e.target.value })}
                  placeholder="https://instagram.com/suagrafica"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Facebook (URL)</label>
                <input
                  type="url"
                  value={draft.facebookUrl || ''}
                  onChange={(e) => setDraft({ ...draft, facebookUrl: e.target.value })}
                  placeholder="https://facebook.com/suagrafica"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Site principal (URL)</label>
                <input
                  type="url"
                  value={draft.websiteUrl || ''}
                  onChange={(e) => setDraft({ ...draft, websiteUrl: e.target.value })}
                  placeholder="https://megaflood.com.br"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Texto extra do rodapé</label>
                <input
                  type="text"
                  value={draft.footerText || ''}
                  onChange={(e) => setDraft({ ...draft, footerText: e.target.value })}
                  placeholder="Ex: Todos os direitos reservados · Atendimento de seg a sáb"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Pickup Address */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Endereço de Retirada de Materiais</h3>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-7">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rua / Avenida</label>
                <input
                  type="text"
                  value={draft.pickupAddress.street}
                  onChange={(e) =>
                    setDraft({ ...draft, pickupAddress: { ...draft.pickupAddress, street: e.target.value } })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Número</label>
                <input
                  type="text"
                  value={draft.pickupAddress.number}
                  onChange={(e) =>
                    setDraft({ ...draft, pickupAddress: { ...draft.pickupAddress, number: e.target.value } })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Complemento</label>
                <input
                  type="text"
                  value={draft.pickupAddress.complement}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      pickupAddress: { ...draft.pickupAddress, complement: e.target.value },
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bairro</label>
                <input
                  type="text"
                  value={draft.pickupAddress.neighborhood}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      pickupAddress: { ...draft.pickupAddress, neighborhood: e.target.value },
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cidade</label>
                <input
                  type="text"
                  value={draft.pickupAddress.city}
                  onChange={(e) =>
                    setDraft({ ...draft, pickupAddress: { ...draft.pickupAddress, city: e.target.value } })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">UF</label>
                <input
                  type="text"
                  maxLength={2}
                  value={draft.pickupAddress.state}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      pickupAddress: { ...draft.pickupAddress, state: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm uppercase"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">CEP</label>
                <input
                  type="text"
                  value={draft.pickupAddress.zipCode}
                  onChange={(e) =>
                    setDraft({ ...draft, pickupAddress: { ...draft.pickupAddress, zipCode: e.target.value } })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="sm:col-span-12">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ponto de referência</label>
                <input
                  type="text"
                  value={draft.pickupAddress.reference}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      pickupAddress: { ...draft.pickupAddress, reference: e.target.value },
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Business Hours & Delivery */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Horário de Funcionamento e Entrega</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Segunda a Sexta</label>
                <input
                  type="text"
                  value={draft.hours.weekdays}
                  onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, weekdays: e.target.value } })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sábado</label>
                <input
                  type="text"
                  value={draft.hours.saturday}
                  onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, saturday: e.target.value } })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Domingo e Feriados</label>
                <input
                  type="text"
                  value={draft.hours.sunday}
                  onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, sunday: e.target.value } })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Taxa fixa de entrega (R$)</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={draft.deliveryFee}
                  onChange={(e) => setDraft({ ...draft, deliveryFee: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Frete grátis a partir de (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={draft.freeDeliveryAbove}
                  onChange={(e) => setDraft({ ...draft, freeDeliveryAbove: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Payment Methods */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B2D5B]">Formas de Pagamento Aceitas</h3>
              <button
                type="button"
                onClick={addPaymentMethod}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1351B4] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Adicionar forma
              </button>
            </div>

            <div className="space-y-3">
              {draft.paymentMethods.map((pm, idx) => (
                <div
                  key={pm.id}
                  className="border border-slate-200 rounded-lg p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                >
                  <label className="sm:col-span-1 inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={pm.enabled}
                      onChange={(e) => updatePayment(idx, { enabled: e.target.checked })}
                    />
                    <span className="sm:hidden">Ativa</span>
                  </label>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={pm.name}
                      onChange={(e) => updatePayment(idx, { name: e.target.value })}
                      className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <input
                      type="text"
                      value={pm.instructions}
                      onChange={(e) => updatePayment(idx, { instructions: e.target.value })}
                      placeholder="Instruções exibidas no atendimento"
                      className="w-full border border-slate-200 rounded-md px-2.5 py-1.5 text-xs text-slate-600"
                    />
                  </div>
                  <div className="sm:col-span-1 text-right">
                    {draft.paymentMethods.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            paymentMethods: draft.paymentMethods.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600"
                        aria-label="Remover forma de pagamento"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
