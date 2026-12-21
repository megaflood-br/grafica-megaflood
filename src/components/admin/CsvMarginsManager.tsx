import { useMemo, useState } from 'react';
import {
  Upload,
  Download,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Save,
  AlertTriangle,
  RefreshCw,
  Filter,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  CsvImportRecord,
  MarginSettings,
  Product,
  ProductCategory,
  RoundingMode,
} from '../../types';
import { PRODUCT_CATEGORIES } from '../../types';
import {
  calculateSalePrice,
  formatBRL,
  formatDateBR,
  generateSampleFuturaCsv,
  getEffectiveMarginPercent,
  parseFuturaCsv,
  type ParsedCsvRow,
} from '../../lib/pricing';

interface CsvMarginsManagerProps {
  products: Product[];
  margins: MarginSettings;
  csvImports: CsvImportRecord[];
  authToken: string;
  onDataUpdated: (patch: {
    products?: Product[];
    margins?: MarginSettings;
    csvImports?: CsvImportRecord[];
  }) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type PreviewScope = 'all' | 'existing' | 'new';
type QtyFilter = 'all' | '1' | '2_100' | '101_500' | '501_1000' | '1001_plus';

interface IndexedCsvRow {
  idx: number;
  row: ParsedCsvRow;
  groupName: string;
  searchText: string;
}

const IMPORT_BATCH_SIZE = 500;
const LARGE_CSV_THRESHOLD = 500;
const CONFIRM_NEW_THRESHOLD = 1000;
const PREVIEW_PAGE_SIZE = 100;

export function CsvMarginsManager({
  products,
  margins,
  csvImports,
  authToken,
  onDataUpdated,
  onToast,
}: CsvMarginsManagerProps) {
  const [draftMargins, setDraftMargins] = useState<MarginSettings>(structuredClone(margins));
  const [savingMargins, setSavingMargins] = useState(false);

  const [parsedRows, setParsedRows] = useState<ParsedCsvRow[] | null>(null);
  const [previewFilter, setPreviewFilter] = useState('');
  const [excludeFilter, setExcludeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Todos');
  const [groupFilter, setGroupFilter] = useState<string>('Todos');
  const [qtyFilter, setQtyFilter] = useState<QtyFilter>('all');
  const [minCost, setMinCost] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [previewScope, setPreviewScope] = useState<PreviewScope>('all');
  const [previewLimit, setPreviewLimit] = useState(PREVIEW_PAGE_SIZE);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [importAsHidden, setImportAsHidden] = useState(false);

  const [filename, setFilename] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [skippedRows, setSkippedRows] = useState(0);

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
    processedRows: number;
    totalRows: number;
    mode: 'update_only' | 'upsert';
  } | null>(null);
  const [confirmLargeImport, setConfirmLargeImport] = useState(false);

  const existingSkuMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.sku.toUpperCase(), p);
    }
    return map;
  }, [products]);

  const indexedRows = useMemo<IndexedCsvRow[]>(() => {
    if (!parsedRows) return [];
    return parsedRows.map((row, idx) => {
      const groupName = (row.baseName || row.name.split(' — ')[0] || row.name).trim();
      const searchText = [
        row.sku,
        row.name,
        groupName,
        row.category,
        row.paper || '',
        row.size || '',
        row.finishing || '',
        row.colors || '',
      ]
        .join(' ')
        .toLowerCase();
      return { idx, row, groupName, searchText };
    });
  }, [parsedRows]);

  const scopeCounts = useMemo(() => {
    if (!parsedRows) return { all: 0, existing: 0, created: 0 };
    let existing = 0;
    for (const row of parsedRows) {
      if (existingSkuMap.has(row.sku)) existing++;
    }
    return {
      all: parsedRows.length,
      existing,
      created: parsedRows.length - existing,
    };
  }, [parsedRows, existingSkuMap]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of indexedRows) {
      counts.set(item.row.category, (counts.get(item.row.category) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [indexedRows]);

  const productGroupOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of indexedRows) {
      if (previewScope === 'existing' && !existingSkuMap.has(item.row.sku)) continue;
      if (previewScope === 'new' && existingSkuMap.has(item.row.sku)) continue;
      if (categoryFilter !== 'Todos' && item.row.category !== categoryFilter) continue;
      counts.set(item.groupName, (counts.get(item.groupName) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 400);
  }, [indexedRows, previewScope, categoryFilter, existingSkuMap]);

  const matchedExistingRows = useMemo(() => {
    if (!parsedRows) return [];
    return parsedRows.filter((row) => existingSkuMap.has(row.sku));
  }, [parsedRows, existingSkuMap]);

  const hasActiveFilters = Boolean(
    previewFilter.trim() ||
      excludeFilter.trim() ||
      categoryFilter !== 'Todos' ||
      groupFilter !== 'Todos' ||
      qtyFilter !== 'all' ||
      minCost.trim() ||
      maxCost.trim()
  );

  const visiblePreviewItems = useMemo(() => {
    if (indexedRows.length === 0) return [];
    const includeTerms = previewFilter
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const excludeTerms = excludeFilter
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const minVal = minCost.trim() === '' ? null : Number(minCost.replace(',', '.'));
    const maxVal = maxCost.trim() === '' ? null : Number(maxCost.replace(',', '.'));

    return indexedRows.filter(({ row, groupName, searchText }) => {
      if (previewScope === 'existing' && !existingSkuMap.has(row.sku)) return false;
      if (previewScope === 'new' && existingSkuMap.has(row.sku)) return false;
      if (categoryFilter !== 'Todos' && row.category !== categoryFilter) return false;
      if (groupFilter !== 'Todos' && groupName !== groupFilter) return false;

      if (qtyFilter !== 'all') {
        const q = row.quantity;
        if (qtyFilter === '1' && q !== 1) return false;
        if (qtyFilter === '2_100' && (q < 2 || q > 100)) return false;
        if (qtyFilter === '101_500' && (q < 101 || q > 500)) return false;
        if (qtyFilter === '501_1000' && (q < 501 || q > 1000)) return false;
        if (qtyFilter === '1001_plus' && q <= 1000) return false;
      }

      if (minVal !== null && Number.isFinite(minVal) && row.costPrice < minVal) return false;
      if (maxVal !== null && Number.isFinite(maxVal) && row.costPrice > maxVal) return false;

      if (includeTerms.length > 0 && !includeTerms.every((term) => searchText.includes(term))) {
        return false;
      }
      if (excludeTerms.length > 0 && excludeTerms.some((term) => searchText.includes(term))) {
        return false;
      }
      return true;
    });
  }, [
    indexedRows,
    previewScope,
    categoryFilter,
    groupFilter,
    qtyFilter,
    minCost,
    maxCost,
    previewFilter,
    excludeFilter,
    existingSkuMap,
  ]);

  const rowsToUpsert = useMemo(() => {
    if (selectedIndices.size > 0 && parsedRows) {
      const picked: ParsedCsvRow[] = [];
      for (const idx of selectedIndices) {
        if (parsedRows[idx]) picked.push(parsedRows[idx]);
      }
      return picked;
    }
    return visiblePreviewItems.map((it) => it.row);
  }, [selectedIndices, parsedRows, visiblePreviewItems]);

  const upsertNewSkuCount = useMemo(() => {
    const seen = new Set<string>();
    for (const row of rowsToUpsert) {
      if (!existingSkuMap.has(row.sku)) seen.add(row.sku);
    }
    return seen.size;
  }, [rowsToUpsert, existingSkuMap]);

  const visibleNewSkuTotal = useMemo(() => {
    const seen = new Set<string>();
    for (const item of visiblePreviewItems) {
      if (!existingSkuMap.has(item.row.sku)) seen.add(item.row.sku);
    }
    return seen.size;
  }, [visiblePreviewItems, existingSkuMap]);

  const displayedPageItems = useMemo(
    () => visiblePreviewItems.slice(0, previewLimit),
    [visiblePreviewItems, previewLimit]
  );

  const allDisplayedSelected =
    displayedPageItems.length > 0 && displayedPageItems.every((it) => selectedIndices.has(it.idx));

  function clearFilters() {
    setPreviewFilter('');
    setExcludeFilter('');
    setCategoryFilter('Todos');
    setGroupFilter('Todos');
    setQtyFilter('all');
    setMinCost('');
    setMaxCost('');
    setPreviewLimit(PREVIEW_PAGE_SIZE);
    setConfirmLargeImport(false);
  }

  function toggleRowSelection(idx: number) {
    setConfirmLargeImport(false);
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function toggleSelectDisplayed() {
    setConfirmLargeImport(false);
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (allDisplayedSelected) {
        for (const it of displayedPageItems) next.delete(it.idx);
      } else {
        for (const it of displayedPageItems) next.add(it.idx);
      }
      return next;
    });
  }

  function handleRemoveSelectedFromPreview() {
    if (!parsedRows || selectedIndices.size === 0) return;
    const removedCount = selectedIndices.size;
    setParsedRows((prev) => (prev ? prev.filter((_, idx) => !selectedIndices.has(idx)) : null));
    setSelectedIndices(new Set());
    setConfirmLargeImport(false);
    onToast(`${removedCount.toLocaleString('pt-BR')} linha(s) removida(s) da prévia.`);
  }

  function handleDownloadSample() {
    const csv = '\uFEFF' + generateSampleFuturaCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'exemplo-tabela-futuraim.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function processCsvContent(text: string, name: string) {
    setParseError(null);
    clearFilters();
    setSelectedIndices(new Set());
    const res = parseFuturaCsv(text);
    if (res.error) {
      setParsedRows(null);
      setParseError(res.error);
      return;
    }
    setFilename(name);
    setParsedRows(res.rows);
    setSkippedRows(res.skippedRows);
    const hasMatches = res.rows.some((r) => existingSkuMap.has(r.sku));
    const isLarge = res.rows.length > LARGE_CSV_THRESHOLD;
    setImportAsHidden(isLarge);
    if (isLarge && hasMatches) {
      setPreviewScope('existing');
    } else {
      setPreviewScope('all');
    }
  }

  function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result as ArrayBuffer;
      let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      // Fallback for Brazilian Excel exports saved in Windows-1252 / ISO-8859-1
      if (text.includes('\uFFFD')) {
        text = new TextDecoder('windows-1252').decode(buf);
      }
      processCsvContent(text, file.name);
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  }

  async function runChunkedImport(rowsToImport: ParsedCsvRow[], mode: 'update_only' | 'upsert') {
    if (rowsToImport.length === 0) return;
    setImporting(true);
    setConfirmLargeImport(false);

    const totalRows = rowsToImport.length;
    const totalBatches = Math.max(1, Math.ceil(totalRows / IMPORT_BATCH_SIZE));
    let accumulatedUpdated = 0;
    let accumulatedCreated = 0;

    setImportProgress({
      currentBatch: 1,
      totalBatches,
      processedRows: 0,
      totalRows,
      mode,
    });

    try {
      let lastProducts: Product[] | undefined;
      let lastCsvImports: CsvImportRecord[] | undefined;

      for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
        const start = batchIdx * IMPORT_BATCH_SIZE;
        const end = Math.min(start + IMPORT_BATCH_SIZE, totalRows);
        const chunk = rowsToImport.slice(start, end);
        const isFinalBatch = batchIdx === totalBatches - 1;

        setImportProgress({
          currentBatch: batchIdx + 1,
          totalBatches,
          processedRows: start,
          totalRows,
          mode,
        });

        const res = await fetch('/api/admin/csv-import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            filename,
            mode,
            newProductsActive: !importAsHidden,
            isFinalBatch,
            skipReturnProducts: !isFinalBatch,
            totalRows,
            accumulatedUpdated,
            accumulatedCreated,
            rows: chunk,
          }),
        });

        let json: {
          updatedProducts?: number;
          createdProducts?: number;
          products?: Product[];
          csvImports?: CsvImportRecord[];
          error?: string;
        } = {};

        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          json = (await res.json()) as typeof json;
        } else {
          if (res.status === 413) {
            onToast('Lote recusado pelo servidor (limite de tamanho HTTP 413).', 'error');
            return;
          }
          const rawText = await res.text();
          onToast(
            `Erro HTTP ${res.status} ao enviar lote ${batchIdx + 1}/${totalBatches}.${
              rawText ? '' : ' Verifique se o servidor está rodando.'
            }`,
            'error'
          );
          return;
        }

        if (!res.ok) {
          onToast(
            json.error || `Erro HTTP ${res.status} no lote ${batchIdx + 1}/${totalBatches}.`,
            'error'
          );
          return;
        }

        accumulatedUpdated += json.updatedProducts ?? 0;
        accumulatedCreated += json.createdProducts ?? 0;
        if (json.products) lastProducts = json.products;
        if (json.csvImports) lastCsvImports = json.csvImports;
      }

      if (lastProducts) {
        onDataUpdated({ products: lastProducts, csvImports: lastCsvImports });
      }
      setParsedRows(null);
      clearFilters();
      setSelectedIndices(new Set());
      setPreviewScope('all');
      onToast(
        mode === 'update_only'
          ? `Preços atualizados: ${accumulatedUpdated.toLocaleString('pt-BR')} produto(s) já cadastrado(s).`
          : `Tabela aplicada: ${accumulatedUpdated.toLocaleString('pt-BR')} atualizado(s) e ${accumulatedCreated.toLocaleString('pt-BR')} novo(s)${
              importAsHidden && accumulatedCreated > 0 ? ' (salvos como ocultos)' : ''
            }.`
      );
    } catch {
      onToast(
        'Falha de conexão durante o envio dos lotes. Verifique se o servidor está acessível e tente novamente.',
        'error'
      );
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  function handleClickImportFiltered() {
    if (rowsToUpsert.length === 0 || importing) return;
    if (upsertNewSkuCount > CONFIRM_NEW_THRESHOLD && !confirmLargeImport) {
      setConfirmLargeImport(true);
      return;
    }
    void runChunkedImport(rowsToUpsert, 'upsert');
  }

  async function handleSaveMargins(e: React.FormEvent) {
    e.preventDefault();
    setSavingMargins(true);
    try {
      const res = await fetch('/api/admin/margins', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(draftMargins),
      });
      const json = (await res.json()) as { margins?: MarginSettings; error?: string };
      if (!res.ok || !json.margins) {
        onToast(json.error || 'Erro ao salvar margens.', 'error');
        return;
      }
      onDataUpdated({ margins: json.margins });
      onToast('Margens recalculadas e publicadas na vitrine!');
    } catch {
      onToast('Erro de rede ao salvar margens.', 'error');
    } finally {
      setSavingMargins(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[#0B2D5B] font-display">Tabela CSV FuturaIM e Margens</h2>
        <p className="text-sm text-slate-600 mt-1">
          Suba a planilha de custos da FuturaIM para atualizar automaticamente todos os preços da vitrine com sua margem.
        </p>
      </div>

      {/* CSV Uploader */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#1351B4]" />
            <div>
              <h3 className="text-sm font-bold text-[#0B2D5B]">Importar planilha de preços (.csv)</h3>
              <p className="text-xs text-slate-500">
                Compatível direto com a tabela da FuturaIM (ponto e vírgula, vírgula ou tabulação, UTF-8 ou Excel Windows-1252).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar modelo CSV
            </button>
            <button
              type="button"
              onClick={() => processCsvContent(generateSampleFuturaCsv(), 'exemplo-futuraim-atualizado.csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1351B4]/40 text-[#1351B4] hover:bg-blue-50 text-xs font-semibold whitespace-nowrap"
            >
              Testar com exemplo
            </button>
          </div>
        </div>

        <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-[#1351B4] rounded-xl p-8 cursor-pointer bg-[#F6F8FB] transition-colors text-center">
          <Upload className="w-7 h-7 text-[#1351B4] mb-2" />
          <p className="text-sm font-semibold text-[#0B2D5B]">
            Clique para selecionar o arquivo CSV da FuturaIM
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Colunas FuturaIM: Código do produto · Produto · Especificação · Preço no site · Preço por · Link
          </p>
          <input type="file" accept=".csv,.txt,text/csv" onChange={handleCsvUpload} className="hidden" />
        </label>

        {parseError && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {parseError}
          </div>
        )}

        {/* Diff Preview */}
        {parsedRows && (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            {/* Large Master Sheet Banner */}
            {parsedRows.length > LARGE_CSV_THRESHOLD && (
              <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Planilha completa detectada: {parsedRows.length.toLocaleString('pt-BR')} linhas válidas
                    </p>
                    <p className="text-amber-800 mt-0.5">
                      Para manter a vitrine rápida, atualize apenas os{' '}
                      <strong className="tabular-nums">{scopeCounts.existing.toLocaleString('pt-BR')}</strong>{' '}
                      item(ns) já cadastrados ou filtre por nome/categoria antes de importar novos produtos. Os envios são feitos em lotes de {IMPORT_BATCH_SIZE} linhas.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="px-4 py-3.5 bg-[#F6F8FB] border-b border-slate-200 space-y-3">
              {/* Top header + action buttons */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#0B2D5B]">Prévia e seleção: {filename}</p>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {visiblePreviewItems.length.toLocaleString('pt-BR')} de {parsedRows.length.toLocaleString('pt-BR')} linhas filtradas
                    {' · '}
                    {visibleNewSkuTotal.toLocaleString('pt-BR')} produto(s) novo(s)
                    {selectedIndices.size > 0 ? ` · ${selectedIndices.size.toLocaleString('pt-BR')} marcado(s)` : ''}
                    {skippedRows > 0 ? ` (${skippedRows.toLocaleString('pt-BR')} ignoradas)` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => {
                      setParsedRows(null);
                      setSelectedIndices(new Set());
                      setConfirmLargeImport(false);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  {matchedExistingRows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void runChunkedImport(matchedExistingRows, 'update_only')}
                      disabled={importing}
                      className="px-3.5 py-1.5 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                    >
                      {importing && importProgress?.mode === 'update_only' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Atualizar só existentes ({matchedExistingRows.length.toLocaleString('pt-BR')})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClickImportFiltered}
                    disabled={importing || rowsToUpsert.length === 0}
                    className="px-4 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                  >
                    {importing && importProgress?.mode === 'upsert' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {selectedIndices.size > 0
                      ? `Importar selecionados (${selectedIndices.size.toLocaleString('pt-BR')})`
                      : `Importar filtrados (${visiblePreviewItems.length.toLocaleString('pt-BR')})`}
                  </button>
                </div>
              </div>

              {/* Filter Panel */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0B2D5B] uppercase tracking-wide">
                    <Filter className="w-3.5 h-3.5 text-[#1351B4]" />
                    Filtrar antes de colocar no site
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    {selectedIndices.size > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={handleRemoveSelectedFromPreview}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />
                          Excluir marcadas ({selectedIndices.size.toLocaleString('pt-BR')})
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedIndices(new Set())}
                          className="text-[11px] font-semibold text-[#1351B4] hover:underline"
                        >
                          Limpar seleção
                        </button>
                      </>
                    )}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0B2D5B]"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Limpar filtros
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <input
                    type="search"
                    value={previewFilter}
                    onChange={(e) => {
                      setPreviewFilter(e.target.value);
                      setPreviewLimit(PREVIEW_PAGE_SIZE);
                      setConfirmLargeImport(false);
                    }}
                    placeholder="Incluir (ex: cartao 300g)"
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={excludeFilter}
                    onChange={(e) => {
                      setExcludeFilter(e.target.value);
                      setPreviewLimit(PREVIEW_PAGE_SIZE);
                      setConfirmLargeImport(false);
                    }}
                    placeholder="Excluir (ex: infantil, amostra)"
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      setGroupFilter('Todos');
                      setPreviewLimit(PREVIEW_PAGE_SIZE);
                      setConfirmLargeImport(false);
                    }}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                  >
                    <option value="Todos">Todas as categorias ({parsedRows.length.toLocaleString('pt-BR')})</option>
                    {categoryCounts.map(([cat, count]) => (
                      <option key={cat} value={cat}>
                        {cat} ({count.toLocaleString('pt-BR')})
                      </option>
                    ))}
                  </select>
                  <select
                    value={groupFilter}
                    onChange={(e) => {
                      setGroupFilter(e.target.value);
                      setPreviewLimit(PREVIEW_PAGE_SIZE);
                      setConfirmLargeImport(false);
                    }}
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                  >
                    <option value="Todos">Todos os produtos FuturaIM</option>
                    {productGroupOptions.map(([group, count]) => (
                      <option key={group} value={group}>
                        {group} ({count.toLocaleString('pt-BR')})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={qtyFilter}
                      onChange={(e) => {
                        setQtyFilter(e.target.value as QtyFilter);
                        setPreviewLimit(PREVIEW_PAGE_SIZE);
                        setConfirmLargeImport(false);
                      }}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                    >
                      <option value="all">Qualquer tiragem</option>
                      <option value="1">1 unidade</option>
                      <option value="2_100">2 a 100 un</option>
                      <option value="101_500">101 a 500 un</option>
                      <option value="501_1000">501 a 1.000 un</option>
                      <option value="1001_plus">Acima de 1.000 un</option>
                    </select>
                    <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <span>Custo R$:</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={minCost}
                        onChange={(e) => {
                          setMinCost(e.target.value);
                          setPreviewLimit(PREVIEW_PAGE_SIZE);
                          setConfirmLargeImport(false);
                        }}
                        placeholder="Mín"
                        className="w-20 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs tabular-nums"
                      />
                      <span>até</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={maxCost}
                        onChange={(e) => {
                          setMaxCost(e.target.value);
                          setPreviewLimit(PREVIEW_PAGE_SIZE);
                          setConfirmLargeImport(false);
                        }}
                        placeholder="Máx"
                        className="w-20 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={importAsHidden}
                      onChange={(e) => setImportAsHidden(e.target.checked)}
                    />
                    Cadastrar novos como ocultos (revisar antes de publicar)
                  </label>
                </div>
              </div>

              {/* Scope tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewScope('all');
                    setGroupFilter('Todos');
                    setPreviewLimit(PREVIEW_PAGE_SIZE);
                    setConfirmLargeImport(false);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors tabular-nums ${
                    previewScope === 'all'
                      ? 'bg-[#0B2D5B] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  Todos ({scopeCounts.all.toLocaleString('pt-BR')})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewScope('existing');
                    setGroupFilter('Todos');
                    setPreviewLimit(PREVIEW_PAGE_SIZE);
                    setConfirmLargeImport(false);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors tabular-nums ${
                    previewScope === 'existing'
                      ? 'bg-[#1351B4] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  Já no catálogo ({scopeCounts.existing.toLocaleString('pt-BR')})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewScope('new');
                    setGroupFilter('Todos');
                    setPreviewLimit(PREVIEW_PAGE_SIZE);
                    setConfirmLargeImport(false);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors tabular-nums ${
                    previewScope === 'new'
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  Novos na planilha ({scopeCounts.created.toLocaleString('pt-BR')})
                </button>
              </div>

              {/* Progress bar during chunked upload */}
              {importProgress && (
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0B2D5B]">
                      Enviando lote {importProgress.currentBatch} de {importProgress.totalBatches}...
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {Math.round((importProgress.currentBatch / importProgress.totalBatches) * 100)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1351B4] transition-all duration-200"
                      style={{
                        width: `${Math.max(
                          6,
                          Math.round((importProgress.currentBatch / importProgress.totalBatches) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Inline confirmation for adding >1,000 new products */}
              {confirmLargeImport && !importing && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-red-900">
                    Atenção: você está prestes a cadastrar{' '}
                    <strong className="tabular-nums">{upsertNewSkuCount.toLocaleString('pt-BR')}</strong>{' '}
                    novos produtos de uma vez. Isso pode deixar o arquivo de catálogo e o painel mais lentos. Deseja continuar mesmo assim?
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmLargeImport(false)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
                    >
                      Vou filtrar primeiro
                    </button>
                    <button
                      type="button"
                      onClick={() => void runChunkedImport(rowsToUpsert, 'upsert')}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      Confirmar e enviar lotes
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white border-b border-slate-200 text-slate-500 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={allDisplayedSelected}
                        onChange={toggleSelectDisplayed}
                        aria-label="Selecionar linhas exibidas"
                      />
                    </th>
                    <th className="py-2 px-3 font-semibold">Ação</th>
                    <th className="py-2 px-3 font-semibold">Código / Produto</th>
                    <th className="py-2 px-3 font-semibold">Categoria</th>
                    <th className="py-2 px-3 font-semibold text-right">Qtd</th>
                    <th className="py-2 px-3 font-semibold text-right">Custo Atual</th>
                    <th className="py-2 px-3 font-semibold text-right">Preço Site</th>
                    <th className="py-2 px-3 font-semibold text-right">Venda (c/ margem)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedPageItems.map(({ idx, row }) => {
                    const existing = existingSkuMap.get(row.sku);
                    const oldTier = existing?.tiers.find((t) => t.quantity === row.quantity);
                    const marginPct = existing
                      ? getEffectiveMarginPercent(existing, draftMargins)
                      : (draftMargins.categoryMargins[row.category] ?? draftMargins.globalMarginPercent);
                    const newSale = calculateSalePrice(
                      row.costPrice,
                      marginPct,
                      draftMargins.fixedFeePerItem,
                      draftMargins.roundingMode
                    );
                    const checked = selectedIndices.has(idx);
                    return (
                      <tr
                        key={idx}
                        className={checked ? 'bg-blue-50/60' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRowSelection(idx)}
                            aria-label={`Selecionar ${row.sku}`}
                          />
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap font-medium">
                          {existing ? (
                            <span className="text-[#1351B4]">Atualizar</span>
                          ) : (
                            <span className="text-[#16A34A]">
                              {importAsHidden ? 'Novo (oculto)' : 'Novo'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 min-w-[220px]">
                          <span className="font-mono text-slate-500 mr-1.5">{row.sku}</span>
                          <span className="text-slate-900">{row.name}</span>
                          {row.size || row.paper ? (
                            <p className="text-[11px] text-slate-400 truncate max-w-[320px]">
                              {[row.size, row.paper, row.colors].filter(Boolean).join(' · ')}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{row.category}</td>
                        <td className="py-2 px-3 text-right tabular-nums">{row.quantity}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-slate-500">
                          {oldTier ? formatBRL(oldTier.costPrice) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-medium text-slate-900">
                          {formatBRL(row.costPrice)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-bold text-[#FF5A1F]">
                          {formatBRL(newSale)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {visiblePreviewItems.length === 0 && (
                <p className="text-center text-xs text-slate-500 py-6">
                  Nenhuma linha encontrada com o filtro atual.
                  {previewScope === 'existing' && scopeCounts.created > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPreviewScope('all')}
                      className="ml-1.5 text-[#1351B4] font-semibold hover:underline"
                    >
                      Ver todas as linhas
                    </button>
                  ) : hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ml-1.5 text-[#1351B4] font-semibold hover:underline"
                    >
                      Limpar filtros
                    </button>
                  ) : null}
                </p>
              )}
              {visiblePreviewItems.length > previewLimit && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-2.5 bg-[#F6F8FB] border-t border-slate-100 text-[11px] text-slate-600">
                  <span className="tabular-nums">
                    Exibindo {previewLimit.toLocaleString('pt-BR')} de{' '}
                    {visiblePreviewItems.length.toLocaleString('pt-BR')} linhas filtradas.
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewLimit((prev) => prev + PREVIEW_PAGE_SIZE)}
                    className="px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[#0B2D5B]"
                  >
                    Mostrar mais {PREVIEW_PAGE_SIZE}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Margin Rules Editor */}
      <form onSubmit={handleSaveMargins} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#0B2D5B]">Regras de Margem de Lucro (Markup)</h3>
            <p className="text-xs text-slate-500">
              Aplicado sobre o preço de custo da tabela FuturaIM em toda a vitrine e nos orçamentos do WhatsApp.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingMargins}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1351B4] hover:bg-[#0F4296] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {savingMargins ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Aplicar margens
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Margem global padrão (%)</label>
            <input
              type="number"
              min={0}
              max={500}
              step={1}
              value={draftMargins.globalMarginPercent}
              onChange={(e) =>
                setDraftMargins({ ...draftMargins, globalMarginPercent: Number(e.target.value) })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Taxa fixa adicional (R$)</label>
            <input
              type="number"
              min={0}
              max={500}
              step={0.5}
              value={draftMargins.fixedFeePerItem}
              onChange={(e) =>
                setDraftMargins({ ...draftMargins, fixedFeePerItem: Number(e.target.value) })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Arredondamento comercial</label>
            <select
              value={draftMargins.roundingMode}
              onChange={(e) =>
                setDraftMargins({ ...draftMargins, roundingMode: e.target.value as RoundingMode })
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value="end_90">Terminar em ,90 (ex: R$ 79,90)</option>
              <option value="end_00">Inteiro acima (ex: R$ 80,00)</option>
              <option value="nearest_5">Múltiplo de R$ 5,00</option>
              <option value="exact">Valor exato em centavos</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-700 mb-3">Margem personalizada por categoria (%)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {PRODUCT_CATEGORIES.map((cat: ProductCategory) => (
              <div key={cat} className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-3 py-2">
                <span className="text-xs text-slate-700 truncate">{cat}</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  placeholder={`${draftMargins.globalMarginPercent}%`}
                  value={draftMargins.categoryMargins[cat] ?? ''}
                  onChange={(e) =>
                    setDraftMargins({
                      ...draftMargins,
                      categoryMargins: {
                        ...draftMargins.categoryMargins,
                        [cat]: e.target.value === '' ? null : Number(e.target.value),
                      },
                    })
                  }
                  className="w-20 border border-slate-300 rounded px-2 py-1 text-xs text-right tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>
      </form>

      {/* Import History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-sm font-bold text-[#0B2D5B]">Histórico de Importações</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F6F8FB] text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Arquivo</th>
                <th className="py-2.5 px-4 font-semibold">Data</th>
                <th className="py-2.5 px-4 font-semibold text-right">Linhas</th>
                <th className="py-2.5 px-4 font-semibold text-right">Atualizados</th>
                <th className="py-2.5 px-4 font-semibold text-right">Novos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {csvImports.map((imp) => (
                <tr key={imp.id}>
                  <td className="py-2.5 px-4 font-mono text-slate-800">{imp.filename}</td>
                  <td className="py-2.5 px-4 tabular-nums text-slate-600">{formatDateBR(imp.importedAt)}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{imp.totalRows.toLocaleString('pt-BR')}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-[#1351B4] font-medium">
                    {imp.updatedProducts.toLocaleString('pt-BR')}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-[#16A34A] font-medium">
                    {imp.createdProducts.toLocaleString('pt-BR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
