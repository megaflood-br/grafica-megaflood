import { useState } from 'react';
import { Save, Plus, Trash2, Loader2 } from 'lucide-react';
import type { PaymentMethod, StoreSettings } from '../../types';

interface StoreSettingsManagerProps {
  settings: StoreSettings;
  authToken: string;
  onSettingsUpdated: (settings: StoreSettings) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function StoreSettingsManager({
  settings,
  authToken,
  onSettingsUpdated,
  onToast,
}: StoreSettingsManagerProps) {
  const [draft, setDraft] = useState<StoreSettings>(structuredClone(settings));
  const [saving, setSaving] = useState(false);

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
      onToast('Configurações da loja atualizadas na vitrine e no WhatsApp!');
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
          <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Configurações da Loja</h2>
          <p className="text-sm text-slate-600 mt-1">
            Endereço de retirada, telefone, horário de funcionamento e formas de pagamento exibidos no site e informados pela atendente virtual.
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

      {/* Brand & Contacts */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-bold text-[#0B2D5B]">Identidade e Contatos</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nome da gráfica</label>
            <input
              type="text"
              required
              value={draft.storeName}
              onChange={(e) => setDraft({ ...draft, storeName: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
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
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Frase principal da capa (Hero)</label>
          <input
            type="text"
            value={draft.tagline}
            onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-2 border-t border-slate-100">
          <div className="sm:col-span-9">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Faixa de aviso no topo do site</label>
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
    </form>
  );
}
