import React, { useState } from 'react';
import { CheckCircle2, Download, Eye, EyeOff, Lock, Mail, Smartphone, User } from 'lucide-react';
import {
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
} from '../services/firebase';
import { useApp } from '../context/AppContext';
import { InAppBrowserBanner } from '../components/InstallAppModal';

interface AuthPageProps {
  onAuthenticated: (session: AuthSession, options?: { isNewRegistration?: boolean }) => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const { pwa, notify } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [lang, setLang] = useState<'ru' | 'ky'>('ru');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const fbConfigured = isFirebaseConfigured();
  const isKy = lang === 'ky';

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    if (!fbConfigured) {
      setError('Вход через Google временно недоступен. Используйте вход по Email.');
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
      setError(err instanceof Error ? err.message : 'Не удалось войти через Google');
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

      if (mode === 'register') {
        if (useFirebase) {
          const user = await firebaseEmailRegister(email, password, displayName);
          const session: AuthSession = {
            uid: user.uid,
            email: user.email || email.trim(),
            displayName: displayName.trim() || user.email?.split('@')[0] || 'Владелец',
            provider: 'firebase_email',
            storeKey: `fb_${user.uid}`,
            signedInAt: new Date().toISOString(),
          };
          saveCachedSession(session);
          onAuthenticated(session, { isNewRegistration: true });
        } else {
          const session = await registerLocalAccount({
            email,
            password,
            displayName: displayName || email.split('@')[0],
            storeName: '',
          });
          onAuthenticated(session, { isNewRegistration: true });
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
      setError('Введите Email, чтобы восстановить пароль');
      return;
    }
    try {
      await firebaseResetPassword(email);
      setInfo(`Ссылка для сброса пароля отправлена на ${email}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить письмо');
    }
  };

  return (
    <div
      className="min-h-dvh flex flex-col bg-[#f8fafc] text-[#0f172a]"
      style={{
        backgroundImage:
          'radial-gradient(#cbd5e1 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
    >
      <InAppBrowserBanner pwa={pwa} />
      {/* Minimal Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <img src="/icons/icon-192.png" alt="Esep" className="w-9 h-9 rounded-xl shadow-xs" />
          <span className="text-xl font-extrabold tracking-tight text-[#0f172a]">Esep</span>
        </div>

        <div className="flex items-center gap-2">
          {pwa.canShowInstall && (
            <button
              type="button"
              onClick={async () => {
                const res = await pwa.triggerInstall();
                if (res === 'accepted') notify('Esep установлен на телефон!');
              }}
              className="px-3 py-1.5 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] text-[#1d4ed8] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:brightness-95"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isKy ? 'Орнотуу' : 'Установить'}</span>
            </button>
          )}
          <div className="inline-flex rounded-xl bg-white border border-[#e2e8f0] p-1 text-xs font-semibold shadow-2xs">
          <button
            type="button"
            onClick={() => setLang('ru')}
            className={`px-3 py-1 rounded-lg transition cursor-pointer ${
              lang === 'ru' ? 'bg-[#0f172a] text-white' : 'text-[#64748b] hover:text-[#0f172a]'
            }`}
          >
            Русский
          </button>
          <button
            type="button"
            onClick={() => setLang('ky')}
            className={`px-3 py-1 rounded-lg transition cursor-pointer ${
              lang === 'ky' ? 'bg-[#0f172a] text-white' : 'text-[#64748b] hover:text-[#0f172a]'
            }`}
          >
            Кыргызча
          </button>
          </div>
        </div>
      </header>

      {/* Centered Clean Fintech Auth Card */}
      <main className="flex-1 flex items-center justify-center px-4 py-6">
        <div className="w-full max-w-[420px]">
          <div className="bg-white border border-[#e2e8f0] rounded-2xl shadow-[0_12px_40px_rgba(15,23,42,0.08)] p-7 sm:p-8 space-y-6">
            <div className="text-center space-y-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0f172a]">
                {mode === 'login'
                  ? isKy
                    ? 'Esep аккаунтка кирүү'
                    : 'Вход в Esep'
                  : isKy
                    ? 'Аккаунт түзүү'
                    : 'Создать аккаунт'}
              </h1>
              <p className="text-sm text-[#64748b]">
                {mode === 'login'
                  ? isKy
                    ? 'Сатуу, кампа жана касса эсеби'
                    : 'Учёт продаж, склада, долгов и кассы'
                  : isKy
                    ? 'Дүкөнүңүздү 1 мүнөттө ишке киргизиңиз'
                    : 'Настройте свой магазин за минуту'}
              </p>
            </div>

            {/* Google Sign-In */}
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleSignIn()}
              className="w-full py-3 px-4 rounded-xl border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] font-semibold text-sm text-[#0f172a] flex items-center justify-center gap-3 transition cursor-pointer disabled:opacity-60"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              <span>
                {isKy ? 'Google менен улантуу' : 'Продолжить через Google'}
              </span>
            </button>

            <div className="relative flex items-center">
              <div className="flex-grow border-t border-[#e2e8f0]" />
              <span className="px-3 text-xs text-[#94a3b8]">
                {isKy ? 'же Email аркылуу' : 'или по почте'}
              </span>
              <div className="flex-grow border-t border-[#e2e8f0]" />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#dc2626] text-xs font-medium">
                {error}
              </div>
            )}
            {info && (
              <div className="p-3 rounded-xl bg-[#ecfdf5] border border-[#a7f3d0] text-[#047857] text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{info}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                    {isKy ? 'Атыңыз' : 'Ваше имя'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      className="dp-input pl-9"
                      placeholder={isKy ? 'Мисалы: Азамат' : 'Например: Азамат'}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    className="dp-input pl-9"
                    placeholder="name@mail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#334155]">
                    {isKy ? 'Сырсөз' : 'Пароль'}
                  </label>
                  {mode === 'login' && fbConfigured && (
                    <button
                      type="button"
                      onClick={() => void handlePasswordReset()}
                      className="text-xs font-medium text-[#2563eb] hover:underline cursor-pointer"
                    >
                      {isKy ? 'Унуттуңузбу?' : 'Забыли пароль?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    className="dp-input pl-9 pr-10"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94a3b8] hover:text-[#475569] cursor-pointer"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 dp-btn-primary text-sm font-bold shadow-xs disabled:opacity-60 mt-1"
              >
                {loading
                  ? isKy
                    ? 'Күтө туруңуз...'
                    : 'Подождите...'
                  : mode === 'login'
                    ? isKy
                      ? 'Кирүү'
                      : 'Войти'
                    : isKy
                      ? 'Катталуу'
                      : 'Создать аккаунт'}
              </button>
            </form>

            <div className="pt-4 border-t border-[#f1f5f9] text-center text-sm text-[#64748b]">
              {mode === 'login' ? (
                <>
                  {isKy ? 'Аккаунтуңуз жокпу?' : 'Нет аккаунта?'}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setInfo('');
                    }}
                    className="font-semibold text-[#2563eb] hover:underline cursor-pointer"
                  >
                    {isKy ? 'Катталуу' : 'Зарегистрироваться'}
                  </button>
                </>
              ) : (
                <>
                  {isKy ? 'Аккаунтуңуз барбы?' : 'Уже есть аккаунт?'}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setInfo('');
                    }}
                    className="font-semibold text-[#2563eb] hover:underline cursor-pointer"
                  >
                    {isKy ? 'Кирүү' : 'Войти'}
                  </button>
                </>
              )}
            </div>
          </div>

          {pwa.canShowInstall && (
            <button
              type="button"
              onClick={async () => {
                const res = await pwa.triggerInstall();
                if (res === 'accepted') notify('Esep установлен на телефон!');
              }}
              className="mt-4 w-full p-3 rounded-xl bg-white border border-[#bfdbfe] hover:border-[#2563eb] flex items-center justify-between gap-3 text-left shadow-2xs cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#eff6ff] text-[#2563eb] flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0f172a]">
                    {isKy ? 'Телефонго орнотуу' : 'Установить Esep на телефон'}
                  </div>
                  <div className="text-[11px] text-[#64748b] truncate">
                    {pwa.isIos
                      ? 'Иконка на экран Домой · работает без интернета'
                      : 'Быстрый запуск без браузера и без интернета'}
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#2563eb] text-white text-[11px] font-bold shrink-0">
                {isKy ? 'Жүктөө' : 'Скачать'}
              </span>
            </button>
          )}

          <p className="text-center text-xs text-[#94a3b8] mt-4">
            {isKy
              ? 'Маалыматтар түзмөктө сакталат жана интернет болгондо булутка синхрондолот.'
              : 'Данные сохраняются на устройстве и синхронизируются при подключении к сети.'}
          </p>
        </div>
      </main>
    </div>
  );
}
