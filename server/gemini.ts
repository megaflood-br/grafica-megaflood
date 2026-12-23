import { GoogleGenAI } from '@google/genai';
import type {
  AppData,
  Order,
  Product,
  ProductCategory,
  WhatsAppMessage,
} from '../src/types.ts';
import { formatBRL, formatTierVariationLabel, getTierSalePrice } from '../src/lib/pricing.ts';
import { formatPickupAddress } from './evolution.ts';
import {
  extractOpenAIErrorMessage,
  generateOpenAIProductCopy,
  generateOpenAIProductImage,
  generateOpenAISalesReportInsights,
  generateOpenAIVirtualAttendantReply,
  shouldUseOpenAI,
} from './openai.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no painel Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function extractGeminiErrorMessage(err: unknown): { status: number; message: string } {
  if (shouldUseOpenAI() || (err instanceof Error && err.message.includes('OPENAI'))) {
    return extractOpenAIErrorMessage(err);
  }
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'A chave GEMINI_API_KEY atual não tem permissão para esta operação. Verifique em Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Limite de cota atingido ou o recurso de geração de imagem exige uma chave paga selecionada em Settings > Secrets.',
    };
  }
  if (lower.includes('not configur') || lower.includes('não configurada')) {
    return { status: 400, message: raw };
  }
  return { status: 500, message: `Erro ao consultar a IA: ${raw.slice(0, 220)}` };
}

export async function generateProductCopy(input: {
  name: string;
  category: ProductCategory;
  paper?: string;
  colors?: string;
  finishing?: string;
  size?: string;
}): Promise<{ shortDescription: string; description: string }> {
  if (shouldUseOpenAI()) {
    return generateOpenAIProductCopy(input);
  }
  const ai = getGeminiClient();
  const prompt = [
    `Crie uma descrição comercial persuasiva em português do Brasil (estilo FuturaIM / gráfica online profissional) para o seguinte produto:`,
    `Nome: ${input.name}`,
    `Categoria: ${input.category}`,
    input.paper ? `Papel/Material: ${input.paper}` : '',
    input.colors ? `Cores: ${input.colors}` : '',
    input.finishing ? `Acabamento: ${input.finishing}` : '',
    input.size ? `Tamanho: ${input.size}` : '',
    `Retorne shortDescription (máximo 110 caracteres) e description (2 a 3 frases objetivas destacando qualidade, acabamento e casos de uso).`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction: 'Você é um redator sênior de e-commerce para gráficas brasileiras. Responda apenas JSON válido.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          shortDescription: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['shortDescription', 'description'],
      },
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('A IA não retornou conteúdo para a descrição.');
  }
  const parsed = JSON.parse(text) as { shortDescription?: string; description?: string };
  return {
    shortDescription: (parsed.shortDescription || '').slice(0, 160),
    description: (parsed.description || '').slice(0, 1200),
  };
}

