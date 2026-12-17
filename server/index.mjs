import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = process.env.ESEP_DB_PATH || path.join(DATA_DIR, 'esep-sync.sqlite');
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '0.0.0.0';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS sync_records (
    store_key TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    device_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (store_key, entity_type, entity_id)
  );

  CREATE TABLE IF NOT EXISTS sync_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    store_key TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    device_id TEXT NOT NULL,
    received_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sync_log_store_seq ON sync_log (store_key, seq);
  CREATE INDEX IF NOT EXISTS idx_sync_records_store_type ON sync_records (store_key, entity_type);

  CREATE TABLE IF NOT EXISTS fx_cache (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    usd REAL NOT NULL,
    rub REAL NOT NULL,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const defaultFx = db.prepare('SELECT * FROM fx_cache WHERE id = 1').get();
if (!defaultFx) {
  db.prepare(
    'INSERT INTO fx_cache (id, usd, rub, source, updated_at) VALUES (1, ?, ?, ?, ?)'
  ).run(87.45, 0.94, 'default-nbkr', new Date().toISOString());
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Store-Key, X-Device-Id, X-Gemini-Key',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function getLatestSeq(storeKey) {
  const row = storeKey
    ? db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM sync_log WHERE store_key = ?').get(storeKey)
    : db.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM sync_log').get();
  return Number(row?.max_seq || 0);
}

function sanitizeStoreKey(raw) {
  const s = String(raw || 'default-store').trim();
  return s.slice(0, 80) || 'default-store';
}

function applyPushChanges(storeKey, deviceId, changes) {
  const now = new Date().toISOString();
  let accepted = 0;
  let skipped = 0;
  const conflicts = [];

  const selectExisting = db.prepare(
    'SELECT updated_at, device_id, payload FROM sync_records WHERE store_key = ? AND entity_type = ? AND entity_id = ?'
  );
  const insertLog = db.prepare(
    'INSERT INTO sync_log (store_key, entity_type, entity_id, op, payload, updated_at, device_id, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const upsertRecord = db.prepare(`
    INSERT INTO sync_records (store_key, entity_type, entity_id, op, payload, updated_at, device_id, seq)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(store_key, entity_type, entity_id) DO UPDATE SET
      op = excluded.op,
      payload = excluded.payload,
      updated_at = excluded.updated_at,
      device_id = excluded.device_id,
      seq = excluded.seq
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const ch of changes) {
      if (!ch || !ch.entityType || !ch.entityId) {
        skipped++;
        continue;
      }
      const entityType = String(ch.entityType);
      const entityId = String(ch.entityId);
      const op = ch.op === 'delete' ? 'delete' : 'upsert';
      const updatedAt = String(ch.updatedAt || now);
      const payloadStr = JSON.stringify(ch.payload ?? {});

      const existing = selectExisting.get(storeKey, entityType, entityId);
      if (existing && String(existing.updated_at) > updatedAt) {
        skipped++;
        if (existing.device_id !== deviceId) {
          conflicts.push({
            entityType,
            entityId,
            serverUpdatedAt: existing.updated_at,
            clientUpdatedAt: updatedAt,
          });
        }
        continue;
      }

      const info = insertLog.run(storeKey, entityType, entityId, op, payloadStr, updatedAt, deviceId, now);
      const seq = Number(info.lastInsertRowid);
      upsertRecord.run(storeKey, entityType, entityId, op, payloadStr, updatedAt, deviceId, seq);
      accepted++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    accepted,
    skipped,
    conflicts,
    latestSeq: getLatestSeq(storeKey),
    serverTime: now,
  };
}

function getPullChanges(storeKey, sinceSeq, excludeDeviceId) {
  const rows = db
    .prepare(
      `SELECT seq, entity_type, entity_id, op, payload, updated_at, device_id
       FROM sync_log
       WHERE store_key = ? AND seq > ?
       ORDER BY seq ASC
       LIMIT 5000`
    )
    .all(storeKey, sinceSeq);

  // Deduplicate keeping the latest seq per (entity_type, entity_id)
  const latestMap = new Map();
  let maxSeq = sinceSeq;
  for (const r of rows) {
    const seq = Number(r.seq);
    if (seq > maxSeq) maxSeq = seq;
    if (excludeDeviceId && r.device_id === excludeDeviceId) {
      continue;
    }
    const key = `${r.entity_type}::${r.entity_id}`;
    latestMap.set(key, {
      seq,
      storeKey,
      deviceId: r.device_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      op: r.op,
      payload: JSON.parse(r.payload),
      updatedAt: r.updated_at,
    });
  }

  return {
    changes: Array.from(latestMap.values()),
    latestSeq: Math.max(maxSeq, getLatestSeq(storeKey)),
    serverTime: new Date().toISOString(),
  };
}

function getStoreStatus(storeKey) {
  const counts = db
    .prepare(
      `SELECT entity_type, COUNT(*) AS cnt
       FROM sync_records
       WHERE store_key = ? AND op != 'delete'
       GROUP BY entity_type`
    )
    .all(storeKey);

  const devices = db
    .prepare(
      `SELECT COUNT(DISTINCT device_id) AS cnt
       FROM sync_log
       WHERE store_key = ?`
    )
    .get(storeKey);

  const entityCounts = {};
  for (const row of counts) {
    entityCounts[row.entity_type] = Number(row.cnt);
  }

  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }

  return {
    storeKey,
    latestSeq: getLatestSeq(storeKey),
    deviceCount: Number(devices?.cnt || 0),
    entityCounts,
    dbSizeBytes,
    serverTime: new Date().toISOString(),
  };
}

