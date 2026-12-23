import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AppData,
  MarginSettings,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  ProductCategory,
  StoreSettings,
  WhatsAppConfig,
  WhatsAppConversation,
  WhatsAppMessage,
} from './src/types.ts';
import { ORDER_STATUS_LABELS, PRODUCT_CATEGORIES } from './src/types.ts';
import { formatBRL, formatTierVariationLabel, getTierSalePrice } from './src/lib/pricing.ts';
import {
  claimAdminPasscode,
  getAdminMode,
  getData,
  issueAdminToken,
  nextOrderCode,
  normalizePhoneBR,
  sanitizeImageUrl,
  updateData,
  verifyAdminPasscode,
  verifyAdminToken,
} from './server/store.ts';
import {
  checkEvolutionConnection,
  formatStatusMessage,
  getEvolutionStatusInfo,
  sendEvolutionTextMessage,
} from './server/evolution.ts';
import {
  extractGeminiErrorMessage,
  generateProductCatalogImage,
  generateProductCopy,
  generateSalesReportInsights,
  generateVirtualAttendantReply,
} from './server/gemini.ts';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Acesso administrativo necessário. Faça login no painel.' });
    return;
  }
  next();
}

function sanitizePublicCatalog(data: AppData) {
  if (data.settings.maintenanceMode) {
    return {
      products: [],
      settings: data.settings,
      assistantName: data.whatsappConfig.assistantName,
      greetingMessage: data.whatsappConfig.greetingMessage,
    };
  }
  const products = data.products
    .filter((p) => p.active)
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      shortDescription: p.shortDescription,
      description: p.description,
      imageUrl: p.imageUrl,
      specs: p.specs,
      featured: p.featured,
      active: p.active,
      updatedAt: p.updatedAt,
      // Omit costPrice from public storefront payload
      tiers: p.tiers
        .map((t) => {
          const salePrice = getTierSalePrice(t.costPrice, p, data.margins);
          return {
            id: t.id,
            quantity: t.quantity,
            salePrice,
            colors: t.colors,
            finishing: t.finishing,
            paper: t.paper,
            size: t.size,
            productionDays: t.productionDays,
            label: t.label,
            sku: t.sku,
          };
        })
        .sort((a, b) => a.quantity - b.quantity || a.salePrice - b.salePrice),
    }));

  return {
    products,
    settings: data.settings,
    assistantName: data.whatsappConfig.assistantName,
    greetingMessage: data.whatsappConfig.greetingMessage,
  };
}

function verifyWebhookSecret(req: Request): boolean {
  const configured = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!configured) return true;
  const supplied = String(req.headers['x-webhook-secret'] || req.headers['apikey'] || '').trim();
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface TierMatchCriteria {
  tierId?: string;
  colors?: string;
  finishing?: string;
  paper?: string;
  size?: string;
  label?: string;
}

function normAttr(val: string | undefined): string {
  return (val || '').trim().toLowerCase();
}

function findBestTier(product: Product, desiredQty: number, criteria?: TierMatchCriteria) {
  if (!product.tiers.length) return null;

  if (criteria?.tierId) {
    const byId = product.tiers.find((t) => t.id && t.id === criteria.tierId);
    if (byId) return byId;
  }

  const hasCriteria = Boolean(
    criteria && (criteria.colors || criteria.finishing || criteria.paper || criteria.size || criteria.label)
  );
  if (hasCriteria && criteria) {
    const matchVariation = product.tiers.filter((t) => {
      if (criteria.colors && normAttr(t.colors || product.specs.colors) !== normAttr(criteria.colors)) {
        return false;
      }
      if (
        criteria.finishing &&
        normAttr(t.finishing || product.specs.finishing) !== normAttr(criteria.finishing)
      ) {
        return false;
      }
      if (criteria.paper && normAttr(t.paper || product.specs.paper) !== normAttr(criteria.paper)) {
        return false;
      }
      if (criteria.size && normAttr(t.size || product.specs.size) !== normAttr(criteria.size)) {
        return false;
      }
      if (criteria.label && normAttr(t.label) !== normAttr(criteria.label)) {
        return false;
      }
      return true;
    });
    if (matchVariation.length > 0) {
      const exactVarQty = matchVariation.find((t) => t.quantity === desiredQty);
      if (exactVarQty) return exactVarQty;
      let closestVar = matchVariation[0];
      for (const t of matchVariation) {
        if (Math.abs(t.quantity - desiredQty) < Math.abs(closestVar.quantity - desiredQty)) {
          closestVar = t;
        }
      }
      return closestVar;
    }
  }

  const sorted = [...product.tiers].sort((a, b) => a.quantity - b.quantity);
  const exact = sorted.find((t) => t.quantity === desiredQty);
  if (exact) return exact;
  let closest = sorted[0];
  for (const t of sorted) {
    if (Math.abs(t.quantity - desiredQty) < Math.abs(closest.quantity - desiredQty)) {
      closest = t;
    }
  }
  return closest;
}

function buildOrderFromAttendant(
  data: AppData,
  params: {
    customerName: string;
    customerPhone: string;
    productSku?: string;
    quantity?: number;
    deliveryMethod: 'retirada' | 'entrega';
    deliveryAddress?: string;
    paymentMethod?: string;
    notes?: string;
  }
): Order | null {
  if (!params.productSku) return null;
  const skuUpper = params.productSku.trim().toUpperCase();
  const product = data.products.find(
    (p) => p.active && (p.sku.toUpperCase() === skuUpper || p.name.toLowerCase().includes(skuUpper.toLowerCase()))
  );
  if (!product) return null;
  const tier = findBestTier(product, params.quantity || product.tiers[0]?.quantity || 1);
  if (!tier) return null;

  const salePrice = getTierSalePrice(tier.costPrice, product, data.margins);
  const deliveryFee =
    params.deliveryMethod === 'entrega' && salePrice < data.settings.freeDeliveryAbove
      ? data.settings.deliveryFee
      : 0;
  const total = Math.round((salePrice + deliveryFee) * 100) / 100;
  const nowIso = new Date().toISOString();
  const defaultPayment =
    data.settings.paymentMethods.find((m) => m.enabled)?.name || 'PIX (Aprovação Imediata)';

  const order: Order = {
    id: `ord-${crypto.randomUUID().slice(0, 8)}`,
    code: nextOrderCode(data),
    customerName: params.customerName || 'Cliente WhatsApp',
    customerPhone: params.customerPhone,
    deliveryMethod: params.deliveryMethod,
    deliveryAddress: params.deliveryMethod === 'entrega' ? params.deliveryAddress : undefined,
    paymentMethod: params.paymentMethod || defaultPayment,
    items: [
      {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: tier.quantity,
        costPrice: tier.costPrice,
        unitTotalPrice: salePrice,
        artworkNote: params.notes || 'Aguardando envio da arte pelo WhatsApp',
      },
    ],
    subtotal: salePrice,
    deliveryFee,
    total,
    totalCost: tier.costPrice,
    estimatedProfit: Math.round((salePrice - tier.costPrice) * 100) / 100,
    status: 'aguardando_pagamento',
    source: 'whatsapp',
    notes: params.notes || 'Pedido anotado automaticamente pela atendente virtual.',
    createdAt: nowIso,
    updatedAt: nowIso,
    history: [
      {
        status: 'aguardando_pagamento',
        at: nowIso,
        note: 'Registrado pela atendente virtual no WhatsApp.',
        whatsappNotified: true,
      },
    ],
  };
  return order;
}

