import { FormEvent, useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  ShieldX,
  UserCircle2,
} from 'lucide-react';
import {
  googleSignIn,
  googleSignOut,
  setGoogleClientId,
  setGoogleConfigError,
} from '../utils/googleSheetsAuth';
import { ArenaBackdrop } from './ArenaBackdrop';
import { PWAInstallButton } from './PWAInstallButton';

export type UserRole = 'admin' | 'coach' | 'viewer';
export type AuthSource = 'google' | 'env' | 'setup' | 'local' | 'demo' | 'none';

export interface AuthUser {
  email: string;
  username?: string;
  name: string;
  picture: string;
  role: UserRole;
  assignedTeams: string[];
  authSource?: 'google' | 'env' | 'setup' | 'local' | 'demo';
  isDemo?: boolean;
}

interface AppAuthGateProps {
  onAuthenticated: (token: string, user: AuthUser) => void;
}

function GoogleIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 block shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

export function AppAuthGate({ onAuthenticated }: AppAuthGateProps) {
  const [status, setStatus] = useState<'loading' | 'login' | 'rejected' | 'error'>('loading');
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleConfigWarning, setGoogleConfigWarning] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rejectedInfo, setRejectedInfo] = useState<{
    email: string;
    message?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const exchangeGoogleTokenWithServer = async (
    accessToken: string,
    profileFallback: { email: string; name?: string | null; picture?: string | null }
  ) => {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ accessToken }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: 'pending' | 'rejected';
      email?: string;
      name?: string;
      picture?: string;
      token?: string;
      user?: AuthUser;
      error?: string;
    };

    if (res.status === 403 && data.status === 'rejected') {
      await googleSignOut().catch(() => undefined);
      setRejectedInfo({
        email: (data.email || profileFallback.email).trim().toLowerCase(),
        message: data.error,
      });
      setStatus('rejected');
      setError(null);
      return;
    }

    if (!res.ok || !data.ok || !data.token || !data.user) {
      await googleSignOut().catch(() => undefined);
      setError(data.error || 'לא ניתן להתחבר לאפליקציה עם חשבון Google זה.');
      setStatus('login');
      return;
    }

    onAuthenticated(data.token, {
      ...data.user,
      assignedTeams: Array.isArray(data.user.assignedTeams) ? data.user.assignedTeams : [],
    });
  };

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { method: 'GET', credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error('status failed');
        const data = (await res.json()) as {
          configured?: boolean;
          source?: AuthSource;
          googleEnabled?: boolean;
          googleClientId?: string;
          googleConfigError?: string;
          authenticated?: boolean;
          user?: AuthUser;
        };
        if (!active) return;

        setGoogleClientId(data.googleClientId || null);
        setGoogleConfigError(data.googleConfigError || null);
        setGoogleConfigWarning(data.googleConfigError || null);
        setGoogleEnabled(Boolean(data.googleEnabled && data.googleClientId));

        if (data.authenticated && data.user) {
          onAuthenticated('', {
            ...data.user,
            assignedTeams: Array.isArray(data.user.assignedTeams) ? data.user.assignedTeams : [],
          });
          return;
        }
        setStatus('login');
      })
      .catch(() => {
        if (!active) return;
        setError('לא ניתן להתחבר לשרת האימות. נסה לרענן את הדף.');
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [onAuthenticated]);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password) {
      setError('יש להזין סיסמה.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.token || !data.user) {
        setError(data.error || 'הסיסמה שגויה. נסה שוב.');
        return;
      }

      setPassword('');
      onAuthenticated(data.token, {
        ...data.user,
        assignedTeams: Array.isArray(data.user.assignedTeams) ? data.user.assignedTeams : [],
      });
    } catch {
      setError('שגיאת תקשורת מול השרת. נסה שוב.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await googleSignIn();
      if (!result) {
        setError('ההתחברות בוטלה.');
        return;
      }
      await exchangeGoogleTokenWithServer(result.accessToken, {
        email: result.user.email || '',
        name: result.user.displayName,
        picture: result.user.photoURL,
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('popup') || rawMsg.includes('cancelled')) {
        setError('ההתחברות בוטלה או נחסמה על ידי הדפדפן. יש לאפשר חלונות קופצים ולנסות שוב.');
      } else {
        setError(rawMsg || 'שגיאה בהתחברות עם Google. נסה שוב.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setError(null);
    setRejectedInfo(null);
    await googleSignOut().catch(() => undefined);
    setStatus('login');
  };

  if (status === 'loading') {
    return (
      <div className="relative min-h-dvh flex items-center justify-center px-4">
        <ArenaBackdrop variant="login" />
        <div className="relative z-10 px-5 py-3 rounded-xl bg-white/50 backdrop-blur-lg border border-white/55 shadow-lg text-sm font-semibold text-[#14181F]">
          בודק מצב התחברות...
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh flex flex-col items-center justify-start sm:justify-center px-4 pt-5 pb-10 sm:py-10 gap-4">
      <ArenaBackdrop variant="login" />

      <div className="relative z-10 w-full max-w-md flex justify-center">
        <PWAInstallButton variant="inline" />
      </div>

      <section className="relative z-10 w-full max-w-md bg-white/45 backdrop-blur-xl border border-white/55 shadow-[0_20px_50px_rgba(0,0,0,0.22)] rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <img
            src="/assets/aistudio/app_icon_clean.png"
            alt="סמל חמישיות"
            className="w-16 h-16 object-contain drop-shadow-[0_4px_10px_rgba(20,24,31,0.20)]"
          />
          <div className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#14181F] text-balance">
            חמישיות - סגל, משחקים וסטטיסטיקה
          </div>
          <h1 className="text-base font-bold text-[#14181F]">כניסה מאובטחת לאפליקציה</h1>
          <p className="text-xs sm:text-sm font-semibold text-[#14181F] leading-relaxed">
            הזן סיסמת גישה כדי לגשת לסגל, למחולל החמישיות, ללוח המשחקים ולסטטיסטיקה.
          </p>
        </div>

        {status === 'rejected' ? (
          <div className="space-y-4 text-center">
            <div className="w-12 h-12 rounded-xl bg-[#FDF2EE] text-[#B91C1C] flex items-center justify-center mx-auto">
              <ShieldX className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#14181F]">חשבון Google זה אינו מורשה</h2>
              <p className="text-sm text-[#5B6472] leading-relaxed">
                {rejectedInfo?.message || (
                  <>
                    התחברות עם Google עבור{' '}
                    <span className="font-mono font-semibold text-[#14181F]" dir="ltr">
                      {rejectedInfo?.email}
                    </span>{' '}
                    אינה מורשית. התחברות עם Google זמינה למנהל המערכת בלבד — ניתן להתחבר באמצעות סיסמה.
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="min-h-[42px] px-5 rounded-lg border border-white/50 bg-white/45 hover:bg-white/75 text-[#232933] text-sm font-medium transition-colors"
            >
              חזרה לכניסה
            </button>
          </div>
        ) : status !== 'error' ? (
          <div className="space-y-4">
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="app-auth-password" className="block text-sm font-semibold text-[#14181F]">
                  סיסמת כניסה
                </label>
                <div className="relative">
                  <input
                    id="app-auth-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    autoComplete="current-password"
                    autoFocus
                    className="w-full h-11 ps-3.5 pe-11 rounded-lg border border-white/65 bg-white/55 backdrop-blur-xs text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/30 focus:border-[#D94E1F] focus:bg-white/85"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'}
                    className="absolute end-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#232933] hover:text-[#14181F] hover:bg-white/40"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-xs font-bold text-[#B91C1C] bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] rounded-lg px-3 py-2 text-start leading-relaxed"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#14181F] text-white text-sm font-semibold hover:bg-[#232933] transition-colors disabled:opacity-60"
              >
                <Lock className="w-4 h-4" />
                <span>{isSubmitting ? 'מאמת...' : 'התחבר לאפליקציה'}</span>
              </button>
            </form>

            {googleEnabled ? (
              <div className="space-y-2">
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-white/60" />
                  <span className="shrink-0 px-3 text-[11px] font-bold text-[#14181F]">או</span>
                  <div className="flex-grow border-t border-white/60" />
                </div>

                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-full border border-white/65 bg-white/60 backdrop-blur-xs hover:bg-white/82 active:bg-[#E8EEF7] text-sm font-semibold text-[#1F1F1F] shadow-sm transition-colors disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4]/40"
                >
                  <GoogleIcon />
                  <span>{isSubmitting ? 'מתחבר...' : 'התחבר עם Google'}</span>
                </button>
                <p className="text-[11px] font-semibold text-[#232933] text-center leading-snug">
                  כניסה עם Google מיועדת למנהל המערכת בלבד.
                </p>
              </div>
            ) : (
              googleConfigWarning && (
                <div
                  role="status"
                  className="rounded-lg border border-[#D94E1F]/30 bg-[#FDF2EE] px-3 py-2.5 text-xs text-[#232933] leading-relaxed space-y-1 text-start"
                >
                  <div className="font-bold text-[#B83D12]">התחברות עם Google לא פעילה</div>
                  <div>{googleConfigWarning}</div>
                </div>
              )
            )}
          </div>
        ) : (
          <div className="space-y-4 text-center">
            {error && (
              <p
                role="alert"
                className="text-sm font-bold text-[#B91C1C] bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] rounded-lg px-3 py-2 text-start"
              >
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors"
            >
              נסה שוב
            </button>
          </div>
        )}
        <div className="pt-3 border-t border-white/40 text-center text-xs font-medium text-[#14181F]">
          מזהה גרסה:{' '}
          <span dir="ltr" className="font-mono tabular-nums font-bold">
            {__APP_VERSION__}
          </span>
        </div>
      </section>
    </div>
  );
}

interface AppAccountSettingsCardProps {
  user: AuthUser;
  authToken?: string;
  onLogout: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', message: string) => void;
}

function getRoleLabel(role: UserRole): string {
  if (role === 'admin') return 'מנהל (גישה מלאה)';
  if (role === 'coach') return 'מאמן';
  return 'צופה';
}

export function AppAccountSettingsCard({
  user,
  authToken = '',
  onLogout,
  onNotify,
}: AppAccountSettingsCardProps) {
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [isSavingPass, setIsSavingPass] = useState(false);

  const canChangePassword = user.role === 'admin' && user.authSource === 'setup';

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassError(null);
    if (!currentPassword) {
      setPassError('יש להזין את הסיסמה הנוכחית.');
      return;
    }
    if (newPassword.trim().length < 4) {
      setPassError('הסיסמה החדשה חייבת להכיל לפחות 4 תווים.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('הסיסמאות אינן תואמות.');
      return;
    }

    setIsSavingPass(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPassError(data.error || 'לא ניתן לעדכן את הסיסמה.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setChangingPassword(false);
      onNotify?.('success', 'סיסמת הכניסה עודכנה בהצלחה.');
    } catch {
      setPassError('שגיאת תקשורת מול השרת.');
    } finally {
      setIsSavingPass(false);
    }
  };

  return (
    <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {user.picture ? (
            <img
              src={user.picture}
              alt=""
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full border border-[#E4E1DA] object-cover shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#14181F]/8 text-[#14181F] flex items-center justify-center shrink-0">
              <UserCircle2 className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#14181F] truncate">
                {user.name || user.email}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#15803D]/10 text-[#15803D] text-[11px] font-semibold whitespace-nowrap">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{getRoleLabel(user.role)}</span>
              </span>
            </div>
            <div className="text-xs text-[#5B6472]">
              {user.authSource === 'google' ? (
                <span className="font-mono truncate block" dir="ltr">
                  {user.email}
                </span>
              ) : user.authSource === 'local' ? (
                'כניסה לפי סיסמת רמת הרשאה'
              ) : user.authSource === 'env' ? (
                'כניסה מוגנת באמצעות משתנה הסביבה APP_ACCESS_PASSWORD'
              ) : (
                'כניסה מאובטחת באמצעות סיסמת שרת'
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canChangePassword && (
            <button
              type="button"
              onClick={() => {
                setChangingPassword((v) => !v);
                setPassError(null);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{changingPassword ? 'ביטול' : 'שנה סיסמה'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>התנתק מהאפליקציה</span>
          </button>
        </div>
      </div>

      {changingPassword && canChangePassword && (
        <form onSubmit={handleChangePassword} className="pt-3 border-t border-[#ECEAE4] flex flex-col sm:flex-row flex-wrap gap-2">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              if (passError) setPassError(null);
            }}
            placeholder="סיסמה נוכחית"
            autoComplete="current-password"
            className="flex-1 min-w-[140px] h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              if (passError) setPassError(null);
            }}
            placeholder="סיסמה חדשה (לפחות 4 תווים)"
            autoComplete="new-password"
            className="flex-1 min-w-[160px] h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (passError) setPassError(null);
            }}
            placeholder="אימות סיסמה חדשה"
            autoComplete="new-password"
            className="flex-1 min-w-[150px] h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <button
            type="submit"
            disabled={isSavingPass}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] whitespace-nowrap disabled:opacity-60"
          >
            {isSavingPass ? 'מעדכן...' : 'עדכן סיסמה'}
          </button>
          {passError && (
            <span className="w-full text-xs font-bold text-[#B91C1C]">{passError}</span>
          )}
        </form>
      )}

      <p className="text-[11px] text-[#5B6472] leading-snug pt-2 border-t border-[#ECEAE4]">
        ההתחברות עם Google מאובטחת מול ספק הזהויות של Google, וההרשאות מנוהלות ומאומתות בשרת האפליקציה.
      </p>
    </section>
  );
}
