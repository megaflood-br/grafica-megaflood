import type { EvolutionStatusInfo, Order, OrderStatus, StoreSettings, WhatsAppConfig } from '../src/types.ts';
import { ORDER_STATUS_LABELS } from '../src/types.ts';
import { formatBRL } from '../src/lib/pricing.ts';

function getEvolutionEnv() {
  const baseUrl = (process.env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.EVOLUTION_API_KEY || '').trim();
  const instanceName = (process.env.EVOLUTION_INSTANCE_NAME || '').trim();
  const webhookSecret = (process.env.EVOLUTION_WEBHOOK_SECRET || '').trim();
  return { baseUrl, apiKey, instanceName, webhookSecret };
}

function validateEvolutionBaseUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.hostname === '169.254.169.254') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getEvolutionStatusInfo(): EvolutionStatusInfo {
  const { baseUrl, apiKey, instanceName, webhookSecret } = getEvolutionEnv();
  const hasUrl = Boolean(baseUrl && validateEvolutionBaseUrl(baseUrl));
  const hasApiKey = Boolean(apiKey);
  const hasInstanceName = Boolean(instanceName);
  const masked = instanceName
    ? instanceName.length <= 4
      ? instanceName
      : `${instanceName.slice(0, 2)}***${instanceName.slice(-2)}`
    : '';
  return {
    configured: hasUrl && hasApiKey && hasInstanceName,
    hasUrl,
    hasApiKey,
    hasInstanceName,
    hasWebhookSecret: Boolean(webhookSecret),
    instanceNameMasked: masked,
    webhookPath: '/api/whatsapp/webhook',
  };
}

export function formatPickupAddress(settings: StoreSettings): string {
  const a = settings.pickupAddress;
  const line1 = [a.street, a.number].filter(Boolean).join(', ');
  const line2 = [a.complement, a.neighborhood].filter(Boolean).join(' - ');
  const line3 = [a.city, a.state].filter(Boolean).join('/');
  return [line1, line2, line3, a.zipCode ? `CEP ${a.zipCode}` : ''].filter(Boolean).join(', ');
}

export function formatStatusMessage(
  order: Order,
  status: OrderStatus,
  config: WhatsAppConfig,
  settings: StoreSettings
): string {
  const template =
    config.statusTemplates[status] ||
    'Olá, {{cliente}}! Seu pedido {{pedido}} foi atualizado para: {{status}}.';
  return template
    .replaceAll('{{cliente}}', order.customerName)
    .replaceAll('{{pedido}}', order.code)
    .replaceAll('{{status}}', ORDER_STATUS_LABELS[status])
    .replaceAll('{{total}}', formatBRL(order.total))
    .replaceAll('{{endereco}}', formatPickupAddress(settings))
    .replaceAll('{{horario}}', `${settings.hours.weekdays} | ${settings.hours.saturday}`);
}

export async function checkEvolutionConnection(): Promise<{
  connected: boolean;
  message: string;
  state?: string;
}> {
  const { baseUrl, apiKey, instanceName } = getEvolutionEnv();
  if (!baseUrl || !apiKey || !instanceName) {
    return {
      connected: false,
      message:
        'Configure EVOLUTION_API_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE_NAME no painel Settings > Secrets para ativar o envio real.',
    };
  }
  const safeBase = validateEvolutionBaseUrl(baseUrl);
  if (!safeBase) {
    return { connected: false, message: 'EVOLUTION_API_URL inválida. Use https:// ou http://.' };
  }

  try {
    const endpoint = `${safeBase.origin}${safeBase.pathname.replace(/\/+$/, '')}/instance/connectionState/${encodeURIComponent(instanceName)}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        connected: false,
        message: `Evolution API respondeu HTTP ${res.status}. Verifique a instância e a chave.`,
      };
    }
    const json = (await res.json()) as { instance?: { state?: string }; state?: string };
    const state = json.instance?.state || json.state || 'unknown';
    return {
      connected: state === 'open',
      state,
      message:
        state === 'open'
          ? 'Instância conectada ao WhatsApp.'
          : `Instância encontrada com status: ${state}. Leia o QR Code no painel da Evolution API.`,
    };
  } catch (err) {
    return {
      connected: false,
      message: `Não foi possível alcançar a Evolution API: ${err instanceof Error ? err.message : 'erro de rede'}`,
    };
  }
}

export async function sendEvolutionTextMessage(
  phoneDigits: string,
  text: string
): Promise<{ delivered: boolean; providerResponse: string }> {
  const { baseUrl, apiKey, instanceName } = getEvolutionEnv();
  if (!baseUrl || !apiKey || !instanceName) {
    return {
      delivered: false,
      providerResponse: 'Evolution API não configurada em Secrets — mensagem registrada apenas no histórico local.',
    };
  }
  const safeBase = validateEvolutionBaseUrl(baseUrl);
  if (!safeBase) {
    return { delivered: false, providerResponse: 'EVOLUTION_API_URL inválida.' };
  }

  const number = phoneDigits.replace(/\D/g, '');
  if (!number) {
    return { delivered: false, providerResponse: 'Telefone inválido.' };
  }

  try {
    const endpoint = `${safeBase.origin}${safeBase.pathname.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(instanceName)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({
        number,
        text,
        delay: 400,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        delivered: false,
        providerResponse: `Evolution API HTTP ${res.status}: ${errText.slice(0, 180)}`,
      };
    }

    return { delivered: true, providerResponse: 'Enviado via Evolution API' };
  } catch (err) {
    return {
      delivered: false,
      providerResponse: `Falha de conexão com Evolution API: ${err instanceof Error ? err.message : 'erro'}`,
    };
  }
}
