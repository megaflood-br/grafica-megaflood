import { useMemo, useState } from 'react';
import { Download, Printer, Sparkles, Loader2 } from 'lucide-react';
import type { Order, Product } from '../../types';
import { ORDER_STATUS_LABELS } from '../../types';
import { formatBRL, formatDateBR, sanitizeCsvCell } from '../../lib/pricing';

interface OverviewReportsProps {
  orders: Order[];
  products: Product[];
  authToken: string;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function OverviewReports({ orders, products, authToken, onToast }: OverviewReportsProps) {
  const [channelFilter, setChannelFilter] = useState<'all' | 'site' | 'whatsapp' | 'manual'>('all');
  const [aiInsights, setAiInsights] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.status === 'cancelado') return false;
      if (channelFilter !== 'all' && o.source !== channelFilter) return false;
      return true;
    });
  }, [orders, channelFilter]);

  const metrics = useMemo(() => {
    const revenue = filteredOrders.reduce((acc, o) => acc + o.total, 0);
    const cost = filteredOrders.reduce((acc, o) => acc + o.totalCost, 0);
    const profit = filteredOrders.reduce((acc, o) => acc + o.estimatedProfit, 0);
    const ticket = filteredOrders.length > 0 ? revenue / filteredOrders.length : 0;
    const marginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
    const inProduction = orders.filter(
      (o) => o.status === 'arte_em_conferencia' || o.status === 'em_producao'
    ).length;
    const readyPickup = orders.filter((o) => o.status === 'pronto_retirada').length;
    return { revenue, cost, profit, ticket, marginPct, inProduction, readyPickup };
  }, [filteredOrders, orders]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { sku: string; name: string; units: number; revenue: number; profit: number }>();
    for (const o of filteredOrders) {
      for (const it of o.items) {
        const prev = map.get(it.sku) || { sku: it.sku, name: it.name, units: 0, revenue: 0, profit: 0 };
        prev.units += it.quantity;
        prev.revenue += it.unitTotalPrice;
        prev.profit += it.unitTotalPrice - it.costPrice;
        map.set(it.sku, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [filteredOrders]);

  const channelBreakdown = useMemo(() => {
    const base = { site: 0, whatsapp: 0, manual: 0 };
    for (const o of orders) {
      if (o.status === 'cancelado') continue;
      base[o.source] += o.total;
    }
    const max = Math.max(base.site, base.whatsapp, base.manual, 1);
    return [
      { key: 'site', label: 'Vitrine do Site', value: base.site, pct: (base.site / max) * 100, color: '#1351B4' },
      { key: 'whatsapp', label: 'Atendente WhatsApp', value: base.whatsapp, pct: (base.whatsapp / max) * 100, color: '#16A34A' },
      { key: 'manual', label: 'Balcão / Manual', value: base.manual, pct: (base.manual / max) * 100, color: '#FF5A1F' },
    ];
  }, [orders]);

  function handleExportCsv() {
    const header = [
      'Codigo',
      'Data',
      'Cliente',
      'Telefone',
      'Canal',
      'Status',
      'Pagamento',
      'Entrega',
      'Custo_FuturaIM',
      'Receita_Total',
      'Lucro_Estimado',
    ];
    const rows = filteredOrders.map((o) =>
      [
        o.code,
        formatDateBR(o.createdAt),
        o.customerName,
        o.customerPhone,
        o.source,
        ORDER_STATUS_LABELS[o.status],
        o.paymentMethod,
        o.deliveryMethod,
        o.totalCost.toFixed(2).replace('.', ','),
        o.total.toFixed(2).replace('.', ','),
        o.estimatedProfit.toFixed(2).replace('.', ','),
      ]
        .map(sanitizeCsvCell)
        .join(';')
    );
    const csv = '\uFEFF' + [header.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-vendas-primeim-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Relatório de vendas exportado em CSV.');
  }

  async function handleGenerateAiReport() {
    setLoadingAi(true);
    try {
      const res = await fetch('/api/ai/sales-report', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = (await res.json()) as { summary?: string; error?: string };
      if (!res.ok || !json.summary) {
        onToast(json.error || 'Erro ao gerar resumo com IA.', 'error');
        return;
      }
      setAiInsights(json.summary);
    } catch {
      onToast('Erro de conexão ao consultar IA.', 'error');
    } finally {
      setLoadingAi(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Visão Geral e Relatórios</h2>
          <p className="text-sm text-slate-600 mt-1">
            Acompanhe faturamento, custo de recompra FuturaIM, margem líquida e vendas por canal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
          <button
            type="button"
            onClick={handleGenerateAiReport}
            disabled={loadingAi}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B2D5B] hover:bg-[#1351B4] text-white text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {loadingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Analisar com IA
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit no-print">
        {(
          [
            ['all', 'Todos os canais'],
            ['site', 'Site'],
            ['whatsapp', 'WhatsApp'],
            ['manual', 'Balcão'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setChannelFilter(key)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              channelFilter === key ? 'bg-white text-[#0B2D5B] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Faturamento Válido</p>
          <p className="text-2xl font-extrabold text-[#0B2D5B] tabular-nums mt-1.5">{formatBRL(metrics.revenue)}</p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">{filteredOrders.length} pedidos</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Custo FuturaIM</p>
          <p className="text-2xl font-extrabold text-slate-800 tabular-nums mt-1.5">{formatBRL(metrics.cost)}</p>
          <p className="text-xs text-slate-500 mt-1">Recompra de tabela</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Lucro Bruto Estimado</p>
          <p className="text-2xl font-extrabold text-[#16A34A] tabular-nums mt-1.5">{formatBRL(metrics.profit)}</p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Margem real: {metrics.marginPct.toFixed(1)}%
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Ticket Médio / Fila</p>
          <p className="text-2xl font-extrabold text-[#0B2D5B] tabular-nums mt-1.5">{formatBRL(metrics.ticket)}</p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {metrics.inProduction} em produção · {metrics.readyPickup} p/ retirada
          </p>
        </div>
      </div>

      {/* AI Insights Box */}
      {aiInsights && (
        <div className="bg-white border border-[#1351B4]/30 rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1351B4] mb-2">
            <Sparkles className="w-4 h-4" />
            <span>Análise Executiva Gerada por IA</span>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{aiInsights}</p>
        </div>
      )}

      {/* Charts + Top Products */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#0B2D5B] mb-4">Vendas por Canal</h3>
          <div className="space-y-4">
            {channelBreakdown.map((ch) => (
              <div key={ch.key}>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-medium text-slate-700">{ch.label}</span>
                  <span className="font-semibold text-[#0B2D5B] tabular-nums">{formatBRL(ch.value)}</span>
                </div>
                <div className="h-3 bg-slate-100 rounded-md overflow-hidden">
                  <div
                    className="h-full rounded-md transition-all duration-300"
                    style={{ width: `${ch.pct}%`, backgroundColor: ch.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-500">Produtos ativos</p>
              <p className="text-lg font-bold text-[#0B2D5B] tabular-nums">
                {products.filter((p) => p.active).length}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Total de pedidos</p>
              <p className="text-lg font-bold text-[#0B2D5B] tabular-nums">{orders.length}</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-bold text-[#0B2D5B]">Desempenho por Produto</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F8FB] text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Produto</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Unidades</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Receita</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Lucro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topProducts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                      Nenhuma venda registrada neste filtro ainda.
                    </td>
                  </tr>
                ) : (
                  topProducts.map((tp) => (
                    <tr key={tp.sku} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 line-clamp-1">{tp.name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{tp.sku}</p>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-700">{tp.units}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                        {formatBRL(tp.revenue)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold text-[#16A34A]">
                        {formatBRL(tp.profit)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Detailed Sales Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-[#0B2D5B]">Relatório Detalhado de Pedidos</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FB] text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Código</th>
                <th className="py-2.5 px-4 font-semibold">Cliente</th>
                <th className="py-2.5 px-4 font-semibold">Canal</th>
                <th className="py-2.5 px-4 font-semibold">Status</th>
                <th className="py-2.5 px-4 font-semibold text-right">Custo</th>
                <th className="py-2.5 px-4 font-semibold text-right">Venda</th>
                <th className="py-2.5 px-4 font-semibold text-right">Lucro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-xs font-semibold text-[#0B2D5B] whitespace-nowrap">
                    {o.code}
                  </td>
                  <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">{o.customerName}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-600 capitalize">{o.source}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {ORDER_STATUS_LABELS[o.status]}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-slate-600">
                    {formatBRL(o.totalCost)}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-900">
                    {formatBRL(o.total)}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[#16A34A]">
                    {formatBRL(o.estimatedProfit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
