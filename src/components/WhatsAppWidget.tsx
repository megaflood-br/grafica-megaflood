import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X, CheckCircle2, Loader2 } from 'lucide-react';
import { formatBRL } from '../lib/pricing';

interface ChatItem {
  id: string;
  sender: 'customer' | 'assistant';
  text: string;
  createdOrderCode?: string;
  createdOrderTotal?: number;
}

interface WhatsAppWidgetProps {
  open: boolean;
  onClose: () => void;
  assistantName: string;
  greetingMessage: string;
  storeName: string;
  initialPrompt?: string;
  onOrderCreated?: (code: string) => void;
}

export function WhatsAppWidget({
  open,
  onClose,
  assistantName,
  greetingMessage,
  storeName,
  initialPrompt,
  onOrderCreated,
}: WhatsAppWidgetProps) {
  const [messages, setMessages] = useState<ChatItem[]>([
    { id: 'welcome', sender: 'assistant', text: greetingMessage },
  ]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && initialPrompt) {
      setInput(initialPrompt);
    }
  }, [open, initialPrompt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!open) return null;

  async function handleSend(textToSend?: string) {
    const clean = (textToSend ?? input).trim();
    if (!clean || sending) return;
    setError(null);
    setInput('');
    const userMsg: ChatItem = { id: `u-${Date.now()}`, sender: 'customer', text: clean };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    try {
      const res = await fetch('/api/whatsapp/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          customerName: customerName.trim() || 'Cliente do Site',
          phone: customerPhone.trim() || '5511999990001',
        }),
      });
      const json = (await res.json()) as {
        replyText?: string;
        error?: string;
        createdOrder?: { code: string; total: number; status: string } | null;
      };
      if (!res.ok) {
        setError(json.error || 'Não foi possível responder agora.');
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: json.replyText || 'Como posso ajudar com seu orçamento?',
          createdOrderCode: json.createdOrder?.code,
          createdOrderTotal: json.createdOrder?.total,
        },
      ]);
      if (json.createdOrder?.code && onOrderCreated) {
        onOrderCreated(json.createdOrder.code);
      }
    } catch {
      setError('Sem conexão com o servidor. Tente novamente.');
    } finally {
      setSending(false);
    }
  }

  const quickPrompts = [
    'Quanto sai 1000 cartões de visita?',
    'Qual o endereço de retirada e horário?',
    'Quais formas de pagamento vocês aceitam?',
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-end sm:p-6 bg-slate-950/35 backdrop-blur-[1px]">
      <div
        className="w-full sm:w-[420px] h-[88vh] sm:h-[620px] bg-white sm:rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        role="dialog"
        aria-label={`Atendimento virtual ${storeName}`}
      >
        {/* Header */}
        <div className="bg-[#0B2D5B] text-white px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#25D366]/20 border border-[#25D366]/40 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5 text-[#4ADE80]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">{assistantName}</h2>
              <p className="text-xs text-blue-100/80 truncate">Atendimento WhatsApp · Orçamentos e Pedidos</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-blue-100 hover:bg-white/10 transition-colors shrink-0"
            aria-label="Fechar atendimento"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Optional client identity strip */}
        <div className="px-4 py-2.5 bg-[#F6F8FB] border-b border-slate-200 grid grid-cols-2 gap-2">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Seu nome (opcional)"
            className="text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 placeholder:text-slate-400"
          />
          <input
            type="tel"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="WhatsApp (DDD)"
            className="text-xs bg-white border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-900 placeholder:text-slate-400 tabular-nums"
          />
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#EFEAE2]/55">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.sender === 'customer' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap shadow-sm ${
                  m.sender === 'customer'
                    ? 'bg-[#DCF8C6] text-slate-900 border border-[#C6E5AF]'
                    : 'bg-white text-slate-800 border border-slate-200/80'
                }`}
              >
                {m.text}
                {m.createdOrderCode && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200 flex items-center gap-2 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Pedido {m.createdOrderCode} registrado
                      {m.createdOrderTotal ? ` · ${formatBRL(m.createdOrderTotal)}` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1351B4]" />
                Calculando orçamento...
              </div>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-xs">
              {error}
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Quick prompts */}
        {messages.length <= 2 && (
          <div className="px-4 py-2 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => handleSend(qp)}
                className="text-xs px-2.5 py-1.5 rounded-md border border-slate-200 text-[#0B2D5B] hover:bg-[#F6F8FB] whitespace-nowrap shrink-0 transition-colors"
              >
                {qp}
              </button>
            ))}
          </div>
        )}

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pergunte preços, prazos ou feche um pedido..."
            className="flex-1 min-w-0 text-sm bg-[#F6F8FB] border border-slate-200 rounded-lg px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:bg-white transition-colors"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="p-2.5 rounded-lg bg-[#1351B4] text-white hover:bg-[#0F4296] disabled:opacity-50 transition-colors shrink-0"
            aria-label="Enviar mensagem"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
