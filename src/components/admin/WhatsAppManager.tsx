import { useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Copy,
  RefreshCw,
  Save,
  Send,
  Loader2,
  MessageCircle,
} from 'lucide-react';
import type {
  EvolutionStatusInfo,
  OrderStatus,
  WhatsAppConfig,
  WhatsAppConversation,
} from '../../types';
import { ORDER_STATUS_LABELS } from '../../types';
import { formatDateBR } from '../../lib/pricing';

interface WhatsAppManagerProps {
  whatsappConfig: WhatsAppConfig;
  conversations: WhatsAppConversation[];
  evolutionStatus: EvolutionStatusInfo;
  authToken: string;
  onConfigUpdated: (config: WhatsAppConfig) => void;
  onRefreshBootstrap: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_KEYS: OrderStatus[] = [
  'aguardando_pagamento',
  'arte_em_conferencia',
  'em_producao',
  'pronto_retirada',
  'em_entrega',
  'entregue',
  'cancelado',
];

export function WhatsAppManager({
  whatsappConfig,
  conversations,
  evolutionStatus,
  authToken,
  onConfigUpdated,
  onRefreshBootstrap,
  onToast,
}: WhatsAppManagerProps) {
  const [draft, setDraft] = useState<WhatsAppConfig>(structuredClone(whatsappConfig));
  const [saving, setSaving] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{ connected: boolean; message: string } | null>(null);

  // Inbox / Reply
  const [activeConvId, setActiveConvId] = useState<string | null>(conversations[0]?.id || null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const activeConv = conversations.find((c) => c.id === activeConvId) || conversations[0] || null;
  const webhookUrl = `${window.location.origin}${evolutionStatus.webhookPath}`;

  async function handleTestConnection() {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await fetch('/api/admin/evolution/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = (await res.json()) as { connected: boolean; message: string };
      setConnResult(json);
    } catch {
      setConnResult({ connected: false, message: 'Falha ao testar conexão com o servidor.' });
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/whatsapp-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(draft),
      });
      const json = (await res.json()) as { whatsappConfig?: WhatsAppConfig; error?: string };
      if (!res.ok || !json.whatsappConfig) {
        onToast(json.error || 'Erro ao salvar configuração.', 'error');
        return;
      }
      onConfigUpdated(json.whatsappConfig);
      onToast('Atendente virtual e modelos de mensagem salvos!');
    } catch {
      onToast('Erro de conexão ao salvar.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendManualReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await fetch('/api/admin/evolution/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          phone: activeConv.phone,
          customerName: activeConv.customerName,
          text: replyText.trim(),
        }),
      });
      const json = (await res.json()) as { delivered?: boolean; providerResponse?: string; error?: string };
      if (!res.ok) {
        onToast(json.error || 'Falha ao enviar mensagem.', 'error');
        return;
      }
      setReplyText('');
      onToast(
        json.delivered
          ? 'Mensagem enviada no WhatsApp!'
          : `Registrado no histórico. ${json.providerResponse || ''}`
      );
      onRefreshBootstrap();
    } catch {
      onToast('Erro de conexão ao enviar mensagem.', 'error');
    } finally {
      setSendingReply(false);
    }
  }

  function copyWebhook() {
    navigator.clipboard?.writeText(webhookUrl).then(
      () => onToast('URL do webhook copiada!'),
      () => onToast('Copie manualmente a URL exibida.', 'error')
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">WhatsApp e Evolution API</h2>
        <p className="text-sm text-slate-600 mt-1">
          Configure a atendente virtual, modelos de notificação automática de pedidos e acompanhe as conversas.
        </p>
      </div>

      {/* Evolution API Connection Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {evolutionStatus.configured ? (
              <CheckCircle2 className="w-5 h-5 text-[#16A34A] mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">
                Status da Integração Evolution API:{' '}
                <span className={evolutionStatus.configured ? 'text-[#16A34A]' : 'text-amber-700'}>
                  {evolutionStatus.configured ? 'Variáveis configuradas' : 'Aguardando configuração'}
                </span>
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                As credenciais ficam protegidas no servidor via <strong>Settings &gt; Secrets</strong>:
                <code className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded ml-1">EVOLUTION_API_URL</code>,{' '}
                <code className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">EVOLUTION_API_KEY</code>,{' '}
                <code className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">EVOLUTION_INSTANCE_NAME</code>{' '}
                e opcionalmente <code className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">EVOLUTION_WEBHOOK_SECRET</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testingConn}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2D5B] whitespace-nowrap shrink-0"
          >
            {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Testar conexão
          </button>
        </div>

        {connResult && (
          <div
            className={`text-xs rounded-lg px-4 py-3 border ${
              connResult.connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {connResult.message}
          </div>
        )}

        <div className="pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-700 mb-1.5">
            Webhook para colar na sua Evolution API (evento <code className="font-mono">MESSAGES_UPSERT</code>)
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="flex-1 bg-[#F6F8FB] border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-700"
            />
            <button
              type="button"
              onClick={copyWebhook}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B2D5B] text-white text-xs font-semibold shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar
            </button>
          </div>
        </div>
      </div>

      {/* Live Conversations Inbox */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-[#16A34A]" />
            <h3 className="text-sm font-bold text-[#0B2D5B]">Conversas da Atendente Virtual</h3>
          </div>
          <button
            type="button"
            onClick={onRefreshBootstrap}
            className="text-xs font-semibold text-[#1351B4] hover:underline"
          >
            Atualizar
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[340px]">
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {conversations.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">Nenhuma conversa registrada ainda.</p>
            ) : (
              conversations.map((c) => {
                const last = c.messages[c.messages.length - 1];
                const active = activeConv?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveConvId(c.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-[#1351B4]/8' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0B2D5B] truncate">{c.customerName}</p>
                      <span className="text-[11px] text-slate-400 capitalize">{c.channel}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">{c.phone}</p>
                    {last && <p className="text-xs text-slate-600 line-clamp-1 mt-1">{last.text}</p>}
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-8 flex flex-col max-h-[420px]">
            {activeConv ? (
              <>
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#EFEAE2]/50">
                  {activeConv.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.sender === 'customer' ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-lg px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap shadow-sm ${
                          m.sender === 'customer'
                            ? 'bg-white border border-slate-200 text-slate-800'
                            : m.sender === 'agent'
                            ? 'bg-[#0B2D5B] text-white'
                            : 'bg-[#DCF8C6] border border-[#C6E5AF] text-slate-900'
                        }`}
                      >
                        <p className="text-[10px] opacity-70 mb-0.5 font-medium">
                          {m.sender === 'customer'
                            ? activeConv.customerName
                            : m.sender === 'agent'
                            ? 'Gestor (Manual)'
                            : draft.assistantName}{' '}
                          · {formatDateBR(m.at)}
                        </p>
                        {m.text}
                        {m.createdOrderCode && (
                          <p className="mt-1.5 pt-1 border-t border-black/10 font-semibold text-emerald-800">
                            Pedido criado: {m.createdOrderCode}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={handleSendManualReply}
                  className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Responder ${activeConv.customerName} via Evolution API...`}
                    className="flex-1 min-w-0 border border-slate-300 rounded-lg px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16A34A] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                  >
                    {sendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Enviar
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-500">
                Selecione uma conversa à esquerda para visualizar o histórico ou responder.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Assistant Config & Status Templates */}
      <form onSubmit={handleSaveConfig} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0B2D5B]">Configuração da Atendente Virtual e Templates</h3>
            <p className="text-xs text-slate-500">
              Use as variáveis <code className="font-mono">{'{{cliente}}'}</code>,{' '}
              <code className="font-mono">{'{{pedido}}'}</code>, <code className="font-mono">{'{{status}}'}</code>,{' '}
              <code className="font-mono">{'{{total}}'}</code>, <code className="font-mono">{'{{endereco}}'}</code> e{' '}
              <code className="font-mono">{'{{horario}}'}</code>.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-xs font-semibold whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Salvar configurações
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nome da atendente</label>
            <input
              type="text"
              value={draft.assistantName}
              onChange={(e) => setDraft({ ...draft, assistantName: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col justify-center gap-2 pt-3 sm:pt-5">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.autoCreateOrders}
                onChange={(e) => setDraft({ ...draft, autoCreateOrders: e.target.checked })}
              />
              Permitir anotar pedidos automaticamente pelo WhatsApp
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={draft.autoNotifyOnStatusChange}
                onChange={(e) => setDraft({ ...draft, autoNotifyOnStatusChange: e.target.checked })}
              />
              Marcar envio automático ao atualizar status de pedidos
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Mensagem inicial de boas-vindas</label>
          <textarea
            rows={2}
            value={draft.greetingMessage}
            onChange={(e) => setDraft({ ...draft, greetingMessage: e.target.value })}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Instruções de atendimento e vendas (prompt da IA)
          </label>
          <textarea
            rows={2}
            value={draft.toneInstructions}
            onChange={(e) => setDraft({ ...draft, toneInstructions: e.target.value })}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
          {STATUS_KEYS.map((st) => (
            <div key={st}>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Template: {ORDER_STATUS_LABELS[st]}
              </label>
              <textarea
                rows={2}
                value={draft.statusTemplates[st]}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    statusTemplates: { ...draft.statusTemplates, [st]: e.target.value },
                  })
                }
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs"
              />
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}
