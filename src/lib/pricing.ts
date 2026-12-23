import type {
  MarginSettings,
  PriceTier,
  Product,
  ProductCategory,
  ProductSpecs,
  RoundingMode,
} from '../types';
import { PRODUCT_CATEGORIES } from '../types';

export const COMMON_COLOR_OPTIONS = [
  '4x0 (Só Frente)',
  '4x4 (Frente e Verso)',
  '4x1 (Frente cor / Verso P&B)',
  '1x0 (Só Frente P&B)',
  '1x1 (Frente e Verso P&B)',
];

export type VariationAttrKey = 'colors' | 'paper' | 'finishing' | 'size' | 'label';

export const VARIATION_ATTR_LABELS: Record<VariationAttrKey, string> = {
  colors: 'Impressão / Lados',
  paper: 'Papel / Material',
  finishing: 'Acabamento',
  size: 'Tamanho / Formato',
  label: 'Opção extra',
};

export interface TierLike {
  id?: string;
  quantity: number;
  colors?: string;
  paper?: string;
  finishing?: string;
  size?: string;
  label?: string;
  productionDays?: string;
  sku?: string;
}

export function formatTierVariationLabel(tier: TierLike): string {
  return [tier.colors, tier.paper, tier.finishing, tier.size, tier.label]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join(' · ');
}

export function getTierEffectiveAttr(
  tier: TierLike,
  specs: Partial<ProductSpecs> | undefined,
  attr: VariationAttrKey
): string {
  const own = (tier[attr] || '').trim();
  if (own) return own;
  if (attr === 'label') return '';
  return (specs?.[attr] || '').trim();
}

export function getTierVariationSummary(
  tiers: TierLike[],
  specs?: Partial<ProductSpecs>
): { attrs: Array<{ key: VariationAttrKey; label: string; values: string[] }> } {
  const keys: VariationAttrKey[] = ['colors', 'paper', 'finishing', 'size', 'label'];
  const attrs: Array<{ key: VariationAttrKey; label: string; values: string[] }> = [];
  for (const key of keys) {
    const seen = new Map<string, string>();
    for (const t of tiers) {
      const val = getTierEffectiveAttr(t, specs, key);
      if (!val) continue;
      const norm = val.toLowerCase();
      if (!seen.has(norm)) seen.set(norm, val);
    }
    if (seen.size >= 2) {
      attrs.push({ key, label: VARIATION_ATTR_LABELS[key], values: Array.from(seen.values()) });
    }
  }
  return { attrs };
}

export function getDistinctTierLabelsForProduct(
  tiers: PriceTier[] | TierLike[],
  attr: VariationAttrKey,
  specs?: Partial<ProductSpecs>
): string[] {
  const seen = new Map<string, string>();
  for (const t of tiers) {
    const val = getTierEffectiveAttr(t, specs, attr);
    if (!val) continue;
    const norm = val.toLowerCase();
    if (!seen.has(norm)) seen.set(norm, val);
  }
  return Array.from(seen.values());
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDateBR(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function getEffectiveMarginPercent(product: Product, margins: MarginSettings): number {
  if (typeof product.customMarginPercent === 'number' && Number.isFinite(product.customMarginPercent)) {
    return Math.max(0, product.customMarginPercent);
  }
  const catMargin = margins.categoryMargins[product.category];
  if (typeof catMargin === 'number' && Number.isFinite(catMargin)) {
    return Math.max(0, catMargin);
  }
  return Math.max(0, margins.globalMarginPercent);
}

export function applyRounding(value: number, mode: RoundingMode): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  switch (mode) {
    case 'end_90':
      return Math.floor(value) + 0.9;
    case 'end_00':
      return Math.ceil(value);
    case 'nearest_5':
      return Math.max(5, Math.round(value / 5) * 5);
    case 'exact':
    default:
      return Math.round(value * 100) / 100;
  }
}

export function calculateSalePrice(
  costPrice: number,
  marginPercent: number,
  fixedFee: number,
  roundingMode: RoundingMode
): number {
  const safeCost = Math.max(0, Number.isFinite(costPrice) ? costPrice : 0);
  const safeMargin = Math.max(0, Number.isFinite(marginPercent) ? marginPercent : 0);
  const safeFee = Math.max(0, Number.isFinite(fixedFee) ? fixedFee : 0);
  const raw = safeCost * (1 + safeMargin / 100) + safeFee;
  return applyRounding(raw, roundingMode);
}

export function getProductStartingPrice(product: Product, margins: MarginSettings): number {
  if (!product.tiers || product.tiers.length === 0) return 0;
  const margin = getEffectiveMarginPercent(product, margins);
  const sorted = [...product.tiers].sort((a, b) => a.costPrice - b.costPrice);
  return calculateSalePrice(sorted[0].costPrice, margin, margins.fixedFeePerItem, margins.roundingMode);
}

export function getTierSalePrice(costPrice: number, product: Product, margins: MarginSettings): number {
  const margin = getEffectiveMarginPercent(product, margins);
  return calculateSalePrice(costPrice, margin, margins.fixedFeePerItem, margins.roundingMode);
}

export function parseBrazilianNumber(raw: string): number {
  if (!raw) return NaN;
  const cleaned = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,-]/g, '');
  if (!cleaned) return NaN;

  // Handle "1.234,56" vs "1234.56" vs "45,90"
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

