import type { MarginSettings, Product, ProductCategory, RoundingMode } from '../types';
import { PRODUCT_CATEGORIES } from '../types';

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
  category: ProductCategory;
  quantity: number;
  costPrice: number;
  paper?: string;
  colors?: string;
  finishing?: string;
  size?: string;
  productionDays?: string;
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
  if (norm.includes('cartao') || norm.includes('visita')) return 'Cartões de Visita';
  if (norm.includes('panfleto') || norm.includes('folder') || norm.includes('flyer') || norm.includes('folheto')) {
    return 'Panfletos e Folders';
  }
  if (norm.includes('adesivo') || norm.includes('rotulo') || norm.includes('etiqueta') || norm.includes('vinil')) {
    return 'Adesivos e Rótulos';
  }
  if (norm.includes('banner') || norm.includes('lona') || norm.includes('faixa') || norm.includes('rollup')) {
    return 'Banners e Lonas';
  }
  if (norm.includes('papelaria') || norm.includes('timbrado') || norm.includes('envelope') || norm.includes('pasta') || norm.includes('bloco') || norm.includes('caderno')) {
    return 'Papelaria Corporativa';
  }
  if (norm.includes('brinde') || norm.includes('embalagem') || norm.includes('sacola') || norm.includes('caneca') || norm.includes('tag') || norm.includes('caixa')) {
    return 'Brindes e Embalagens';
  }
  const exact = PRODUCT_CATEGORIES.find((c) => normalizeHeader(c) === norm);
  return exact ?? 'Cartões de Visita';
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
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolonCount >= commaCount ? ';' : ',';

  const headers = splitCsvLine(firstLine, delimiter);
  const normHeaders = headers.map(normalizeHeader);

  const findCol = (candidates: string[]): number =>
    normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const skuIdx = findCol(['codigo', 'sku', 'cod', 'ref', 'id']);
  const nameIdx = findCol(['produto', 'nome', 'descricao', 'titulo', 'item']);
  const catIdx = findCol(['categoria', 'linha', 'grupo', 'departamento']);
  const qtyIdx = findCol(['tiragem', 'quantidade', 'qtd', 'unidades', 'qty']);
  const priceIdx = findCol(['precocusto', 'custo', 'valorcusto', 'preco', 'valor', 'price', 'total']);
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
        'Não encontramos as colunas obrigatórias. Use cabeçalhos como: codigo;produto;categoria;tiragem;preco_custo',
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

    const name = (nameIdx >= 0 ? cols[nameIdx] : '') || (skuIdx >= 0 ? cols[skuIdx] : '');
    const sku = (skuIdx >= 0 ? cols[skuIdx] : '') || name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 16);
    if (!name || !sku) {
      skippedRows++;
      continue;
    }

    const rawQty = qtyIdx >= 0 ? cols[qtyIdx] : '1000';
    const qtyNum = Math.max(1, Math.round(parseBrazilianNumber(rawQty) || 1));
    const category = inferCategory(catIdx >= 0 ? cols[catIdx] : name);

    rows.push({
      sku: sku.trim().toUpperCase(),
      name: name.trim(),
      category,
      quantity: qtyNum,
      costPrice: Math.round(costPrice * 100) / 100,
      paper: paperIdx >= 0 ? cols[paperIdx] : undefined,
      colors: colorsIdx >= 0 ? cols[colorsIdx] : undefined,
      finishing: finishIdx >= 0 ? cols[finishIdx] : undefined,
      size: sizeIdx >= 0 ? cols[sizeIdx] : undefined,
      productionDays: daysIdx >= 0 ? cols[daysIdx] : undefined,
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
    'codigo;produto;categoria;tiragem;preco_custo;papel;cores;acabamento;tamanho;prazo',
    'FIM-CV-UV300;Cartão de Visita Couché 300g UV Total Frente;Cartões de Visita;250;29,90;Couché 300g;4x4;UV Total Frente;9x5 cm;2 dias úteis',
    'FIM-CV-UV300;Cartão de Visita Couché 300g UV Total Frente;Cartões de Visita;500;38,50;Couché 300g;4x4;UV Total Frente;9x5 cm;2 dias úteis',
    'FIM-CV-UV300;Cartão de Visita Couché 300g UV Total Frente;Cartões de Visita;1000;47,90;Couché 300g;4x4;UV Total Frente;9x5 cm;2 dias úteis',
    'FIM-CV-UV300;Cartão de Visita Couché 300g UV Total Frente;Cartões de Visita;2500;99,00;Couché 300g;4x4;UV Total Frente;9x5 cm;3 dias úteis',
    'FIM-FL-A5;Panfleto A5 Couché 115g 4x4;Panfletos e Folders;1000;89,90;Couché Brilho 115g;4x4;Sem Verniz;14,8x21 cm;2 dias úteis',
    'FIM-FL-A5;Panfleto A5 Couché 115g 4x4;Panfletos e Folders;2500;134,50;Couché Brilho 115g;4x4;Sem Verniz;14,8x21 cm;3 dias úteis',
    'FIM-FL-A5;Panfleto A5 Couché 115g 4x4;Panfletos e Folders;5000;189,00;Couché Brilho 115g;4x4;Sem Verniz;14,8x21 cm;3 dias úteis',
    'FIM-AD-VIN5;Adesivo Vinil Brilho Corte Especial 5x5cm;Adesivos e Rótulos;250;52,00;Vinil Brilho 100g;4x0;Meio Corte;5x5 cm;3 dias úteis',
    'FIM-AD-VIN5;Adesivo Vinil Brilho Corte Especial 5x5cm;Adesivos e Rótulos;500;79,00;Vinil Brilho 100g;4x0;Meio Corte;5x5 cm;3 dias úteis',
    'FIM-AD-VIN5;Adesivo Vinil Brilho Corte Especial 5x5cm;Adesivos e Rótulos;1000;124,00;Vinil Brilho 100g;4x0;Meio Corte;5x5 cm;4 dias úteis',
    'FIM-BN-LON440;Banner em Lona 440g com Bastão e Corda 60x90cm;Banners e Lonas;1;39,90;Lona 440g;4x0;Bastão e Corda;60x90 cm;2 dias úteis',
    'FIM-BN-LON440;Banner em Lona 440g com Bastão e Corda 60x90cm;Banners e Lonas;5;175,00;Lona 440g;4x0;Bastão e Corda;60x90 cm;3 dias úteis',
    'FIM-PP-PASTA;Pasta com Bolsa Corporativa Couché 300g;Papelaria Corporativa;250;269,00;Couché 300g;4x0;Laminação Fosca;22x31 cm;5 dias úteis',
    'FIM-PP-PASTA;Pasta com Bolsa Corporativa Couché 300g;Papelaria Corporativa;500;389,00;Couché 300g;4x0;Laminação Fosca;22x31 cm;5 dias úteis',
    'FIM-BR-TAG;Tag Personalizada Couché 300g com Furo;Brindes e Embalagens;500;54,00;Couché 300g;4x4;Furo 4mm;5x9 cm;3 dias úteis',
  ].join('\n');
}