export async function generateProductCatalogImage(input: {
  name: string;
  category: ProductCategory;
  paper?: string;
  finishing?: string;
  size?: string;
}): Promise<{ imageUrl: string }> {
  if (shouldUseOpenAI()) {
    return generateOpenAIProductImage(input);
  }
  const ai = getGeminiClient();
  const prompt = `Studio commercial product photography of ${input.name} (${input.category}), material ${input.paper || 'premium coated print stock'}, finishing ${input.finishing || 'sharp professional finish'}, size ${input.size || 'standard print format'}. Arranged cleanly on a minimalist bright cool-gray seamless studio surface, subtle navy blue and warm orange brand accents in the printed artwork, crisp soft diffused lighting, shallow depth of field, 8k e-commerce print shop catalog photography. No floating UI, no watermarks.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-3.1-flash-lite-image',
    input: prompt,
    response_format: {
      type: 'image',
      aspect_ratio: '4:3',
    },
    store: false,
  });

  const img = interaction.output_image;
  if (!img?.data) {
    throw new Error('O modelo de imagem não retornou dados.');
  }
  const mimeType = img.mime_type || 'image/png';
  return { imageUrl: `data:${mimeType};base64,${img.data}` };
}

export interface AttendantResponse {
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
}

function buildCatalogContext(products: Product[], data: AppData): string {
  return products
    .filter((p) => p.active)
    .map((p) => {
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

export async function generateVirtualAttendantReply(
  data: AppData,
  history: WhatsAppMessage[],
  incomingText: string,
  customerName: string,
  customerPhone: string
): Promise<AttendantResponse> {
  if (shouldUseOpenAI()) {
    return generateOpenAIVirtualAttendantReply(data, history, incomingText, customerName, customerPhone);
  }
  const ai = getGeminiClient();
  const catalogContext = buildCatalogContext(data.products, data);
  const paymentList = data.settings.paymentMethods
    .filter((m) => m.enabled)
    .map((m) => m.name)
    .join(', ');

  const systemInstruction = [
    `Você é ${data.whatsappConfig.assistantName}, atendente virtual oficial da ${data.settings.storeName} no WhatsApp.`,
    data.whatsappConfig.toneInstructions,
    `Endereço de retirada: ${formatPickupAddress(data.settings)} (Ref: ${data.settings.pickupAddress.reference}).`,
    `Horário de funcionamento: ${data.settings.hours.weekdays}; ${data.settings.hours.saturday}; ${data.settings.hours.sunday}.`,
    `Formas de pagamento aceitas: ${paymentList}.`,
    `Taxa de entrega: ${formatBRL(data.settings.deliveryFee)} (grátis acima de ${formatBRL(data.settings.freeDeliveryAbove)}).`,
    `Telefone da loja: ${data.settings.phone}.`,
    `Catálogo atual com preços já calculados com margem:\n${catalogContext}`,
    `REGRAS IMPORTANTES:`,
    `1. Responda sempre em português natural, objetivo e cordial para leitura no WhatsApp (pode usar quebras de linha curtas).`,
    `2. Informe sempre os valores EXATOS listados acima. Nunca invente produtos ou preços fora da tabela.`,
    `3. Se o cliente confirmar explicitamente que quer fechar/anotar um pedido (ex: "pode fechar", "quero pedir", "anota pra mim", "vou levar") especificando um produto/SKU e tiragem, preencha createOrder.shouldCreate = true com os dados extraídos.`,
    `4. Se o cliente ainda estiver apenas perguntando preço ou tirando dúvidas, mantenha createOrder.shouldCreate = false.`,
    `5. Se autoCreateOrders estiver desativado (${data.whatsappConfig.autoCreateOrders ? 'ATIVADO' : 'DESATIVADO'}), mantenha createOrder.shouldCreate = false e peça para confirmar com a equipe humana.`,
    `Cliente atual: ${customerName} (${customerPhone}).`,
  ].join('\n\n');

  const recentHistory = history
    .slice(-10)
    .map((m) => `${m.sender === 'customer' ? 'Cliente' : 'Atendente'}: ${m.text}`)
    .join('\n');

  const userPrompt = recentHistory
    ? `Histórico recente:\n${recentHistory}\n\nNova mensagem do cliente:\n${incomingText}`
    : `Mensagem do cliente:\n${incomingText}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: userPrompt,
    system_instruction: systemInstruction,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          replyText: { type: 'string' },
          createOrder: {
            type: 'object',
            properties: {
              shouldCreate: { type: 'boolean' },
              customerName: { type: 'string' },
              productSku: { type: 'string' },
              quantity: { type: 'number' },
              deliveryMethod: { type: 'string' },
              deliveryAddress: { type: 'string' },
              paymentMethod: { type: 'string' },
              notes: { type: 'string' },
            },
            required: ['shouldCreate'],
          },
        },
        required: ['replyText', 'createOrder'],
      },
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('A atendente virtual não retornou resposta.');
  }
  const parsed = JSON.parse(text) as AttendantResponse;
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

export async function generateSalesReportInsights(orders: Order[], products: Product[]): Promise<string> {
  if (shouldUseOpenAI()) {
    return generateOpenAISalesReportInsights(orders, products);
  }
  const ai = getGeminiClient();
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

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction:
      'Você é um consultor financeiro especialista em gráficas rápidas e revenda FuturaIM no Brasil. Responda em português claro e objetivo.',
    store: false,
  });

  return interaction.output_text?.trim() || 'Não foi possível gerar a análise no momento.';
}
