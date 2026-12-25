import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { INITIAL_ADMIN_EMAIL } from '../utils/googleSheetsStats';
import { useBodyScrollLock } from '../utils/bodyScrollLock';

export type LocalUserRole = 'admin' | 'coach' | 'viewer';

export interface LocalRoleSlot {
  role: LocalUserRole;
  name: string;
  hasPassword: boolean;
  source?: 'secret' | 'local' | 'none';
  secretVarName?: string;
  assignedTeams: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

interface LocalUsersCardProps {
  availableTeams: string[];
  authToken: string;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onSessionExpired?: () => void;
}

interface RoleMetadata {
  role: LocalUserRole;
  title: string;
  description: string;
  badgeStyle: string;
}

const ROLE_META: RoleMetadata[] = [
  {
    role: 'admin',
    title: 'מנהל',
    description: 'גישה מלאה לכל המערכת, ניהול משתמשים, הגדרות ליגה וגיליון הסטטיסטיקה.',
    badgeStyle: 'bg-[#14181F] text-white',
  },
  {
    role: 'coach',
    title: 'מאמן',
    description: 'ניהול נוכחות שחקנים, מחולל חמישיות, לוח משחקים וסריקת טפסים (ללא מסך ניהול).',
    badgeStyle: 'bg-[#D94E1F]/12 text-[#B83D12]',
  },
  {
    role: 'viewer',
    title: 'צופה',
    description: 'צפייה בסגל, לוח משחקים וסטטיסטיקה בלבד ללא הרשאת עריכה.',
    badgeStyle: 'bg-[#ECEAE4] text-[#232933]',
  },
];

function buildAuthHeaders(authToken: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

function getRoleTitle(role: LocalUserRole): string {
  return ROLE_META.find((m) => m.role === role)?.title ?? role;
}

function TeamSelector({
  availableTeams,
  selectedTeams,
  disabled = false,
  onChange,
}: {
  availableTeams: string[];
  selectedTeams: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
}) {
  if (disabled) {
    return (
      <span className="text-[11px] text-[#5B6472]">למנהל יש גישה אוטומטית לכל הקבוצות</span>
    );
  }
  if (availableTeams.length === 0) {
    return <span className="text-[11px] text-[#5B6472]">כל הקבוצות (טרם נטענו קבוצות)</span>;
  }

  const allSelected = selectedTeams.length === 0;

  const toggleTeam = (team: string) => {
    if (allSelected) {
      onChange([team]);
      return;
    }
    if (selectedTeams.includes(team)) {
      onChange(selectedTeams.filter((t) => t !== team));
    } else {
      onChange([...selectedTeams, team]);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange([])}
        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
          allSelected
            ? 'bg-[#14181F] border-[#14181F] text-white'
            : 'bg-white border-[#E4E1DA] text-[#5B6472] hover:text-[#14181F]'
        }`}
      >
        כל הקבוצות
      </button>
      {availableTeams.map((team) => {
        const active = !allSelected && selectedTeams.includes(team);
        return (
          <button
            key={team}
            type="button"
            onClick={() => toggleTeam(team)}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
              active
                ? 'bg-[#D94E1F] border-[#D94E1F] text-white'
                : 'bg-white border-[#E4E1DA] text-[#232933] hover:bg-[#FAF9F7]'
            }`}
          >
            {team}
          </button>
        );
      })}
    </div>
  );
}

interface RoleDraft {
  name: string;
  password: string;
  assignedTeams: string[];
  showPassword: boolean;
}

