import { db, getOrCreateDeviceId, getTableForEntity } from '../db/database';
import { loadCachedSession } from '../services/authService';
import {
  isFirebaseConfigured,
  pullChangesFromFirestore,
  pushChangesToFirestore,
} from '../services/firebase';
import type {
  StoreSettings,
  SyncChangeEnvelope,
  SyncEntityType,
  SyncStateSnapshot,
} from '../types/domain';
import { nowLocalIso } from '../utils/finance';

type Listener = (state: SyncStateSnapshot) => void;

class OfflineSyncEngine {
  private listeners = new Set<Listener>();
  private state: SyncStateSnapshot = {
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    serverReachable: false,
    simulatedOffline: false,
    syncing: false,
    syncBackend: 'local',
    pendingCount: 0,
    lastSyncAt: null,
    lastSyncSeq: 0,
    lastError: null,
    lastPulledCount: 0,
    lastPushedCount: 0,
  };
  private timer: number | null = null;
  private started = false;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn({ ...this.state });
    return () => {
      this.listeners.delete(fn);
    };
  }

  getState(): SyncStateSnapshot {
    return { ...this.state };
  }

  private emit(patch?: Partial<SyncStateSnapshot>) {
    if (patch) {
      this.state = { ...this.state, ...patch };
    }
    const snap = { ...this.state };
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignore subscriber errors
      }
    }
  }

  private resolveBaseUrl(settings?: StoreSettings): string {
    const custom = settings?.syncConfig?.serverUrl?.trim();
    if (custom) return custom.replace(/\/+$/, '');
    if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
      return window.location.origin;
    }
    return '';
  }

  private shouldUseFirestore(): boolean {
    const session = loadCachedSession();
    return Boolean(
      isFirebaseConfigured() &&
        session &&
        (session.provider === 'firebase_google' || session.provider === 'firebase_email')
    );
  }

  async refreshPendingCount(): Promise<number> {
    const count = await db.syncOutbox.where('synced').equals(0).count();
    this.emit({ pendingCount: count });
    return count;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    const [lastSyncAtRec, lastSeqRec, settings] = await Promise.all([
      db.syncMeta.get('lastSyncAt'),
      db.syncMeta.get('lastSyncSeq'),
      db.settings.get('main'),
    ]);

    const pendingCount = await db.syncOutbox.where('synced').equals(0).count();
    const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.emit({
      isOnline: onlineNow,
      serverReachable: false,
      simulatedOffline: Boolean(settings?.syncConfig?.simulatedOffline),
      syncBackend: this.shouldUseFirestore() ? 'firebase' : 'server',
      pendingCount,
      lastSyncAt: typeof lastSyncAtRec?.value === 'string' ? lastSyncAtRec.value : null,
      lastSyncSeq: typeof lastSeqRec?.value === 'number' ? lastSeqRec.value : 0,
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }

    void this.syncNow(true);

    this.timer = window.setInterval(async () => {
      const s = await db.settings.get('main');
      const simOffline = Boolean(s?.syncConfig?.simulatedOffline);
      await this.refreshPendingCount();
      if (simOffline !== this.state.simulatedOffline) {
        this.emit({ simulatedOffline: simOffline });
      }
      if (!simOffline && navigator.onLine && s?.syncConfig?.enabled !== false) {
        void this.syncNow(true);
      }
    }, 18000);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
    }
    this.started = false;
  }

  private handleOnline = () => {
    this.emit({ isOnline: true, lastError: null });
    void this.syncNow(true);
  };

  private handleOffline = () => {
    this.emit({ isOnline: false, serverReachable: false });
  };

  async setSimulatedOffline(offline: boolean): Promise<void> {
    const settings = await db.settings.get('main');
    if (settings) {
      await db.settings.put({
        ...settings,
        syncConfig: {
          ...settings.syncConfig,
          simulatedOffline: offline,
        },
      });
    }
    this.emit({
      simulatedOffline: offline,
      serverReachable: offline ? false : this.state.serverReachable,
      lastError: offline ? null : this.state.lastError,
    });
    if (!offline && navigator.onLine) {
      void this.syncNow(true);
    }
  }

  async syncNow(silent = false): Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }> {
    const settings = await db.settings.get('main');
    const pendingCount = await this.refreshPendingCount();

    if (settings?.syncConfig?.simulatedOffline) {
      this.emit({ simulatedOffline: true, serverReachable: false, syncing: false });
      return { ok: false, pushed: 0, pulled: 0, error: 'Автономный режим включён вручную' };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.emit({ isOnline: false, serverReachable: false, syncing: false });
      return { ok: false, pushed: 0, pulled: 0, error: 'Нет подключения к интернету' };
    }

    if (this.state.syncing) {
      return { ok: false, pushed: 0, pulled: 0, error: 'Синхронизация уже идёт' };
    }

    const session = loadCachedSession();
    const storeKey =
      session?.storeKey || settings?.syncConfig?.storeKey?.trim() || 'stroy-alatoo-main';
    const deviceId = await getOrCreateDeviceId();

    // Branch 1: Firebase Firestore Permanent Cloud Sync (when logged in with Firebase)
    if (this.shouldUseFirestore()) {
      return this.syncWithFirestore(storeKey, deviceId, pendingCount, silent);
    }

    // Branch 2: Built-in Esep Node/SQLite Sync Server
    return this.syncWithHttpServer(settings, storeKey, deviceId, pendingCount, silent);
  }

  private async syncWithFirestore(
    storeKey: string,
    deviceId: string,
    pendingCount: number,
    silent: boolean
  ): Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }> {
    this.emit({ syncing: true, syncBackend: 'firebase', lastError: silent ? this.state.lastError : null });
    try {
      const pendingItems = await db.syncOutbox.where('synced').equals(0).sortBy('id');
      let pushed = 0;

      if (pendingItems.length > 0) {
        const pushRes = await pushChangesToFirestore(
          storeKey,
          deviceId,
          pendingItems.map((i) => ({
            entityType: i.entityType,
            entityId: i.entityId,
            op: i.op,
            payload: i.payload,
            updatedAt: i.updatedAt,
          }))
        );
        pushed = pushRes.pushed;
        const ids = pendingItems.map((i) => i.id).filter((id): id is number => id !== undefined);
        await db.syncOutbox.bulkDelete(ids);
      }

      const lastFsRec = await db.syncMeta.get('lastFirestoreUpdatedAt');
      const since = typeof lastFsRec?.value === 'string' ? lastFsRec.value : null;
      const pullRes = await pullChangesFromFirestore(storeKey, since, deviceId);
      const pulled = await this.applyRemoteChanges(pullRes.changes);

      const syncTime = nowLocalIso();
      await db.syncMeta.bulkPut([
        { key: 'lastSyncAt', value: syncTime },
        { key: 'lastFirestoreUpdatedAt', value: pullRes.latestUpdatedAt || syncTime },
      ]);

      const remaining = await db.syncOutbox.where('synced').equals(0).count();
      this.emit({
        isOnline: true,
        serverReachable: true,
        syncing: false,
        syncBackend: 'firebase',
        pendingCount: remaining,
        lastSyncAt: syncTime,
        lastError: null,
        lastPushedCount: pushed,
        lastPulledCount: pulled,
      });
      return { ok: true, pushed, pulled };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка Firebase синхронизации (работаем офлайн)';
      this.emit({
        serverReachable: false,
        syncing: false,
        syncBackend: 'firebase',
        pendingCount,
        lastError: silent ? null : msg,
      });
      return { ok: false, pushed: 0, pulled: 0, error: msg };
    }
  }

  private async syncWithHttpServer(
    settings: StoreSettings | undefined,
    storeKey: string,
    deviceId: string,
    pendingCount: number,
    silent: boolean
  ): Promise<{ ok: boolean; pushed: number; pulled: number; error?: string }> {
    const baseUrl = this.resolveBaseUrl(settings);
    if (!baseUrl) {
      return { ok: false, pushed: 0, pulled: 0, error: 'Не задан адрес сервера синхронизации' };
    }

    this.emit({ syncing: true, syncBackend: 'server', lastError: silent ? this.state.lastError : null });

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const healthResp = await fetch(`${baseUrl}/api/health?storeKey=${encodeURIComponent(storeKey)}`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!healthResp.ok) {
        throw new Error(`Сервер вернул статус ${healthResp.status}`);
      }

      const pendingItems = await db.syncOutbox.where('synced').equals(0).sortBy('id');
      let pushed = 0;

      if (pendingItems.length > 0) {
        const pushResp = await fetch(`${baseUrl}/api/sync/push`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Store-Key': storeKey,
            'X-Device-Id': deviceId,
          },
          body: JSON.stringify({
            storeKey,
            deviceId,
            changes: pendingItems.map((item) => ({
              entityType: item.entityType,
              entityId: item.entityId,
              op: item.op,
              payload: item.payload,
              updatedAt: item.updatedAt,
            })),
          }),
        });
        if (!pushResp.ok) {
          throw new Error(`Ошибка отправки данных (${pushResp.status})`);
        }
        const pushData = await pushResp.json();
        pushed = Number(pushData.accepted || 0);

        const ids = pendingItems.map((i) => i.id).filter((id): id is number => id !== undefined);
        await db.syncOutbox.bulkDelete(ids);
      }

      const lastSeqRec = await db.syncMeta.get('lastSyncSeq');
      const sinceSeq = typeof lastSeqRec?.value === 'number' ? lastSeqRec.value : 0;

      const pullResp = await fetch(
        `${baseUrl}/api/sync/pull?storeKey=${encodeURIComponent(storeKey)}&since=${sinceSeq}&deviceId=${encodeURIComponent(deviceId)}`
      );
      if (!pullResp.ok) {
        throw new Error(`Ошибка загрузки новых данных (${pullResp.status})`);
      }
      const pullData = await pullResp.json();
      const changes: SyncChangeEnvelope[] = Array.isArray(pullData.changes) ? pullData.changes : [];
      const pulled = await this.applyRemoteChanges(changes);

      const nextSeq = Number(pullData.latestSeq || sinceSeq);
      const syncTime = nowLocalIso();
      await db.syncMeta.bulkPut([
        { key: 'lastSyncSeq', value: nextSeq },
        { key: 'lastSyncAt', value: syncTime },
      ]);

      const remaining = await db.syncOutbox.where('synced').equals(0).count();
      this.emit({
        isOnline: true,
        serverReachable: true,
        syncing: false,
        syncBackend: 'server',
        pendingCount: remaining,
        lastSyncAt: syncTime,
        lastSyncSeq: nextSeq,
        lastError: null,
        lastPushedCount: pushed,
        lastPulledCount: pulled,
      });

      return { ok: true, pushed, pulled };
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Сервер не отвечает (работаем офлайн)'
          : err instanceof Error
            ? err.message
            : 'Ошибка сети (работаем офлайн)';
      this.emit({
        serverReachable: false,
        syncing: false,
        syncBackend: 'local',
        pendingCount,
        lastError: silent ? null : msg,
      });
      return { ok: false, pushed: 0, pulled: 0, error: msg };
    }
  }

  async pullFullSnapshot(): Promise<{ ok: boolean; pulled: number; error?: string }> {
    const settings = await db.settings.get('main');
    if (settings?.syncConfig?.simulatedOffline || !navigator.onLine) {
      return { ok: false, pulled: 0, error: 'Нет подключения к сети' };
    }
    const session = loadCachedSession();
    const storeKey =
      session?.storeKey || settings?.syncConfig?.storeKey?.trim() || 'stroy-alatoo-main';

    if (this.shouldUseFirestore()) {
      this.emit({ syncing: true, lastError: null });
      try {
        const pullRes = await pullChangesFromFirestore(storeKey, null, '');
        const pulled = await this.applyRemoteChanges(pullRes.changes);
        const syncTime = nowLocalIso();
        await db.syncMeta.bulkPut([
          { key: 'lastSyncAt', value: syncTime },
          { key: 'lastFirestoreUpdatedAt', value: pullRes.latestUpdatedAt || syncTime },
        ]);
        this.emit({
          syncing: false,
          serverReachable: true,
          syncBackend: 'firebase',
          lastSyncAt: syncTime,
          lastPulledCount: pulled,
          lastError: null,
        });
        return { ok: true, pulled };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка загрузки из Firebase';
        this.emit({ syncing: false, serverReachable: false, lastError: msg });
        return { ok: false, pulled: 0, error: msg };
      }
    }

    const baseUrl = this.resolveBaseUrl(settings);
    this.emit({ syncing: true, lastError: null });
    try {
      const resp = await fetch(`${baseUrl}/api/sync/snapshot?storeKey=${encodeURIComponent(storeKey)}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const changes: SyncChangeEnvelope[] = Array.isArray(data.changes) ? data.changes : [];
      const pulled = await this.applyRemoteChanges(changes);
      const syncTime = nowLocalIso();
      await db.syncMeta.bulkPut([
        { key: 'lastSyncSeq', value: Number(data.latestSeq || 0) },
        { key: 'lastSyncAt', value: syncTime },
      ]);
      this.emit({
        syncing: false,
        serverReachable: true,
        lastSyncAt: syncTime,
        lastSyncSeq: Number(data.latestSeq || 0),
        lastPulledCount: pulled,
        lastError: null,
      });
      return { ok: true, pulled };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка загрузки снапшота';
      this.emit({ syncing: false, serverReachable: false, lastError: msg });
      return { ok: false, pulled: 0, error: msg };
    }
  }

  async fetchOnlineFxRates(): Promise<{ ok: boolean; USD?: number; RUB?: number; source?: string; error?: string }> {
    const settings = await db.settings.get('main');
    if (settings?.syncConfig?.simulatedOffline || !navigator.onLine) {
      return { ok: false, error: 'Нет подключения к интернету' };
    }
    const baseUrl = this.resolveBaseUrl(settings);
    try {
      const resp = await fetch(`${baseUrl}/api/fx-rates`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (settings && data.USD && data.RUB) {
        const now = nowLocalIso();
        await db.settings.put({
          ...settings,
          fxRates: {
            USD: Number(data.USD),
            RUB: Number(data.RUB),
            updatedAt: now,
          },
          updatedAt: now,
        });
      }
      return { ok: true, USD: Number(data.USD), RUB: Number(data.RUB), source: data.source };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Не удалось обновить курсы' };
    }
  }

  private async applyRemoteChanges(changes: SyncChangeEnvelope[]): Promise<number> {
    if (!changes.length) return 0;
    let applied = 0;

    const byType = new Map<SyncEntityType, SyncChangeEnvelope[]>();
    for (const ch of changes) {
      const list = byType.get(ch.entityType) || [];
      list.push(ch);
      byType.set(ch.entityType, list);
    }

    for (const [entityType, list] of byType.entries()) {
      const table = getTableForEntity(entityType);
      if (!table) continue;

      await db.transaction('rw', [table], async () => {
        for (const ch of list) {
          if (ch.op === 'delete') {
            await table.delete(ch.entityId);
            applied++;
            continue;
          }
          const existing = await table.get(ch.entityId);
          if (entityType === 'settings' && existing && ch.payload && typeof ch.payload === 'object') {
            const remoteSettings = ch.payload as StoreSettings;
            const localSettings = existing as StoreSettings;
            if (String(localSettings.updatedAt || '') > String(ch.updatedAt || '')) {
              continue;
            }
            await table.put({
              ...remoteSettings,
              syncConfig: {
                ...remoteSettings.syncConfig,
                deviceName: localSettings.syncConfig?.deviceName || remoteSettings.syncConfig?.deviceName,
                simulatedOffline: localSettings.syncConfig?.simulatedOffline || false,
              },
            });
            applied++;
            continue;
          }

          if (!existing || String(existing.updatedAt || '') <= String(ch.updatedAt || '')) {
            await table.put(ch.payload);
            applied++;
          }
        }
      });
    }

    return applied;
  }
}

export const syncEngine = new OfflineSyncEngine();