function upsertConversationMessage(
  phone: string,
  customerName: string,
  channel: 'evolution' | 'simulator',
  newMessages: WhatsAppMessage[]
): WhatsAppConversation {
  const digits = normalizePhoneBR(phone) || phone || '5511999990000';
  let result!: WhatsAppConversation;

  updateData((curr) => {
    const existingIdx = curr.conversations.findIndex((c) => normalizePhoneBR(c.phone) === digits);
    const nowIso = new Date().toISOString();
    if (existingIdx >= 0) {
      const updatedConv: WhatsAppConversation = {
        ...curr.conversations[existingIdx],
        customerName: customerName || curr.conversations[existingIdx].customerName,
        lastMessageAt: nowIso,
        messages: [...curr.conversations[existingIdx].messages, ...newMessages].slice(-60),
      };
      const nextConvs = [...curr.conversations];
      nextConvs[existingIdx] = updatedConv;
      result = updatedConv;
      return { ...curr, conversations: nextConvs };
    } else {
      const created: WhatsAppConversation = {
        id: `conv-${crypto.randomUUID().slice(0, 8)}`,
        customerName: customerName || 'Cliente WhatsApp',
        phone: digits,
        channel,
        lastMessageAt: nowIso,
        messages: newMessages,
      };
      result = created;
      return { ...curr, conversations: [created, ...curr.conversations].slice(0, 100) };
    }
  });

  return result;
}

