import { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  X,
  Send,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type {
  Order,
  OrderStatus,
  Product,
  StoreSettings,
  WhatsAppDispatchLog,
} from '../../types';
import { ORDER_STATUS_LABELS } from '../../types';
import { formatBRL, formatDateBR, formatTierVariationLabel } from '../../lib/pricing';

interface OrdersManagerProps {
  orders: Order[];
  products: Product[];
  settings: StoreSettings;
  dispatchLogs: WhatsAppDispatchLog[];
  autoNotifyDefault: boolean;
  authToken: string;
  onDataUpdated: (patch: { orders?: Order[]; dispatchLogs?: WhatsAppDispatchLog[] }) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const ALL_STATUSES: OrderStatus[] = [
  'aguardando_pagamento',
  'arte_em_conferencia',
  'em_producao',
  'pronto_retirada',
  'em_entrega',
  'entregue',
  'cancelado',
];

export function OrdersManager({
  orders,
  products,
  settings,
  dispatchLogs,
  autoNotifyDefault,
  authToken,
  onDataUpdated,
  onToast,
}: OrdersManagerProps) {
  const [statusFilter, setStatusFilter] = useState<'todos' | OrderStatus>('todos');
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<OrderStatus>('em_producao');
  const [statusNote, setStatusNote] = useState('');
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(autoNotifyDefault);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Manual order modal
  const [manualOpen, setManualOpen] = useState(false);
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mProductId, setMProductId] = useState(products[0]?.id || '');
  const [mTierIdx, setMTierIdx] = useState<number>(0);
  const [mDelivery, setMDelivery] = useState<'retirada' | 'entrega'>('retirada');
  const [mAddress, setMAddress] = useState('');
  const [mPayment, setMPayment] = useState(
    settings.paymentMethods.find((p) => p.enabled)?.name || 'PIX (Aprovação Imediata)'
  );
  const [mNotes, setMNotes] = useState('');
  const [creatingManual, setCreatingManual] = useState(false);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;
  const selectedManualProduct = products.find((p) => p.id === mProductId);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'todos' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.code.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q)
      );
    });
  }, [orders, statusFilter, search]);

  function openOrder(order: Order) {
    setSelectedOrderId(order.id);
    setNextStatus(order.status);
    setStatusNote('');
    setNotifyWhatsApp(autoNotifyDefault);
  }

  async function handleStatusUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    setUpdatingStatus(true);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(selectedOrder.id)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          note: statusNote.trim(),
          notifyWhatsApp,
        }),
      });
      const json = (await res.json()) as {
        orders?: Order[];
        dispatchLogs?: WhatsAppDispatchLog[];
        notificationResult?: { delivered: boolean; providerResponse: string } | null;
        error?: string;
      };
      if (!res.ok || !json.orders) {
        onToast(json.error || 'Erro ao atualizar status.', 'error');
        return;
      }
      onDataUpdated({ orders: json.orders, dispatchLogs: json.dispatchLogs });
      setStatusNote('');
      if (json.notificationResult) {
        onToast(
          json.notificationResult.delivered
            ? 'Status atualizado e aviso enviado via WhatsApp!'
            : `Status atualizado. Aviso registrado: ${json.notificationResult.providerResponse}`
        );
      } else {
        onToast('Status do pedido atualizado.');
      }
    } catch {
      onToast('Erro de conexão ao atualizar pedido.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    if (!mProductId) return;
    setCreatingManual(true);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          customerName: mName.trim(),
          customerPhone: mPhone.trim(),
          deliveryMethod: mDelivery,
          deliveryAddress: mDelivery === 'entrega' ? mAddress.trim() : undefined,
          paymentMethod: mPayment,
          productId: mProductId,
          tierId: selectedManualProduct?.tiers[mTierIdx]?.id,
          quantity: selectedManualProduct?.tiers[mTierIdx]?.quantity || 1,
          colors: selectedManualProduct?.tiers[mTierIdx]?.colors,
          finishing: selectedManualProduct?.tiers[mTierIdx]?.finishing,
          paper: selectedManualProduct?.tiers[mTierIdx]?.paper,
          size: selectedManualProduct?.tiers[mTierIdx]?.size,
          label: selectedManualProduct?.tiers[mTierIdx]?.label,
          notes: mNotes.trim(),
        }),
      });
      const json = (await res.json()) as { orders?: Order[]; order?: Order; error?: string };
      if (!res.ok || !json.orders) {
        onToast(json.error || 'Erro ao criar pedido manual.', 'error');
        return;
      }
      onDataUpdated({ orders: json.orders });
      setManualOpen(false);
      setMName('');
      setMPhone('');
      setMNotes('');
      onToast(`Pedido ${json.order?.code ?? ''} registrado!`);
    } catch {
      onToast('Erro de rede ao registrar pedido.', 'error');
    } finally {
      setCreatingManual(false);
    }
  }

  async function handleDeleteOrder(order: Order) {
    if (!window.confirm(`Excluir o pedido ${order.code}?`)) return;
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = (await res.json()) as { orders?: Order[]; error?: string };
      if (!res.ok || !json.orders) {
        onToast(json.error || 'Erro ao excluir pedido.', 'error');
        return;
      }
      onDataUpdated({ orders: json.orders });
      if (selectedOrderId === order.id) setSelectedOrderId(null);
      onToast('Pedido excluído.');
    } catch {
      onToast('Erro de conexão ao excluir pedido.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Pedidos e Produção</h2>
          <p className="text-sm text-slate-600 mt-1">
            Acompanhe arte, produção na FuturaIM, retirada e envie avisos automáticos pelo WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setManualOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FF5A1F] hover:bg-[#E04810] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Novo pedido manual
        </button>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código (IM-1045), cliente ou telefone..."
            className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setStatusFilter('todos')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
              statusFilter === 'todos'
                ? 'bg-[#0B2D5B] text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            Todos ({orders.length})
          </button>
          {ALL_STATUSES.map((st) => {
            const count = orders.filter((o) => o.status === st).length;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-[#0B2D5B] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                {ORDER_STATUS_LABELS[st]} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FB] text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Pedido</th>
                <th className="py-3 px-4 font-semibold">Cliente</th>
                <th className="py-3 px-4 font-semibold">Entrega</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Custo</th>
                <th className="py-3 px-4 font-semibold text-right">Total</th>
                <th className="py-3 px-4 font-semibold text-right">Lucro</th>
                <th className="py-3 px-4 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500">
                    Nenhum pedido encontrado neste filtro.
                  </td>
                </tr>
              ) : (
                filtered.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-mono text-xs font-bold text-[#0B2D5B]">{ord.code}</p>
                      <p className="text-[11px] text-slate-500 capitalize">{ord.source}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 whitespace-nowrap">{ord.customerName}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">{ord.customerPhone}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {ord.deliveryMethod === 'retirada' ? 'Retirada' : 'Entrega'}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-[#1351B4] whitespace-nowrap">
                      {ORDER_STATUS_LABELS[ord.status]}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs text-slate-600">
                      {formatBRL(ord.totalCost)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900">
                      {formatBRL(ord.total)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-xs font-semibold text-[#16A34A]">
                      {formatBRL(ord.estimatedProfit)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openOrder(ord)}
                        className="px-2.5 py-1.5 rounded-md border border-slate-200 hover:border-[#1351B4] text-xs font-semibold text-[#0B2D5B] mr-1"
                      >
                        Gerenciar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(ord)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600"
                        aria-label={`Excluir ${ord.code}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dispatch Logs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-[#0B2D5B]">Histórico de Notificações WhatsApp</h3>
        </div>
        <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
          {dispatchLogs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">Nenhuma notificação enviada ainda.</p>
          ) : (
            dispatchLogs.slice(0, 12).map((log) => (
              <div key={log.id} className="px-5 py-3 flex items-start justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-[#0B2D5B]">{log.orderCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-500">{log.phone}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600">{ORDER_STATUS_LABELS[log.status]}</span>
                  </div>
                  <p className="text-slate-700 mt-1 line-clamp-2">{log.message}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{log.providerResponse}</p>
                </div>
                <div className="text-right shrink-0">
                  {log.delivered ? (
                    <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Enviado
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                      <AlertCircle className="w-3.5 h-3.5" /> Pendente
                    </span>
                  )}
                  <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">{formatDateBR(log.sentAt)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Order Detail Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="font-mono text-xs font-bold text-[#1351B4]">{selectedOrder.code}</p>
                <h3 className="text-base font-bold text-[#0B2D5B]">{selectedOrder.customerName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-[#F6F8FB] rounded-lg p-3">
                  <p className="text-[11px] text-slate-500">Custo FuturaIM</p>
                  <p className="text-sm font-bold text-slate-800 tabular-nums mt-0.5">
                    {formatBRL(selectedOrder.totalCost)}
                  </p>
                </div>
                <div className="bg-[#F6F8FB] rounded-lg p-3">
                  <p className="text-[11px] text-slate-500">Total Venda</p>
                  <p className="text-sm font-bold text-[#0B2D5B] tabular-nums mt-0.5">
                    {formatBRL(selectedOrder.total)}
                  </p>
                </div>
                <div className="bg-emerald-50 rounded-lg p-3">
                  <p className="text-[11px] text-emerald-700">Lucro</p>
                  <p className="text-sm font-bold text-[#16A34A] tabular-nums mt-0.5">
                    {formatBRL(selectedOrder.estimatedProfit)}
                  </p>
                </div>
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  <strong className="text-slate-800">WhatsApp:</strong>{' '}
                  <span className="tabular-nums">{selectedOrder.customerPhone}</span>
                </p>
                <p>
                  <strong className="text-slate-800">Recebimento:</strong>{' '}
                  {selectedOrder.deliveryMethod === 'retirada'
                    ? 'Retirada no balcão'
                    : `Entrega (${selectedOrder.deliveryAddress || 'endereço pendente'})`}
                </p>
                <p>
                  <strong className="text-slate-800">Pagamento:</strong> {selectedOrder.paymentMethod}
                </p>
                {selectedOrder.notes && (
                  <p>
                    <strong className="text-slate-800">Observação:</strong> {selectedOrder.notes}
                  </p>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-bold text-[#0B2D5B] mb-2">Itens do pedido</p>
                <ul className="space-y-2">
                  {selectedOrder.items.map((it, idx) => (
                    <li key={idx} className="text-xs border border-slate-200 rounded-lg p-3">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {it.quantity} un · {it.name}
                        </span>
                        <span className="font-bold tabular-nums">{formatBRL(it.unitTotalPrice)}</span>
                      </div>
                      {it.variationLabel && (
                        <p className="text-[11px] font-medium text-[#1351B4] mt-0.5">{it.variationLabel}</p>
                      )}
                      <p className="text-slate-500 mt-0.5 tabular-nums">
                        SKU: {it.sku} · Custo: {formatBRL(it.costPrice)}
                      </p>
                      {it.artworkNote && <p className="text-slate-600 mt-1">Arte: {it.artworkNote}</p>}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Status Update Form */}
              <form onSubmit={handleStatusUpdate} className="border-t border-slate-200 pt-4 space-y-3">
                <p className="text-xs font-bold text-[#0B2D5B]">Atualizar status de produção / entrega</p>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as OrderStatus)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {ALL_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {ORDER_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Nota opcional (ex: Código de rastreio ou horário)"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={notifyWhatsApp}
                    onChange={(e) => setNotifyWhatsApp(e.target.checked)}
                  />
                  Enviar notificação automática para o cliente no WhatsApp (Evolution API)
                </label>
                <button
                  type="submit"
                  disabled={updatingStatus}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {updatingStatus ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Salvar novo status
                </button>
              </form>

              {/* History */}
              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-bold text-[#0B2D5B] mb-2">Linha do tempo</p>
                <ul className="space-y-2.5">
                  {selectedOrder.history.map((h, i) => (
                    <li key={i} className="text-xs">
                      <span className="font-semibold text-slate-800">{ORDER_STATUS_LABELS[h.status]}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="text-slate-500 tabular-nums">{formatDateBR(h.at)}</span>
                      {h.whatsappNotified && (
                        <span className="text-[#16A34A] ml-1.5 font-medium">(WhatsApp enviado)</span>
                      )}
                      {h.note && <p className="text-slate-600 mt-0.5">{h.note}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Order Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
          <form
            onSubmit={handleCreateManual}
            className="bg-white w-full max-w-lg rounded-xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0B2D5B]">Novo Pedido Manual</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cliente</label>
                  <input
                    required
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp</label>
                  <input
                    required
                    value={mPhone}
                    onChange={(e) => setMPhone(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Produto</label>
                <select
                  value={mProductId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setMProductId(id);
                    setMTierIdx(0);
                  }}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tiragem / Variação</label>
                  <select
                    value={mTierIdx}
                    onChange={(e) => setMTierIdx(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white tabular-nums"
                  >
                    {(selectedManualProduct?.tiers || []).map((t, idx) => {
                      const varText = formatTierVariationLabel(t);
                      return (
                        <option key={t.id || idx} value={idx}>
                          {t.quantity} un{varText ? ` — ${varText}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Entrega</label>
                  <select
                    value={mDelivery}
                    onChange={(e) => setMDelivery(e.target.value as 'retirada' | 'entrega')}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="retirada">Retirada na loja</option>
                    <option value="entrega">Entrega</option>
                  </select>
                </div>
              </div>
              {mDelivery === 'entrega' && (
                <input
                  required
                  value={mAddress}
                  onChange={(e) => setMAddress(e.target.value)}
                  placeholder="Endereço de entrega"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pagamento</label>
                <select
                  value={mPayment}
                  onChange={(e) => setMPayment(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {settings.paymentMethods.filter((m) => m.enabled).map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações / Arte</label>
                <input
                  value={mNotes}
                  onChange={(e) => setMNotes(e.target.value)}
                  placeholder="Referência da arte ou observação"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 bg-[#F6F8FB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingManual}
                className="px-4 py-2 rounded-lg bg-[#1351B4] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {creatingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Registrar pedido
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
