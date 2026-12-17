import type { Currency, Customer, Product, Supplier, UnitType } from '../types/domain';
import { UNIT_OPTIONS } from '../types/domain';
import { uid } from './finance';

export type OcrMode = 'invoice' | 'purchase' | 'notebook' | 'receipt';

export interface OcrTableRow {
  id: string;
  code: string;
  name: string;
  qty: number;
  unit: UnitType;
  unitPrice: number;
  total: number;
  matchedProductId?: string;
  matchScore?: number;
  packMode?: boolean;
  packQty?: number;
  createNew?: boolean;
}

export interface OcrDebtRow {
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  date: string;
  phone: string;
  note: string;
  matchedEntityId?: string;
}

export interface OcrReceiptResult {
  total: number;
  date: string;
  category: string;
  note: string;
}

export interface OcrParsedDocument {
  mode: OcrMode;
  engine: 'gemini' | 'local' | 'manual';
  rawText: string;
  counterpartyName?: string;
  date?: string;
  currency?: Currency;
  items: OcrTableRow[];
  debts: OcrDebtRow[];
  receipt?: OcrReceiptResult;
}

export interface OcrWordBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Reconstruct clean row-by-row table text from OCR word bounding boxes.
 * Prevents multi-column paper tables from getting scrambled vertically.
 */
export function reconstructTableTextFromWords(words: OcrWordBox[]): string {
  const valid = words.filter((w) => w.text && w.text.trim() && w.bbox);
  if (!valid.length) return '';

  const heights = valid
    .map((w) => Math.max(8, w.bbox.y1 - w.bbox.y0))
    .sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 18;
  const rowTol = Math.max(8, medianH * 0.62);
  const colGap = Math.max(18, medianH * 1.9);

  const sorted = [...valid].sort((a, b) => {
    const cyA = (a.bbox.y0 + a.bbox.y1) / 2;
    const cyB = (b.bbox.y0 + b.bbox.y1) / 2;
    if (Math.abs(cyA - cyB) > rowTol) return cyA - cyB;
    return a.bbox.x0 - b.bbox.x0;
  });

  const rows: { cy: number; words: OcrWordBox[] }[] = [];
  for (const w of sorted) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const existing = rows.find((r) => Math.abs(r.cy - cy) <= rowTol);
    if (existing) {
      existing.words.push(w);
      existing.cy =
        existing.words.reduce((s, item) => s + (item.bbox.y0 + item.bbox.y1) / 2, 0) /
        existing.words.length;
    } else {
      rows.push({ cy, words: [w] });
    }
  }

  rows.sort((a, b) => a.cy - b.cy);

  return rows
    .map((row) => {
      row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      let line = '';
      let prevX1: number | null = null;
      for (const w of row.words) {
        const token = w.text.trim();
        if (!token) continue;
        if (prevX1 !== null) {
          const gap = w.bbox.x0 - prevX1;
          line += gap > colGap ? '  |  ' : ' ';
        }
        line += token;
        prevX1 = w.bbox.x1;
      }
      return line.trim();
    })
    .filter(Boolean)
    .join('\n');
}

const UNIT_MAP: [RegExp, UnitType][] = [
  [/^(шт\.?|штук[аи]?|даана|д\.?|pcs?)$/i, 'шт'],
  [/^(меш\.?|мешк[аиов]*|мешок|кап)$/i, 'мешок'],
  [/^(уп\.?|упак\.?|упаков[а-я]*|кор\.?|короб[а-я]*|box)$/i, 'упак'],
  [/^(пач\.?|пачк[аи]?|пачек)$/i, 'пачка'],
  [/^(м2|м²|кв\.?\s?м|квм|m2)$/i, 'м²'],
  [/^(м3|м³|куб\.?\s?м?|m3)$/i, 'м³'],
  [/^(м\.?|метр[аовы]*|пог\.?\s?м)$/i, 'м'],
  [/^(кг\.?|кило[а-я]*|kg)$/i, 'кг'],
  [/^(т\.?|тн\.?|тонн[аы]?)$/i, 'т'],
  [/^(л\.?|литр[аовы]*)$/i, 'л'],
  [/^(рул\.?|рулон[аовы]*)$/i, 'рулон'],
  [/^(лист[аовы]?|лст\.?)$/i, 'лист'],
  [/^(компл\.?|комплект[аовы]?|к-т|набор)$/i, 'компл'],
  [/^(пар[аы]?)$/i, 'пара'],
];

