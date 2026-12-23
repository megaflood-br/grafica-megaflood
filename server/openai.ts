import type {
  AppData,
  Order,
  Product,
  ProductCategory,
  WhatsAppMessage,
} from '../src/types.ts';
import { formatBRL, formatTierVariationLabel, getTierSalePrice } from '../src/lib/pricing.ts';
import { formatPickupAddress } from './evolution.ts';

const DEFAULT_OPENAI_CHAT_MODEL = 'gpt-6-luna';
const DEFAULT_OPENAI_IMAGE_MODEL = 'gpt-image-2.6-flare';
const FALLBACK_OPENAI_IMAGE_MODELS = [
  'gpt-image-2.6-flare',
  'gpt-image-2.5-flare',
  'gpt-image-2.6-sunburst',
  'gpt-image-2.5-sunburst',
];

function getOpenAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY não configurada no ambiente (.env ou Settings > Secrets).');
  }
  const chatModel = process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_CHAT_MODEL;
  const imageModel = process.env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_OPENAI_IMAGE_MODEL;
  const baseUrl = (process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  return { apiKey, chatModel, imageModel, baseUrl };
}

export function isOpenAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function shouldUseOpenAI(): boolean {
  const pref = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (pref === 'openai') return true;
  if (pref === 'gemini') return false;
  return isOpenAIConfigured();
}

export function extractOpenAIErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('401') || lower.includes('invalid_api_key') || lower.includes('incorrect api key')) {
    return {
      status: 401,
      message: 'A chave OPENAI_API_KEY está inválida ou expirada. Confira no .env da VPS ou em Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('insufficient_quota') || lower.includes('rate limit')) {
    return {
      status: 429,
      message: 'Cota ou limite da OpenAI atingido. Verifique o saldo de billing em platform.openai.com.',
    };
  }
  if (lower.includes('must be verified') || lower.includes('organization verification')) {
    return {
      status: 403,
      message:
        'A OpenAI exige verificação da organização para gerar imagens. Conclua em platform.openai.com/settings/organization/general.',
    };
  }
  if (lower.includes('does not exist') || lower.includes('model_not_found')) {
    return {
      status: 400,
      message: `Modelo OpenAI indisponível nesta conta: ${raw.slice(0, 200)}. Ajuste OPENAI_IMAGE_MODEL/OPENAI_MODEL no .env.`,
    };
  }
  if (lower.includes('não configurada')) {
    return { status: 400, message: raw };
  }
  return { status: 500, message: `Erro ao consultar a OpenAI: ${raw.slice(0, 240)}` };
}

async function callOpenAIChat(params: {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<string> {
  const { apiKey, chatModel, baseUrl } = getOpenAIConfig();

  const body: Record<string, unknown> = {
    model: chatModel,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
    temperature: params.temperature ?? 0.5,
  };
  if (chatModel.startsWith('gpt-6')) {
    body.reasoning_effort = 'none';
  }
  if (params.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string; code?: string };
  };

  if (!res.ok) {
    const errMsg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`[OpenAI ${res.status}] ${errMsg}`);
  }

  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('A OpenAI não retornou conteúdo.');
  }
  return text;
}

