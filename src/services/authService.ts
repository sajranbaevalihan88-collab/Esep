export interface AuthSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  provider: 'firebase_google' | 'firebase_email' | 'local';
  storeKey: string;
  signedInAt: string;
}

interface LocalAccountRecord {
  uid: string;
  email: string;
  displayName: string;
  storeName: string;
  passwordHash: string;
  storeKey: string;
  createdAt: string;
}

const SESSION_KEY = 'esep_auth_session_v1';
const LOCAL_ACCOUNTS_KEY = 'esep_local_accounts_v1';

async function sha256(text: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`esep_salt::${text}`));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    // Fallback hash if crypto.subtle unavailable on non-HTTPS LAN IP
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}`;
  }
}

export function loadCachedSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed && parsed.uid ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedSession(session: AuthSession | null): void {
  if (!session) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
}

function getLocalAccounts(): LocalAccountRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    return raw ? (JSON.parse(raw) as LocalAccountRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalAccounts(list: LocalAccountRecord[]): void {
  localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(list));
}

export async function registerLocalAccount(params: {
  email: string;
  password: string;
  displayName: string;
  storeName: string;
}): Promise<AuthSession> {
  const email = params.email.trim().toLowerCase();
  if (!email || !params.password || params.password.length < 4) {
    throw new Error('Укажите email и пароль (минимум 4 символа)');
  }
  const accounts = getLocalAccounts();
  if (accounts.some((a) => a.email === email)) {
    throw new Error('Локальный аккаунт с таким email уже существует — нажмите «Войти»');
  }
  const uid = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const storeKey = `esep_${email.replace(/[^a-z0-9]/g, '').slice(0, 16) || uid}`;
  const rec: LocalAccountRecord = {
    uid,
    email,
    displayName: params.displayName.trim() || email.split('@')[0],
    storeName: params.storeName.trim() || 'Мой магазин',
    passwordHash: await sha256(params.password),
    storeKey,
    createdAt: new Date().toISOString(),
  };
  saveLocalAccounts([...accounts, rec]);
  const session: AuthSession = {
    uid: rec.uid,
    email: rec.email,
    displayName: rec.displayName,
    provider: 'local',
    storeKey: rec.storeKey,
    signedInAt: new Date().toISOString(),
  };
  saveCachedSession(session);
  return session;
}

export async function loginLocalAccount(emailRaw: string, password: string): Promise<AuthSession> {
  const email = emailRaw.trim().toLowerCase();
  const accounts = getLocalAccounts();
  const found = accounts.find((a) => a.email === email);
  if (!found) {
    throw new Error('Аккаунт не найден на этом устройстве. Зарегистрируйтесь или войдите через Google.');
  }
  const hash = await sha256(password);
  if (found.passwordHash !== hash) {
    throw new Error('Неверный пароль');
  }
  const session: AuthSession = {
    uid: found.uid,
    email: found.email,
    displayName: found.displayName,
    provider: 'local',
    storeKey: found.storeKey,
    signedInAt: new Date().toISOString(),
  };
  saveCachedSession(session);
  return session;
}

export function createQuickOfflineDemoSession(): AuthSession {
  const session: AuthSession = {
    uid: 'local_owner',
    email: 'local@esep.app',
    displayName: 'Владелец магазина',
    provider: 'local',
    storeKey: 'stroy-alatoo-main',
    signedInAt: new Date().toISOString(),
  };
  saveCachedSession(session);
  return session;
}