export function LocalUsersCard({
  availableTeams,
  authToken,
  onNotify,
  onSessionExpired,
}: LocalUsersCardProps) {
  const [slots, setSlots] = useState<LocalRoleSlot[]>([]);
  const [demoConfigured, setDemoConfigured] = useState(false);
  const [drafts, setDrafts] = useState<Record<LocalUserRole, RoleDraft>>({
    admin: { name: 'מנהל המערכת', password: '', assignedTeams: [], showPassword: false },
    coach: { name: 'מאמן', password: '', assignedTeams: [], showPassword: false },
    viewer: { name: 'צופה', password: '', assignedTeams: [], showPassword: false },
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyRole, setBusyRole] = useState<LocalUserRole | null>(null);
  const [clearTarget, setClearTarget] = useState<LocalRoleSlot | null>(null);

  useBodyScrollLock(Boolean(clearTarget));

  const syncSlotsToState = useCallback((incoming: LocalRoleSlot[]) => {
    setSlots(incoming);
    setDrafts((prev) => {
      const next = { ...prev };
      for (const slot of incoming) {
        next[slot.role] = {
          name: slot.name,
          password: '',
          assignedTeams: slot.assignedTeams ?? [],
          showPassword: prev[slot.role]?.showPassword ?? false,
        };
      }
      return next;
    });
  }, []);

  const loadSlots = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/local-users', {
        method: 'GET',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onSessionExpired?.();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        users?: LocalRoleSlot[];
        demoConfigured?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'לא ניתן לטעון את הגדרות סוגי המשתמשים.');
      }
      setDemoConfigured(Boolean(data.demoConfigured));
      syncSlotsToState(Array.isArray(data.users) ? data.users : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'שגיאה בטעינת המשתמשים.');
    } finally {
      setIsLoading(false);
    }
  }, [authToken, onSessionExpired, syncSlotsToState]);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  const handleSaveRole = async (role: LocalUserRole) => {
    const slot = slots.find((s) => s.role === role);
    const draft = drafts[role];
    setErrorMsg(null);

    if (!draft.name.trim()) {
      setErrorMsg(`יש להזין שם תצוגה עבור ${getRoleTitle(role)}.`);
      return;
    }

    if (slot?.source !== 'secret' && !slot?.hasPassword && draft.password.trim().length < 4) {
      setErrorMsg(`יש להגדיר סיסמה (לפחות 4 תווים) עבור ${getRoleTitle(role)}.`);
      return;
    }

    if (slot?.source !== 'secret' && draft.password && draft.password.trim().length < 4) {
      setErrorMsg('הסיסמה חייבת להכיל לפחות 4 תווים.');
      return;
    }

    setBusyRole(role);
    try {
      const res = await fetch('/api/local-users', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...buildAuthHeaders(authToken),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          role,
          name: draft.name.trim(),
          assignedTeams: role === 'admin' ? [] : draft.assignedTeams,
          ...(slot?.source !== 'secret' && draft.password ? { password: draft.password } : {}),
        }),
      });
      if (res.status === 401) {
        onSessionExpired?.();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        users?: LocalRoleSlot[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'לא ניתן לשמור את הגדרות המשתמש.');
      }
      syncSlotsToState(Array.isArray(data.users) ? data.users : []);
      onNotify('success', `הגדרות "${getRoleTitle(role)}" (${draft.name.trim()}) נשמרו בהצלחה.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'שגיאה בשמירת הגדרות המשתמש.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setBusyRole(null);
    }
  };

  const handleConfirmClear = async () => {
    if (!clearTarget) return;
    setBusyRole(clearTarget.role);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/local-users/${encodeURIComponent(clearTarget.role)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onSessionExpired?.();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        users?: LocalRoleSlot[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'לא ניתן להסיר את הסיסמה.');
      }
      syncSlotsToState(Array.isArray(data.users) ? data.users : []);
      onNotify('info', `סיסמת הכניסה עבור "${getRoleTitle(clearTarget.role)}" הוסרה.`);
      setClearTarget(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'שגיאה בהסרת הסיסמה.');
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
      <div className="bg-[#232933] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Users className="w-4 h-4 text-[#D94E1F] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate">
              משתמשים והרשאות (כניסה לפי סיסמה)
            </h2>
            <p className="text-[11px] text-white/75 truncate">
              3 סוגי משתמשים לפי רמת הרשאה · לכל סוג שם תצוגה וסיסמה ייחודית · כניסת Google מיועדת ל-
              <span dir="ltr" className="font-mono">
                {INITIAL_ADMIN_EMAIL}
              </span>{' '}
              בלבד
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadSlots()}
          disabled={isLoading}
          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>רענן</span>
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <div className="rounded-xl border border-[#E4E1DA] bg-[#FAF9F7] px-3.5 py-2.5 text-xs text-[#232933] leading-relaxed space-y-1.5">
          <div>
            <span className="font-bold text-[#14181F]">שמירה קבועה גם אחרי פרסום:</span>{' '}
            ניתן להגדיר בהגדרות ה-<span dir="ltr" className="font-mono font-semibold">Secrets</span> של הפרויקט את המשתנים{' '}
            <span dir="ltr" className="font-mono font-semibold">ADMIN_ACCESS_PASSWORD</span>,{' '}
            <span dir="ltr" className="font-mono font-semibold">COACH_ACCESS_PASSWORD</span> ו-
            <span dir="ltr" className="font-mono font-semibold">VIEWER_ACCESS_PASSWORD</span>{' '}
            (ואופציונלית <span dir="ltr" className="font-mono">COACH_ACCESS_TEAMS</span> /{' '}
            <span dir="ltr" className="font-mono">VIEWER_ACCESS_TEAMS</span> מופרדים בפסיק) כדי שהסיסמאות יישמרו אוטומטית בכל פרסום.
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[#5B6472]">
            <span>
              סיסמת מצב הדגמה (<span dir="ltr" className="font-mono font-semibold text-[#14181F]">DEMO_ACCESS_PASSWORD</span>):
            </span>
            {demoConfigured ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>פעילה מ-Secrets (כניסה מציגה נתונים מדומים בלבד)</span>
              </span>
            ) : (
              <span>לא מוגדרת כרגע ב-Secrets</span>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#B91C1C]/25 bg-[#B91C1C]/5 px-3 py-2 text-xs font-medium text-[#B91C1C]"
          >
            {errorMsg}
          </div>
        )}

        {isLoading ? (
          <div className="text-xs text-[#5B6472] py-6 text-center">טוען הגדרות משתמשים...</div>
        ) : (
          <div className="space-y-3">
            {ROLE_META.map((meta) => {
              const slot = slots.find((s) => s.role === meta.role);
              const draft = drafts[meta.role];
              const isBusy = busyRole === meta.role;
              const isSecret = slot?.source === 'secret';
              const isConfigured = Boolean(slot?.hasPassword);

              return (
                <form
                  key={meta.role}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveRole(meta.role);
                  }}
                  className="p-3.5 sm:p-4 rounded-xl bg-[#FAF9F7] border border-[#E4E1DA] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-xs font-bold px-2.5 py-0.5 rounded-md ${meta.badgeStyle}`}
                        >
                          {meta.title}
                        </span>
                        {isSecret ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] bg-[#15803D]/10 px-2 py-0.5 rounded-md">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>נשמר ב-Secrets ({slot?.secretVarName})</span>
                          </span>
                        ) : isConfigured ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] bg-[#15803D]/10 px-2 py-0.5 rounded-md">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>סיסמה מוגדרת מקומית</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-[#5B6472] bg-white border border-[#E4E1DA] px-2 py-0.5 rounded-md">
                            טרם הוגדרה סיסמה
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] sm:text-xs text-[#5B6472]">{meta.description}</p>
                    </div>

                    {isConfigured && !isSecret && slot && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setClearTarget(slot)}
                        className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FEF2F2] text-xs font-medium text-[#5B6472] hover:text-[#B91C1C] disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>הסר סיסמה</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="block text-[11px] font-medium text-[#5B6472]">שם תצוגה</span>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [meta.role]: { ...prev[meta.role], name: e.target.value },
                          }))
                        }
                        placeholder={meta.title}
                        autoComplete="off"
                        className="w-full h-9 px-3 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm text-[#14181F] focus:outline-none focus:border-[#D94E1F]"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-[11px] font-medium text-[#5B6472]">
                        {isSecret
                          ? `סיסמה מנוהלת ב-Secrets (${slot?.secretVarName})`
                          : isConfigured
                            ? 'החלף סיסמה (השאר ריק לשמירת הקיימת)'
                            : 'סיסמת כניסה (4+ תווים)'}
                      </span>
                      <div className="relative">
                        <input
                          type={draft.showPassword ? 'text' : 'password'}
                          disabled={isSecret}
                          value={isSecret ? '' : draft.password}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [meta.role]: { ...prev[meta.role], password: e.target.value },
                            }))
                          }
                          placeholder={
                            isSecret
                              ? 'מוגדר קבוע דרך Secrets'
                              : isConfigured
                                ? '••••••••'
                                : 'הגדר סיסמה ייחודית'
                          }
                          autoComplete="new-password"
                          className="w-full h-9 ps-3 pe-9 rounded-lg border border-[#E4E1DA] bg-white disabled:bg-[#F3F1EC] disabled:text-[#5B6472] text-xs sm:text-sm text-[#14181F] focus:outline-none focus:border-[#D94E1F]"
                        />
                        {!isSecret && (
                          <button
                            type="button"
                            onClick={() =>
                              setDrafts((prev) => ({
                                ...prev,
                                [meta.role]: {
                                  ...prev[meta.role],
                                  showPassword: !prev[meta.role].showPassword,
                                },
                              }))
                            }
                            aria-label={draft.showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'}
                            className="absolute end-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded text-[#5B6472] hover:text-[#14181F]"
                          >
                            {draft.showPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="space-y-1 min-w-0">
                      <span className="block text-[11px] font-medium text-[#5B6472]">קבוצות מורשות</span>
                      <TeamSelector
                        availableTeams={availableTeams}
                        selectedTeams={draft.assignedTeams}
                        disabled={meta.role === 'admin'}
                        onChange={(nextTeams) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [meta.role]: { ...prev[meta.role], assignedTeams: nextTeams },
                          }))
                        }
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isBusy}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#232933] text-white text-xs font-medium disabled:opacity-60 whitespace-nowrap"
                    >
                      {isConfigured ? <KeyRound className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                      <span>{isBusy ? 'שומר...' : isConfigured ? 'עדכן הגדרות' : 'שמור סיסמה'}</span>
                    </button>
                  </div>
                </form>
              );
            })}
          </div>
        )}
      </div>

      {/* Clear Role Password Confirmation Dialog */}
      {clearTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[70] bg-[#14181F]/65 md:backdrop-blur-[1px] overscroll-contain flex items-center justify-center p-4"
            onClick={() => {
              if (!busyRole) setClearTarget(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-[#E4E1DA] rounded-xl shadow-xl max-w-sm w-full overflow-hidden"
            >
              <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">הסרת סיסמת כניסה</h3>
                <button
                  type="button"
                  onClick={() => setClearTarget(null)}
                  aria-label="סגור"
                  className="text-white/75 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 text-sm text-[#232933]">
                האם להסיר את סיסמת הכניסה עבור רמת ההרשאה{' '}
                <span className="font-bold text-[#14181F]">{getRoleTitle(clearTarget.role)}</span>?
              </div>
              <div className="px-4 py-3 bg-[#FAF9F7] border-t border-[#E4E1DA] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClearTarget(null)}
                  className="min-h-[36px] px-3.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933]"
                >
                  ביטול
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyRole)}
                  onClick={() => void handleConfirmClear()}
                  className="min-h-[36px] px-4 rounded-lg bg-[#B91C1C] text-white text-xs font-medium disabled:opacity-60"
                >
                  הסר סיסמה
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