async function fetchLiveFxRates() {
  const cached = db.prepare('SELECT * FROM fx_cache WHERE id = 1').get();
  const cacheAgeMs = cached ? Date.now() - Date.parse(cached.updated_at) : Infinity;
  if (cached && cacheAgeMs < 60 * 60 * 1000) {
    return {
      USD: Number(cached.usd),
      RUB: Number(cached.rub),
      source: cached.source,
      updatedAt: cached.updated_at,
      cached: true,
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (resp.ok) {
      const json = await resp.json();
      const kgsPerUsd = Number(json?.rates?.KGS);
      const rubPerUsd = Number(json?.rates?.RUB);
      if (kgsPerUsd > 50 && rubPerUsd > 20) {
        const usd = Math.round(kgsPerUsd * 100) / 100;
        const rub = Math.round((kgsPerUsd / rubPerUsd) * 1000) / 1000;
        const now = new Date().toISOString();
        db.prepare(
          'UPDATE fx_cache SET usd = ?, rub = ?, source = ?, updated_at = ? WHERE id = 1'
        ).run(usd, rub, 'open.er-api.com', now);
        return { USD: usd, RUB: rub, source: 'open.er-api.com', updatedAt: now, cached: false };
      }
    }
  } catch {
    // Offline or upstream timeout — smoothly fall back to cached rates
  }

  return {
    USD: Number(cached?.usd || 87.45),
    RUB: Number(cached?.rub || 0.94),
    source: cached?.source || 'offline-cache',
    updatedAt: cached?.updated_at || new Date().toISOString(),
    cached: true,
  };
}

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);

