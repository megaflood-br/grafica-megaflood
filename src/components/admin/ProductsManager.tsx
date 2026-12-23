import { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  Sparkles,
  ImagePlus,
  Upload,
  Loader2,
  ExternalLink,
  Copy,
} from 'lucide-react';
import type { MarginSettings, PriceTier, Product, ProductCategory } from '../../types';
import { PRODUCT_CATEGORIES } from '../../types';
import {
  COMMON_COLOR_OPTIONS,
  calculateSalePrice,
  formatBRL,
  getDistinctTierLabelsForProduct,
  getEffectiveMarginPercent,
  getProductStartingPrice,
} from '../../lib/pricing';
import { ImageWithFallback } from '../ImageWithFallback';

interface ProductsManagerProps {
  products: Product[];
  margins: MarginSettings;
  authToken: string;
  onProductsChange: (products: Product[]) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

function emptyProduct(): Product {
  return {
    id: '',
    sku: '',
    name: '',
    category: 'Cartões de Visita',
    shortDescription: '',
    description: '',
    imageUrl: '',
    specs: {
      paper: 'Couché 300g',
      colors: '4x4 (Colorido Frente e Verso)',
      finishing: 'Verniz UV Total Frente',
      size: '9 x 5 cm',
      productionDays: '2 dias úteis',
    },
    tiers: [
      { quantity: 500, costPrice: 40 },
      { quantity: 1000, costPrice: 55 },
    ],
    customMarginPercent: null,
    featured: false,
    active: true,
    updatedAt: new Date().toISOString(),
  };
}

export function ProductsManager({
  products,
  margins,
  authToken,
  onProductsChange,
  onToast,
}: ProductsManagerProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Todos');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'hidden'>('all');
  const [visibleCount, setVisibleCount] = useState(60);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deleteAllAck, setDeleteAllAck] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);
  const [genDescLoading, setGenDescLoading] = useState(false);
  const [genImgLoading, setGenImgLoading] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'Todos' && p.category !== categoryFilter) return false;
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'hidden' && p.active) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, statusFilter]);

  const displayedProducts = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const allDisplayedSelected =
    displayedProducts.length > 0 && displayedProducts.every((p) => selectedIds.has(p.id));

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    if (!file.type.startsWith('image/')) {
      onToast('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        setEditing((prev) => (prev ? { ...prev, imageUrl: dataUrl } : prev));
        onToast('Imagem carregada e otimizada.');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleGenerateDescription() {
    if (!editing || !editing.name.trim()) {
      onToast('Preencha o nome do produto antes de gerar a descrição.', 'error');
      return;
    }
    setGenDescLoading(true);
    try {
      const res = await fetch('/api/ai/generate-description', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: editing.name,
          category: editing.category,
          paper: editing.specs.paper,
          colors: editing.specs.colors,
          finishing: editing.specs.finishing,
          size: editing.specs.size,
        }),
      });
      const json = (await res.json()) as {
        shortDescription?: string;
        description?: string;
        error?: string;
      };
      if (!res.ok) {
        onToast(json.error || 'Erro ao gerar descrição com IA.', 'error');
        return;
      }
      setEditing((prev) =>
        prev
          ? {
              ...prev,
              shortDescription: json.shortDescription || prev.shortDescription,
              description: json.description || prev.description,
            }
          : prev
      );
      onToast('Descrição comercial gerada com IA!');
    } catch {
      onToast('Erro de conexão ao gerar descrição.', 'error');
    } finally {
      setGenDescLoading(false);
    }
  }

  async function handleGenerateImage() {
    if (!editing || !editing.name.trim()) {
      onToast('Preencha o nome do produto antes de gerar a foto.', 'error');
      return;
    }
    setGenImgLoading(true);
    try {
      const res = await fetch('/api/ai/generate-product-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: editing.name,
          category: editing.category,
          paper: editing.specs.paper,
          finishing: editing.specs.finishing,
          size: editing.specs.size,
        }),
      });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) {
        onToast(json.error || 'Não foi possível gerar a foto com IA.', 'error');
        return;
      }
      setEditing((prev) => (prev ? { ...prev, imageUrl: json.imageUrl! } : prev));
      onToast('Foto de estúdio gerada com IA!');
    } catch {
      onToast('Erro de conexão ao gerar foto.', 'error');
    } finally {
      setGenImgLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(editing),
      });
      const json = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok || !json.products) {
        onToast(json.error || 'Erro ao salvar produto.', 'error');
        return;
      }
      onProductsChange(json.products);
      setEditing(null);
      onToast('Produto salvo e publicado na vitrine!');
    } catch {
      onToast('Erro de rede ao salvar produto.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(product: Product) {
    if (!window.confirm(`Excluir "${product.name}" do catálogo?`)) return;
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok || !json.products) {
        onToast(json.error || 'Erro ao excluir produto.', 'error');
        return;
      }
      onProductsChange(json.products);
      setSelectedIds((prev) => {
        if (!prev.has(product.id)) return prev;
        const next = new Set(prev);
        next.delete(product.id);
        return next;
      });
      onToast('Produto removido.');
    } catch {
      onToast('Erro de conexão ao excluir.', 'error');
    }
  }

  function toggleProductSelection(id: string) {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectDisplayed() {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allDisplayedSelected) {
        for (const p of displayedProducts) next.delete(p.id);
      } else {
        for (const p of displayedProducts) next.add(p.id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setConfirmBulkDelete(false);
    setSelectedIds(new Set(filtered.map((p) => p.id)));
  }

  async function handleBulkDelete() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const res = await fetch('/api/admin/products/bulk-delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ ids }),
      });
      const json = (await res.json()) as {
        removedCount?: number;
        products?: Product[];
        error?: string;
      };
      if (!res.ok || !json.products) {
        onToast(json.error || 'Erro ao excluir produtos selecionados.', 'error');
        return;
      }
      onProductsChange(json.products);
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      onToast(`${(json.removedCount ?? ids.length).toLocaleString('pt-BR')} produto(s) excluído(s).`);
    } catch {
      onToast('Erro de conexão ao excluir em massa.', 'error');
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleDeleteAll() {
    if (!deleteAllAck || deletingAll) return;
    setDeletingAll(true);
    try {
      const res = await fetch('/api/admin/products/delete-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ confirm: true }),
      });
      const json = (await res.json()) as {
        removedCount?: number;
        products?: Product[];
        error?: string;
      };
      if (!res.ok || !json.products) {
        onToast(json.error || 'Erro ao excluir todos os produtos.', 'error');
        return;
      }
      onProductsChange(json.products);
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setShowDeleteAllModal(false);
      setDeleteAllAck(false);
      onToast(
        `Catálogo limpo: ${(json.removedCount ?? 0).toLocaleString('pt-BR')} produto(s) excluído(s).`
      );
    } catch {
      onToast('Erro de conexão ao limpar catálogo.', 'error');
    } finally {
      setDeletingAll(false);
    }
  }

  function updateTier(idx: number, patch: Partial<PriceTier>) {
    setEditing((prev) => {
      if (!prev) return prev;
      const next = [...prev.tiers];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, tiers: next };
    });
  }

  function duplicateTier(idx: number) {
    setEditing((prev) => {
      if (!prev) return prev;
      const source = prev.tiers[idx];
      if (!source) return prev;
      const copy: PriceTier = {
        ...source,
        id: undefined,
      };
      const next = [...prev.tiers];
      next.splice(idx + 1, 0, copy);
      return { ...prev, tiers: next };
    });
  }

  function handleQuickGenerateSides() {
    setEditing((prev) => {
      if (!prev || prev.tiers.length === 0) return prev;
      const frontLabel = '4x0 (Só Frente)';
      const duplexLabel = '4x4 (Frente e Verso)';
      const baseTiers = prev.tiers.filter((t) => !(t.colors || '').toLowerCase().includes('4x4'));
      const source = baseTiers.length > 0 ? baseTiers : prev.tiers;
      const fronts = source.map((t) => ({
        ...t,
        colors: t.colors?.trim() ? t.colors : frontLabel,
      }));
      const existingDuplexKeys = new Set(
        prev.tiers
          .filter((t) => (t.colors || '').toLowerCase().includes('4x4'))
          .map((t) => `${t.quantity}|${(t.paper || '').toLowerCase()}|${(t.finishing || '').toLowerCase()}|${(t.size || '').toLowerCase()}|${(t.label || '').toLowerCase()}`)
      );
      const duplexes: PriceTier[] = [];
      for (const t of source) {
        const key = `${t.quantity}|${(t.paper || '').toLowerCase()}|${(t.finishing || '').toLowerCase()}|${(t.size || '').toLowerCase()}|${(t.label || '').toLowerCase()}`;
        if (!existingDuplexKeys.has(key)) {
          duplexes.push({
            ...t,
            id: undefined,
            colors: duplexLabel,
            costPrice: Math.round(t.costPrice * 1.2 * 100) / 100,
          });
        }
      }
      if (duplexes.length === 0) {
        onToast('As opções 4x0 e 4x4 já estão cadastradas.');
        return prev;
      }
      onToast(`${duplexes.length} variação(ões) 4x4 (Frente e Verso) adicionada(s). Confira e ajuste os preços.`);
      return {
        ...prev,
        tiers: [...fronts, ...duplexes].sort((a, b) => a.quantity - b.quantity),
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Produtos e Catálogo</h2>
          <p className="text-sm text-slate-600 mt-1">
            Gerencie fotos, descrições detalhadas, categorias, custos FuturaIM e gere ativos com IA.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {products.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setDeleteAllAck(false);
                setShowDeleteAllModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              Excluir todos ({products.length.toLocaleString('pt-BR')})
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditing(emptyProduct())}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FF5A1F] hover:bg-[#E04810] text-white text-sm font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo produto
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Buscar por nome, SKU FuturaIM ou categoria..."
            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setVisibleCount(60);
          }}
          className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700"
        >
          <option value="Todos">Todas as categorias</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | 'active' | 'hidden');
            setVisibleCount(60);
          }}
          className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700"
        >
          <option value="all">Todos os status</option>
          <option value="active">Somente ativos</option>
          <option value="hidden">Somente ocultos</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div
          className={`border rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            confirmBulkDelete ? 'bg-red-50 border-red-200' : 'bg-blue-50/70 border-blue-200'
          }`}
        >
          <div className="text-xs text-slate-800 space-y-0.5">
            {confirmBulkDelete ? (
              <p className="font-semibold text-red-900">
                Confirmar exclusão permanente de{' '}
                <span className="tabular-nums">{selectedIds.size.toLocaleString('pt-BR')}</span>{' '}
                produto(s)? Esta ação não pode ser desfeita.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-bold text-[#0B2D5B] tabular-nums">
                  {selectedIds.size.toLocaleString('pt-BR')} produto(s) selecionado(s)
                </span>
                {selectedIds.size < filtered.length && (
                  <button
                    type="button"
                    onClick={selectAllFiltered}
                    className="font-semibold text-[#1351B4] hover:underline tabular-nums"
                  >
                    Selecionar todos os {filtered.length.toLocaleString('pt-BR')} filtrados
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-slate-600 hover:text-slate-900"
                >
                  Limpar seleção
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {confirmBulkDelete ? (
              <>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setConfirmBulkDelete(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => void handleBulkDelete()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {bulkDeleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Sim, excluir {selectedIds.size.toLocaleString('pt-BR')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Excluir selecionados ({selectedIds.size.toLocaleString('pt-BR')})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Products Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FB] text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={allDisplayedSelected}
                    onChange={toggleSelectDisplayed}
                    aria-label="Selecionar produtos exibidos"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Produto</th>
                <th className="py-3 px-4 font-semibold">Categoria</th>
                <th className="py-3 px-4 font-semibold text-right">Menor Custo</th>
                <th className="py-3 px-4 font-semibold text-right">Margem</th>
                <th className="py-3 px-4 font-semibold text-right">Venda (a partir)</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedProducts.map((p) => {
                const lowestCost = p.tiers.length ? Math.min(...p.tiers.map((t) => t.costPrice)) : 0;
                const margin = getEffectiveMarginPercent(p, margins);
                const startSale = getProductStartingPrice(p, margins);
                const checked = selectedIds.has(p.id);
                return (
                  <tr key={p.id} className={checked ? 'bg-blue-50/50' : 'hover:bg-slate-50'}>
                    <td className="py-3 px-4">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleProductSelection(p.id)}
                        aria-label={`Selecionar ${p.name}`}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <ImageWithFallback
                          src={p.imageUrl}
                          alt={p.name}
                          category={p.category}
                          className="w-14 h-10 rounded-md border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0B2D5B] line-clamp-1">{p.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {p.sku} ·{' '}
                            {p.tiers.length === 0
                              ? 'sem tiragem'
                              : p.tiers.length === 1
                                ? `${p.tiers[0].quantity.toLocaleString('pt-BR')} un`
                                : `${p.tiers.length} opções (${Math.min(...p.tiers.map((t) => t.quantity)).toLocaleString('pt-BR')}–${Math.max(...p.tiers.map((t) => t.quantity)).toLocaleString('pt-BR')} un)`}
                            {(() => {
                              const sideLabels = getDistinctTierLabelsForProduct(p.tiers, 'colors', p.specs);
                              if (sideLabels.length < 2) return null;
                              const short = sideLabels.map((s) => s.split(' (')[0]).join(' / ');
                              return ` · ${short}`;
                            })()}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">{p.category}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                      {formatBRL(lowestCost)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs font-medium text-[#1351B4]">
                      +{margin}%
                      {p.customMarginPercent !== null ? ' (fixa)' : ''}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-[#FF5A1F]">
                      {formatBRL(startSale)}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className={p.active ? 'text-[#16A34A] font-medium' : 'text-slate-400'}>
                        {p.active ? 'Ativo' : 'Oculto'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {p.supplierUrl && (
                        <a
                          href={p.supplierUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex p-1.5 rounded-md text-slate-500 hover:text-[#1351B4] hover:bg-blue-50 mr-1"
                          title="Abrir produto na FuturaIM"
                          aria-label={`Abrir ${p.name} na FuturaIM`}
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditing(structuredClone(p))}
                        className="p-1.5 rounded-md text-slate-600 hover:text-[#1351B4] hover:bg-blue-50 mr-1"
                        aria-label={`Editar ${p.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p)}
                        className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50"
                        aria-label={`Excluir ${p.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filtered.length > visibleCount && (
          <div className="px-4 py-3 bg-[#F6F8FB] border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-600 tabular-nums">
              Exibindo {visibleCount.toLocaleString('pt-BR')} de {filtered.length.toLocaleString('pt-BR')} produtos
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 60)}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[#0B2D5B]"
            >
              Mostrar mais 60
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
          <form
            onSubmit={handleSave}
            className="bg-white w-full max-w-4xl max-h-[92vh] rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#0B2D5B] font-display">
                {editing.id ? 'Editar Produto' : 'Novo Produto'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                aria-label="Fechar editor"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                {/* Image & AI Photo column */}
                <div className="md:col-span-5 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">Foto do produto</label>
                  <ImageWithFallback
                    src={editing.imageUrl}
                    alt={editing.name || 'Prévia do produto'}
                    category={editing.category}
                    className="aspect-[4/3] w-full rounded-lg border border-slate-200"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <label className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700">
                      <Upload className="w-3.5 h-3.5" />
                      Subir foto
                      <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateImage}
                      disabled={genImgLoading}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B2D5B] hover:bg-[#1351B4] text-white text-xs font-semibold disabled:opacity-60"
                    >
                      {genImgLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5" />
                      )}
                      Gerar com IA
                    </button>
                  </div>
                  <input
                    type="text"
                    value={editing.imageUrl.startsWith('data:') ? '' : editing.imageUrl}
                    onChange={(e) => setEditing({ ...editing, imageUrl: e.target.value })}
                    placeholder="Ou cole a URL https:// da imagem"
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs"
                  />
                </div>

                {/* Core fields */}
                <div className="md:col-span-7 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Nome do produto</label>
                      <input
                        type="text"
                        required
                        value={editing.name}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        placeholder="Ex: Cartão de Visita Couché 300g"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">SKU (CSV)</label>
                      <input
                        type="text"
                        required
                        value={editing.sku}
                        onChange={(e) => setEditing({ ...editing, sku: e.target.value.toUpperCase() })}
                        placeholder="FIM-CV-300"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
                      <select
                        value={editing.category}
                        onChange={(e) =>
                          setEditing({ ...editing, category: e.target.value as ProductCategory })
                        }
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                      >
                        {PRODUCT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Margem individual (%) — opcional
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        step={1}
                        value={editing.customMarginPercent ?? ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            customMarginPercent: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder={`Padrão: ${getEffectiveMarginPercent({ ...editing, customMarginPercent: null }, margins)}%`}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">Resumo curto (card da vitrine)</label>
                      <button
                        type="button"
                        onClick={handleGenerateDescription}
                        disabled={genDescLoading}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1351B4] hover:underline disabled:opacity-60"
                      >
                        {genDescLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        Gerar textos com IA
                      </button>
                    </div>
                    <input
                      type="text"
                      value={editing.shortDescription}
                      onChange={(e) => setEditing({ ...editing, shortDescription: e.target.value })}
                      placeholder="Ex: Alto brilho na frente com ótimo custo por unidade."
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição detalhada</label>
                    <textarea
                      rows={3}
                      value={editing.description}
                      onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                      placeholder="Descreva papel, cores, acabamentos e recomendações de uso..."
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                    <div className="flex items-center gap-6">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={editing.active}
                          onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                        />
                        Visível na vitrine
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={editing.featured}
                          onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
                        />
                        Produto em destaque
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Link do fornecedor FuturaIM (visível só no Admin)
                    </label>
                    <input
                      type="url"
                      value={editing.supplierUrl || ''}
                      onChange={(e) => setEditing({ ...editing, supplierUrl: e.target.value })}
                      placeholder="https://www.futuraim.com.br/produto/..."
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700"
                    />
                  </div>
                </div>
              </div>

              {/* Technical Specs */}
              <div className="pt-4 border-t border-slate-200">
                <h4 className="text-xs font-bold text-[#0B2D5B] mb-3">Especificações técnicas</h4>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Papel / Material</label>
                    <input
                      type="text"
                      value={editing.specs.paper}
                      onChange={(e) =>
                        setEditing({ ...editing, specs: { ...editing.specs, paper: e.target.value } })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Cores</label>
                    <input
                      type="text"
                      value={editing.specs.colors}
                      onChange={(e) =>
                        setEditing({ ...editing, specs: { ...editing.specs, colors: e.target.value } })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Acabamento</label>
                    <input
                      type="text"
                      value={editing.specs.finishing}
                      onChange={(e) =>
                        setEditing({ ...editing, specs: { ...editing.specs, finishing: e.target.value } })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Tamanho</label>
                    <input
                      type="text"
                      value={editing.specs.size}
                      onChange={(e) =>
                        setEditing({ ...editing, specs: { ...editing.specs, size: e.target.value } })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Prazo</label>
                    <input
                      type="text"
                      value={editing.specs.productionDays}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          specs: { ...editing.specs, productionDays: e.target.value },
                        })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Variations & Pricing Table */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#0B2D5B]">
                      Variações, Tiragens e Preços (FuturaIM)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cadastre cada combinação (ex: 4x0 Só Frente vs 4x4 Frente e Verso, papel, acabamento, tamanho e quantidade) com seu próprio custo. Campos opcionais usam a ficha técnica acima se ficarem em branco.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleQuickGenerateSides}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#0B2D5B] whitespace-nowrap"
                    >
                      + Gerar 4x0 e 4x4
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const last = editing.tiers[editing.tiers.length - 1];
                        setEditing({
                          ...editing,
                          tiers: [
                            ...editing.tiers,
                            {
                              quantity: (last?.quantity || 500) * 2,
                              costPrice: Math.round(((last?.costPrice || 50) * 1.6) * 100) / 100,
                              colors: last?.colors || '',
                              paper: last?.paper || '',
                              finishing: last?.finishing || '',
                              size: last?.size || '',
                              label: last?.label || '',
                            },
                          ],
                        });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-[11px] font-semibold text-white whitespace-nowrap"
                    >
                      + Adicionar opção
                    </button>
                  </div>
                </div>

                <datalist id="print-colors-options">
                  {COMMON_COLOR_OPTIONS.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>

                <div className="space-y-2.5">
                  {editing.tiers.map((t, idx) => {
                    const effectiveMargin = getEffectiveMarginPercent(editing, margins);
                    const salePreview = calculateSalePrice(
                      t.costPrice,
                      effectiveMargin,
                      margins.fixedFeePerItem,
                      margins.roundingMode
                    );
                    return (
                      <div
                        key={t.id || `tier-row-${idx}`}
                        className="bg-[#F6F8FB] border border-slate-200 rounded-lg p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Quantidade
                            </label>
                            <input
                              type="number"
                              min={1}
                              required
                              value={t.quantity}
                              onChange={(e) => updateTier(idx, { quantity: Number(e.target.value) })}
                              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs tabular-nums"
                              placeholder="1000"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Impressão / Lados
                            </label>
                            <input
                              type="text"
                              list="print-colors-options"
                              value={t.colors || ''}
                              onChange={(e) => updateTier(idx, { colors: e.target.value })}
                              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                              placeholder={editing.specs.colors || 'Ex: 4x0 (Só Frente)'}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                              Custo (R$)
                            </label>
                            <input
                              type="number"
                              min={0.01}
                              step={0.01}
                              required
                              value={t.costPrice}
                              onChange={(e) => updateTier(idx, { costPrice: Number(e.target.value) })}
                              className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs tabular-nums"
                              placeholder="0,00"
                            />
                          </div>
                          <div className="sm:col-span-3 text-xs text-slate-600 tabular-nums pb-1.5">
                            Venda: <strong className="text-[#FF5A1F]">{formatBRL(salePreview)}</strong>{' '}
                            <span className="text-[11px] text-slate-500">(+{effectiveMargin}%)</span>
                          </div>
                          <div className="sm:col-span-1 flex items-center justify-end gap-1 pb-1">
                            <button
                              type="button"
                              onClick={() => duplicateTier(idx)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-[#1351B4] hover:bg-white"
                              title="Duplicar variação"
                              aria-label="Duplicar variação"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {editing.tiers.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditing({
                                    ...editing,
                                    tiers: editing.tiers.filter((_, i) => i !== idx),
                                  })
                                }
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-white"
                                title="Remover variação"
                                aria-label="Remover variação"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Papel / Material
                            </label>
                            <input
                              type="text"
                              value={t.paper || ''}
                              onChange={(e) => updateTier(idx, { paper: e.target.value })}
                              className="w-full bg-white border border-slate-200 rounded-md px-2 py-1 text-[11px]"
                              placeholder={editing.specs.paper || 'Padrão'}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Acabamento
                            </label>
                            <input
                              type="text"
                              value={t.finishing || ''}
                              onChange={(e) => updateTier(idx, { finishing: e.target.value })}
                              className="w-full bg-white border border-slate-200 rounded-md px-2 py-1 text-[11px]"
                              placeholder={editing.specs.finishing || 'Padrão'}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Tamanho
                            </label>
                            <input
                              type="text"
                              value={t.size || ''}
                              onChange={(e) => updateTier(idx, { size: e.target.value })}
                              className="w-full bg-white border border-slate-200 rounded-md px-2 py-1 text-[11px]"
                              placeholder={editing.specs.size || 'Padrão'}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Opção extra
                            </label>
                            <input
                              type="text"
                              value={t.label || ''}
                              onChange={(e) => updateTier(idx, { label: e.target.value })}
                              className="w-full bg-white border border-slate-200 rounded-md px-2 py-1 text-[11px]"
                              placeholder="Ex: Canto redondo"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              SKU variação
                            </label>
                            <input
                              type="text"
                              value={t.sku || ''}
                              onChange={(e) => updateTier(idx, { sku: e.target.value.toUpperCase() })}
                              className="w-full bg-white border border-slate-200 rounded-md px-2 py-1 text-[11px] font-mono uppercase"
                              placeholder={editing.sku || 'Opcional'}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2 bg-[#F6F8FB]">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Salvar produto
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Delete All Confirmation Modal */}
      {showDeleteAllModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
          <div className="bg-white w-full max-w-md rounded-xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-red-700 font-display">
                  Excluir todos os produtos?
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  Isso vai remover permanentemente todos os{' '}
                  <strong className="tabular-nums">{products.length.toLocaleString('pt-BR')}</strong>{' '}
                  produtos cadastrados do site e do painel. Pedidos já registrados não serão apagados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteAllAck}
                onChange={(e) => setDeleteAllAck(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Entendo que esta ação não pode ser desfeita e quero esvaziar todo o catálogo de produtos.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingAll}
                onClick={() => setShowDeleteAllModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!deleteAllAck || deletingAll}
                onClick={() => void handleDeleteAll()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                {deletingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Excluir tudo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
