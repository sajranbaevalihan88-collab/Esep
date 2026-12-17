import type { Currency, Customer, Product, StoreSettings, Supplier } from '../types/domain';
import { uid } from './finance';
import {
  applyCatalogMatches,
  normalizeUnit,
  parseDebtRowsFromText,
  parseReceiptFromText,
  parseTableRowsFromText,
  reconstructTableTextFromWords,
  type OcrDebtRow,
  type OcrMode,
  type OcrParsedDocument,
  type OcrTableRow,
  type OcrWordBox,
} from './ocrParser';

export interface PreparedScanPage {
  id: string;
  originalDataUrl: string;
  displayDataUrl: string;
  ocrDataUrl: string;
  hash: string;
  rotateDeg: number;
  highContrast: boolean;
  fileName?: string;
}

/**
 * Compute a stable SHA-256 fingerprint for duplicate-photo protection.
 */
export async function computeImageHash(dataUrl: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(dataUrl.slice(0, 120_000) + `::${dataUrl.length}`);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .slice(0, 16)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  let h = 2166136261;
  const step = Math.max(1, Math.floor(dataUrl.length / 4096));
  for (let i = 0; i < dataUrl.length; i += step) {
    h ^= dataUrl.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}_${dataUrl.length}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
    img.onload = () => resolve(img);
    img.src = src;
  });
}

/**
 * Rotate, resize, and optionally enhance contrast (grayscale + background brightening)
 * so lined paper, faded ballpoint pen, and wrinkled receipts read cleanly in OCR.
 */
export async function renderScanCanvas(
  sourceDataUrl: string,
  options: { rotateDeg?: number; highContrast?: boolean; maxDim?: number; quality?: number } = {}
): Promise<string> {
  const img = await loadImage(sourceDataUrl);
  const rotateDeg = ((options.rotateDeg ?? 0) % 360 + 360) % 360;
  const maxDim = options.maxDim ?? 1600;
  const quality = options.quality ?? 0.85;
  const swapped = rotateDeg === 90 || rotateDeg === 270;

  const naturalW = swapped ? img.height : img.width;
  const naturalH = swapped ? img.width : img.height;
  const scale = Math.min(1, maxDim / Math.max(naturalW || 1, naturalH || 1));
  const outW = Math.max(1, Math.round(naturalW * scale));
  const outH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: Boolean(options.highContrast) });
  if (!ctx) return sourceDataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rotateDeg * Math.PI) / 180);
  const drawW = swapped ? outH : outW;
  const drawH = swapped ? outW : outH;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (options.highContrast) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const data = imgData.data;

    // 1. Find 15th and 85th luminance percentiles via coarse sampling to adapt to dark/bright lighting
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 16) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      hist[lum]++;
    }
    const totalSamples = Math.max(1, Math.floor(data.length / 16));
    let acc = 0;
    let low = 45;
    let high = 215;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc <= totalSamples * 0.08) low = v;
      if (acc <= totalSamples * 0.82) high = v;
    }
    const span = Math.max(40, high - low);

    // 2. Stretch contrast & push pale paper/notebook grid lines to clean white
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      let norm = ((lum - low) / span) * 255;
      if (norm > 188) norm = 255; // clean notebook paper background
      else if (norm < 55) norm = Math.max(0, norm * 0.65); // sharpen dark ink
      const v = Math.max(0, Math.min(255, Math.round(norm)));
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return canvas.toDataURL('image/jpeg', quality);
}

export async function prepareScanPageFromFile(
  file: File,
  options: { highContrast?: boolean } = {}
): Promise<PreparedScanPage> {
  const originalDataUrl = await readFileAsDataUrl(file);
  const highContrast = options.highContrast ?? true;
  const [hash, displayDataUrl, ocrDataUrl] = await Promise.all([
    computeImageHash(originalDataUrl),
    renderScanCanvas(originalDataUrl, { rotateDeg: 0, highContrast: false, maxDim: 1000, quality: 0.78 }),
    renderScanCanvas(originalDataUrl, { rotateDeg: 0, highContrast, maxDim: 1700, quality: 0.88 }),
  ]);

  return {
    id: uid('pg'),
    originalDataUrl,
    displayDataUrl,
    ocrDataUrl,
    hash,
    rotateDeg: 0,
    highContrast,
    fileName: file.name,
  };
}

export async function prepareScanPageFromDataUrl(
  dataUrl: string,
  options: { highContrast?: boolean; fileName?: string } = {}
): Promise<PreparedScanPage> {
  const highContrast = options.highContrast ?? true;
  const [hash, displayDataUrl, ocrDataUrl] = await Promise.all([
    computeImageHash(dataUrl),
    renderScanCanvas(dataUrl, { rotateDeg: 0, highContrast: false, maxDim: 1000, quality: 0.78 }),
    renderScanCanvas(dataUrl, { rotateDeg: 0, highContrast, maxDim: 1700, quality: 0.88 }),
  ]);
  return {
    id: uid('pg'),
    originalDataUrl: dataUrl,
    displayDataUrl,
    ocrDataUrl,
    hash,
    rotateDeg: 0,
    highContrast,
    fileName: options.fileName,
  };
}