export async function generateOpenAIProductCopy(input: {
  name: string;
  category: ProductCategory;
  paper?: string;
  colors?: string;
  finishing?: string;
  size?: string;
}): Promise<{ shortDescription: string; description: string }> {
  const prompt = [
    `Crie uma descrição comercial persuasiva em português do Brasil (estilo FuturaIM / gráfica online profissional) para o seguinte produto:`,
    `Nome: ${input.name}`,
    `Categoria: ${input.category}`,
    input.paper ? `Papel/Material: ${input.paper}` : '',
    input.colors ? `Cores: ${input.colors}` : '',
    input.finishing ? `Acabamento: ${input.finishing}` : '',
    input.size ? `Tamanho: ${input.size}` : '',
    `Responda em JSON com as chaves exatas "shortDescription" (máximo 110 caracteres) e "description" (2 a 3 frases objetivas destacando qualidade, acabamento e casos de uso).`,
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callOpenAIChat({
    systemPrompt: 'Você é um redator sênior de e-commerce para gráficas brasileiras. Responda apenas JSON válido.',
    userPrompt: prompt,
    jsonMode: true,
    temperature: 0.6,
  });

  const parsed = JSON.parse(raw) as { shortDescription?: string; description?: string };
  return {
    shortDescription: (parsed.shortDescription || '').slice(0, 160),
    description: (parsed.description || '').slice(0, 1200),
  };
}

function isModelUnavailableError(status: number, message: string): boolean {
  const lower = message.toLowerCase();
  return (
    status === 404 ||
    lower.includes('does not exist') ||
    lower.includes('model_not_found') ||
    lower.includes('has been deprecated') ||
    lower.includes('has been shut down') ||
    lower.includes('retired')
  );
}

export async function generateOpenAIProductImage(input: {
  name: string;
  category: ProductCategory;
  paper?: string;
  finishing?: string;
  size?: string;
}): Promise<{ imageUrl: string }> {
  const { apiKey, imageModel, baseUrl } = getOpenAIConfig();
  const prompt = `Studio commercial product photography of ${input.name} (${input.category}), material ${input.paper || 'premium coated print stock'}, finishing ${input.finishing || 'sharp professional finish'}, size ${input.size || 'standard print format'}. Arranged cleanly on a minimalist bright cool-gray seamless studio surface, subtle navy blue and warm orange brand accents in the printed artwork, crisp soft diffused lighting, shallow depth of field, e-commerce print shop catalog photography. No floating UI, no watermarks.`;

  const candidates = Array.from(
    new Set([
      ...(imageModel === 'gpt-image-1' ? [] : [imageModel]),
      ...FALLBACK_OPENAI_IMAGE_MODELS,
      imageModel,
    ])
  );

  let lastError: Error | null = null;

  for (const model of candidates) {
    const body: Record<string, unknown> = {
      model,
      prompt,
      size: model.startsWith('gpt-image') ? '1536x1024' : '1024x1024',
    };
    if (model.startsWith('dall-e')) {
      body.response_format = 'b64_json';
    }

    const res = await fetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as {
      data?: Array<{ b64_json?: string; url?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      lastError = new Error(`[OpenAI ${res.status}] ${errMsg}`);
      if (isModelUnavailableError(res.status, errMsg)) {
        continue;
      }
      throw lastError;
    }

    const first = data?.data?.[0];
    if (first?.b64_json) {
      return { imageUrl: `data:image/png;base64,${first.b64_json}` };
    }
    if (first?.url) {
      return { imageUrl: first.url };
    }
    throw new Error('A OpenAI não retornou dados da imagem.');
  }

  throw lastError || new Error('Nenhum modelo de imagem da OpenAI está disponível nesta conta.');
}

function buildCompactCatalogContext(products: Product[], data: AppData, queryText: string): string {
  const active = products.filter((p) => p.active);
  const tokens = queryText
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9áàâãéêíóôõúç]/gi, ''))
    .filter((t) => t.length >= 3);

  const scored = active.map((p) => {
    const haystack = `${p.sku} ${p.name} ${p.category} ${p.specs.paper}`.toLowerCase();
    let score = p.featured ? 1 : 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) score += 3;
    }
    return { p, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .slice(0, 60)
    .map(({ p }) => {
      const tiersText = p.tiers
        .map((t) => {
          const v = formatTierVariationLabel(t);
          return `${t.quantity}un${v ? ` [${v}]` : ''} = ${formatBRL(getTierSalePrice(t.costPrice, p, data.margins))}`;
        })
        .join(' | ');
      return `- SKU: ${p.sku} | ${p.name} (${p.category}) | ${p.specs.paper}, ${p.specs.colors}, ${p.specs.finishing}, ${p.specs.size}, prazo ${p.specs.productionDays} | Valores: ${tiersText}`;
    })
    .join('\n');
}