export interface ParsedCsvRow {
  sku: string;
  name: string;
  baseName?: string;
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
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function normalizeHeader(h: string): string {
  return h
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function inferCategory(raw: string): ProductCategory {
  const norm = normalizeHeader(raw);
  if (norm.includes('cartao') || norm.includes('visita') || norm.includes('fidelidade')) {
    return 'Cartões de Visita';
  }
  if (
    norm.includes('panfleto') ||
    norm.includes('folder') ||
    norm.includes('flyer') ||
    norm.includes('folheto') ||
    norm.includes('cartaz') ||
    norm.includes('cardapio') ||
    norm.includes('catalogo') ||
    norm.includes('revista') ||
    norm.includes('encarte')
  ) {
    return 'Panfletos e Folders';
  }
  if (
    norm.includes('adesivo') ||
    norm.includes('rotulo') ||
    norm.includes('etiqueta') ||
    norm.includes('vinil') ||
    norm.includes('ima')
  ) {
    return 'Adesivos e Rótulos';
  }
  if (
    norm.includes('banner') ||
    norm.includes('lona') ||
    norm.includes('faixa') ||
    norm.includes('rollup') ||
    norm.includes('windbanner') ||
    norm.includes('backdrop') ||
    norm.includes('placa') ||
    norm.includes('totem')
  ) {
    return 'Banners e Lonas';
  }
  if (
    norm.includes('papelaria') ||
    norm.includes('timbrado') ||
    norm.includes('envelope') ||
    norm.includes('pasta') ||
    norm.includes('bloco') ||
    norm.includes('caderno') ||
    norm.includes('receituario') ||
    norm.includes('agenda') ||
    norm.includes('calendario') ||
    norm.includes('cracha') ||
    norm.includes('certificado')
  ) {
    return 'Papelaria Corporativa';
  }
  if (
    norm.includes('brinde') ||
    norm.includes('embalagem') ||
    norm.includes('sacola') ||
    norm.includes('caneca') ||
    norm.includes('tag') ||
    norm.includes('caixa') ||
    norm.includes('abada') ||
    norm.includes('camiseta') ||
    norm.includes('uniforme') ||
    norm.includes('ecobag') ||
    norm.includes('chaveiro') ||
    norm.includes('copo') ||
    norm.includes('bone') ||
    norm.includes('mochila')
  ) {
    return 'Brindes e Embalagens';
  }
  const exact = PRODUCT_CATEGORIES.find((c) => normalizeHeader(c) === norm);
  return exact ?? 'Brindes e Embalagens';
}

function parseSpecification(spec: string): {
  specQty?: number;
  variantTitle?: string;
  size?: string;
  paper?: string;
  colors?: string;
  finishing?: string;
} {
  const clean = spec.trim();
  if (!clean) return {};

  const parts = clean.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  let variantTitle = parts[0] || '';
  let specQty: number | undefined;

  const qtyMatch = variantTitle.match(/^([\d.]+)\s+(.+)$/);
  if (qtyMatch) {
    const parsedQty = parseInt(qtyMatch[1].replace(/\./g, ''), 10);
    if (Number.isFinite(parsedQty) && parsedQty > 0) {
      specQty = parsedQty;
      variantTitle = qtyMatch[2].trim();
    }
  }

  let size: string | undefined;
  let paper: string | undefined;
  let colors: string | undefined;
  const finishParts: string[] = [];

  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const segNorm = normalizeHeader(seg);

    // Ex: "4x0", "4x4", "4x1", "1x0", "1x1"
    if (/^\d\s*x\s*\d$/i.test(seg) || segNorm === 'semimpressao') {
      colors = seg;
      continue;
    }

    // Ex: "370x320mm em Tecido Active Ice UV 50+" or "90x50mm em Couché 300g"
    const sizeEmMatch = seg.match(/^(.+?(?:mm|cm|m|pol))\s+em\s+(.+)$/i);
    if (sizeEmMatch) {
      if (!size) size = sizeEmMatch[1].trim();
      if (!paper) paper = sizeEmMatch[2].trim();
      continue;
    }

    // Ex: "370x320mm" or "21x29,7cm"
    if (!size && /\d+(?:[.,]\d+)?\s*x\s*\d+(?:[.,]\d+)?\s*(?:mm|cm|m)/i.test(seg)) {
      size = seg;
      continue;
    }

    // Ex: "em Papel Couché 300g"
    const emOnly = seg.match(/^em\s+(.+)$/i);
    if (emOnly && !paper) {
      paper = emOnly[1].trim();
      continue;
    }

    finishParts.push(seg);
  }

  return {
    specQty,
    variantTitle: variantTitle || undefined,
    size,
    paper,
    colors,
    finishing: finishParts.length ? finishParts.join(' · ') : undefined,
  };
}

function extractQuantityFromText(raw: string): number {
  if (!raw) return 0;
  const match = raw.match(/([\d.]+)/);
  if (!match) return 0;
  const n = parseInt(match[1].replace(/\./g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function safeHttpUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

export interface CsvParseResult {
  delimiter: string;
  headers: string[];
  rows: ParsedCsvRow[];
  skippedRows: number;
  error?: string;
}

export function parseFuturaCsv(content: string): CsvParseResult {
  const clean = content.replace(/^\uFEFF/, '').trim();
  if (!clean) {
    return { delimiter: ';', headers: [], rows: [], skippedRows: 0, error: 'O arquivo CSV está vazio.' };
  }

  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      delimiter: ';',
      headers: [],
      rows: [],
      skippedRows: 0,
      error: 'O arquivo precisa ter pelo menos uma linha de cabeçalho e uma linha de produto.',
    };
  }

  const firstLine = lines[0];
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter =
    tabCount >= semicolonCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semicolonCount >= commaCount
      ? ';'
      : ',';

  const headers = splitCsvLine(firstLine, delimiter);
  const normHeaders = headers.map(normalizeHeader);

  const findCol = (candidates: string[], exclude: string[] = []): number =>
    normHeaders.findIndex(
      (h) =>
        !exclude.some((ex) => h.includes(ex)) &&
        candidates.some((c) => h === c || h.includes(c))
    );

  // Supports real FuturaIM columns:
  // "Código do produto" | "Produto" | "Especificação" | "Preço no site" | "Preço por" | "Link"
  const skuIdx = findCol(['codigodoproduto', 'codigo', 'sku', 'cod', 'ref']);
  const nameIdx = findCol(['produto', 'nome', 'titulo', 'item'], ['codigo', 'link', 'url']);
  const specIdx = findCol(['especificacao', 'descricao', 'detalhe', 'variacao']);
  const catIdx = findCol(['categoria', 'linha', 'grupo', 'departamento']);
  const qtyIdx = findCol(['precopor', 'tiragem', 'quantidade', 'qtd', 'unidades', 'qty', 'porunidade']);
  const priceIdx = findCol(
    ['preconosite', 'precocusto', 'valorcusto', 'preco', 'valor', 'price', 'total'],
    ['precopor', 'porunidade']
  );
  const linkIdx = findCol(['link', 'url', 'endereco']);
  const paperIdx = findCol(['papel', 'material', 'substrato', 'gramatura']);
  const colorsIdx = findCol(['cores', 'cor', 'impressao']);
  const finishIdx = findCol(['acabamento', 'verniz', 'cobertura', 'laminacao']);
  const sizeIdx = findCol(['tamanho', 'formato', 'medida', 'dimensao']);
  const daysIdx = findCol(['prazo', 'producao', 'dias']);

  if (priceIdx === -1 || (skuIdx === -1 && nameIdx === -1)) {
    return {
      delimiter,
      headers,
      rows: [],
      skippedRows: 0,
      error:
        'Não encontramos as colunas obrigatórias. Use o modelo FuturaIM (Código do produto; Produto; Especificação; Preço no site; Preço por; Link) ou codigo;produto;categoria;tiragem;preco_custo.',
    };
  }

  const rows: ParsedCsvRow[] = [];
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const rawPrice = cols[priceIdx] ?? '';
    const costPrice = parseBrazilianNumber(rawPrice);
    if (!Number.isFinite(costPrice) || costPrice <= 0) {
      skippedRows++;
      continue;
    }

    const baseProductName = (nameIdx >= 0 ? cols[nameIdx] : '') || '';
    const rawSpec = specIdx >= 0 ? cols[specIdx] || '' : '';
    const parsedSpec = parseSpecification(rawSpec);

    const rawSku = skuIdx >= 0 ? cols[skuIdx] : '';
    const sku =
      (rawSku || baseProductName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 18)).trim().toUpperCase();
    if (!sku || (!baseProductName && !rawSpec)) {
      skippedRows++;
      continue;
    }

    // Build readable unique name when FuturaIM shares the same Produto name across variants
    let displayName = baseProductName.trim() || parsedSpec.variantTitle || sku;
    if (baseProductName && parsedSpec.variantTitle) {
      const sizeTag = parsedSpec.finishing?.match(/Tamanho\s+[A-Z0-9]+/i)?.[0];
      const baseNorm = normalizeHeader(baseProductName);
      const varNorm = normalizeHeader(parsedSpec.variantTitle);
      if (!varNorm.includes(baseNorm) && !baseNorm.includes(varNorm)) {
        displayName = `${baseProductName.trim()} — ${parsedSpec.variantTitle}`;
      } else if (parsedSpec.variantTitle.length > baseProductName.trim().length) {
        displayName = parsedSpec.variantTitle;
      }
      if (sizeTag && !normalizeHeader(displayName).includes(normalizeHeader(sizeTag))) {
        displayName = `${displayName} (${sizeTag.replace(/^Tamanho\s+/i, 'Tam. ')})`;
      }
    }

    const rawQty = qtyIdx >= 0 ? cols[qtyIdx] : '';
    const qtyNum =
      extractQuantityFromText(rawQty) ||
      parsedSpec.specQty ||
      1;

    const category = inferCategory(
      catIdx >= 0 && cols[catIdx] ? cols[catIdx] : `${baseProductName} ${rawSpec}`
    );

    rows.push({
      sku,
      name: displayName.slice(0, 140),
      baseName: baseProductName.trim().slice(0, 120) || undefined,
      category,
      quantity: Math.max(1, qtyNum),
      costPrice: Math.round(costPrice * 100) / 100,
      shortDescription: rawSpec ? rawSpec.slice(0, 140) : undefined,
      description: rawSpec || undefined,
      paper: (paperIdx >= 0 && cols[paperIdx]) || parsedSpec.paper,
      colors: (colorsIdx >= 0 && cols[colorsIdx]) || parsedSpec.colors,
      finishing: (finishIdx >= 0 && cols[finishIdx]) || parsedSpec.finishing,
      size: (sizeIdx >= 0 && cols[sizeIdx]) || parsedSpec.size,
      productionDays: daysIdx >= 0 ? cols[daysIdx] : undefined,
      supplierUrl: linkIdx >= 0 ? safeHttpUrl(cols[linkIdx]) : undefined,
    });
  }

