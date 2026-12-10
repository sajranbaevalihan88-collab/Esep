import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  User,
  WifiOff,
} from 'lucide-react';
import {
  createQuickOfflineDemoSession,
  loginLocalAccount,
  registerLocalAccount,
  saveCachedSession,
  type AuthSession,
} from '../services/authService';
import {
  firebaseEmailRegister,
  firebaseEmailSignIn,
  firebaseGoogleSignIn,
  firebaseResetPassword,
  isFirebaseConfigured,
  saveRuntimeFirebaseConfig,
  type FirebaseConfigData,
} from '../services/firebase';
import { resetToBlankStore } from '../db/seed';
import { db } from '../db/database';

interface AuthPageProps {
  onAuthenticated: (session: AuthSession, options?: { isNewRegistration?: boolean; storeName?: string }) => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [lang, setLang] = useState<'ru' | 'ky'>('ru');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Optional in-app Firebase setup modal/drawer
  const [showFbSetup, setShowFbSetup] = useState(false);
  const [fbJsonInput, setFbJsonInput] = useState('');
  const [fbConfigured, setFbConfigured] = useState(() => isFirebaseConfigured());

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    if (!fbConfigured) {
      setShowFbSetup(true);
      setInfo('Чтобы включить вход через Google, вставьте конфиг вашего проекта Firebase ниже (или добавьте ключи в Render → Environment).');
      return;
    }
    setLoading(true);
    try {
      const user = await firebaseGoogleSignIn();
      const session: AuthSession = {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Владелец',
        photoURL: user.photoURL || undefined,
        provider: 'firebase_google',
        storeKey: `fb_${user.uid}`,
        signedInAt: new Date().toISOString(),
      };
      saveCachedSession(session);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа через Google');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);

    try {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      const useFirebase = fbConfigured && online;

      if (tab === 'register') {
        if (useFirebase) {
          const user = await firebaseEmailRegister(email, password, displayName || storeName);
          const session: AuthSession = {
            uid: user.uid,
            email: user.email || email.trim(),
            displayName: displayName.trim() || user.email?.split('@')[0] || 'Владелец',
            provider: 'firebase_email',
            storeKey: `fb_${user.uid}`,
            signedInAt: new Date().toISOString(),
          };
          saveCachedSession(session);
          if (storeName.trim()) {
            const existing = await db.settings.get('main');
            if (!existing) {
              await resetToBlankStore(storeName.trim(), session.displayName);
            }
          }
          onAuthenticated(session, { isNewRegistration: true, storeName: storeName.trim() });
        } else {
          const session = await registerLocalAccount({
            email,
            password,
            displayName: displayName || email.split('@')[0],
            storeName: storeName || 'Мой магазин',
          });
          if (storeName.trim()) {
            await resetToBlankStore(storeName.trim(), session.displayName);
          }
          onAuthenticated(session, { isNewRegistration: true, storeName: storeName.trim() });
        }
      } else {
        if (useFirebase) {
          try {
            const user = await firebaseEmailSignIn(email, password);
            const session: AuthSession = {
              uid: user.uid,
              email: user.email || email.trim(),
              displayName: user.displayName || user.email?.split('@')[0] || 'Владелец',
              photoURL: user.photoURL || undefined,
              provider: 'firebase_email',
              storeKey: `fb_${user.uid}`,
              signedInAt: new Date().toISOString(),
            };
            saveCachedSession(session);
            onAuthenticated(session);
            return;
          } catch (fbErr) {
            // Also try local account if user created a local account earlier
            try {
              const localSession = await loginLocalAccount(email, password);
              onAuthenticated(localSession);
              return;
            } catch {
              throw fbErr;
            }
          }
        } else {
          const session = await loginLocalAccount(email, password);
          onAuthenticated(session);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setInfo('');
    if (!email.trim()) {
      setError('Введите ваш Email, чтобы отправить ссылку сброса пароля');
      return;
    }
    if (!fbConfigured) {
      setError('Сброс пароля по почте доступен после подключения Firebase');
      return;
    }
    try {
      await firebaseResetPassword(email);
      setInfo(`Письмо для сброса пароля отправлено на ${email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить письмо');
    }
  };

  const handleSaveFirebaseJson = () => {
    setError('');
    try {
      // Allow pasting raw JS snippet `const firebaseConfig = { apiKey: "..." }` OR JSON
      const trimmed = fbJsonInput.trim();
      const braceStart = trimmed.indexOf('{');
      const braceEnd = trimmed.lastIndexOf('}');
      if (braceStart === -1 || braceEnd === -1) {
        throw new Error('Вставьте объект { apiKey, authDomain, projectId, appId } из Firebase Console');
      }
      const objectBody = trimmed.slice(braceStart, braceEnd + 1);
      // Normalize unquoted JS keys and single quotes into valid JSON
      const normalized = objectBody
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"')
        .replace(/,\s*}/g, '}');
      const parsed = JSON.parse(normalized) as Partial<FirebaseConfigData>;
      if (!parsed.apiKey || !parsed.authDomain || !parsed.projectId || !parsed.appId) {
        throw new Error('В конфиге должны быть поля: apiKey, authDomain, projectId, appId');
      }
      saveRuntimeFirebaseConfig({
        apiKey: parsed.apiKey,
        authDomain: parsed.authDomain,
        projectId: parsed.projectId,
        storageBucket: parsed.storageBucket,
        messagingSenderId: parsed.messagingSenderId,
        appId: parsed.appId,
      });
      setFbConfigured(true);
      setShowFbSetup(false);
      setInfo('Firebase подключён! Теперь можно войти через Google или зарегистрироваться.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Неверный формат Firebase конфига');
    }
  };

  const handleQuickOfflineStart = () => {
    const session = createQuickOfflineDemoSession();
    onAuthenticated(session);
  };

  const isKy = lang === 'ky';

  return (
    <div className="min-h-screen bg-[#f6f7f4] text-[#1d2a2a] flex flex-col lg:flex-row">
      {/* Left Brand Showcase Panel */}
      <div className="lg:w-[46%] xl:w-[44%] bg-gradient-to-br from-[#144437] via-[#1d5a49] to-[#28705b] text-white p-6 sm:p-10 lg:p-12 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img src="/icon.svg" alt="Esep" className="w-11 h-11 rounded-2xl shadow-md" />
              <div>
                <div className="text-2xl font-extrabold tracking-tight leading-none">Esep</div>
                <div className="text-xs text-[#dcf2a5] mt-1">
                  {isKy ? 'Акылдуу офлайн-эсеп' : 'Умный офлайн-учёт для бизнеса'}
                </div>
              </div>
            </div>
            <button
              onClick={() => setLang((l) => (l === 'ru' ? 'ky' : 'ru'))}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold cursor-pointer"
            >
              {isKy ? 'Русский' : 'Кыргызча'}
            </button>
          </div>

          <div className="mt-10 lg:mt-14 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-[#dcf2a5] text-xs font-bold">
              <WifiOff className="w-3.5 h-3.5" />
              {isKy ? 'ИНТЕРНЕТСИЗ ИШТЕЙТ · АВТОСИНХРОНДОО' : 'РАБОТАЕТ БЕЗ ИНТЕРНЕТА · ОБЛАЧНАЯ СИНХРОНИЗАЦИЯ'}
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.15]">
              {isKy
                ? 'Сатуу, кампа, карыздар жана касса — бир жерде.'
                : 'Продажи, склад, долги, сметы и касса — в одном приложении.'}
            </h1>
            <p className="text-sm sm:text-base text-white/80 leading-relaxed max-w-md">
              {isKy
                ? 'Бардык маалымат түзмөгүңүздө сакталат, ал эми интернет чыкканда булутка автоматтык түрдө синхрондолот.'
                : 'База хранится прямо на вашем устройстве (мгновенная работа без интернета), а при появлении сети автоматически синхронизируется с Firebase и другими вашими устройствами.'}
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <FeatureBadge
              icon={HardDrive}
              title="База на устройстве"
              sub="IndexedDB + PWA: открывается и продаёт даже при 0 сети"
            />
            <FeatureBadge
              icon={Cloud}
              title="Облако Firebase"
              sub="Вход через Google + резервное хранение и синхронизация"
            />
            <FeatureBadge
              icon={Database}
              title="Всё бесплатно"
              sub="ABC-аналитика, ревизия, сметы, опт/розница, USD/RUB"
            />
            <FeatureBadge
              icon={ShieldCheck}
              title="Полный контроль"
              sub="Мультикасса (MBank, Optima, Нал), роли и журнал аудита"
            />
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-white/15 text-xs text-white/65 flex items-center justify-between">
          <span>Esep · Кыргызстан</span>
          <span>Offline-First PWA</span>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-[440px] bg-white border border-[#e4e8e4] rounded-2xl shadow-xl p-6 sm:p-8 space-y-5">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#f3f5f1]">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError('');
                setInfo('');
              }}
              className={`py-2.5 rounded-lg text-sm font-bold transition cursor-pointer ${
                tab === 'login' ? 'bg-[#1e5948] text-white shadow-xs' : 'text-[#536457]'
              }`}
            >
              {isKy ? 'Кирүү' : 'Вход'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError('');
                setInfo('');
              }}
              className={`py-2.5 rounded-lg text-sm font-bold transition cursor-pointer ${
                tab === 'register' ? 'bg-[#1e5948] text-white shadow-xs' : 'text-[#536457]'
              }`}
            >
              {isKy ? 'Катталуу' : 'Регистрация'}
            </button>
          </div>

          {/* Google Sign-In Button */}
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="w-full py-3 px-4 rounded-xl border border-[#dce2d9] bg-white hover:bg-[#f6f7f4] font-semibold text-sm flex items-center justify-center gap-3 transition shadow-xs cursor-pointer disabled:opacity-60"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span>
              {tab === 'login'
                ? isKy
                  ? 'Google аркылуу кирүү'
                  : 'Войти через Google'
                : isKy
                  ? 'Google аркылуу катталуу'
                  : 'Регистрация через Google'}
            </span>
          </button>

          {/* Firebase Status / Setup Toggle */}
          <div className="flex items-center justify-between text-[11px] px-1">
            <span className="flex items-center gap-1.5 text-[#536457]">
              <span className={`w-2 h-2 rounded-full ${fbConfigured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              {fbConfigured ? 'Firebase Auth & Cloud подключён' : 'Firebase не настроен (локальный режим)'}
            </span>
            <button
              type="button"
              onClick={() => setShowFbSetup((v) => !v)}
              className="font-bold text-[#1e5948] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <KeyRound className="w-3 h-3" />
              {showFbSetup ? 'Скрыть' : 'Ключи Firebase'}
            </button>
          </div>

          {showFbSetup && (
            <div className="p-3.5 rounded-xl bg-[#f6faf1] border border-[#cfe3c4] space-y-2 text-xs">
              <div className="font-bold text-[#1e5948]">Подключение Firebase (1 минута)</div>
              <p className="text-[#536457] leading-snug">
                В Firebase Console откройте <em>Project Settings → Web App</em>, скопируйте объект{' '}
                <code>firebaseConfig</code> и вставьте сюда (или задайте переменные <code>VITE_FIREBASE_*</code> на Render):
              </p>
              <textarea
                rows={4}
                className="dp-input font-mono text-[11px]"
                placeholder={'{\n  "apiKey": "AIza...",\n  "authDomain": "esep.firebaseapp.com",\n  "projectId": "esep",\n  "appId": "1:..."\n}'}
                value={fbJsonInput}
                onChange={(e) => setFbJsonInput(e.target.value)}
              />
              <button
                type="button"
                onClick={handleSaveFirebaseJson}
                className="w-full py-2 dp-btn-primary text-xs"
              >
                Сохранить конфиг Firebase
              </button>
            </div>
          )}

          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-[#e4e8e4]" />
            <span className="px-3 text-[11px] uppercase tracking-wider text-[#73807e]">или по Email</span>
            <div className="flex-grow border-t border-[#e4e8e4]" />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-[#fff1ec] text-[#b23b26] text-xs font-medium">{error}</div>
          )}
          {info && (
            <div className="p-3 rounded-xl bg-[#eaf4e5] text-[#275a33] text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            {tab === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">Название вашего магазина / базы</label>
                  <div className="relative">
                    <Store className="w-4 h-4 text-[#73807e] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="dp-input pl-9"
                      placeholder="Напр. СтройБаза Ала-Тоо"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Ваше имя</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#73807e] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="dp-input pl-9"
                      placeholder="Напр. Азамат"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#73807e] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  className="dp-input pl-9"
                  placeholder="name@gmail.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold">Пароль</label>
                {tab === 'login' && fbConfigured && (
                  <button
                    type="button"
                    onClick={() => void handlePasswordReset()}
                    className="text-[11px] font-semibold text-[#1e5948] hover:underline cursor-pointer"
                  >
                    Забыли пароль?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#73807e] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? 'text' : 'password'}
                  className="dp-input pl-9 pr-10"
                  placeholder="Минимум 6 символов"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={4}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#73807e] cursor-pointer"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 dp-btn-primary text-sm font-bold shadow-sm disabled:opacity-60"
            >
              {loading
                ? 'Подождите...'
                : tab === 'login'
                  ? isKy
                    ? 'Кирүү'
                    : 'Войти в Esep'
                  : isKy
                    ? 'Аккаунт түзүү'
                    : 'Создать аккаунт и начать'}
            </button>
          </form>

          {/* Instant Offline Demo / Local Access */}
          <div className="pt-3 border-t border-[#e4e8e4] text-center space-y-2">
            <button
              type="button"
              onClick={handleQuickOfflineStart}
              className="w-full py-2.5 px-4 rounded-xl bg-[#edf4e9] hover:bg-[#e1eed9] text-[#1e5948] text-xs font-bold transition cursor-pointer"
            >
              Быстрый старт офлайн (демо-магазин без регистрации) →
            </button>
            <p className="text-[11px] text-[#73807e]">
              Все записи сохраняются на вашем устройстве. После входа приложение работает даже без интернета.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeatureBadge({
  icon: Icon,
  title,
  sub,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  sub: string;
}) {
  return (
    <div className="p-3.5 rounded-xl bg-white/10 border border-white/10 space-y-1">
      <div className="flex items-center gap-2 font-bold text-white">
        <Icon className="w-4 h-4 text-[#dcf2a5] shrink-0" />
        <span>{title}</span>
      </div>
      <div className="text-white/75 leading-snug">{sub}</div>
    </div>
  );
}