export async function generateOpenAIVirtualAttendantReply(
  data: AppData,
  history: WhatsAppMessage[],
  incomingText: string,
  customerName: string,
  customerPhone: string
): Promise<{
  replyText: string;
  createOrder: {
    shouldCreate: boolean;
    customerName?: string;
    productSku?: string;
    quantity?: number;
    deliveryMethod?: 'retirada' | 'entrega';
    deliveryAddress?: string;
    paymentMethod?: string;
    notes?: string;
  };
}> {
  const catalogContext = buildCompactCatalogContext(data.products, data, incomingText);
  const paymentList = data.settings.paymentMethods
    .filter((m) => m.enabled)
    .map((m) => m.name)
    .join(', ');

  const systemPrompt = [
    `Você é ${data.whatsappConfig.assistantName}, atendente virtual oficial da ${data.settings.storeName} no WhatsApp.`,
    data.whatsappConfig.toneInstructions,
    `Endereço de retirada: ${formatPickupAddress(data.settings)} (Ref: ${data.settings.pickupAddress.reference}).`,
    `Horário de funcionamento: ${data.settings.hours.weekdays}; ${data.settings.hours.saturday}; ${data.settings.hours.sunday}.`,
    `Formas de pagamento aceitas: ${paymentList}.`,
    `Taxa de entrega: ${formatBRL(data.settings.deliveryFee)} (grátis acima de ${formatBRL(data.settings.freeDeliveryAbove)}).`,
    `Telefone da loja: ${data.settings.phone}.`,
    `Catálogo atual com preços já calculados com margem:\n${catalogContext}`,
    `REGRAS IMPORTANTES:`,
    `1. Responda sempre em português natural, objetivo e cordial para leitura no WhatsApp.`,
    `2. Informe sempre os valores EXATOS listados acima. Nunca invente produtos ou preços fora da tabela.`,
    `3. Retorne SOMENTE um objeto JSON válido no formato:`,
    `{"replyText": "texto", "createOrder": {"shouldCreate": boolean, "customerName": string, "productSku": string, "quantity": number, "deliveryMethod": "retirada" | "entrega", "deliveryAddress": string, "paymentMethod": string, "notes": string}}`,
    `4. Defina createOrder.shouldCreate = true apenas se o cliente confirmar explicitamente que deseja fechar o pedido indicando produto/SKU e quantidade.`,
    `5. Se autoCreateOrders estiver DESATIVADO (${data.whatsappConfig.autoCreateOrders ? 'ATIVADO' : 'DESATIVADO'}), mantenha createOrder.shouldCreate = false.`,
    `Cliente atual: ${customerName} (${customerPhone}).`,
  ].join('\n\n');

  const recentHistory = history
    .slice(-10)
    .map((m) => `${m.sender === 'customer' ? 'Cliente' : 'Atendente'}: ${m.text}`)
    .join('\n');

  const userPrompt = recentHistory
    ? `Histórico recente:\n${recentHistory}\n\nNova mensagem do cliente:\n${incomingText}`
    : `Mensagem do cliente:\n${incomingText}`;

  const raw = await callOpenAIChat({
    systemPrompt,
    userPrompt,
    jsonMode: true,
    temperature: 0.4,
  });

  const parsed = JSON.parse(raw) as {
    replyText?: string;
    createOrder?: {
      shouldCreate?: boolean;
      customerName?: string;
      productSku?: string;
      quantity?: number;
      deliveryMethod?: string;
      deliveryAddress?: string;
      paymentMethod?: string;
      notes?: string;
    };
  };

  return {
    replyText: parsed.replyText || data.whatsappConfig.greetingMessage,
    createOrder: {
      shouldCreate: Boolean(parsed.createOrder?.shouldCreate && data.whatsappConfig.autoCreateOrders),
      customerName: parsed.createOrder?.customerName,
      productSku: parsed.createOrder?.productSku,
      quantity: parsed.createOrder?.quantity,
      deliveryMethod: parsed.createOrder?.deliveryMethod === 'entrega' ? 'entrega' : 'retirada',
      deliveryAddress: parsed.createOrder?.deliveryAddress,
      paymentMethod: parsed.createOrder?.paymentMethod,
      notes: parsed.createOrder?.notes,
    },
  };
}

export async function generateOpenAISalesReportInsights(
  orders: Order[],
  products: Product[]
): Promise<string> {
  const activeOrders = orders.filter((o) => o.status !== 'cancelado');
  const revenue = activeOrders.reduce((acc, o) => acc + o.total, 0);
  const cost = activeOrders.reduce((acc, o) => acc + o.totalCost, 0);
  const profit = activeOrders.reduce((acc, o) => acc + o.estimatedProfit, 0);
  const bySource = activeOrders.reduce<Record<string, number>>((acc, o) => {
    acc[o.source] = (acc[o.source] || 0) + 1;
    return acc;
  }, {});

  const productSales: Record<string, { name: string; qty: number; rev: number }> = {};
  for (const o of activeOrders) {
    for (const item of o.items) {
      if (!productSales[item.sku]) {
        productSales[item.sku] = { name: item.name, qty: 0, rev: 0 };
      }
      productSales[item.sku].qty += item.quantity;
      productSales[item.sku].rev += item.unitTotalPrice;
    }
  }

  const prompt = [
    `Gere um resumo executivo curto e prático (3 parágrafos objetivos ou lista curta sem markdown exagerado) para o gestor desta gráfica:`,
    `Total de pedidos válidos: ${activeOrders.length}`,
    `Faturamento: ${formatBRL(revenue)} | Custo FuturaIM: ${formatBRL(cost)} | Lucro estimado: ${formatBRL(profit)}`,
    `Canais de origem: ${JSON.stringify(bySource)}`,
    `Produtos vendidos: ${JSON.stringify(Object.values(productSales).slice(0, 10))}`,
    `Total de produtos ativos no catálogo: ${products.filter((p) => p.active).length}`,
    `Aponte o que está puxando a margem, oportunidades de combo/upsell no WhatsApp e ações recomendadas para a semana.`,
  ].join('\n');

  return callOpenAIChat({
    systemPrompt:
      'Você é um consultor financeiro especialista em gráficas rápidas e revenda FuturaIM no Brasil. Responda em português claro e objetivo.',
    userPrompt: prompt,
    jsonMode: false,
    temperature: 0.4,
  });
}
