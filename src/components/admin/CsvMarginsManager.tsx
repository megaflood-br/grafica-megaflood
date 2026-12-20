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

const IMPORT_BATCH_SIZE = 500;
const LARGE_CSV_THRESHOLD = 500;
const CONFIRM_NEW_THRESHOLD = 1000;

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
  const [previewScope, setPreviewScope] = useState<PreviewScope>('all');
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

  const matchedExistingRows = useMemo(() => {
    if (!parsedRows) return [];
    return parsedRows.filter((row) => existingSkuMap.has(row.sku));
  }, [parsedRows, existingSkuMap]);

  const visiblePreviewRows = useMemo(() => {
    if (!parsedRows) return [];
    const q = previewFilter.trim().toLowerCase();
    return parsedRows.filter((row) => {
      if (previewScope === 'existing' && !existingSkuMap.has(row.sku)) return false;
      if (previewScope === 'new' && existingSkuMap.has(row.sku)) return false;
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        (row.paper || '').toLowerCase().includes(q)
      );
    });
  }, [parsedRows, previewFilter, previewScope, existingSkuMap]);

  const visibleNewSkuCount = useMemo(() => {
    const seen = new Set<string>();
    for (const row of visiblePreviewRows) {
      if (!existingSkuMap.has(row.sku)) seen.add(row.sku);
    }
    return seen.size;
  }, [visiblePreviewRows, existingSkuMap]);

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
    setPreviewFilter('');
    setConfirmLargeImport(false);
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
    // On massive master sheets, default view to existing matches if any exist
    if (res.rows.length > LARGE_CSV_THRESHOLD && hasMatches) {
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
      setPreviewFilter('');
      setPreviewScope('all');
      onToast(
        mode === 'update_only'
          ? `Preços atualizados: ${accumulatedUpdated.toLocaleString('pt-BR')} produto(s) já cadastrado(s).`
          : `Tabela aplicada: ${accumulatedUpdated.toLocaleString('pt-BR')} atualizado(s) e ${accumulatedCreated.toLocaleString('pt-BR')} novo(s).`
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
    if (visiblePreviewRows.length === 0 || importing) return;
    if (visibleNewSkuCount > CONFIRM_NEW_THRESHOLD && !confirmLargeImport) {
      setConfirmLargeImport(true);
      return;
    }
    void runChunkedImport(visiblePreviewRows, 'upsert');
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

            <div className="px-4 py-3 bg-[#F6F8FB] border-b border-slate-200 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#0B2D5B]">Prévia da importação: {filename}</p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {visiblePreviewRows.length.toLocaleString('pt-BR')} de {parsedRows.length.toLocaleString('pt-BR')} linhas na visualização
                    {skippedRows > 0 ? ` (${skippedRows.toLocaleString('pt-BR')} ignoradas)` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={previewFilter}
                    onChange={(e) => {
                      setPreviewFilter(e.target.value);
                      setConfirmLargeImport(false);
                    }}
                    placeholder="Filtrar (ex: Cartão, Abadá)..."
                    className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs w-48"
                  />
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => {
                      setParsedRows(null);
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
                    disabled={importing || visiblePreviewRows.length === 0}
                    className="px-4 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                  >
                    {importing && importProgress?.mode === 'upsert' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    Importar filtrados ({visiblePreviewRows.length.toLocaleString('pt-BR')})
                  </button>
                </div>
              </div>

              {/* Scope tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewScope('all');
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
                    <strong className="tabular-nums">{visibleNewSkuCount.toLocaleString('pt-BR')}</strong>{' '}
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
                      onClick={() => void runChunkedImport(visiblePreviewRows, 'upsert')}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      Confirmar e enviar lotes
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="max-h-80 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white border-b border-slate-200 text-slate-500 sticky top-0">
                  <tr>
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
                  {visiblePreviewRows.slice(0, 150).map((row, idx) => {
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
                    return (
                      <tr key={idx}>
                        <td className="py-2 px-3 whitespace-nowrap font-medium">
                          {existing ? (
                            <span className="text-[#1351B4]">Atualizar</span>
                          ) : (
                            <span className="text-[#16A34A]">Novo</span>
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
              {visiblePreviewRows.length === 0 && (
                <p className="text-center text-xs text-slate-500 py-6">
                  Nenhuma linha encontrada com o filtro atual.
                  {previewScope === 'existing' && scopeCounts.created > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewScope('all')}
                      className="ml-1.5 text-[#1351B4] font-semibold hover:underline"
                    >
                      Ver todas as linhas
                    </button>
                  )}
                </p>
              )}
              {visiblePreviewRows.length > 150 && (
                <p className="text-center text-[11px] text-slate-500 py-2 bg-[#F6F8FB] border-t border-slate-100 tabular-nums">
                  Exibindo as primeiras 150 linhas na prévia. Todas as{' '}
                  {visiblePreviewRows.length.toLocaleString('pt-BR')} linhas filtradas serão enviadas em lotes de {IMPORT_BATCH_SIZE} ao confirmar.
                </p>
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