function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Esep Sync Server is running. Run "npm run build" to serve the web app from this port.');
    return;
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const requestedExt = path.extname(safePath).toLowerCase();
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Return real 404 for missing static assets (.png, .js, .webmanifest, etc.) so PWA checks never get HTML
    if (requestedExt && requestedExt !== '.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutable = pathname.startsWith('/assets/');
  const isSw = pathname === '/sw.js';
  const cacheHeader = isSw
    ? 'no-cache, no-store, must-revalidate'
    : isImmutable
      ? 'public, max-age=31536000, immutable'
      : 'no-cache, must-revalidate';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': cacheHeader,
    };
    if (isSw) {
      headers['Service-Worker-Allowed'] = '/';
    }

    const ae = String(req.headers['accept-encoding'] || '');
    if (COMPRESSIBLE_EXTS.has(ext) && content.length > 1024) {
      if (ae.includes('br')) {
        headers['Content-Encoding'] = 'br';
        headers['Vary'] = 'Accept-Encoding';
        res.writeHead(200, headers);
        res.end(zlib.brotliCompressSync(content));
        return;
      }
      if (ae.includes('gzip')) {
        headers['Content-Encoding'] = 'gzip';
        headers['Vary'] = 'Accept-Encoding';
        res.writeHead(200, headers);
        res.end(zlib.gzipSync(content));
        return;
      }
    }

    res.writeHead(200, headers);
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Store-Key, X-Device-Id, X-Gemini-Key',
    });
    res.end();
    return;
  }

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      return sendJson(res, 200, {
        ok: true,
        app: 'Esep Sync Server',
        version: '1.0.0',
        ...getStoreStatus(storeKey),
      });
    }

    if (pathname === '/api/sync/push' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const storeKey = sanitizeStoreKey(body.storeKey || req.headers['x-store-key']);
      const deviceId = String(body.deviceId || req.headers['x-device-id'] || 'unknown-device').slice(0, 80);
      const changes = Array.isArray(body.changes) ? body.changes : [];
      const result = applyPushChanges(storeKey, deviceId, changes);
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (pathname === '/api/sync/pull' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      const since = Math.max(0, Number(reqUrl.searchParams.get('since') || 0));
      const deviceId = reqUrl.searchParams.get('deviceId') || '';
      const result = getPullChanges(storeKey, since, deviceId);
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (pathname === '/api/sync/snapshot' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      const rows = db
        .prepare(
          `SELECT seq, entity_type, entity_id, op, payload, updated_at, device_id
           FROM sync_records
           WHERE store_key = ?`
        )
        .all(storeKey);
      const changes = rows.map((r) => ({
        seq: Number(r.seq),
        storeKey,
        deviceId: r.device_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        op: r.op,
        payload: JSON.parse(r.payload),
        updatedAt: r.updated_at,
      }));
      return sendJson(res, 200, {
        ok: true,
        changes,
        latestSeq: getLatestSeq(storeKey),
        serverTime: new Date().toISOString(),
      });
    }

    if (pathname === '/api/sync/status' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      return sendJson(res, 200, { ok: true, ...getStoreStatus(storeKey) });
    }

    if (pathname === '/api/ocr/parse' && req.method === 'POST') {
      const body = await readJsonBody(req, 30 * 1024 * 1024);
      const apiKey = String(req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').trim();
      const images = Array.isArray(body.images) ? body.images.slice(0, 5) : [];
      const mode = String(body.mode || 'invoice');

      if (!images.length) {
        return sendJson(res, 400, { ok: false, error: 'No images provided' });
      }
      if (!apiKey) {
        return sendJson(res, 200, { ok: false, fallback: 'local', reason: 'no_api_key' });
      }

      const storeHint = [body.storeName, body.shopAliases].filter(Boolean).join(', ');
      const categoriesHint = Array.isArray(body.expenseCategories) && body.expenseCategories.length
        ? body.expenseCategories.join(', ')
        : 'Аренда, Доставка, Зарплата, ГСМ, Коммунальные, Упаковка, Питание, Прочее';

      let prompt = '';
      if (mode === 'notebook') {
        prompt = `Ты — точный бухгалтерский OCR для магазинов в Кыргызстане.
На фото — рукописная или печатная таблица долгов из тетради (русский / кыргызский язык, кириллица и цифры).
Извлеки КАЖДУЮ строку долга (клиент или поставщик). Если перед суммой стоит минус (или написано "аванс", "переплата") — верни отрицательное число.
Верни строго JSON без пояснений:
{
  "rawText": "весь прочитанный текст построчно",
  "debts": [
    {
      "name": "Имя или название",
      "amount": 1500,
      "currency": "KGS",
      "date": "YYYY-MM-DD или пустая строка",
      "phone": "телефон если есть, иначе пустая строка",
      "note": "комментарий если есть"
    }
  ]
}`;
      } else if (mode === 'receipt') {
        prompt = `Ты — точный OCR для кассовых и товарных чеков в Кыргызстане.
Распознай итоговую сумму расхода, дату, краткое описание (магазин/товары) и выбери наиболее подходящую категорию из списка: [${categoriesHint}].
Верни строго JSON без пояснений:
{
  "rawText": "весь прочитанный текст чека",
  "receipt": {
    "total": 1250,
    "date": "YYYY-MM-DD или пустая строка",
    "category": "Категория из списка",
    "note": "Краткое описание чека"
  }
}`;
      } else {
        prompt = `Ты — точный бухгалтерский OCR для бумажных накладных, рукописных таблиц и списков товаров в Кыргызстане (русский/кыргызский).
Наш собственный магазин может быть подписан как: "${storeHint || 'не указано'}" — НЕ записывай наш собственный магазин в counterpartyName!
Извлеки таблицу товаров построчно: отделяй код/артикул (если есть, например НФ-000012) в поле code, не склеивая его с name.
Единицу измерения нормализуй к одному из значений: шт, мешок, упак, м, м², м³, кг, т, л, рулон, лист, пачка, компл, пара.
Если указана только сумма и количество — вычисли unitPrice = total / qty. Если указаны количество и цена — вычисли total = qty * unitPrice.
Верни строго JSON без пояснений:
{
  "rawText": "весь прочитанный текст таблицы построчно",
  "counterpartyName": "имя клиента или поставщика из шапки накладной (если есть, не наш магазин)",
  "date": "YYYY-MM-DD или пустая строка",
  "currency": "KGS",
  "items": [
    {
      "code": "артикул или пустая строка",
      "name": "Название товара",
      "qty": 5,
      "unit": "шт",
      "unitPrice": 480,
      "total": 2400
    }
  ]
}`;
      }

      const parts = [{ text: prompt }];
      for (const imgUrl of images) {
        const match = String(imgUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (match) {
          parts.push({
            inline_data: {
              mime_type: match[1],
              data: match[2],
            },
          });
        }
      }

      if (parts.length < 2) {
        return sendJson(res, 400, { ok: false, error: 'Invalid image data URLs' });
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 35000);
        const geminiResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: 'application/json',
              },
            }),
          }
        );
        clearTimeout(timeout);

        if (!geminiResp.ok) {
          return sendJson(res, 200, {
            ok: false,
            fallback: 'local',
            reason: `gemini_http_${geminiResp.status}`,
          });
        }
        const geminiJson = await geminiResp.json();
        const text = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        return sendJson(res, 200, { ok: true, engine: 'gemini', data: parsed });
      } catch (err) {
        return sendJson(res, 200, {
          ok: false,
          fallback: 'local',
          reason: err instanceof Error ? err.message : 'gemini_error',
        });
      }
    }

    if (pathname === '/api/fx-rates' && req.method === 'GET') {
      const rates = await fetchLiveFxRates();
      return sendJson(res, 200, { ok: true, ...rates });
    }

    if (pathname === '/api/catalog/public' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      const settingsRow = db
        .prepare(
          `SELECT payload FROM sync_records WHERE store_key = ? AND entity_type = 'settings' AND entity_id = 'main' AND op != 'delete'`
        )
        .get(storeKey);
      const productRows = db
        .prepare(
          `SELECT payload FROM sync_records WHERE store_key = ? AND entity_type = 'products' AND op != 'delete'`
        )
        .all(storeKey);

      const settings = settingsRow ? JSON.parse(settingsRow.payload) : null;
      const products = productRows
        .map((r) => JSON.parse(r.payload))
        .filter((p) => p && !p.archived && p.showInCatalog && !p.deletedAt)
        .sort((a, b) => (a.catalogOrder || 0) - (b.catalogOrder || 0))
        .map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          category: p.category,
          unit: p.unit,
          retailPrice: p.retailPrice,
          stock: p.stock,
          weightKg: p.weightKg,
          photoDataUrl: p.photoDataUrl,
        }));

      return sendJson(res, 200, {
        ok: true,
        store: settings
          ? {
              storeName: settings.storeName,
              phone: settings.phone,
              address: settings.address,
              catalogIntro: settings.catalogIntro,
              paymentDetails: settings.paymentDetails,
            }
          : null,
        products,
      });
    }

    if (pathname === '/api/catalog/order' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const storeKey = sanitizeStoreKey(body.storeKey);
      const now = new Date().toISOString();
      const allowedSources = new Set(['catalog', 'whatsapp', 'instagram', 'telegram', '2gis', 'tiktok', 'manual']);
      const safeSource = allowedSources.has(String(body.source || '').toLowerCase())
        ? String(body.source).toLowerCase()
        : 'catalog';
      const order = {
        id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        number: `ЗК-${String(Date.now()).slice(-4)}`,
        date: now,
        buyerName: String(body.buyerName || 'Покупатель с витрины').slice(0, 120),
        buyerPhone: String(body.buyerPhone || '').slice(0, 40),
        address: String(body.address || '').slice(0, 200),
        source: safeSource,
        items: Array.isArray(body.items) ? body.items : [],
        total: Number(body.total || 0),
        notes: String(body.notes || '').slice(0, 500),
        status: 'new',
        createdAt: now,
        updatedAt: now,
      };
      const result = applyPushChanges(storeKey, 'public-catalog', [
        {
          entityType: 'orders',
          entityId: order.id,
          op: 'upsert',
          payload: order,
          updatedAt: now,
        },
      ]);
      return sendJson(res, 201, { ok: true, order, latestSeq: result.latestSeq });
    }

    if (pathname === '/api/backup' && req.method === 'GET') {
      const storeKey = sanitizeStoreKey(reqUrl.searchParams.get('storeKey'));
      const rows = db
        .prepare('SELECT entity_type, entity_id, op, payload, updated_at FROM sync_records WHERE store_key = ?')
        .all(storeKey);
      const grouped = {};
      for (const r of rows) {
        if (r.op === 'delete') continue;
        if (!grouped[r.entity_type]) grouped[r.entity_type] = [];
        grouped[r.entity_type].push(JSON.parse(r.payload));
      }
      return sendJson(res, 200, {
        app: 'Esep',
        version: '1.0.0',
        storeKey,
        exportedAt: new Date().toISOString(),
        data: grouped,
      });
    }

    // Static PWA files
    serveStatic(req, res, pathname);
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Server error' });
  }
});

function getLocalLanUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const addr of entries) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

server.listen(PORT, HOST, () => {
  console.log(`\n  Esep — Offline-First PWA & Sync Server`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const lan of getLocalLanUrls(PORT)) {
    console.log(`  Wi-Fi:   ${lan}`);
  }
  console.log(`  SQLite:  ${DB_PATH}\n`);
});