  if (rows.length === 0) {
    return {
      delimiter,
      headers,
      rows: [],
      skippedRows,
      error: 'Nenhuma linha válida de preço foi encontrada no CSV.',
    };
  }

  return { delimiter, headers, rows, skippedRows };
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const trimmed = str.replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (safe.includes(';') || safe.includes('"') || safe.includes(',')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateSampleFuturaCsv(): string {
  return [
    'Código do produto;Produto;Especificação;Preço no site;Preço por;Link',
    '123627;Abadá Personalizado;1 Abadá Alça Larga Transpassada - 370x320mm em Tecido Active Ice UV 50+ - 4x0 - Impressão Ultra HD Sublimática - Tamanho P - Costura;45,99;1 unidade;https://www.futuraim.com.br/produto/abada-personalizado?id=123627',
    '123635;Abadá Personalizado;1 Abadá Alça Larga Transpassada - 400x350mm em Tecido Active Ice UV 50+ - 4x0 - Impressão Ultra HD Sublimática - Tamanho M - Costura;45,99;1 unidade;https://www.futuraim.com.br/produto/abada-personalizado?id=123635',
    '123418;Abadá Personalizado;1 Abadá Com Babado e Decote - 490x740mm em Tecido Favo - 4x0 - Impressão Ultra HD Sublimática - Tamanho P - Costura;35,99;1 unidade;https://www.futuraim.com.br/produto/abada-personalizado?id=123418',
    '123782;Abadá Personalizado;1 Abadá Personalizado - 490x700mm em Tecido Poliéster - 4x0 - Impressão Ultra HD Sublimática - Tamanho P - Costura;25,99;1 unidade;https://www.futuraim.com.br/produto/abada-personalizado?id=123782',
    'FIM-CV-UV300;Cartão de Visita Couché 300g;1000 Cartões de Visita - 90x50mm em Couché 300g - 4x4 - Verniz UV Total Frente;47,90;1000 unidades;https://www.futuraim.com.br/produto/cartao-de-visita?id=FIM-CV-UV300',
    'FIM-FL-A5;Panfleto A5 Couché 115g;1000 Panfletos A5 - 148x210mm em Couché Brilho 115g - 4x4 - Refile Reto;89,90;1000 unidades;https://www.futuraim.com.br/produto/panfleto?id=FIM-FL-A5',
  ].join('\n');
}
