// End-to-end verification of the Esep Sync Server (SQLite push/pull/LWW/catalog/fx)
const BASE = process.env.SYNC_URL || 'http://127.0.0.1:3456';
const STORE = `verify_test_${Date.now()}`;

async function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
  console.log(`  [PASS] ${msg}`);
}

async function run() {
  console.log(`Testing Esep Sync Server at ${BASE} (storeKey=${STORE})...`);

  // 1. Health
  const h = await fetch(`${BASE}/api/health?storeKey=${STORE}`).then((r) => r.json());
  await assert(h.ok === true, 'GET /api/health returns ok=true');

  // 2. Device A pushes a product + sale while Device B is offline
  const t1 = new Date().toISOString();
  const pushA = await fetch(`${BASE}/api/sync/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeKey: STORE,
      deviceId: 'device_A',
      changes: [
        {
          entityType: 'products',
          entityId: 'p_sync_1',
          op: 'upsert',
          payload: { id: 'p_sync_1', name: 'Цемент Тест', retailPrice: 470, stock: 50, showInCatalog: true, archived: false, unit: 'мешок' },
          updatedAt: t1,
        },
        {
          entityType: 'settings',
          entityId: 'main',
          op: 'upsert',
          payload: { id: 'main', storeName: 'Тест Строй', phone: '+996555000000', address: 'Бишкек', catalogIntro: 'Тест' },
          updatedAt: t1,
        },
      ],
    }),
  }).then((r) => r.json());
  await assert(pushA.ok && pushA.accepted === 2, `Device A push accepted 2 records (seq=${pushA.latestSeq})`);

  // 3. Device B comes online and pulls changes since 0
  const pullB = await fetch(`${BASE}/api/sync/pull?storeKey=${STORE}&since=0&deviceId=device_B`).then((r) => r.json());
  await assert(pullB.ok && pullB.changes.length === 2, `Device B pulled ${pullB.changes.length} new records from Device A`);

  // 4. Stale write protection (Last-Write-Wins)
  const staleTime = new Date(Date.now() - 60_000).toISOString();
  const pushStale = await fetch(`${BASE}/api/sync/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeKey: STORE,
      deviceId: 'device_B',
      changes: [
        {
          entityType: 'products',
          entityId: 'p_sync_1',
          op: 'upsert',
          payload: { id: 'p_sync_1', name: 'OLD STALE', retailPrice: 100 },
          updatedAt: staleTime,
        },
      ],
    }),
  }).then((r) => r.json());
  await assert(pushStale.skipped === 1, 'Stale offline write was safely skipped by LWW conflict resolution');

  // 5. Public catalog reads synced product & submits an online order
  const cat = await fetch(`${BASE}/api/catalog/public?storeKey=${STORE}`).then((r) => r.json());
  await assert(cat.ok && cat.products.length === 1 && cat.products[0].name === 'Цемент Тест', 'Public catalog exposes synced product');

  const ord = await fetch(`${BASE}/api/catalog/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      storeKey: STORE,
      buyerName: 'Тест Покупатель',
      buyerPhone: '+996700123456',
      items: [{ id: '1', name: 'Цемент Тест', qty: 5, unit: 'мешок', unitPrice: 470, total: 2350 }],
      total: 2350,
    }),
  }).then((r) => r.json());
  await assert(ord.ok && ord.order?.id, 'Online catalog order saved to sync log');

  // 6. Device A pulls new online order automatically
  const pullA = await fetch(`${BASE}/api/sync/pull?storeKey=${STORE}&since=${pushA.latestSeq}&deviceId=device_A`).then((r) => r.json());
  await assert(pullA.ok && pullA.changes.some((c) => c.entityType === 'orders'), 'Device A pulled incoming catalog order on sync');

  // 7. FX rates endpoint
  const fx = await fetch(`${BASE}/api/fx-rates`).then((r) => r.json());
  await assert(fx.ok && fx.USD > 50 && fx.RUB > 0.1, `FX endpoint returns valid rates (USD=${fx.USD}, RUB=${fx.RUB})`);

  // 8. Static PWA bundle, manifest, PNG icons, SW headers, and static 404 handling
  const html = await fetch(`${BASE}/`).then((r) => r.text());
  await assert(html.includes('Esep') && html.includes('apple-touch-icon'), 'Root serves built PWA index.html with apple-touch-icon');

  const sw = await fetch(`${BASE}/sw.js`);
  const swText = await sw.text();
  await assert(
    sw.status === 200 &&
      sw.headers.get('service-worker-allowed') === '/' &&
      (sw.headers.get('cache-control') || '').includes('no-cache') &&
      !swText.includes('xlsx-'),
    'Offline Service Worker (/sw.js) returns 200, Service-Worker-Allowed: /, no-cache, and excludes lazy xlsx chunk'
  );

  const mfRes = await fetch(`${BASE}/manifest.webmanifest`);
  const mf = await mfRes.json();
  await assert(
    mfRes.status === 200 &&
      (mfRes.headers.get('content-type') || '').includes('manifest+json') &&
      mf.id === '/' &&
      mf.start_url === '/?source=pwa' &&
      Array.isArray(mf.icons) &&
      mf.icons.some((i) => i.src === '/icons/icon-192.png' && i.purpose === 'any') &&
      mf.icons.some((i) => i.src === '/icons/icon-512-maskable.png' && i.purpose === 'maskable'),
    'PWA manifest.webmanifest is valid with id, start_url, and separate any/maskable PNG icons'
  );

  for (const iconPath of ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon-180.png']) {
    const iconRes = await fetch(`${BASE}${iconPath}`);
    const buf = new Uint8Array(await iconRes.arrayBuffer());
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    await assert(
      iconRes.status === 200 && (iconRes.headers.get('content-type') || '').includes('image/png') && isPng,
      `PWA icon ${iconPath} returns valid 200 image/png (${buf.length} bytes)`
    );
  }

  const missingAsset = await fetch(`${BASE}/icons/does-not-exist-404.png`);
  await assert(missingAsset.status === 404, 'Missing static asset with extension returns 404 (not SPA index.html)');

  const ocrFallback = await fetch(`${BASE}/api/ocr/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'invoice', images: ['data:image/jpeg;base64,AAAA'] }),
  }).then((r) => r.json());
  await assert(
    ocrFallback.ok === true || ocrFallback.fallback === 'local',
    `POST /api/ocr/parse responds cleanly (${ocrFallback.ok ? 'engine=' + ocrFallback.engine : 'fallback=' + ocrFallback.fallback})`
  );

  console.log('\nALL SYNC & PWA SERVER VERIFICATION CHECKS PASSED!');
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
