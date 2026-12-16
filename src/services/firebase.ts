import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { SyncChangeEnvelope, SyncEntityType } from '../types/domain';

export interface FirebaseConfigData {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

const RUNTIME_CONFIG_KEY = 'esep_firebase_config_v1';

export function getEnvFirebaseConfig(): FirebaseConfigData | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    appId,
  };
}

export function getRuntimeFirebaseConfig(): FirebaseConfigData | null {
  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseConfigData>;
    if (!parsed.apiKey || !parsed.authDomain || !parsed.projectId || !parsed.appId) return null;
    return {
      apiKey: parsed.apiKey.trim(),
      authDomain: parsed.authDomain.trim(),
      projectId: parsed.projectId.trim(),
      storageBucket: parsed.storageBucket?.trim() || `${parsed.projectId.trim()}.firebasestorage.app`,
      messagingSenderId: parsed.messagingSenderId?.trim() || '',
      appId: parsed.appId.trim(),
    };
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): FirebaseConfigData | null {
  return getEnvFirebaseConfig() || getRuntimeFirebaseConfig();
}

export function isFirebaseConfigured(): boolean {
  return Boolean(getActiveFirebaseConfig());
}

export function saveRuntimeFirebaseConfig(cfg: FirebaseConfigData): void {
  localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(cfg));
  // Reset cached app so next call initializes with new config
  const existing = getApps()[0];
  if (existing) {
    void deleteApp(existing).catch(() => {});
  }
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
}

export function clearRuntimeFirebaseConfig(): void {
  localStorage.removeItem(RUNTIME_CONFIG_KEY);
  const existing = getApps()[0];
  if (existing) {
    void deleteApp(existing).catch(() => {});
  }
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp | null {
  if (cachedApp) return cachedApp;
  const cfg = getActiveFirebaseConfig();
  if (!cfg) return null;
  cachedApp = getApps()[0] || initializeApp(cfg);
  return cachedApp;
}

export function getFirebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  if (!app) return null;
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseFirestore(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  if (!app) return null;
  cachedDb = getFirestore(app);
  return cachedDb;
}

export function mapFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Неверный email или пароль';
    case 'auth/email-already-in-use':
      return 'Этот email уже зарегистрирован — попробуйте войти';
    case 'auth/weak-password':
      return 'Пароль слишком короткий (минимум 6 символов)';
    case 'auth/invalid-email':
      return 'Некорректный формат email';
    case 'auth/popup-closed-by-user':
      return 'Окно входа Google было закрыто';
    case 'auth/network-request-failed':
      return 'Нет подключения к интернету — используйте локальный офлайн-вход';
    case 'auth/unauthorized-domain':
      return 'Добавьте текущий домен в Firebase Console → Authentication → Settings → Authorized domains';
    default:
      return err instanceof Error ? err.message : 'Ошибка авторизации Firebase';
  }
}

export async function firebaseGoogleSignIn(): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Firebase ещё не подключён — добавьте ключи Firebase');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const res = await signInWithPopup(auth, provider);
    return res.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
      throw new Error('Перенаправление на Google...');
    }
    throw new Error(mapFirebaseError(err));
  }
}

export async function firebaseEmailSignIn(email: string, password: string): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Firebase ещё не подключён');
  try {
    const res = await signInWithEmailAndPassword(auth, email.trim(), password);
    return res.user;
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function firebaseEmailRegister(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Firebase ещё не подключён');
  try {
    const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(res.user, { displayName: displayName.trim() });
    }
    return res.user;
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function firebaseResetPassword(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error('Firebase ещё не подключён');
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    throw new Error(mapFirebaseError(err));
  }
}

export async function firebaseSignOut(): Promise<void> {
  const auth = getFirebaseAuth();
  if (auth) {
    await signOut(auth).catch(() => {});
  }
}

export async function resolveFirebaseRedirectResult(): Promise<User | null> {
  const auth = getFirebaseAuth();
  if (!auth) return null;
  try {
    const res = await getRedirectResult(auth);
    return res?.user || null;
  } catch {
    return null;
  }
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  const auth = getFirebaseAuth();
  if (!auth) return () => {};
  return onAuthStateChanged(auth, cb);
}

// =========================================================================
// Firestore Hybrid Cloud Sync (Permanent Cloud Layer on top of IndexedDB)
// =========================================================================

export async function pushChangesToFirestore(
  storeKey: string,
  deviceId: string,
  changes: { entityType: SyncEntityType; entityId: string; op: 'upsert' | 'delete'; payload: unknown; updatedAt: string }[]
): Promise<{ pushed: number }> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firestore не инициализирован');
  if (changes.length === 0) return { pushed: 0 };

  const colRef = collection(firestore, 'stores', storeKey, 'records');
  let pushed = 0;

  // Firestore allows max 500 writes per batch; use 350 for safety
  for (let i = 0; i < changes.length; i += 350) {
    const slice = changes.slice(i, i + 350);
    const batch = writeBatch(firestore);
    for (const ch of slice) {
      const docId = `${ch.entityType}__${ch.entityId}`;
      const ref = doc(colRef, docId);
      batch.set(
        ref,
        {
          entityType: ch.entityType,
          entityId: ch.entityId,
          op: ch.op,
          // Store JSON string so nested arrays/undefined values never fail Firestore field rules
          payloadJson: JSON.stringify(ch.payload ?? {}),
          updatedAt: ch.updatedAt,
          deviceId,
          syncedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      pushed++;
    }
    await batch.commit();
  }

  return { pushed };
}

export async function pullChangesFromFirestore(
  storeKey: string,
  sinceUpdatedAt: string | null,
  excludeDeviceId: string
): Promise<{ changes: SyncChangeEnvelope[]; latestUpdatedAt: string | null }> {
  const firestore = getFirebaseFirestore();
  if (!firestore) throw new Error('Firestore не инициализирован');

  const colRef = collection(firestore, 'stores', storeKey, 'records');
  const q = sinceUpdatedAt ? query(colRef, where('updatedAt', '>', sinceUpdatedAt)) : colRef;
  const snap = await getDocs(q);

  const changes: SyncChangeEnvelope[] = [];
  let latestUpdatedAt = sinceUpdatedAt;

  snap.forEach((docSnap) => {
    const d = docSnap.data();
    if (!d || !d.entityType || !d.entityId) return;
    const upd = String(d.updatedAt || '');
    if (upd && (!latestUpdatedAt || upd > latestUpdatedAt)) {
      latestUpdatedAt = upd;
    }
    if (excludeDeviceId && d.deviceId === excludeDeviceId) return;

    let payload: unknown = {};
    try {
      payload = d.payloadJson ? JSON.parse(String(d.payloadJson)) : d.payload ?? {};
    } catch {
      payload = {};
    }

    changes.push({
      storeKey,
      deviceId: String(d.deviceId || 'cloud'),
      entityType: d.entityType as SyncEntityType,
      entityId: String(d.entityId),
      op: d.op === 'delete' ? 'delete' : 'upsert',
      payload,
      updatedAt: upd,
    });
  });

  return { changes, latestUpdatedAt };
}