export function normalizeUnit(raw?: string): UnitType {
  const s = String(raw || '').trim();
  if (!s) return 'шт';
  if ((UNIT_OPTIONS as string[]).includes(s)) return s as UnitType;
  for (const [re, unit] of UNIT_MAP) {
    if (re.test(s)) return unit;
  }
  return 'шт';
}

function normalizeStr(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-яөүң0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLocalizedNumber(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/[OoОо]/g, '0')
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[^0-9.\-]/g, '');
  // Handle thousands dot like 1.500 when there are 3 digits after dot and no decimal intent
  const dotMatch = cleaned.match(/^(-?\d+)\.(\d{3})$/);
  if (dotMatch) {
    return Number(`${dotMatch[1]}${dotMatch[2]}`);
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function extractDateIso(text: string): string {
  // Match DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YY
  const full = text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (full) {
    const d = Number(full[1]);
    const m = Number(full[2]);
    let y = Number(full[3]);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2020 && y <= 2035) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return iso[0];
  return '';
}

function detectCurrency(text: string): Currency {
  if (/(\$|usd|долл)/i.test(text)) return 'USD';
  if (/(₽|rub|руб)/i.test(text)) return 'RUB';
  return 'KGS';
}

function extractPhone(text: string): { phone: string; stripped: string } {
  // Match KG phone numbers: +996 555 12-34-56, 0555123456, 0700 12 34 56, 996777123456
  const re = /(?:\+?996[\s\-()]?\d{3}[\s\-()]?\d{2,3}[\s\-()]?\d{2,3}[\s\-()]?\d{0,2}|0[2579]\d{2}[\s\-()]?\d{2,3}[\s\-()]?\d{2,3}[\s\-()]?\d{0,2})/;
  const m = text.match(re);
  if (!m) return { phone: '', stripped: text };
  const digits = m[0].replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 13) return { phone: '', stripped: text };
  const phone = digits.startsWith('0') ? `+996${digits.slice(1)}` : digits.startsWith('996') ? `+${digits}` : m[0].trim();
  return { phone, stripped: text.replace(m[0], ' ') };
}

/**
 * Match a scanned item row against the store's product catalog (SKU, barcode, name, aliases).
 */