export async function updateScanPageTransform(
  page: PreparedScanPage,
  patch: { rotateDeg?: number; highContrast?: boolean }
): Promise<PreparedScanPage> {
  const rotateDeg = patch.rotateDeg ?? page.rotateDeg;
  const highContrast = patch.highContrast ?? page.highContrast;
  const [displayDataUrl, ocrDataUrl] = await Promise.all([
    renderScanCanvas(page.originalDataUrl, { rotateDeg, highContrast: false, maxDim: 1000, quality: 0.78 }),
    renderScanCanvas(page.originalDataUrl, { rotateDeg, highContrast, maxDim: 1700, quality: 0.88 }),
  ]);
  return {
    ...page,
    rotateDeg,
    highContrast,
    displayDataUrl,
    ocrDataUrl,
  };
}

// Lazily initialized singleton Tesseract worker for fast repeated scans
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedWorkerPromise: Promise<any> | null = null;
let activeProgressCb: ((pct: number, text: string) => void) | null = null;

async function getTesseractWorker() {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      const worker = await Tesseract.createWorker('rus+eng', 1, {
        logger: (m: { status?: string; progress?: number }) => {
          if (!activeProgressCb) return;
          const pct = Math.round((m.progress || 0) * 100);
          if (m.status === 'loading tesseract core' || m.status === 'initializing tesseract') {
            activeProgressCb(Math.min(25, Math.round(pct * 0.25)), 'Запуск модуля распознавания...');
          } else if (m.status === 'loading language traineddata') {
            activeProgressCb(25 + Math.round(pct * 0.35), `Загрузка словаря (рус/лат): ${pct}%`);
          } else if (m.status === 'recognizing text') {
            activeProgressCb(60 + Math.round(pct * 0.38), `Читаем текст и цифры: ${pct}%`);
          }
        },
      });
      return worker;
    })().catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

// Extract word boxes cleanly across Tesseract.js v5 and v6 result shapes
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractWordBoxes(data: any): OcrWordBox[] {
  const words: OcrWordBox[] = [];
  if (Array.isArray(data?.words) && data.words.length) {
    for (const w of data.words) {
      if (w?.text && w?.bbox) words.push({ text: String(w.text), bbox: w.bbox });
    }
    return words;
  }
  if (Array.isArray(data?.blocks)) {
    for (const block of data.blocks) {
      for (const para of block?.paragraphs || []) {
        for (const line of para?.lines || []) {
          for (const w of line?.words || []) {
            if (w?.text && w?.bbox) words.push({ text: String(w.text), bbox: w.bbox });
          }
        }
      }
    }
  }
  return words;
}

function getApiBase(settings: StoreSettings): string {
  const configured = (settings.syncConfig?.serverUrl || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location?.origin?.startsWith('http')) {
    return window.location.origin;
  }
  return '';
}

function normalizeGeminiPayload(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any,
  mode: OcrMode,
  products: Product[],
  existingEntities: (Customer | Supplier)[]
): OcrParsedDocument {
  const rawText = String(data?.rawText || '').trim();
  const date = typeof data?.date === 'string' ? data.date : undefined;
  const currency: Currency =
    data?.currency === 'USD' || data?.currency === 'RUB' ? data.currency : 'KGS';

  if (mode === 'notebook') {
    const debts: OcrDebtRow[] = Array.isArray(data?.debts)
      ? data.debts
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((d: any) => {
            const name = String(d?.name || '').trim();
            const amount = Number(d?.amount) || 0;
            const phone = String(d?.phone || '').trim();
            const normName = name.toLowerCase().replace(/ё/g, 'е').trim();
            const phoneDigits = phone.replace(/\D/g, '').slice(-9);
            const matched = existingEntities.find(
              (e) =>
                e.name.toLowerCase().replace(/ё/g, 'е').trim() === normName ||
                (phoneDigits.length >= 9 && e.phone.replace(/\D/g, '').slice(-9) === phoneDigits)
            );
            return {
              id: uid('dbt'),
              name,
              amount,
              currency: d?.currency === 'USD' || d?.currency === 'RUB' ? d.currency : 'KGS',
              date: String(d?.date || ''),
              phone,
              note: String(d?.note || ''),
              matchedEntityId: matched?.id,
            } as OcrDebtRow;
          })
          .filter((r: OcrDebtRow) => r.name && r.amount !== 0)
      : [];
    return { mode, engine: 'gemini', rawText, date, currency, items: [], debts };
  }

  if (mode === 'receipt') {
    const rec = data?.receipt || {};
    return {
      mode,
      engine: 'gemini',
      rawText,
      date: String(rec.date || date || ''),
      currency,
      items: [],
      debts: [],
      receipt: {
        total: Number(rec.total) || 0,
        date: String(rec.date || ''),
        category: String(rec.category || ''),
        note: String(rec.note || ''),
      },
    };
  }

  const rawItems: OcrTableRow[] = Array.isArray(data?.items)
    ? data.items
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((it: any) => {
          const qty = Math.max(0.01, Number(it?.qty) || 1);
          const unitPrice = Math.max(0, Number(it?.unitPrice) || 0);
          const total = Math.max(0, Number(it?.total) || Math.round(qty * unitPrice * 100) / 100);
          const finalPrice = unitPrice > 0 ? unitPrice : Math.round((total / qty) * 100) / 100;
          return {
            id: uid('ocr'),
            code: String(it?.code || '').trim(),
            name: String(it?.name || '').trim(),
            qty,
            unit: normalizeUnit(it?.unit),
            unitPrice: finalPrice,
            total: total || Math.round(qty * finalPrice * 100) / 100,
          } as OcrTableRow;
        })
        .filter((r: OcrTableRow) => r.name)
    : [];

  return {
    mode,
    engine: 'gemini',
    rawText,
    counterpartyName: data?.counterpartyName ? String(data.counterpartyName).trim() : undefined,
    date,
    currency,
    items: applyCatalogMatches(rawItems, products),
    debts: [],
  };
}