async function processWhatsAppTurn(params: {
  phone: string;
  customerName: string;
  text: string;
  channel: 'evolution' | 'simulator';
}) {
  const data = getData();
  const digits = normalizePhoneBR(params.phone) || '5511999990000';
  const existingConv = data.conversations.find((c) => normalizePhoneBR(c.phone) === digits);
  const history = existingConv?.messages ?? [];

  const customerMsg: WhatsAppMessage = {
    id: `m-${crypto.randomUUID().slice(0, 8)}`,
    sender: 'customer',
    text: params.text.trim().slice(0, 1500),
    at: new Date().toISOString(),
  };

  const aiResp = await generateVirtualAttendantReply(
    data,
    history,
    customerMsg.text,
    params.customerName || 'Cliente',
    digits
  );

  let createdOrder: Order | null = null;
  let finalReply = aiResp.replyText;

  if (aiResp.createOrder.shouldCreate) {
    createdOrder = buildOrderFromAttendant(getData(), {
      customerName: aiResp.createOrder.customerName || params.customerName || 'Cliente WhatsApp',
      customerPhone: digits,
      productSku: aiResp.createOrder.productSku,
      quantity: aiResp.createOrder.quantity,
      deliveryMethod: aiResp.createOrder.deliveryMethod || 'retirada',
      deliveryAddress: aiResp.createOrder.deliveryAddress,
      paymentMethod: aiResp.createOrder.paymentMethod,
      notes: aiResp.createOrder.notes,
    });

    if (createdOrder) {
      updateData((curr) => ({ ...curr, orders: [createdOrder!, ...curr.orders] }));
      if (!finalReply.includes(createdOrder.code)) {
        finalReply += `\n\nPedido registrado: *${createdOrder.code}* · Total: *${formatBRL(createdOrder.total)}*`;
      }
    }
  }

  const assistantMsg: WhatsAppMessage = {
    id: `m-${crypto.randomUUID().slice(0, 8)}`,
    sender: 'assistant',
    text: finalReply,
    at: new Date().toISOString(),
    createdOrderCode: createdOrder?.code,
  };

  const conversation = upsertConversationMessage(digits, params.customerName, params.channel, [
    customerMsg,
    assistantMsg,
  ]);

  return {
    replyText: finalReply,
    createdOrder,
    conversation,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({
        error: 'Lote muito grande para um único envio. Tente importar em lotes menores ou filtre a planilha.',
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Formato JSON inválido na requisição.' });
      return;
    }
    next(err);
  });

  // ── Public Endpoints ───────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/public/catalog', (_req, res) => {
    res.json(sanitizePublicCatalog(getData()));
  });

  app.get('/api/public/track', (req, res) => {
    const query = String(req.query.query || '').trim();
    if (!query || query.length < 3) {
      res.status(400).json({ error: 'Informe o código do pedido (ex: IM-1045) ou seu telefone.' });
      return;
    }
    const qUpper = query.toUpperCase();
    const qDigits = query.replace(/\D/g, '');
    const data = getData();

    const matches = data.orders.filter((ord) => {
      if (ord.code.toUpperCase() === qUpper) return true;
      if (qDigits.length >= 8 && ord.customerPhone.replace(/\D/g, '').endsWith(qDigits.slice(-8))) {
        return true;
      }
      return false;
    });

    const sanitized = matches.map((ord) => ({
      code: ord.code,
      customerName: ord.customerName,
      deliveryMethod: ord.deliveryMethod,
      paymentMethod: ord.paymentMethod,
      total: ord.total,
      deliveryFee: ord.deliveryFee,
      status: ord.status,
      statusLabel: ORDER_STATUS_LABELS[ord.status],
      createdAt: ord.createdAt,
      updatedAt: ord.updatedAt,
      items: ord.items.map((it) => ({
        name: it.name,
        quantity: it.quantity,
        unitTotalPrice: it.unitTotalPrice,
        variationLabel: it.variationLabel,
      })),
      history: ord.history.map((h) => ({
        status: h.status,
        statusLabel: ORDER_STATUS_LABELS[h.status],
        at: h.at,
        note: h.note,
      })),
    }));

    res.json({ orders: sanitized });
  });

  app.post('/api/public/orders', async (req, res) => {
    try {
      const currentSettings = getData().settings;
      if (currentSettings.maintenanceMode) {
        res.status(503).json({
          error: 'O site está em manutenção no momento. Fale conosco pelo WhatsApp para fechar seu pedido.',
        });
        return;
      }
      const body = req.body as {
        customerName?: string;
        customerPhone?: string;
        customerEmail?: string;
        deliveryMethod?: 'retirada' | 'entrega';
        deliveryAddress?: string;
        paymentMethod?: string;
        notes?: string;
        items?: Array<{
          productId: string;
          quantity: number;
          artworkNote?: string;
          tierId?: string;
          colors?: string;
          finishing?: string;
          paper?: string;
          size?: string;
          label?: string;
        }>;
      };

      const customerName = String(body.customerName || '').trim().slice(0, 120);
      const customerPhone = normalizePhoneBR(String(body.customerPhone || ''));
      if (!customerName || customerPhone.length < 10) {
        res.status(400).json({ error: 'Informe nome completo e WhatsApp válido com DDD.' });
        return;
      }
      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({ error: 'Seu carrinho está vazio.' });
        return;
      }

      const deliveryMethod = body.deliveryMethod === 'entrega' ? 'entrega' : 'retirada';
      const deliveryAddress =
        deliveryMethod === 'entrega' ? String(body.deliveryAddress || '').trim().slice(0, 260) : undefined;
      if (deliveryMethod === 'entrega' && !deliveryAddress) {
        res.status(400).json({ error: 'Informe o endereço de entrega.' });
        return;
      }

      const data = getData();
      const orderItems: OrderItem[] = [];
      let subtotal = 0;
      let totalCost = 0;

      // Authoritative server-side price lookup (never trust client-supplied prices)
      for (const reqItem of body.items) {
        const prod = data.products.find((p) => p.id === reqItem.productId && p.active);
        if (!prod) continue;
        const tier = findBestTier(prod, Number(reqItem.quantity) || 1, {
          tierId: typeof reqItem.tierId === 'string' ? reqItem.tierId.trim() : undefined,
          colors: typeof reqItem.colors === 'string' ? reqItem.colors.trim() : undefined,
          finishing: typeof reqItem.finishing === 'string' ? reqItem.finishing.trim() : undefined,
          paper: typeof reqItem.paper === 'string' ? reqItem.paper.trim() : undefined,
          size: typeof reqItem.size === 'string' ? reqItem.size.trim() : undefined,
          label: typeof reqItem.label === 'string' ? reqItem.label.trim() : undefined,
        });
        if (!tier) continue;
        const salePrice = getTierSalePrice(tier.costPrice, prod, data.margins);
        subtotal += salePrice;
        totalCost += tier.costPrice;
        const variationLabel = formatTierVariationLabel(tier) || undefined;
        orderItems.push({
          productId: prod.id,
          sku: tier.sku || prod.sku,
          name: prod.name,
          quantity: tier.quantity,
          costPrice: tier.costPrice,
          unitTotalPrice: salePrice,
          artworkNote: String(reqItem.artworkNote || '').trim().slice(0, 220),
          variationLabel,
        });
      }

      if (orderItems.length === 0) {
        res.status(400).json({ error: 'Nenhum produto válido encontrado no carrinho.' });
        return;
      }

      subtotal = Math.round(subtotal * 100) / 100;
      totalCost = Math.round(totalCost * 100) / 100;
      const deliveryFee =
        deliveryMethod === 'entrega' && subtotal < data.settings.freeDeliveryAbove
          ? data.settings.deliveryFee
          : 0;
      const total = Math.round((subtotal + deliveryFee) * 100) / 100;
      const nowIso = new Date().toISOString();

      const allowedPayment = data.settings.paymentMethods.find(
        (m) => m.enabled && m.name === body.paymentMethod
      )?.name;

      const order: Order = {
        id: `ord-${crypto.randomUUID().slice(0, 8)}`,
        code: nextOrderCode(data),
        customerName,
        customerPhone,
        customerEmail: String(body.customerEmail || '').trim().slice(0, 120) || undefined,
        deliveryMethod,
        deliveryAddress,
        paymentMethod:
          allowedPayment || data.settings.paymentMethods.find((m) => m.enabled)?.name || 'PIX',
        items: orderItems,
        subtotal,
        deliveryFee,
        total,
        totalCost,
        estimatedProfit: Math.round((subtotal - totalCost) * 100) / 100,
        status: 'aguardando_pagamento',
        source: 'site',
        notes: String(body.notes || '').trim().slice(0, 500),
        createdAt: nowIso,
        updatedAt: nowIso,
        history: [
          {
            status: 'aguardando_pagamento',
            at: nowIso,
            note: 'Pedido recebido pelo site.',
            whatsappNotified: false,
          },
        ],
      };

      let whatsappSent = false;
      if (data.whatsappConfig.autoNotifyOnStatusChange) {
        const msg = formatStatusMessage(order, order.status, data.whatsappConfig, data.settings);
        const dispatch = await sendEvolutionTextMessage(order.customerPhone, msg);
        whatsappSent = dispatch.delivered;
        order.history[0].whatsappNotified = dispatch.delivered;

        updateData((curr) => ({
          ...curr,
          orders: [order, ...curr.orders],
          dispatchLogs: [
            {
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              orderCode: order.code,
              phone: order.customerPhone,
              status: order.status,
              message: msg,
              sentAt: new Date().toISOString(),
              delivered: dispatch.delivered,
              providerResponse: dispatch.providerResponse,
            },
            ...curr.dispatchLogs,
          ].slice(0, 150),
        }));
      } else {
        updateData((curr) => ({ ...curr, orders: [order, ...curr.orders] }));
      }

      res.status(201).json({
        order: {
          code: order.code,
          status: order.status,
          statusLabel: ORDER_STATUS_LABELS[order.status],
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          total: order.total,
          deliveryMethod: order.deliveryMethod,
          paymentMethod: order.paymentMethod,
          whatsappSent,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar pedido.' });
    }
  });

  // ── Public Virtual Attendant Chat (Simulator / Site Widget) ────────
  app.post('/api/whatsapp/chat', async (req, res) => {
    try {
      const body = req.body as { phone?: string; customerName?: string; message?: string };
      const message = String(body.message || '').trim();
      if (!message) {
        res.status(400).json({ error: 'Digite uma mensagem.' });
        return;
      }
      const result = await processWhatsAppTurn({
        phone: String(body.phone || '5511999990001'),
        customerName: String(body.customerName || 'Visitante do Site').slice(0, 80),
        text: message,
        channel: 'simulator',
      });
      res.json({
        replyText: result.replyText,
        createdOrder: result.createdOrder
          ? {
              code: result.createdOrder.code,
              total: result.createdOrder.total,
              status: ORDER_STATUS_LABELS[result.createdOrder.status],
            }
          : null,
      });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Evolution API Webhook (real WhatsApp incoming messages) ────────
  app.post('/api/whatsapp/webhook', async (req, res) => {
    if (!verifyWebhookSecret(req)) {
      res.status(401).json({ error: 'Webhook secret inválido.' });
      return;
    }
    try {
      const payload = req.body as {
        event?: string;
        data?: {
          key?: { remoteJid?: string; fromMe?: boolean };
          pushName?: string;
          message?: {
            conversation?: string;
            extendedTextMessage?: { text?: string };
          };
        };
      };

      const msgData = payload?.data;
      if (!msgData || msgData.key?.fromMe) {
        res.json({ ignored: true });
        return;
      }

      const remoteJid = msgData.key?.remoteJid || '';
      const phone = remoteJid.replace(/@.*$/, '').replace(/\D/g, '');
      const text =
        msgData.message?.conversation || msgData.message?.extendedTextMessage?.text || '';
      if (!phone || !text.trim()) {
        res.json({ ignored: true });
        return;
      }

      const result = await processWhatsAppTurn({
        phone,
        customerName: String(msgData.pushName || 'Cliente WhatsApp').slice(0, 80),
        text: text.trim(),
        channel: 'evolution',
      });

      const dispatch = await sendEvolutionTextMessage(phone, result.replyText);
      res.json({
        ok: true,
        replied: dispatch.delivered,
        createdOrderCode: result.createdOrder?.code || null,
      });
    } catch (err) {
      console.error('[webhook] Erro no webhook Evolution API:', err);
      res.status(500).json({ error: 'Falha ao processar mensagem do webhook.' });
    }
  });

  // ── Admin Auth Endpoints ───────────────────────────────────────────
  app.get('/api/admin/status', (req, res) => {
    const mode = getAdminMode();
    const authenticated = verifyAdminToken(getBearerToken(req));
    res.json({ mode, authenticated });
  });

  app.post('/api/admin/claim', (req, res) => {
    const passcode = String(req.body?.passcode || '').trim();
    if (passcode.length < 4) {
      res.status(400).json({ error: 'Escolha uma senha com pelo menos 4 caracteres.' });
      return;
    }
    const ok = claimAdminPasscode(passcode);
    if (!ok) {
      res.status(409).json({ error: 'A senha de administrador já foi configurada.' });
      return;
    }
    const token = issueAdminToken();
    res.json({ token, mode: 'claimed' });
  });

  app.post('/api/admin/login', (req, res) => {
    const passcode = String(req.body?.passcode || '');
    if (!passcode || !verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Senha incorreta.' });
      return;
    }
    const token = issueAdminToken();
    res.json({ token, mode: getAdminMode() });
  });

  // ── Protected Admin Endpoints ──────────────────────────────────────
  app.get('/api/admin/bootstrap', requireAdmin, (_req, res) => {
    res.json({
      data: getData(),
      evolutionStatus: getEvolutionStatusInfo(),
    });
  });

  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const body = req.body as Partial<Product>;
    const name = String(body.name || '').trim().slice(0, 140);
    const sku = String(body.sku || '').trim().toUpperCase().slice(0, 40);
    if (!name || !sku) {
      res.status(400).json({ error: 'Nome e SKU são obrigatórios.' });
      return;
    }
    const category = PRODUCT_CATEGORIES.includes(body.category as ProductCategory)
      ? (body.category as ProductCategory)
      : 'Cartões de Visita';
    const cleanOpt = (val: unknown, max: number): string | undefined => {
      const s = typeof val === 'string' ? val.trim().slice(0, max) : '';
      return s || undefined;
    };
    const tiers = Array.isArray(body.tiers)
      ? body.tiers
          .map((t) => {
            const rawId = cleanOpt(t.id, 40);
            return {
              id: rawId || `tier-${crypto.randomUUID().slice(0, 8)}`,
              quantity: Math.max(1, Math.round(Number(t.quantity) || 1)),
              costPrice: Math.max(0.01, Math.round((Number(t.costPrice) || 0) * 100) / 100),
              colors: cleanOpt(t.colors, 80),
              finishing: cleanOpt(t.finishing, 100),
              paper: cleanOpt(t.paper, 80),
              size: cleanOpt(t.size, 60),
              productionDays: cleanOpt(t.productionDays, 50),
              label: cleanOpt(t.label, 80),
              sku: cleanOpt(t.sku, 40)?.toUpperCase(),
            };
          })
          .filter((t) => Number.isFinite(t.costPrice) && t.costPrice > 0)
          .sort((a, b) => a.quantity - b.quantity || a.costPrice - b.costPrice)
      : [];
    if (tiers.length === 0) {
      res.status(400).json({ error: 'Adicione pelo menos uma faixa de tiragem e preço de custo.' });
      return;
    }

    const product: Product = {
      id: body.id || `prod-${crypto.randomUUID().slice(0, 8)}`,
      sku,
      name,
      category,
      shortDescription: String(body.shortDescription || '').trim().slice(0, 180),
      description: String(body.description || '').trim().slice(0, 1600),
      imageUrl: sanitizeImageUrl(body.imageUrl),
      specs: {
        paper: String(body.specs?.paper || 'Couché 300g').trim().slice(0, 80),
        colors: String(body.specs?.colors || '4x4').trim().slice(0, 80),
        finishing: String(body.specs?.finishing || 'Padrão').trim().slice(0, 100),
        size: String(body.specs?.size || 'Sob medida').trim().slice(0, 60),
        productionDays: String(body.specs?.productionDays || '3 dias úteis').trim().slice(0, 50),
      },
      tiers,
      customMarginPercent:
        typeof body.customMarginPercent === 'number' && Number.isFinite(body.customMarginPercent)
          ? Math.max(0, body.customMarginPercent)
          : null,
      featured: Boolean(body.featured),
      active: body.active !== false,
      supplierUrl:
        body.supplierUrl && /^https?:\/\//i.test(String(body.supplierUrl).trim())
          ? String(body.supplierUrl).trim().slice(0, 500)
          : undefined,
      updatedAt: new Date().toISOString(),
    };

    const next = updateData((curr) => {
      const idx = curr.products.findIndex((p) => p.id === product.id);
      const nextProducts = [...curr.products];
      if (idx >= 0) nextProducts[idx] = product;
      else nextProducts.unshift(product);
      return { ...curr, products: nextProducts };
    });

    res.json({ product, products: next.products });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    const next = updateData((curr) => ({
      ...curr,
      products: curr.products.filter((p) => p.id !== id),
    }));
    res.json({ products: next.products });
  });

  app.post('/api/admin/products/bulk-delete', requireAdmin, (req, res) => {
    const rawIds = (req.body as { ids?: unknown })?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      res.status(400).json({ error: 'Selecione pelo menos um produto para excluir.' });
      return;
    }
    const idSet = new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean));
    if (idSet.size === 0) {
      res.status(400).json({ error: 'Nenhum ID válido informado.' });
      return;
    }
    let removedCount = 0;
    const next = updateData((curr) => {
      const remaining = curr.products.filter((p) => {
        if (idSet.has(p.id)) {
          removedCount++;
          return false;
        }
        return true;
      });
      return { ...curr, products: remaining };
    });
    res.json({ removedCount, products: next.products });
  });

  app.post('/api/admin/products/delete-all', requireAdmin, (req, res) => {
    const confirmed = Boolean((req.body as { confirm?: unknown })?.confirm);
    if (!confirmed) {
      res.status(400).json({ error: 'Confirme a exclusão total dos produtos antes de continuar.' });
      return;
    }
    let removedCount = 0;
    const next = updateData((curr) => {
      removedCount = curr.products.length;
      return { ...curr, products: [] };
    });
    res.json({ removedCount, products: next.products });
  });

  app.put('/api/admin/margins', requireAdmin, (req, res) => {
    const body = req.body as Partial<MarginSettings>;
    const next = updateData((curr) => {
      const catMargins = { ...curr.margins.categoryMargins };
      if (body.categoryMargins && typeof body.categoryMargins === 'object') {
        for (const cat of PRODUCT_CATEGORIES) {
          const val = body.categoryMargins[cat];
          catMargins[cat] =
            typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(500, val)) : null;
        }
      }
      const mode =
        body.roundingMode === 'end_90' ||
        body.roundingMode === 'end_00' ||
        body.roundingMode === 'nearest_5' ||
        body.roundingMode === 'exact'
          ? body.roundingMode
          : curr.margins.roundingMode;
      return {
        ...curr,
        margins: {
          globalMarginPercent: Math.max(
            0,
            Math.min(500, Number(body.globalMarginPercent ?? curr.margins.globalMarginPercent))
          ),
          fixedFeePerItem: Math.max(0, Math.min(500, Number(body.fixedFeePerItem ?? curr.margins.fixedFeePerItem))),
          roundingMode: mode,
          categoryMargins: catMargins,
        },
      };
    });
    res.json({ margins: next.margins });
  });

  app.post('/api/admin/csv-import', requireAdmin, (req, res) => {
    const body = req.body as {
      filename?: string;
      mode?: 'update_only' | 'upsert';
      newProductsActive?: boolean;
      isFinalBatch?: boolean;
      skipReturnProducts?: boolean;
      totalRows?: number;
      accumulatedUpdated?: number;
      accumulatedCreated?: number;
      rows?: Array<{
        sku: string;
        name: string;
        category: ProductCategory;
        quantity: number;
        costPrice: number;
        description?: string;
        shortDescription?: string;
        paper?: string;
        colors?: string;
        finishing?: string;
        size?: string;
        productionDays?: string;
        supplierUrl?: string;
      }>;
    };

    const mode = body.mode === 'update_only' ? 'update_only' : 'upsert';
    const newProductsActive = body.newProductsActive !== false;
    const isFinalBatch = body.isFinalBatch !== false;
    const skipReturnProducts = Boolean(body.skipReturnProducts);
    const incomingRows = Array.isArray(body.rows) ? body.rows : [];

    if (incomingRows.length === 0 && !isFinalBatch) {
      res.status(400).json({ error: 'Nenhuma linha válida para importar.' });
      return;
    }

    if (incomingRows.length > 5000) {
      res.status(413).json({
        error: 'Envie no máximo 5.000 linhas por lote. Use a importação em lotes pelo painel.',
      });
      return;
    }

    let updatedProducts = 0;
    let createdProducts = 0;
    const nowIso = new Date().toISOString();

    const safeSupplierUrl = (raw?: string): string | undefined => {
      if (!raw) return undefined;
      try {
        const u = new URL(raw.trim());
        return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 500) : undefined;
      } catch {
        return undefined;
      }
    };

    const grouped = new Map<string, typeof incomingRows>();
    for (const row of incomingRows) {
      const sku = String(row.sku || '').trim().toUpperCase();
      const cost = Number(row.costPrice);
      const qty = Math.max(1, Math.round(Number(row.quantity) || 1));
      if (!sku || !Number.isFinite(cost) || cost <= 0) continue;
      const list = grouped.get(sku);
      const normalizedRow = { ...row, sku, quantity: qty, costPrice: Math.round(cost * 100) / 100 };
      if (list) list.push(normalizedRow);
      else grouped.set(sku, [normalizedRow]);
    }

    // Fast path: skip disk rewrite when an intermediate update_only batch has zero matching SKUs
    if (grouped.size === 0 && !isFinalBatch) {
      res.json({ updatedProducts: 0, createdProducts: 0 });
      return;
    }

    if (mode === 'update_only' && !isFinalBatch) {
      const current = getData();
      const existingSkus = new Set(current.products.map((p) => p.sku.toUpperCase()));
      let hasMatch = false;
      for (const sku of grouped.keys()) {
        if (existingSkus.has(sku)) {
          hasMatch = true;
          break;
        }
      }
      if (!hasMatch) {
        res.json({ updatedProducts: 0, createdProducts: 0 });
        return;
      }
    }

    const next = updateData((curr) => {
      const products = [...curr.products];
      const skuIndexMap = new Map<string, number>();
      for (let i = 0; i < products.length; i++) {
        skuIndexMap.set(products[i].sku.toUpperCase(), i);
      }

      const newlyCreated: Product[] = [];

      for (const [sku, rows] of grouped.entries()) {
        const first = rows[0];
        const idx = skuIndexMap.get(sku);

        if (idx !== undefined) {
          const existing = products[idx];
          const tierMap = new Map<string, Product['tiers'][number]>();
          const makeTierKey = (t: {
            quantity: number;
            colors?: string;
            paper?: string;
            finishing?: string;
            size?: string;
            label?: string;
          }) =>
            [
              t.quantity,
              normAttr(t.colors),
              normAttr(t.paper),
              normAttr(t.finishing),
              normAttr(t.size),
              normAttr(t.label),
            ].join('|');

          for (const t of existing.tiers) {
            tierMap.set(makeTierKey(t), t);
          }
          for (const r of rows) {
            const incomingKey = makeTierKey({
              quantity: r.quantity,
              colors: r.colors,
              paper: r.paper,
              finishing: r.finishing,
              size: r.size,
            });
            const exactExisting = tierMap.get(incomingKey);
            if (exactExisting) {
              tierMap.set(incomingKey, { ...exactExisting, costPrice: r.costPrice });
              continue;
            }
            const qtyOnlyExisting = tierMap.get(makeTierKey({ quantity: r.quantity }));
            if (qtyOnlyExisting && !qtyOnlyExisting.colors && !qtyOnlyExisting.paper && !qtyOnlyExisting.finishing) {
              tierMap.set(makeTierKey({ quantity: r.quantity }), {
                ...qtyOnlyExisting,
                costPrice: r.costPrice,
              });
              continue;
            }
            tierMap.set(incomingKey, {
              id: `tier-${crypto.randomUUID().slice(0, 8)}`,
              quantity: r.quantity,
              costPrice: r.costPrice,
              colors: r.colors,
              paper: r.paper,
              finishing: r.finishing,
              size: r.size,
              productionDays: r.productionDays,
            });
          }

          const mergedTiers = Array.from(tierMap.values()).sort(
            (a, b) => a.quantity - b.quantity || a.costPrice - b.costPrice
          );

          products[idx] = {
            ...existing,
            tiers: mergedTiers,
            specs: {
              paper: first.paper || existing.specs.paper,
              colors: first.colors || existing.specs.colors,
              finishing: first.finishing || existing.specs.finishing,
              size: first.size || existing.specs.size,
              productionDays: first.productionDays || existing.specs.productionDays,
            },
            supplierUrl: safeSupplierUrl(first.supplierUrl) || existing.supplierUrl,
            updatedAt: nowIso,
          };
          updatedProducts++;
        } else if (mode === 'upsert') {
          const tierMap = new Map<number, number>();
          for (const r of rows) tierMap.set(r.quantity, r.costPrice);
          const category = PRODUCT_CATEGORIES.includes(first.category)
            ? first.category
            : 'Brindes e Embalagens';
          const cleanDesc = String(first.description || '').trim().slice(0, 1600);
          const cleanShort = String(first.shortDescription || cleanDesc || '').trim().slice(0, 160);
          newlyCreated.push({
            id: `prod-${crypto.randomUUID().slice(0, 8)}`,
            sku,
            name: String(first.name || sku).trim().slice(0, 140),
            category,
            shortDescription: cleanShort || `Impresso importado da tabela FuturaIM (${sku}).`,
            description:
              cleanDesc ||
              `${first.name || sku} disponível com produção sob demanda e acabamento profissional. Edite a descrição ou gere automaticamente com IA no painel de produtos.`,
            imageUrl: '',
            specs: {
              paper: first.paper || 'Padrão FuturaIM',
              colors: first.colors || '4x0',
              finishing: first.finishing || 'Padrão',
              size: first.size || 'Padrão',
              productionDays: first.productionDays || '3 dias úteis',
            },
            tiers: Array.from(tierMap.entries())
              .map(([quantity, costPrice]) => ({ quantity, costPrice }))
              .sort((a, b) => a.quantity - b.quantity),
            customMarginPercent: null,
            featured: false,
            active: newProductsActive,
            supplierUrl: safeSupplierUrl(first.supplierUrl),
            updatedAt: nowIso,
          });
          createdProducts++;
        }
      }

      const finalProducts = newlyCreated.length > 0 ? [...newlyCreated, ...products] : products;

      if (!isFinalBatch) {
        return {
          ...curr,
          products: finalProducts,
        };
      }

      const totalUpdated = (Number(body.accumulatedUpdated) || 0) + updatedProducts;
      const totalCreated = (Number(body.accumulatedCreated) || 0) + createdProducts;
      const totalRows = Math.max(incomingRows.length, Number(body.totalRows) || incomingRows.length);

      const record = {
        id: `imp-${crypto.randomUUID().slice(0, 8)}`,
        filename: String(body.filename || 'tabela_futuraim.csv').slice(0, 120),
        importedAt: nowIso,
        totalRows,
        updatedProducts: totalUpdated,
        createdProducts: totalCreated,
      };

      return {
        ...curr,
        products: finalProducts,
        csvImports: [record, ...curr.csvImports].slice(0, 30),
      };
    });

    res.json({
      updatedProducts,
      createdProducts,
      ...(skipReturnProducts ? {} : { products: next.products }),
      ...(isFinalBatch ? { csvImports: next.csvImports } : {}),
    });
  });

  app.post('/api/admin/orders', requireAdmin, (req, res) => {
    const body = req.body as {
      customerName?: string;
      customerPhone?: string;
      deliveryMethod?: 'retirada' | 'entrega';
      deliveryAddress?: string;
      paymentMethod?: string;
      productId?: string;
      tierId?: string;
      quantity?: number;
      colors?: string;
      finishing?: string;
      paper?: string;
      size?: string;
      label?: string;
      notes?: string;
    };

    const data = getData();
    const product = data.products.find((p) => p.id === body.productId);
    if (!product) {
      res.status(400).json({ error: 'Selecione um produto válido.' });
      return;
    }
    const tier = findBestTier(product, Number(body.quantity) || 1, {
      tierId: body.tierId,
      colors: body.colors,
      finishing: body.finishing,
      paper: body.paper,
      size: body.size,
      label: body.label,
    });
    if (!tier) {
      res.status(400).json({ error: 'Produto sem tiragens cadastradas.' });
      return;
    }

    const salePrice = getTierSalePrice(tier.costPrice, product, data.margins);
    const deliveryMethod = body.deliveryMethod === 'entrega' ? 'entrega' : 'retirada';
    const deliveryFee =
      deliveryMethod === 'entrega' && salePrice < data.settings.freeDeliveryAbove
        ? data.settings.deliveryFee
        : 0;
    const total = Math.round((salePrice + deliveryFee) * 100) / 100;
    const nowIso = new Date().toISOString();
    const variationLabel = formatTierVariationLabel(tier) || undefined;

    const order: Order = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      code: nextOrderCode(data),
      customerName: String(body.customerName || 'Cliente Balcão').trim().slice(0, 120),
      customerPhone: normalizePhoneBR(String(body.customerPhone || '11900000000')),
      deliveryMethod,
      deliveryAddress: deliveryMethod === 'entrega' ? String(body.deliveryAddress || '').trim() : undefined,
      paymentMethod: String(body.paymentMethod || 'PIX (Aprovação Imediata)'),
      items: [
        {
          productId: product.id,
          sku: tier.sku || product.sku,
          name: product.name,
          quantity: tier.quantity,
          costPrice: tier.costPrice,
          unitTotalPrice: salePrice,
          artworkNote: String(body.notes || '').trim(),
          variationLabel,
        },
      ],
      subtotal: salePrice,
      deliveryFee,
      total,
      totalCost: tier.costPrice,
      estimatedProfit: Math.round((salePrice - tier.costPrice) * 100) / 100,
      status: 'aguardando_pagamento',
      source: 'manual',
      notes: String(body.notes || '').trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
      history: [
        {
          status: 'aguardando_pagamento',
          at: nowIso,
          note: 'Pedido criado manualmente pelo gestor.',
          whatsappNotified: false,
        },
      ],
    };

    const next = updateData((curr) => ({ ...curr, orders: [order, ...curr.orders] }));
    res.status(201).json({ order, orders: next.orders });
  });

  app.patch('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
    const id = req.params.id;
    const status = req.body?.status as OrderStatus;
    const note = String(req.body?.note || '').trim().slice(0, 240);
    const notifyWhatsApp = Boolean(req.body?.notifyWhatsApp);

    if (!status || !(status in ORDER_STATUS_LABELS)) {
      res.status(400).json({ error: 'Status de pedido inválido.' });
      return;
    }

    const current = getData();
    const target = current.orders.find((o) => o.id === id);
    if (!target) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    let delivered = false;
    let providerResponse = 'Notificação desmarcada';
    let message = '';

    if (notifyWhatsApp) {
      message = formatStatusMessage(target, status, current.whatsappConfig, current.settings);
      const dispatch = await sendEvolutionTextMessage(target.customerPhone, message);
      delivered = dispatch.delivered;
      providerResponse = dispatch.providerResponse;
    }

    const nowIso = new Date().toISOString();
    const next = updateData((curr) => {
      const updatedOrders = curr.orders.map((ord) => {
        if (ord.id !== id) return ord;
        return {
          ...ord,
          status,
          updatedAt: nowIso,
          history: [
            ...ord.history,
            {
              status,
              at: nowIso,
              note: note || `Status atualizado para ${ORDER_STATUS_LABELS[status]}.`,
              whatsappNotified: delivered,
            },
          ],
        };
      });

      const updatedLogs = notifyWhatsApp
        ? [
            {
              id: `log-${crypto.randomUUID().slice(0, 8)}`,
              orderCode: target.code,
              phone: target.customerPhone,
              status,
              message,
              sentAt: nowIso,
              delivered,
              providerResponse,
            },
            ...curr.dispatchLogs,
          ].slice(0, 150)
        : curr.dispatchLogs;

      return { ...curr, orders: updatedOrders, dispatchLogs: updatedLogs };
    });

    res.json({
      orders: next.orders,
      dispatchLogs: next.dispatchLogs,
      notificationResult: notifyWhatsApp ? { delivered, providerResponse } : null,
    });
  });

  app.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    const next = updateData((curr) => ({
      ...curr,
      orders: curr.orders.filter((o) => o.id !== id),
    }));
    res.json({ orders: next.orders });
  });

  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body as Partial<StoreSettings>;
    const safeHex = (val: unknown, fallback?: string) =>
      typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;
    const safeHttpLink = (val: unknown): string => {
      if (typeof val !== 'string' || !val.trim()) return '';
      try {
        const u = new URL(val.trim());
        return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 300) : '';
      } catch {
        return '';
      }
    };

    const allowedBadgeIcons = new Set([
      'store',
      'clock',
      'card',
      'whatsapp',
      'truck',
      'shield',
      'award',
      'sparkles',
    ]);

    const next = updateData((curr) => ({
      ...curr,
      settings: {
        ...curr.settings,
        ...body,
        pickupAddress: {
          ...curr.settings.pickupAddress,
          ...(body.pickupAddress || {}),
        },
        hours: {
          ...curr.settings.hours,
          ...(body.hours || {}),
        },
        paymentMethods: Array.isArray(body.paymentMethods)
          ? body.paymentMethods
          : curr.settings.paymentMethods,
        logoUrl: body.logoUrl !== undefined ? sanitizeImageUrl(body.logoUrl) : curr.settings.logoUrl,
        faviconUrl:
          body.faviconUrl !== undefined ? sanitizeImageUrl(body.faviconUrl) : curr.settings.faviconUrl,
        heroImageUrl:
          body.heroImageUrl !== undefined ? sanitizeImageUrl(body.heroImageUrl) : curr.settings.heroImageUrl,
        heroBadge:
          body.heroBadge !== undefined ? String(body.heroBadge).trim().slice(0, 90) : curr.settings.heroBadge,
        heroTitle:
          body.heroTitle !== undefined ? String(body.heroTitle).trim().slice(0, 140) : curr.settings.heroTitle,
        ctaPrimaryLabel:
          body.ctaPrimaryLabel !== undefined
            ? String(body.ctaPrimaryLabel).trim().slice(0, 40)
            : curr.settings.ctaPrimaryLabel,
        ctaSecondaryLabel:
          body.ctaSecondaryLabel !== undefined
            ? String(body.ctaSecondaryLabel).trim().slice(0, 40)
            : curr.settings.ctaSecondaryLabel,
        primaryColor:
          body.primaryColor !== undefined ? safeHex(body.primaryColor, '#1351B4') : curr.settings.primaryColor,
        accentColor:
          body.accentColor !== undefined ? safeHex(body.accentColor, '#FF5A1F') : curr.settings.accentColor,
        headerColor:
          body.headerColor !== undefined ? safeHex(body.headerColor, '#0B2D5B') : curr.settings.headerColor,
        seoTitle:
          body.seoTitle !== undefined ? String(body.seoTitle).trim().slice(0, 90) : curr.settings.seoTitle,
        seoDescription:
          body.seoDescription !== undefined
            ? String(body.seoDescription).trim().slice(0, 220)
            : curr.settings.seoDescription,
        metaKeywords:
          body.metaKeywords !== undefined
            ? String(body.metaKeywords).trim().slice(0, 260)
            : curr.settings.metaKeywords,
        storeTags: Array.isArray(body.storeTags)
          ? body.storeTags
              .map((t) => String(t || '').trim().slice(0, 40))
              .filter(Boolean)
              .slice(0, 12)
          : curr.settings.storeTags,
        instagramUrl:
          body.instagramUrl !== undefined ? safeHttpLink(body.instagramUrl) : curr.settings.instagramUrl,
        facebookUrl:
          body.facebookUrl !== undefined ? safeHttpLink(body.facebookUrl) : curr.settings.facebookUrl,
        websiteUrl: body.websiteUrl !== undefined ? safeHttpLink(body.websiteUrl) : curr.settings.websiteUrl,
        footerText:
          body.footerText !== undefined ? String(body.footerText).trim().slice(0, 240) : curr.settings.footerText,
        trustBadges: Array.isArray(body.trustBadges)
          ? body.trustBadges.slice(0, 4).map((b) => ({
              icon: (allowedBadgeIcons.has(String(b?.icon)) ? b.icon : 'store') as StoreSettings['trustBadges'] extends Array<infer T> ? T extends { icon: infer I } ? I : never : never,
              title: String(b?.title || '').trim().slice(0, 48),
              subtitle: String(b?.subtitle || '').trim().slice(0, 90),
            }))
          : curr.settings.trustBadges,
        categoryIcons:
          body.categoryIcons && typeof body.categoryIcons === 'object'
            ? Object.fromEntries(
                PRODUCT_CATEGORIES.map((cat) => [
                  cat,
                  typeof body.categoryIcons?.[cat] === 'string'
                    ? body.categoryIcons[cat]!.trim().slice(0, 32)
                    : '',
                ])
              )
            : curr.settings.categoryIcons,
        maintenanceMode:
          body.maintenanceMode !== undefined
            ? Boolean(body.maintenanceMode)
            : Boolean(curr.settings.maintenanceMode),
        maintenanceTitle:
          body.maintenanceTitle !== undefined
            ? String(body.maintenanceTitle).trim().slice(0, 100)
            : curr.settings.maintenanceTitle,
        maintenanceMessage:
          body.maintenanceMessage !== undefined
            ? String(body.maintenanceMessage).trim().slice(0, 400)
            : curr.settings.maintenanceMessage,
        maintenanceEta:
          body.maintenanceEta !== undefined
            ? String(body.maintenanceEta).trim().slice(0, 80)
            : curr.settings.maintenanceEta,
      },
    }));
    res.json({ settings: next.settings });
  });

  app.put('/api/admin/whatsapp-config', requireAdmin, (req, res) => {
    const body = req.body as Partial<WhatsAppConfig>;
    const next = updateData((curr) => ({
      ...curr,
      whatsappConfig: {
        ...curr.whatsappConfig,
        ...body,
        statusTemplates: {
          ...curr.whatsappConfig.statusTemplates,
          ...(body.statusTemplates || {}),
        },
      },
    }));
    res.json({ whatsappConfig: next.whatsappConfig });
  });

  app.get('/api/admin/evolution/status', requireAdmin, (_req, res) => {
    res.json(getEvolutionStatusInfo());
  });

  app.post('/api/admin/evolution/test', requireAdmin, async (_req, res) => {
    const result = await checkEvolutionConnection();
    res.json(result);
  });

  app.post('/api/admin/evolution/send', requireAdmin, async (req, res) => {
    const phone = normalizePhoneBR(String(req.body?.phone || ''));
    const text = String(req.body?.text || '').trim();
    if (!phone || !text) {
      res.status(400).json({ error: 'Telefone e mensagem são obrigatórios.' });
      return;
    }
    const dispatch = await sendEvolutionTextMessage(phone, text);
    upsertConversationMessage(phone, String(req.body?.customerName || 'Cliente'), 'evolution', [
      {
        id: `m-${crypto.randomUUID().slice(0, 8)}`,
        sender: 'agent',
        text,
        at: new Date().toISOString(),
      },
    ]);
    res.json(dispatch);
  });

  // ── AI Endpoints (server-side Gemini SDK) ──────────────────────────
  app.post('/api/ai/generate-description', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        category?: ProductCategory;
        paper?: string;
        colors?: string;
        finishing?: string;
        size?: string;
      };
      if (!body.name) {
        res.status(400).json({ error: 'Informe o nome do produto primeiro.' });
        return;
      }
      const copy = await generateProductCopy({
        name: String(body.name),
        category: (body.category as ProductCategory) || 'Cartões de Visita',
        paper: body.paper,
        colors: body.colors,
        finishing: body.finishing,
        size: body.size,
      });
      res.json(copy);
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/generate-product-image', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        name?: string;
        category?: ProductCategory;
        paper?: string;
        finishing?: string;
        size?: string;
      };
      if (!body.name) {
        res.status(400).json({ error: 'Informe o nome do produto para gerar a foto.' });
        return;
      }
      const img = await generateProductCatalogImage({
        name: String(body.name),
        category: (body.category as ProductCategory) || 'Cartões de Visita',
        paper: body.paper,
        finishing: body.finishing,
        size: body.size,
      });
      res.json(img);
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/sales-report', requireAdmin, async (_req, res) => {
    try {
      const data = getData();
      const summary = await generateSalesReportInsights(data.orders, data.products);
      res.json({ summary });
    } catch (err) {
      const mapped = extractGeminiErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // ── Vite Middleware / Static Production Assets ─────────────────────
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[PrimeIM] Servidor rodando em http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[PrimeIM] Falha ao iniciar servidor:', err);
  process.exit(1);
});