export function matchProductCatalog(
  row: { code?: string; name: string; unit?: UnitType },
  products: Product[]
): { product?: Product; score: number } {
  const active = products.filter((p) => !p.archived && !p.deletedAt);
  if (!active.length) return { score: 0 };

  const normCode = normalizeStr(row.code || '');
  const normName = normalizeStr(row.name || '');

  // 1. Exact SKU or barcode match
  if (normCode.length >= 2) {
    const byCode = active.find(
      (p) =>
        (p.sku && normalizeStr(p.sku) === normCode) ||
        (p.barcode && normalizeStr(p.barcode) === normCode)
    );
    if (byCode) return { product: byCode, score: 1 };
  }

  if (!normName) return { score: 0 };
  const queryTokens = normName.split(' ').filter((t) => t.length >= 2);

  let best: Product | undefined;
  let bestScore = 0;

  for (const p of active) {
    const candidates = [
      p.name,
      ...(p.aliases || '')
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ];

    for (const cand of candidates) {
      const nc = normalizeStr(cand);
      if (!nc) continue;
      if (nc === normName) return { product: p, score: 0.98 };
      if (nc.includes(normName) || normName.includes(nc)) {
        const lenRatio = Math.min(nc.length, normName.length) / Math.max(nc.length, normName.length);
        const s = 0.72 + lenRatio * 0.22;
        if (s > bestScore) {
          bestScore = s;
          best = p;
        }
        continue;
      }

      const candTokens = nc.split(' ').filter((t) => t.length >= 2);
      if (!queryTokens.length || !candTokens.length) continue;

      let hits = 0;
      for (const qt of queryTokens) {
        if (candTokens.some((ct) => ct === qt || (qt.length >= 4 && ct.startsWith(qt.slice(0, 4))))) {
          hits++;
        }
      }
      const unionSize = new Set([...queryTokens, ...candTokens]).size;
      const score = (hits / Math.max(1, Math.min(queryTokens.length, candTokens.length))) * 0.65 + (hits / Math.max(1, unionSize)) * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
  }

  return bestScore >= 0.48 ? { product: best, score: Math.round(bestScore * 100) / 100 } : { score: 0 };
}

export function applyCatalogMatches(rows: OcrTableRow[], products: Product[]): OcrTableRow[] {
  return rows.map((r) => {
    const { product, score } = matchProductCatalog(r, products);
    if (!product) {
      return { ...r, matchedProductId: undefined, matchScore: 0, createNew: true };
    }
    const isPackScanned =
      (r.unit === 'упак' || r.unit === 'пачка') &&
      product.packQty > 1 &&
      product.unit !== 'упак' &&
      product.unit !== 'пачка';
    return {
      ...r,
      matchedProductId: product.id,
      matchScore: score,
      packQty: product.packQty || 1,
      packMode: r.packMode ?? isPackScanned,
      createNew: false,
    };
  });
}

const SKIP_HEADER_RE =
  /^(№|#|п\/п|наименование|товар|позиция|кол-?во|количество|цена|сумма|итого|всего|к оплате|бардыгы|подпись|сдал|принял|отпустил|получил|дата|накладная|счет|чек|инн|окпо|адрес|тел\.?)(?=$|[\s:|.;\-–\/])/i;

function isOwnStoreName(candidate: string, storeName?: string, shopAliases?: string): boolean {
  const nc = normalizeStr(candidate);
  if (!nc) return true;
  const variants = [
    storeName || '',
    ...(shopAliases || '')
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ]
    .map(normalizeStr)
    .filter((v) => v.length >= 2);
  return variants.some((v) => nc.includes(v) || v.includes(nc));
}

/**
 * Parse a paper table / invoice / handwritten list into structured product rows.
 */
export function parseTableRowsFromText(
  rawText: string,
  products: Product[],
  options?: { storeName?: string; shopAliases?: string }
): { items: OcrTableRow[]; counterpartyName?: string; date?: string; currency: Currency } {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let counterpartyName: string | undefined;
  let docDate = '';
  const currency = detectCurrency(rawText);
  const items: OcrTableRow[] = [];

  for (const rawLine of lines) {
    if (!docDate) {
      const maybeDate = extractDateIso(rawLine);
      if (maybeDate) docDate = maybeDate;
    }

    // Check counterparty header lines
    const cpMatch = rawLine.match(/^(?:клиент|покупатель|поставщик|кому|от|фирма|заказчик)\s*[:\-–]\s*(.+)$/i);
    if (cpMatch) {
      const candidate = cpMatch[1].trim();
      if (candidate && !isOwnStoreName(candidate, options?.storeName, options?.shopAliases)) {
        counterpartyName = candidate;
      }
      continue;
    }

    // Skip obvious headers & totals
    if (SKIP_HEADER_RE.test(rawLine)) continue;
    if (/^(итого|всего|к оплате|бардыгы|жалпы|скидка|долг|остаток)/i.test(rawLine)) continue;

    // Strip leading serial number like "1." "02)" "3 |"
    let line = rawLine.replace(/^\s*(?:№\s*)?\d{1,3}\s*[.)|:\-]\s+/, '').trim();
    if (!line) continue;

    // Optional supplier SKU code at start (e.g. НФ-000012, ART-44, 00-124)
    let code = '';
    const codeMatch = line.match(/^([A-ZА-Я]{1,4}[-_]\d{2,10}|\d{2,4}-\d{3,8})\s*[|;\t ]+(.+)$/i);
    if (codeMatch) {
      code = codeMatch[1].trim();
      line = codeMatch[2].trim();
    }

    // Split by explicit column separators if present
    const cells = line.split(/\s*[|;\t]\s*/).filter(Boolean);

    // Extract unit if explicitly present (ASCII-safe boundaries for Cyrillic!)
    let unit: UnitType = 'шт';
    const unitTokenMatch = line.match(
      /(?:^|[\s\d|;,×x*(])(шт\.?|штук[аи]?|меш\.?|мешк[аиов]*|мешок|уп\.?|упак\.?|упаков[а-я]*|кор\.?|пач\.?|пачк[аи]?|м2|м²|кв\.?\s?м|м3|м³|куб\.?|кг\.?|тн\.?|тонн[аы]?|литр[аовы]?|рул\.?|рулон[аовы]?|лист[аовы]?|компл\.?|пар[аы]?)(?=$|[\s|;,×x*):])/i
    );
    if (unitTokenMatch) {
      unit = normalizeUnit(unitTokenMatch[1]);
    }

    // Extract numeric tokens from the right/trailing portion (preserve dimensions like "М400" or "12мм" inside name!)
    let namePart = '';
    const numbers: number[] = [];

    if (cells.length >= 2) {
      const textCells: string[] = [];
      for (const cell of cells) {
        const cleanCell = cell
          .replace(/(?:сом|kgs|руб|usd|\$|₽|с\.)$/i, '')
          .replace(
            /(?:^|[\s\d])(шт\.?|штук[аи]?|меш\.?|мешк[аиов]*|мешок|уп\.?|упак\.?|кор\.?|пач\.?|кг\.?|л\.?|м\.?|м2|м²|м3|м³|рул\.?|лист|компл\.?)(?=$|[\s.,])/gi,
            (m, u) => m.slice(0, m.length - u.length)
          )
          .replace(/[×x*]/gi, ' ')
          .trim();
        // Check if cell is purely numeric (maybe 2 numbers like "10 x 450")
        if (cleanCell && /^[\d\s.,\-]+$/.test(cleanCell)) {
          const parts = cleanCell.match(/\d[\d\s]*(?:[.,]\d{1,2})?/g) || [];
          for (const p of parts) {
            const val = parseLocalizedNumber(p);
            if (val > 0) numbers.push(val);
          }
        } else {
          // Check for trailing number inside cell
          const cellNum = cell.match(/^(.+?)\s+(\d[\d\s]*(?:[.,]\d{1,2})?)\s*(?:шт|меш|уп|кг|л|м|сом|с\.|\$|₽)?\.?$/i);
          if (cellNum && textCells.length === 0 && !numbers.length) {
            textCells.push(cellNum[1].trim());
            const val = parseLocalizedNumber(cellNum[2]);
            if (val > 0) numbers.push(val);
          } else {
            textCells.push(cell.trim());
          }
        }
      }
      namePart = textCells.join(' ').trim();
    } else {
      // Single free-form line: e.g. "Цемент М400 10 меш x 480 = 4800" or "Гвозди 100мм  5 кг  180  900"
      const explicitExpr = line.match(
        /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(?:[а-я²³.]{1,7}\s*)?[×x*]\s*(\d[\d\s]*(?:[.,]\d{1,2})?)(?:\s*=?\s*(\d[\d\s]*(?:[.,]\d{1,2})?))?/i
      );
      if (explicitExpr) {
        namePart = explicitExpr[1].trim();
        numbers.push(parseLocalizedNumber(explicitExpr[2]));
        numbers.push(parseLocalizedNumber(explicitExpr[3]));
        if (explicitExpr[4]) numbers.push(parseLocalizedNumber(explicitExpr[4]));
      } else {
        // Pull trailing numeric columns separated by spaces/dashes
        const tokens = line
          .replace(/[—–=]/g, ' ')
          .replace(/(?:сом|сомов|kgs|руб|usd|\$|₽)/gi, ' ')
          .split(/\s+/)
          .filter(Boolean);

        // Scan from the right collecting standalone numbers and unit tokens
        let cutIdx = tokens.length;
        const rightNums: number[] = [];
        for (let i = tokens.length - 1; i >= 1; i--) {
          const tok = tokens[i];
          if (UNIT_MAP.some(([re]) => re.test(tok)) || /^[×x*]$/i.test(tok)) {
            cutIdx = i;
            continue;
          }
          if (/^\d+(?:[.,]\d{1,2})?$/.test(tok)) {
            // Join spaced thousands like "15" "000" ONLY when right side is exactly 3 digits & previous is 1-3 digits & we aren't splitting qty+price
            if (
              tok.length === 3 &&
              i >= 2 &&
              /^\d{1,3}$/.test(tokens[i - 1]) &&
              rightNums.length === 0 &&
              i === tokens.length - 1 &&
              tokens[i - 1] !== '0'
            ) {
              const joined = Number(`${tokens[i - 1]}${tok}`);
              rightNums.unshift(joined);
              i--;
              cutIdx = i;
              continue;
            }
            rightNums.unshift(parseLocalizedNumber(tok));
            cutIdx = i;
            continue;
          }
          break;
        }
        namePart = tokens.slice(0, cutIdx).join(' ').trim();
        numbers.push(...rightNums.filter((n) => n > 0));
      }
    }

    // Clean leftover punctuation from name
    namePart = namePart.replace(/^[\-–•*]+\s*/, '').replace(/[\-–:;,\s]+$/, '').trim();
    if (!namePart || namePart.length < 2 || numbers.length === 0) continue;
    // Skip lines that look purely like phone numbers or dates
    if (/^\+?\d[\d\s\-()]{7,}$/.test(namePart)) continue;

    let qty = 1;
    let unitPrice = 0;
    let total = 0;

    if (numbers.length >= 3) {
      const [n1, n2, n3] = numbers.slice(-3);
      // Check if n1 * n2 ≈ n3
      if (Math.abs(n1 * n2 - n3) <= Math.max(2, n3 * 0.03)) {
        qty = n1;
        unitPrice = n2;
        total = n3;
      } else {
        qty = n1;
        unitPrice = n2;
        total = Math.round(n1 * n2 * 100) / 100;
      }
    } else if (numbers.length === 2) {
      const [n1, n2] = numbers;
      // Typically qty + unitPrice (e.g. "5 шт 480") OR qty + total if n2 is exact large multiple?
      // If an explicit × or * was present, or n1 <= 500, default to qty=n1, unitPrice=n2
      qty = n1;
      unitPrice = n2;
      total = Math.round(qty * unitPrice * 100) / 100;
    } else {
      qty = 1;
      unitPrice = numbers[0];
      total = numbers[0];
    }

    items.push({
      id: uid('ocr'),
      code,
      name: namePart,
      qty: Math.max(0.01, qty),
      unit,
      unitPrice: Math.max(0, unitPrice),
      total: Math.max(0, total),
    });
  }

  return {
    items: applyCatalogMatches(items, products),
    counterpartyName,
    date: docDate || undefined,
    currency,
  };
}

/**
 * Parse a handwritten or printed debt notebook page into customer/supplier debt rows.
 * Supports negative advances (e.g. "-500" or "аванс 500"), dates, and KG phone numbers.
 */
export function parseDebtRowsFromText(
  rawText: string,
  existingEntities: (Customer | Supplier)[]
): OcrDebtRow[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: OcrDebtRow[] = [];

  for (const rawLine of lines) {
    if (SKIP_HEADER_RE.test(rawLine)) continue;
    if (/^(итого|всего|бардыгы|жалпы|тетрадь|список долгов)/i.test(rawLine)) continue;

    let line = rawLine.replace(/^\s*(?:№\s*)?\d{1,3}\s*[.)|:\-]\s+/, '').trim();
    if (!line) continue;

    const currency = detectCurrency(line);
    const isAdvanceWord = /(аванс|переплат|предоплат|плюс нам)/i.test(line);

    // 1. Extract and strip phone first so phone digits aren't treated as debt money!
    const { phone, stripped: noPhone } = extractPhone(line);
    line = noPhone;

    // 2. Extract and strip date
    const date = extractDateIso(line);
    if (date) {
      line = line.replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/, ' ').replace(/\b20\d{2}-\d{2}-\d{2}\b/, ' ');
    }

    // 3. Extract monetary amount (supports spaced thousands like "15 000", leading "-", and trailing words like "аванс" or notes)
    const amtMatch =
      line.match(/(-\s*)?(\d{1,3}(?:[\s.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(?:сом[аов]*|с\.?|kgs|usd|руб|₽|\$)/i) ||
      line.match(/(-\s*)?(\d{1,3}(?:[\s.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(?:аванс|переплат[а-я]*|долг)?\s*(?:\([^)]*\))?\s*$/i) ||
      line.match(/(?:^|\s)(-\s*)?(\d{1,3}(?:[\s.,]\d{3})+|\d+(?:[.,]\d{1,2})?)(?=\s|$)/);

    if (!amtMatch) continue;
    const isMinus = Boolean(amtMatch[1]) || isAdvanceWord;
    const rawNum = parseLocalizedNumber(amtMatch[2]);
    if (!rawNum) continue;
    const amount = isMinus ? -Math.abs(rawNum) : Math.abs(rawNum);

    // Extract name = everything before amount, cleaned up
    const idx = amtMatch.index ?? line.length;
    let name = line
      .slice(0, idx)
      .replace(/[|;\t—–]+/g, ' ')
      .replace(/(?:^|\s)(?:долг|аванс|сом|kgs|руб|usd)(?=$|[\s.,:;)])/gi, ' ')
      .replace(/[-:.,\s]+$/g, '')
      .trim();

    if (!name || name.length < 2) continue;

    // Match against existing customers/suppliers
    const normName = normalizeStr(name);
    const phoneDigits = phone.replace(/\D/g, '').slice(-9);
    const matched = existingEntities.find((e) => {
      if (normalizeStr(e.name) === normName) return true;
      if (phoneDigits.length >= 9 && e.phone.replace(/\D/g, '').slice(-9) === phoneDigits) return true;
      return false;
    });

    results.push({
      id: uid('dbt'),
      name,
      amount,
      currency,
      date,
      phone,
      note: isMinus ? 'Аванс / переплата из тетради' : '',
      matchedEntityId: matched?.id,
    });
  }

  return results;
}

const EXPENSE_HINTS: [RegExp, RegExp][] = [
  [/(бензин|дизел|азс|газпром|бишкек петрол|топлив|гсм|заправк)/i, /(гсм|топлив|бензин|транспорт)/i],
  [/(аренд|помещен|склад|контейнер)/i, /аренд/i],
  [/(доставк|портер|такси|груз|перевоз|карго)/i, /(доставк|логист|транспорт)/i],
  [/(электр|свет|вода|тепло|газ|интернет|связь|коммун)/i, /(коммун|свет|интернет|связь)/i],
  [/(зарплат|аванс|сотруд|продав|грузчик)/i, /зарплат/i],
  [/(пакет|скотч|пленк|короб|упаков|канц)/i, /(упаков|хоз|расходн)/i],
  [/(обед|кафе|чай|кофе|самс|еда|питан|продук)/i, /(питан|обед|хоз)/i],
];

/**
 * Parse a store/fuel/utility receipt into amount, date, guessed expense category, and note.
 */
export function parseReceiptFromText(
  rawText: string,
  expenseCategories: string[]
): OcrReceiptResult {
  const text = String(rawText || '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const date = extractDateIso(text);
  let total = 0;

  // Priority 1: Explicit total line ("ИТОГО", "К ОПЛАТЕ", "СУММА", "ВСЕГО", "БАРДЫГЫ")
  for (const line of lines) {
    if (/(итог|всего|к оплате|сумма|бардыгы|жалпы|total)/i.test(line)) {
      const m = line.match(/(\d{1,3}(?:[\s.,]\d{3})+|\d+(?:[.,]\d{1,2})?)/g);
      if (m && m.length) {
        const val = parseLocalizedNumber(m[m.length - 1]);
        if (val > 0 && val < 50_000_000) {
          total = Math.max(total, val);
        }
      }
    }
  }

  // Priority 2: Fallback to largest realistic monetary amount (excluding dates, INN/barcodes > 7 digits, phones)
  if (!total) {
    const cleaned = text
      .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ')
      .replace(/(?:\+?996|0[2579]\d{2})[\s\-()]?\d{2,3}[\s\-()]?\d{2,3}[\s\-()]?\d{0,2}/g, ' ')
      .replace(/\b\d{8,}\b/g, ' ');
    const nums = cleaned.match(/\b\d{1,3}(?:[\s]\d{3})+|\b\d{2,7}(?:[.,]\d{1,2})?\b/g) || [];
    for (const n of nums) {
      const val = parseLocalizedNumber(n);
      if (val >= 10 && val < 10_000_000) {
        total = Math.max(total, val);
      }
    }
  }

  // Guess expense category from store's configured categories
  let category = expenseCategories[0] || 'Прочее';
  for (const [textRe, catRe] of EXPENSE_HINTS) {
    if (textRe.test(text)) {
      const found = expenseCategories.find((c) => catRe.test(c));
      if (found) {
        category = found;
        break;
      }
    }
  }

  // Concise note from first meaningful non-numeric header line
  const noteCandidate = lines.find(
    (l) => l.length >= 3 && l.length <= 60 && /[а-яa-z]/i.test(l) && !/^(чек|касс|ккм|инн|фискал)/i.test(l)
  );

  return {
    total: Math.round(total * 100) / 100,
    date,
    category,
    note: noteCandidate ? noteCandidate.slice(0, 80) : '',
  };
}