/**
 * Dual-mode document & table OCR:
 * 1. Tries AI Vision (/api/ocr/parse -> Gemini 2.5 Flash) when online & configured (best for cursive handwriting).
 * 2. Automatically falls back to built-in offline Tesseract.js + bounding-box table reconstruction (0 API keys, works offline).
 */
export async function recognizeDocumentPhotos(params: {
  pages: PreparedScanPage[];
  mode: OcrMode;
  products: Product[];
  existingCounterparties: (Customer | Supplier)[];
  settings: StoreSettings;
  onProgress?: (pct: number, statusText: string) => void;
}): Promise<OcrParsedDocument> {
  const { pages, mode, products, existingCounterparties, settings, onProgress } = params;
  if (!pages.length) {
    return { mode, engine: 'local', rawText: '', items: [], debts: [] };
  }

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
  const apiBase = getApiBase(settings);
  const customGeminiKey = (settings.ocrSettings?.geminiApiKey || '').trim();

  // 1. Try Server AI Vision (when online)
  if (isOnline && apiBase && !settings.syncConfig?.simulatedOffline) {
    try {
      onProgress?.(18, 'Отправляем фото на умное распознавание...');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (customGeminiKey) headers['X-Gemini-Key'] = customGeminiKey;
      const resp = await fetch(`${apiBase}/api/ocr/parse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode,
          images: pages.slice(0, 5).map((p) => p.displayDataUrl),
          storeName: settings.storeName,
          shopAliases: settings.ocrSettings?.shopAliases || '',
          expenseCategories: settings.expenseCategories,
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.ok && json?.data) {
          onProgress?.(100, 'Готово (ИИ-распознавание)');
          return normalizeGeminiPayload(json.data, mode, products, existingCounterparties);
        }
      }
    } catch {
      // Smoothly fall back to offline Tesseract.js
    }
  }

  // 2. Built-in Local / Offline OCR (Tesseract.js rus+eng + word-box table reconstruction)
  onProgress?.(10, 'Запуск встроенного распознавания (офлайн)...');
  activeProgressCb = onProgress || null;
  try {
    const worker = await getTesseractWorker();
    const pageTexts: string[] = [];

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      onProgress?.(
        Math.round(25 + (i / pages.length) * 65),
        pages.length > 1
          ? `Распознаём страницу ${i + 1} из ${pages.length}...`
          : 'Распознаём текст и таблицу...'
      );
      const result = await worker.recognize(p.ocrDataUrl, {}, { blocks: true, text: true });
      const words = extractWordBoxes(result?.data);
      const structuredText =
        words.length >= 4
          ? reconstructTableTextFromWords(words)
          : String(result?.data?.text || '').trim();
      if (structuredText) pageTexts.push(structuredText);
    }

    const combinedText = pageTexts.join('\n');
    onProgress?.(100, 'Таблица распознана');
    return parseRawTextByMode({
      rawText: combinedText,
      mode,
      products,
      existingCounterparties,
      settings,
      engine: 'local',
    });
  } finally {
    activeProgressCb = null;
  }
}

export function parseRawTextByMode(params: {
  rawText: string;
  mode: OcrMode;
  products: Product[];
  existingCounterparties: (Customer | Supplier)[];
  settings: StoreSettings;
  engine?: 'gemini' | 'local' | 'manual';
}): OcrParsedDocument {
  const { rawText, mode, products, existingCounterparties, settings, engine = 'manual' } = params;
  if (mode === 'notebook') {
    return {
      mode,
      engine,
      rawText,
      items: [],
      debts: parseDebtRowsFromText(rawText, existingCounterparties),
    };
  }
  if (mode === 'receipt') {
    const receipt = parseReceiptFromText(rawText, settings.expenseCategories);
    return {
      mode,
      engine,
      rawText,
      date: receipt.date || undefined,
      items: [],
      debts: [],
      receipt,
    };
  }
  const parsed = parseTableRowsFromText(rawText, products, {
    storeName: settings.storeName,
    shopAliases: settings.ocrSettings?.shopAliases,
  });
  return {
    mode,
    engine,
    rawText,
    counterpartyName: parsed.counterpartyName,
    date: parsed.date,
    currency: parsed.currency,
    items: parsed.items,
    debts: [],
  };
}
