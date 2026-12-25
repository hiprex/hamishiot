import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { AuthSource } from './AppAuthGate';

function buildAuthHeaders(authToken: string, isJson = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (isJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

interface SettingsLockGateProps {
  authToken: string;
  onUnlocked: (source: AuthSource) => void;
  onSessionExpired: () => void;
}

export function SettingsLockGate({
  authToken,
  onUnlocked,
  onSessionExpired,
}: SettingsLockGateProps) {
  const [status, setStatus] = useState<'loading' | 'setup' | 'unlock' | 'error'>('loading');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadStatus = () => {
    setStatus('loading');
    setError(null);
    fetch('/api/settings-auth/status', {
      method: 'GET',
      credentials: 'same-origin',
      headers: buildAuthHeaders(authToken),
    })
      .then(async (res) => {
        if (res.status === 401) {
          onSessionExpired();
          return;
        }
        if (!res.ok) throw new Error('status failed');
        const data = (await res.json()) as { configured?: boolean };
        setStatus(data.configured ? 'unlock' : 'setup');
      })
      .catch(() => {
        setError('לא ניתן להתחבר לשרת לבדיקת סיסמת הניהול.');
        setStatus('error');
      });
  };

  useEffect(() => {
    let active = true;
    fetch('/api/settings-auth/status', {
      method: 'GET',
      credentials: 'same-origin',
      headers: buildAuthHeaders(authToken),
    })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          onSessionExpired();
          return;
        }
        if (!res.ok) throw new Error('status failed');
        const data = (await res.json()) as { configured?: boolean };
        if (!active) return;
        setStatus(data.configured ? 'unlock' : 'setup');
      })
      .catch(() => {
        if (!active) return;
        setError('לא ניתן להתחבר לשרת לבדיקת סיסמת הניהול.');
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [authToken, onSessionExpired]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (status === 'setup') {
      if (password.trim().length < 4) {
        setError('הסיסמה חייבת להכיל לפחות 4 תווים.');
        return;
      }
      if (password !== confirmPassword) {
        setError('הסיסמאות אינן תואמות.');
        return;
      }
    } else if (!password) {
      setError('יש להזין סיסמה.');
      return;
    }

    setIsSubmitting(true);
    try {
      const endpoint =
        status === 'setup' ? '/api/settings-auth/setup' : '/api/settings-auth/unlock';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ password }),
      });

      if (res.status === 401 && status === 'unlock') {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (data.error?.includes('התחברות')) {
          onSessionExpired();
          return;
        }
        setError(data.error || 'הסיסמה שגויה. נסה שוב.');
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        source?: AuthSource;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        if (res.status === 403 && status === 'setup') {
          setStatus('unlock');
        }
        setError(data.error || 'שגיאה בפתיחת לשונית ניהול.');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onUnlocked(data.source ?? 'setup');
    } catch {
      setError('שגיאת תקשורת מול השרת. נסה שוב.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="max-w-md mx-auto py-10 sm:py-16">
        <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-8 text-center">
          <div className="text-sm font-medium text-[#5B6472]">בודק מצב נעילת ניהול...</div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto py-10 sm:py-16">
      <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="w-12 h-12 rounded-xl bg-[#14181F] text-white flex items-center justify-center">
            {status === 'setup' ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#14181F]">
            {status === 'setup' ? 'הגדרת סיסמה למסך ניהול' : 'לשונית ניהול נעולה'}
          </h1>
          <p className="text-sm text-[#5B6472] leading-relaxed">
            {status === 'setup'
              ? 'בחר סיסמת גישה ללשונית ניהול. הסיסמה נשמרת מוצפנת בשרת ומשותפת לכל המכשירים.'
              : 'הזן את סיסמת הניהול כדי לצפות או לערוך את החיבור, הנתונים וחוקי הליגה.'}
          </p>
        </div>

        {status !== 'error' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="settings-lock-password" className="block text-sm font-medium text-[#14181F]">
                {status === 'setup' ? 'סיסמה חדשה (לפחות 4 תווים)' : 'סיסמה'}
              </label>
              <div className="relative">
                <input
                  id="settings-lock-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoComplete="off"
                  autoFocus
                  className="w-full h-11 ps-3.5 pe-11 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'}
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-[#5B6472] hover:text-[#14181F] hover:bg-[#FAF9F7]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {status === 'setup' && (
              <div className="space-y-1.5">
                <label htmlFor="settings-lock-confirm" className="block text-sm font-medium text-[#14181F]">
                  אימות סיסמה
                </label>
                <input
                  id="settings-lock-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoComplete="off"
                  className="w-full h-11 px-3.5 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
                />
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="text-xs font-bold text-[#B91C1C] bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] rounded-lg px-3 py-2"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors disabled:opacity-60"
            >
              {isSubmitting
                ? 'מאמת...'
                : status === 'setup'
                ? 'שמור סיסמה ופתח'
                : 'פתח לשונית'}
            </button>
          </form>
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
              onClick={loadStatus}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors"
            >
              נסה שוב
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

interface SettingsLockBarProps {
  authToken: string;
  settingsAuthSource: AuthSource;
  onLock: () => void;
  onPasswordChanged: () => void;
  onSessionExpired: () => void;
}

export function SettingsLockBar({
  authToken,
  settingsAuthSource,
  onLock,
  onPasswordChanged,
  onSessionExpired,
}: SettingsLockBarProps) {
  const [changing, setChanging] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPass, setNextPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleChangeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!currentPassword) {
      setErr('יש להזין את הסיסמה הנוכחית.');
      return;
    }
    if (nextPass.trim().length < 4) {
      setErr('לפחות 4 תווים.');
      return;
    }
    if (nextPass !== confirmPass) {
      setErr('הסיסמאות אינן תואמות.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/settings-auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken, true),
        body: JSON.stringify({ currentPassword, newPassword: nextPass }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        if (res.status === 401 && data.error?.includes('התחברות')) {
          onSessionExpired();
          return;
        }
        setErr(data.error || 'לא ניתן לעדכן את סיסמת הניהול.');
        return;
      }

      setCurrentPassword('');
      setNextPass('');
      setConfirmPass('');
      setChanging(false);
      onPasswordChanged();
    } catch {
      setErr('שגיאת תקשורת מול השרת. נסה שוב.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mb-6 bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-3.5 sm:px-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#5B6472]">
          <Lock className="w-3.5 h-3.5 text-[#5B6472] shrink-0" />
          <span>
            {settingsAuthSource === 'env'
              ? 'סיסמת הניהול מנוהלת כרגע דרך משתנה סביבה SETTINGS_ACCESS_PASSWORD בהגדרות השרת (Secrets).'
              : 'הלשונית מוגנת בסיסמת שרת ותינעל אוטומטית ברענון הדף.'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {settingsAuthSource !== 'env' && (
            <button
              type="button"
              onClick={() => {
                setChanging((v) => !v);
                setErr(null);
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
            >
              {changing ? 'ביטול' : 'שנה סיסמה'}
            </button>
          )}
          <button
            type="button"
            onClick={onLock}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#14181F] text-xs font-medium text-white hover:bg-[#232933] transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>נעל עכשיו</span>
          </button>
        </div>
      </div>

      {changing && settingsAuthSource !== 'env' && (
        <form onSubmit={handleChangeSubmit} className="pt-3 border-t border-[#ECEAE4] flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              if (err) setErr(null);
            }}
            placeholder="סיסמה נוכחית"
            autoComplete="off"
            className="flex-1 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <input
            type="password"
            value={nextPass}
            onChange={(e) => {
              setNextPass(e.target.value);
              if (err) setErr(null);
            }}
            placeholder="סיסמה חדשה (לפחות 4 תווים)"
            autoComplete="off"
            className="flex-1 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <input
            type="password"
            value={confirmPass}
            onChange={(e) => {
              setConfirmPass(e.target.value);
              if (err) setErr(null);
            }}
            placeholder="אימות סיסמה"
            autoComplete="off"
            className="flex-1 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] whitespace-nowrap disabled:opacity-60"
          >
            {isSaving ? 'מעדכן...' : 'עדכן סיסמה'}
          </button>
          {err && <span className="text-xs font-bold text-[#B91C1C] self-center">{err}</span>}
        </form>
      )}
    </div>
  );
}
