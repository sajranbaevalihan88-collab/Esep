<?php
declare(strict_types=1);

/**
 * Esep Offline-First PWA — Beget PHP 8 + SQLite Backend
 * Mirrors server/index.mjs endpoints: /api/health, /api/sync/*, /api/fx-rates,
 * /api/ocr/parse, /api/catalog/*, /api/backup
 */

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Store-Key, X-Device-Id, X-Gemini-Key');
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function sendJson(int $status, array $data): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function sanitizeStoreKey(?string $raw): string {
    $s = trim((string)($raw ?? 'default-store'));
    $s = mb_substr($s, 0, 80);
    return $s !== '' ? $s : 'default-store';
}

function readJsonBody(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        sendJson(400, ['ok' => false, 'error' => 'Invalid JSON payload']);
    }
    return $decoded;
}

function getHeaderValue(string $name): string {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    return trim((string)($_SERVER[$key] ?? ''));
}

// Store SQLite safely outside public_html
$dataDir = dirname(__DIR__) . '/esep-data';
if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0750, true);
}
$dbPath = $dataDir . '/esep-sync.sqlite';

try {
    $pdo = new PDO('sqlite:' . $dbPath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA journal_mode = WAL;');
    $pdo->exec('PRAGMA synchronous = NORMAL;');
    $pdo->exec('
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
    ');

    $fxInit = $pdo->query('SELECT * FROM fx_cache WHERE id = 1')->fetch();
    if (!$fxInit) {
        $stmt = $pdo->prepare('INSERT INTO fx_cache (id, usd, rub, source, updated_at) VALUES (1, ?, ?, ?, ?)');
        $stmt->execute([87.45, 0.94, 'default-nbkr', gmdate('c')]);
    }
} catch (Throwable $e) {
    sendJson(500, ['ok' => false, 'error' => 'Database error: ' . $e->getMessage()]);
}

function getLatestSeq(PDO $pdo, string $storeKey): int {
    $stmt = $pdo->prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM sync_log WHERE store_key = ?');
    $stmt->execute([$storeKey]);
    return (int)($stmt->fetch()['max_seq'] ?? 0);
}

function getStoreStatus(PDO $pdo, string $storeKey, string $dbPath): array {
    $stmt = $pdo->prepare("SELECT entity_type, COUNT(*) AS cnt FROM sync_records WHERE store_key = ? AND op != 'delete' GROUP BY entity_type");
    $stmt->execute([$storeKey]);
    $entityCounts = [];
    foreach ($stmt->fetchAll() as $row) {
        $entityCounts[$row['entity_type']] = (int)$row['cnt'];
    }
    $devStmt = $pdo->prepare('SELECT COUNT(DISTINCT device_id) AS cnt FROM sync_log WHERE store_key = ?');
    $devStmt->execute([$storeKey]);
    $deviceCount = (int)($devStmt->fetch()['cnt'] ?? 0);

    return [
        'storeKey' => $storeKey,
        'latestSeq' => getLatestSeq($pdo, $storeKey),
        'deviceCount' => $deviceCount,
        'entityCounts' => (object)$entityCounts,
        'dbSizeBytes' => is_file($dbPath) ? (int)filesize($dbPath) : 0,
        'serverTime' => gmdate('c'),
    ];
}

function applyPushChanges(PDO $pdo, string $storeKey, string $deviceId, array $changes): array {
    $now = gmdate('c');
    $accepted = 0;
    $skipped = 0;
    $conflicts = [];

    $selectExisting = $pdo->prepare('SELECT updated_at, device_id FROM sync_records WHERE store_key = ? AND entity_type = ? AND entity_id = ?');
    $insertLog = $pdo->prepare('INSERT INTO sync_log (store_key, entity_type, entity_id, op, payload, updated_at, device_id, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $upsert = $pdo->prepare('
        INSERT INTO sync_records (store_key, entity_type, entity_id, op, payload, updated_at, device_id, seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(store_key, entity_type, entity_id) DO UPDATE SET
            op = excluded.op,
            payload = excluded.payload,
            updated_at = excluded.updated_at,
            device_id = excluded.device_id,
            seq = excluded.seq
    ');

    $pdo->beginTransaction();
    try {
        foreach ($changes as $ch) {
            if (!is_array($ch) || empty($ch['entityType']) || empty($ch['entityId'])) {
                $skipped++;
                continue;
            }
            $entityType = (string)$ch['entityType'];
            $entityId = (string)$ch['entityId'];
            $op = ($ch['op'] ?? '') === 'delete' ? 'delete' : 'upsert';
            $updatedAt = (string)($ch['updatedAt'] ?? $now);
            $payloadStr = json_encode($ch['payload'] ?? new stdClass(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

            $selectExisting->execute([$storeKey, $entityType, $entityId]);
            $existing = $selectExisting->fetch();
            if ($existing && strcmp((string)$existing['updated_at'], $updatedAt) > 0) {
                $skipped++;
                if ($existing['device_id'] !== $deviceId) {
                    $conflicts[] = [
                        'entityType' => $entityType,
                        'entityId' => $entityId,
                        'serverUpdatedAt' => $existing['updated_at'],
                        'clientUpdatedAt' => $updatedAt,
                    ];
                }
                continue;
            }

            $insertLog->execute([$storeKey, $entityType, $entityId, $op, $payloadStr, $updatedAt, $deviceId, $now]);
            $seq = (int)$pdo->lastInsertId();
            $upsert->execute([$storeKey, $entityType, $entityId, $op, $payloadStr, $updatedAt, $deviceId, $seq]);
            $accepted++;
        }
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        throw $e;
    }

    return [
        'accepted' => $accepted,
        'skipped' => $skipped,
        'conflicts' => $conflicts,
        'latestSeq' => getLatestSeq($pdo, $storeKey),
        'serverTime' => $now,
    ];
}

$pathname = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// Serve Service Worker with strict no-cache & Service-Worker-Allowed headers (bypassing Nginx 7-day .js cache)
if ($pathname === '/sw.js' && ($method === 'GET' || $method === 'HEAD')) {
    $swFile = __DIR__ . '/sw.worker';
    if (!is_file($swFile)) {
        http_response_code(404);
        exit('Not found');
    }
    header('Content-Type: application/javascript; charset=utf-8');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    header('Service-Worker-Allowed: /');
    if ($method === 'GET') {
        readfile($swFile);
    }
    exit;
}

try {
    if ($pathname === '/api/health' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        sendJson(200, array_merge([
            'ok' => true,
            'app' => 'Esep Sync Server (Beget)',
            'version' => '1.0.0',
        ], getStoreStatus($pdo, $storeKey, $dbPath)));
    }

    if ($pathname === '/api/sync/status' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        sendJson(200, array_merge(['ok' => true], getStoreStatus($pdo, $storeKey, $dbPath)));
    }

    if ($pathname === '/api/sync/push' && $method === 'POST') {
        $body = readJsonBody();
        $storeKey = sanitizeStoreKey((string)($body['storeKey'] ?? getHeaderValue('X-Store-Key')));
        $deviceId = mb_substr((string)($body['deviceId'] ?? getHeaderValue('X-Device-Id') ?: 'unknown-device'), 0, 80);
        $changes = is_array($body['changes'] ?? null) ? $body['changes'] : [];
        $res = applyPushChanges($pdo, $storeKey, $deviceId, $changes);
        sendJson(200, array_merge(['ok' => true], $res));
    }

    if ($pathname === '/api/sync/pull' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        $since = max(0, (int)($_GET['since'] ?? 0));
        $excludeDevice = (string)($_GET['deviceId'] ?? '');

        $stmt = $pdo->prepare('SELECT seq, entity_type, entity_id, op, payload, updated_at, device_id FROM sync_log WHERE store_key = ? AND seq > ? ORDER BY seq ASC LIMIT 5000');
        $stmt->execute([$storeKey, $since]);
        $latestMap = [];
        $maxSeq = $since;
        foreach ($stmt->fetchAll() as $r) {
            $seq = (int)$r['seq'];
            if ($seq > $maxSeq) $maxSeq = $seq;
            if ($excludeDevice !== '' && $r['device_id'] === $excludeDevice) continue;
            $key = $r['entity_type'] . '::' . $r['entity_id'];
            $latestMap[$key] = [
                'seq' => $seq,
                'storeKey' => $storeKey,
                'deviceId' => $r['device_id'],
                'entityType' => $r['entity_type'],
                'entityId' => $r['entity_id'],
                'op' => $r['op'],
                'payload' => json_decode($r['payload'], true),
                'updatedAt' => $r['updated_at'],
            ];
        }
        sendJson(200, [
            'ok' => true,
            'changes' => array_values($latestMap),
            'latestSeq' => max($maxSeq, getLatestSeq($pdo, $storeKey)),
            'serverTime' => gmdate('c'),
        ]);
    }

    if ($pathname === '/api/sync/snapshot' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        $stmt = $pdo->prepare('SELECT seq, entity_type, entity_id, op, payload, updated_at, device_id FROM sync_records WHERE store_key = ?');
        $stmt->execute([$storeKey]);
        $changes = [];
        foreach ($stmt->fetchAll() as $r) {
            $changes[] = [
                'seq' => (int)$r['seq'],
                'storeKey' => $storeKey,
                'deviceId' => $r['device_id'],
                'entityType' => $r['entity_type'],
                'entityId' => $r['entity_id'],
                'op' => $r['op'],
                'payload' => json_decode($r['payload'], true),
                'updatedAt' => $r['updated_at'],
            ];
        }
        sendJson(200, [
            'ok' => true,
            'changes' => $changes,
            'latestSeq' => getLatestSeq($pdo, $storeKey),
            'serverTime' => gmdate('c'),
        ]);
    }

    if ($pathname === '/api/fx-rates' && $method === 'GET') {
        $cached = $pdo->query('SELECT * FROM fx_cache WHERE id = 1')->fetch();
        $age = $cached ? (time() - strtotime((string)$cached['updated_at'])) : PHP_INT_MAX;
        if ($cached && $age < 3600) {
            sendJson(200, [
                'ok' => true,
                'USD' => (float)$cached['usd'],
                'RUB' => (float)$cached['rub'],
                'source' => $cached['source'],
                'updatedAt' => $cached['updated_at'],
                'cached' => true,
            ]);
        }
        if (function_exists('curl_init')) {
            $ch = curl_init('https://open.er-api.com/v6/latest/USD');
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 5,
            ]);
            $raw = curl_exec($ch);
            $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($code === 200 && $raw) {
                $json = json_decode($raw, true);
                $kgsPerUsd = (float)($json['rates']['KGS'] ?? 0);
                $rubPerUsd = (float)($json['rates']['RUB'] ?? 0);
                if ($kgsPerUsd > 50 && $rubPerUsd > 20) {
                    $usd = round($kgsPerUsd, 2);
                    $rub = round($kgsPerUsd / $rubPerUsd, 3);
                    $now = gmdate('c');
                    $upd = $pdo->prepare('UPDATE fx_cache SET usd = ?, rub = ?, source = ?, updated_at = ? WHERE id = 1');
                    $upd->execute([$usd, $rub, 'open.er-api.com', $now]);
                    sendJson(200, [
                        'ok' => true,
                        'USD' => $usd,
                        'RUB' => $rub,
                        'source' => 'open.er-api.com',
                        'updatedAt' => $now,
                        'cached' => false,
                    ]);
                }
            }
        }
        sendJson(200, [
            'ok' => true,
            'USD' => (float)($cached['usd'] ?? 87.45),
            'RUB' => (float)($cached['rub'] ?? 0.94),
            'source' => (string)($cached['source'] ?? 'offline-cache'),
            'updatedAt' => (string)($cached['updated_at'] ?? gmdate('c')),
            'cached' => true,
        ]);
    }

    if ($pathname === '/api/ocr/parse' && $method === 'POST') {
        $body = readJsonBody();
        $apiKey = getHeaderValue('X-Gemini-Key') ?: trim((string)getenv('GEMINI_API_KEY'));
        $images = is_array($body['images'] ?? null) ? array_slice($body['images'], 0, 5) : [];
        $mode = (string)($body['mode'] ?? 'invoice');

        if (count($images) === 0) {
            sendJson(400, ['ok' => false, 'error' => 'No images provided']);
        }
        if ($apiKey === '' || !function_exists('curl_init')) {
            sendJson(200, ['ok' => false, 'fallback' => 'local', 'reason' => 'no_api_key']);
        }

        $storeHint = trim(implode(', ', array_filter([(string)($body['storeName'] ?? ''), (string)($body['shopAliases'] ?? '')])));
        $categoriesHint = is_array($body['expenseCategories'] ?? null) && count($body['expenseCategories']) > 0
            ? implode(', ', $body['expenseCategories'])
            : 'Аренда, Доставка, Зарплата, ГСМ, Коммунальные, Упаковка, Питание, Прочее';

        if ($mode === 'notebook') {
            $prompt = "Ты — точный бухгалтерский OCR для магазинов в Кыргызстане. На фото — таблица долгов из тетради (кириллица и цифры). Извлеки каждую строку долга. Если минус или аванс — верни отрицательное число. Верни строго JSON: {\"rawText\":\"...\",\"debts\":[{\"name\":\"...\",\"amount\":1500,\"currency\":\"KGS\",\"date\":\"YYYY-MM-DD\",\"phone\":\"\",\"note\":\"\"}]}";
        } elseif ($mode === 'receipt') {
            $prompt = "Ты — точный OCR чеков в Кыргызстане. Распознай итоговую сумму, дату, комментарий и выбери категорию из: [{$categoriesHint}]. Верни строго JSON: {\"rawText\":\"...\",\"receipt\":{\"total\":1250,\"date\":\"YYYY-MM-DD\",\"category\":\"...\",\"note\":\"...\"}}";
        } else {
            $prompt = "Ты — точный бухгалтерский OCR для бумажных накладных и таблиц товаров в Кыргызстане. Наш магазин: \"{$storeHint}\" — не пиши его в counterpartyName. Отделяй артикул в поле code. Единицы: шт, мешок, упак, м, м², м³, кг, т, л, рулон, лист, пачка, компл, пара. Верни строго JSON: {\"rawText\":\"...\",\"counterpartyName\":\"\",\"date\":\"YYYY-MM-DD\",\"currency\":\"KGS\",\"items\":[{\"code\":\"\",\"name\":\"...\",\"qty\":1,\"unit\":\"шт\",\"unitPrice\":100,\"total\":100}]}";
        }

        $parts = [['text' => $prompt]];
        foreach ($images as $imgUrl) {
            if (preg_match('/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/', (string)$imgUrl, $m)) {
                $parts[] = ['inline_data' => ['mime_type' => $m[1], 'data' => $m[2]]];
            }
        }
        if (count($parts) < 2) {
            sendJson(400, ['ok' => false, 'error' => 'Invalid image data URLs']);
        }

        $ch = curl_init('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' . urlencode($apiKey));
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 35,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode([
                'contents' => [['parts' => $parts]],
                'generationConfig' => [
                    'temperature' => 0.1,
                    'responseMimeType' => 'application/json',
                ],
            ]),
        ]);
        $respRaw = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($httpCode !== 200 || !$respRaw) {
            sendJson(200, ['ok' => false, 'fallback' => 'local', 'reason' => 'gemini_http_' . $httpCode]);
        }
        $gemJson = json_decode($respRaw, true);
        $text = (string)($gemJson['candidates'][0]['content']['parts'][0]['text'] ?? '');
        $cleaned = trim(preg_replace('/^```json\s*|```$/i', '', $text) ?? '');
        $parsed = json_decode($cleaned, true);
        if (!is_array($parsed)) {
            sendJson(200, ['ok' => false, 'fallback' => 'local', 'reason' => 'invalid_gemini_json']);
        }
        sendJson(200, ['ok' => true, 'engine' => 'gemini', 'data' => $parsed]);
    }

    if ($pathname === '/api/catalog/public' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        $sStmt = $pdo->prepare("SELECT payload FROM sync_records WHERE store_key = ? AND entity_type = 'settings' AND entity_id = 'main' AND op != 'delete'");
        $sStmt->execute([$storeKey]);
        $sRow = $sStmt->fetch();
        $settings = $sRow ? json_decode($sRow['payload'], true) : null;

        $pStmt = $pdo->prepare("SELECT payload FROM sync_records WHERE store_key = ? AND entity_type = 'products' AND op != 'delete'");
        $pStmt->execute([$storeKey]);
        $products = [];
        foreach ($pStmt->fetchAll() as $r) {
            $p = json_decode($r['payload'], true);
            if ($p && empty($p['archived']) && !empty($p['showInCatalog']) && empty($p['deletedAt'])) {
                $products[] = [
                    'id' => $p['id'],
                    'name' => $p['name'],
                    'sku' => $p['sku'] ?? '',
                    'category' => $p['category'] ?? '',
                    'unit' => $p['unit'] ?? 'шт',
                    'retailPrice' => $p['retailPrice'] ?? 0,
                    'stock' => $p['stock'] ?? 0,
                    'weightKg' => $p['weightKg'] ?? 0,
                    'photoDataUrl' => $p['photoDataUrl'] ?? null,
                    'catalogOrder' => $p['catalogOrder'] ?? 0,
                ];
            }
        }
        usort($products, fn($a, $b) => ($a['catalogOrder'] ?? 0) <=> ($b['catalogOrder'] ?? 0));

        sendJson(200, [
            'ok' => true,
            'store' => $settings ? [
                'storeName' => $settings['storeName'] ?? '',
                'phone' => $settings['phone'] ?? '',
                'address' => $settings['address'] ?? '',
                'catalogIntro' => $settings['catalogIntro'] ?? '',
                'paymentDetails' => $settings['paymentDetails'] ?? null,
            ] : null,
            'products' => $products,
        ]);
    }

    if ($pathname === '/api/catalog/order' && $method === 'POST') {
        $body = readJsonBody();
        $storeKey = sanitizeStoreKey((string)($body['storeKey'] ?? 'default-store'));
        $now = gmdate('c');
        $allowed = ['catalog', 'whatsapp', 'instagram', 'telegram', '2gis', 'tiktok', 'manual'];
        $src = strtolower((string)($body['source'] ?? 'catalog'));
        $order = [
            'id' => 'ord_' . time() . '_' . substr(bin2hex(random_bytes(4)), 0, 5),
            'number' => 'ЗК-' . substr((string)time(), -4),
            'date' => $now,
            'buyerName' => mb_substr((string)($body['buyerName'] ?? 'Покупатель с витрины'), 0, 120),
            'buyerPhone' => mb_substr((string)($body['buyerPhone'] ?? ''), 0, 40),
            'address' => mb_substr((string)($body['address'] ?? ''), 0, 200),
            'source' => in_array($src, $allowed, true) ? $src : 'catalog',
            'items' => is_array($body['items'] ?? null) ? $body['items'] : [],
            'total' => (float)($body['total'] ?? 0),
            'notes' => mb_substr((string)($body['notes'] ?? ''), 0, 500),
            'status' => 'new',
            'createdAt' => $now,
            'updatedAt' => $now,
        ];
        $res = applyPushChanges($pdo, $storeKey, 'public-catalog', [[
            'entityType' => 'orders',
            'entityId' => $order['id'],
            'op' => 'upsert',
            'payload' => $order,
            'updatedAt' => $now,
        ]]);
        sendJson(201, ['ok' => true, 'order' => $order, 'latestSeq' => $res['latestSeq']]);
    }

    if ($pathname === '/api/backup' && $method === 'GET') {
        $storeKey = sanitizeStoreKey($_GET['storeKey'] ?? null);
        $stmt = $pdo->prepare("SELECT entity_type, op, payload FROM sync_records WHERE store_key = ? AND op != 'delete'");
        $stmt->execute([$storeKey]);
        $grouped = [];
        foreach ($stmt->fetchAll() as $r) {
            $grouped[$r['entity_type']][] = json_decode($r['payload'], true);
        }
        sendJson(200, [
            'app' => 'Esep',
            'version' => '1.0.0',
            'storeKey' => $storeKey,
            'exportedAt' => gmdate('c'),
            'data' => (object)$grouped,
        ]);
    }

    sendJson(404, ['ok' => false, 'error' => 'API endpoint not found']);
} catch (Throwable $e) {
    sendJson(500, ['ok' => false, 'error' => $e->getMessage()]);
}
