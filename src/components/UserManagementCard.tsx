import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  RefreshCw,
  Shield,
  Trash2,
  UserCircle2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { googleSignIn } from '../utils/googleSheetsAuth';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import {
  ensureStatsTabsExist,
  INITIAL_ADMIN_EMAIL,
  readUsersFromSpreadsheet,
  SheetConfig,
  SheetUserEntry,
  USERS_SHEET_TITLE,
  writeAllUsersToSpreadsheet,
} from '../utils/googleSheetsStats';

export type UserRole = 'admin' | 'coach' | 'viewer';

interface UserManagementCardProps {
  currentUserEmail: string;
  availableTeams: string[];
  authToken: string;
  googleAccessToken: string | null;
  sheetConfig: SheetConfig | null;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onSessionExpired?: () => void;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; hint: string }> = [
  { value: 'viewer', label: 'צופה', hint: 'צפייה בלבד' },
  { value: 'coach', label: 'מאמן', hint: 'נוכחות, חמישיות וסריקת טפסים חדשים' },
  { value: 'admin', label: 'מנהל', hint: 'גישה מלאה כולל עריכה, מחיקה וניהול' },
];

function getRoleBadgeStyle(role: UserRole): string {
  if (role === 'admin') return 'bg-[#14181F] text-white';
  if (role === 'coach') return 'bg-[#D94E1F]/12 text-[#B83D12]';
  return 'bg-[#ECEAE4] text-[#232933]';
}

function getRoleShortLabel(role: UserRole): string {
  if (role === 'admin') return 'מנהל';
  if (role === 'coach') return 'מאמן';
  return 'צופה';
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('he-IL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmailAddress(email: string): boolean {
  const norm = normalizeEmail(email);
  return norm.length >= 3 && norm.length <= 150 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(norm);
}

function buildAuthHeaders(authToken: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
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
      const next = selectedTeams.filter((t) => t !== team);
      onChange(next);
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

export function UserManagementCard({
  currentUserEmail,
  availableTeams,
  authToken,
  googleAccessToken,
  sheetConfig,
  onNotify,
  onSessionExpired,
}: UserManagementCardProps) {
  const [users, setUsers] = useState<SheetUserEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);

  // Add/Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('coach');
  const [inviteTeams, setInviteTeams] = useState<string[]>([]);
  const [isInviting, setIsInviting] = useState(false);

  // Pending row drafts
  const [pendingDrafts, setPendingDrafts] = useState<
    Record<string, { role: UserRole; assignedTeams: string[] }>
  >({});

  const [editingTeamsEmail, setEditingTeamsEmail] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const [confirmRemoveUser, setConfirmRemoveUser] = useState<SheetUserEntry | null>(null);

  useBodyScrollLock(Boolean(confirmRemoveUser));

  useEffect(() => {
    if (!confirmRemoveUser) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!busyEmail) {
          setConfirmRemoveUser(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [confirmRemoveUser, busyEmail]);

  const normalizedMe = normalizeEmail(currentUserEmail);

  // Sync users list to the backend server cache so login authorization stays synchronized
  const syncUsersToServer = useCallback(
    async (nextUsers: SheetUserEntry[]) => {
      try {
        const res = await fetch('/api/sheet-users/sync', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            ...buildAuthHeaders(authToken),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ users: nextUsers }),
        });
        if (res.status === 401) {
          onSessionExpired?.();
        }
      } catch (err) {
        console.warn('Failed to sync users to server cache:', err);
      }
    },
    [authToken, onSessionExpired]
  );

  // Load users from Google Sheets 'משתמשים' tab (merging any pending requests recorded on server)
  const refreshUsers = useCallback(
    async (forceSpreadsheetSync = false) => {
      setIsLoading(true);
      setLoadError(null);

      let serverUsers: SheetUserEntry[] = [];
      try {
        const res = await fetch('/api/sheet-users', {
          method: 'GET',
          credentials: 'same-origin',
          headers: buildAuthHeaders(authToken),
        });
        if (res.status === 401) {
          onSessionExpired?.();
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { ok?: boolean; users?: SheetUserEntry[] };
          if (data.ok && Array.isArray(data.users)) {
            serverUsers = data.users;
          }
        }
      } catch {
        // Fallback below
      }

      // If connected to Google Sheets, read the 'משתמשים' tab directly
      if (googleAccessToken && sheetConfig?.spreadsheetId) {
        setIsSyncingSheet(true);
        try {
          await ensureStatsTabsExist(sheetConfig.spreadsheetId, googleAccessToken);
          const { users: sheetUsers } = await readUsersFromSpreadsheet(
            sheetConfig.spreadsheetId,
            googleAccessToken
          );

          // Merge: sheet users take priority, but any pending requests on server not yet in sheet are added
          const sheetEmails = new Set(sheetUsers.map((u) => normalizeEmail(u.email)));
          const unrecordedPending = serverUsers.filter(
            (u) => !sheetEmails.has(normalizeEmail(u.email)) && u.status === 'pending'
          );

          const merged = [...sheetUsers, ...unrecordedPending];
          setUsers(merged);

          // If there were unrecorded pending users or forced sync, update both sheet and server
          if (unrecordedPending.length > 0 || forceSpreadsheetSync) {
            await writeAllUsersToSpreadsheet(
              sheetConfig.spreadsheetId,
              googleAccessToken,
              merged
            );
          }
          await syncUsersToServer(merged);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'שגיאה בסנכרון מול לשונית משתמשים ב-Google Sheets.';
          setLoadError(msg);
          // Fall back to server users
          setUsers(serverUsers);
        } finally {
          setIsSyncingSheet(false);
        }
      } else {
        setUsers(serverUsers);
      }
      setIsLoading(false);
    },
    [authToken, googleAccessToken, onSessionExpired, sheetConfig?.spreadsheetId, syncUsersToServer]
  );

  useEffect(() => {
    void refreshUsers(false);
  }, [refreshUsers]);

  // Persist mutation to both Google Sheets ('משתמשים' tab) and server cache
  const commitUsers = async (nextUsers: SheetUserEntry[], actionToastMsg?: string) => {
    // Admin is built-in ("מלבד האדמין")
    const cleanList = nextUsers.filter(
      (u) => normalizeEmail(u.email) !== normalizeEmail(INITIAL_ADMIN_EMAIL)
    );
    setUsers(cleanList);

    if (googleAccessToken && sheetConfig?.spreadsheetId) {
      setIsSyncingSheet(true);
      try {
        await writeAllUsersToSpreadsheet(
          sheetConfig.spreadsheetId,
          googleAccessToken,
          cleanList
        );
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error
            ? `נשמר בשרת אך לא ב-Google Sheets: ${err.message}`
            : 'שגיאה בשמירה ל-Google Sheets.'
        );
      } finally {
        setIsSyncingSheet(false);
      }
    }

    await syncUsersToServer(cleanList);
    if (actionToastMsg) {
      onNotify('success', actionToastMsg);
    }
  };

  const pendingUsers = useMemo(() => users.filter((u) => u.status === 'pending'), [users]);
  const approvedUsers = useMemo(() => users.filter((u) => u.status === 'approved'), [users]);
  const rejectedUsers = useMemo(() => users.filter((u) => u.status === 'rejected'), [users]);

  const getPendingDraft = (u: SheetUserEntry) =>
    pendingDrafts[u.email] ?? {
      role: u.role === 'admin' ? 'coach' : u.role || 'viewer',
      assignedTeams: u.assignedTeams,
    };

  const setPendingDraft = (
    email: string,
    patch: Partial<{ role: UserRole; assignedTeams: string[] }>,
    fallback: SheetUserEntry
  ) => {
    setPendingDrafts((prev) => {
      const current = prev[email] ?? {
        role: fallback.role === 'admin' ? 'coach' : fallback.role || 'viewer',
        assignedTeams: fallback.assignedTeams,
      };
      return {
        ...prev,
        [email]: {
          ...current,
          ...patch,
          assignedTeams:
            patch.role === 'admin' ? [] : patch.assignedTeams ?? current.assignedTeams,
        },
      };
    });
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = normalizeEmail(inviteEmail);
    if (!isValidEmailAddress(email)) {
      onNotify('error', 'יש להזין כתובת Google (Gmail) תקינה.');
      return;
    }
    if (email === normalizeEmail(INITIAL_ADMIN_EMAIL)) {
      onNotify('info', 'כתובת זו היא חשבון המנהל הראשי המובנה.');
      return;
    }

    setIsInviting(true);
    try {
      const now = new Date().toISOString();
      const existingIdx = users.findIndex((u) => normalizeEmail(u.email) === email);
      const nextUser: SheetUserEntry = {
        email,
        name: inviteName.trim(),
        role: inviteRole,
        status: 'approved',
        assignedTeams: inviteRole === 'admin' ? [] : inviteTeams,
        createdAt: existingIdx >= 0 ? users[existingIdx].createdAt : now,
        updatedAt: now,
      };

      const nextList =
        existingIdx >= 0
          ? users.map((u, i) => (i === existingIdx ? nextUser : u))
          : [nextUser, ...users];

      await commitUsers(
        nextList,
        `המשתמש ${email} נוסף ללשונית '${USERS_SHEET_TITLE}' בגיליון ואושר בהצלחה.`
      );
      setInviteEmail('');
      setInviteName('');
      setInviteRole('coach');
      setInviteTeams([]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'שגיאה בהוספת המשתמש.');
    } finally {
      setIsInviting(false);
    }
  };

  const handleApprovePending = async (u: SheetUserEntry) => {
    const draft = getPendingDraft(u);
    setBusyEmail(u.email);
    try {
      const now = new Date().toISOString();
      const updated: SheetUserEntry = {
        ...u,
        role: draft.role,
        status: 'approved',
        assignedTeams: draft.role === 'admin' ? [] : draft.assignedTeams,
        updatedAt: now,
      };
      const nextList = users.map((item) =>
        normalizeEmail(item.email) === normalizeEmail(u.email) ? updated : item
      );
      await commitUsers(
        nextList,
        `${u.name || u.email} אושר כ${getRoleShortLabel(draft.role)} ונשמר בלשונית '${USERS_SHEET_TITLE}'.`
      );
    } finally {
      setBusyEmail(null);
    }
  };

  const handleRejectPending = async (u: SheetUserEntry) => {
    setBusyEmail(u.email);
    try {
      const now = new Date().toISOString();
      const updated: SheetUserEntry = {
        ...u,
        status: 'rejected',
        assignedTeams: [],
        updatedAt: now,
      };
      const nextList = users.map((item) =>
        normalizeEmail(item.email) === normalizeEmail(u.email) ? updated : item
      );
      await commitUsers(nextList, `הבקשה של ${u.email} נדחתה ועודכנה בגיליון.`);
    } finally {
      setBusyEmail(null);
    }
  };

  const handleChangeRole = async (u: SheetUserEntry, nextRole: UserRole) => {
    setBusyEmail(u.email);
    try {
      const now = new Date().toISOString();
      const updated: SheetUserEntry = {
        ...u,
        role: nextRole,
        assignedTeams: nextRole === 'admin' ? [] : u.assignedTeams,
        updatedAt: now,
      };
      const nextList = users.map((item) =>
        normalizeEmail(item.email) === normalizeEmail(u.email) ? updated : item
      );
      await commitUsers(
        nextList,
        `הרשאת ${u.name || u.email} עודכנה ל${getRoleShortLabel(nextRole)} בגיליון.`
      );
    } finally {
      setBusyEmail(null);
    }
  };

  const handleUpdateTeams = async (u: SheetUserEntry, nextTeams: string[]) => {
    setBusyEmail(u.email);
    try {
      const now = new Date().toISOString();
      const updated: SheetUserEntry = {
        ...u,
        assignedTeams: u.role === 'admin' ? [] : nextTeams,
        updatedAt: now,
      };
      const nextList = users.map((item) =>
        normalizeEmail(item.email) === normalizeEmail(u.email) ? updated : item
      );
      await commitUsers(nextList, `שיוך הקבוצות עבור ${u.name || u.email} עודכן בגיליון.`);
    } finally {
      setBusyEmail(null);
    }
  };

  const handleDelete = async (u: SheetUserEntry) => {
    setBusyEmail(u.email);
    try {
      const nextList = users.filter(
        (item) => normalizeEmail(item.email) !== normalizeEmail(u.email)
      );
      await commitUsers(
        nextList,
        `המשתמש ${u.email} הוסר מלשונית '${USERS_SHEET_TITLE}' בגיליון.`
      );
      setConfirmRemoveUser(null);
    } finally {
      setBusyEmail(null);
    }
  };

  const handleEnsureUsersTab = async () => {
    if (!sheetConfig?.spreadsheetId) {
      onNotify('error', 'לא מוגדר כרגע מסמך Google Sheets. חבר תחילה מסמך בכרטיס הסטטיסטיקה למטה.');
      return;
    }
    setIsSyncingSheet(true);
    setLoadError(null);
    try {
      let token = googleAccessToken;
      if (!token) {
        const res = await googleSignIn();
        if (!res?.accessToken) {
          throw new Error('לא התקבל אישור גישה מ-Google.');
        }
        token = res.accessToken;
      }
      await ensureStatsTabsExist(sheetConfig.spreadsheetId, token);
      await writeAllUsersToSpreadsheet(sheetConfig.spreadsheetId, token, users);
      await refreshUsers(true);
      onNotify('success', `לשונית '${USERS_SHEET_TITLE}' נוצרה ונשמרה בהצלחה במסמך Google Sheets!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'שגיאה ביצירת הלשונית ב-Google Sheets.';
      setLoadError(msg);
      onNotify('error', msg);
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const sheetUrl = sheetConfig?.spreadsheetUrl || '';

  return (
    <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="bg-[#232933] text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-4 h-4 text-[#D94E1F] shrink-0" />
          <h2 className="text-sm sm:text-base font-bold truncate">
            ניהול משתמשים והרשאות — לשונית &apos;{USERS_SHEET_TITLE}&apos;
          </h2>
          {pendingUsers.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D94E1F] text-white text-[11px] font-bold">
              {pendingUsers.length} ממתינים
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {sheetUrl && (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>פתח ב-Google Sheets</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => void refreshUsers(true)}
            disabled={isLoading || isSyncingSheet}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading || isSyncingSheet ? 'animate-spin' : ''}`} />
            <span>סנכרן עם הגיליון</span>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-6">
        {/* Info Banner with Direct Create Tab Button */}
        <div className="rounded-xl border border-[#E4E1DA] bg-[#FAF9F7] p-3.5 sm:p-4 text-xs text-[#5B6472] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#14181F] text-sm">
              <FileSpreadsheet className="w-4 h-4 text-[#D94E1F]" />
              <span>לשונית &apos;{USERS_SHEET_TITLE}&apos; בקובץ הסטטיסטיקה</span>
            </div>

            {sheetConfig ? (
              <button
                type="button"
                onClick={() => void handleEnsureUsersTab()}
                disabled={isSyncingSheet}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#232933] text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#D94E1F]" />
                <span>
                  {isSyncingSheet
                    ? 'יוצר/מעדכן בלשונית...'
                    : !googleAccessToken
                    ? `התחבר וצור את לשונית '${USERS_SHEET_TITLE}' עכשיו`
                    : `צור / ודא לשונית '${USERS_SHEET_TITLE}' עכשיו`}
                </span>
              </button>
            ) : null}
          </div>

          <p className="leading-relaxed">
            {sheetConfig ? (
              <>
                מסמך מקושר:{' '}
                <span className="font-semibold text-[#14181F]">
                  {sheetConfig.spreadsheetTitle}
                </span>{' '}
                · לחץ על הכפתור כדי ליצור מיידית את לשונית &apos;{USERS_SHEET_TITLE}&apos; עם כל העמודות בקובץ. האדמין הראשי (<span className="font-mono font-semibold text-[#14181F]" dir="ltr">{INITIAL_ADMIN_EMAIL}</span>) מובנה במערכת לצמיתות עם גישה מלאה ואינו תלוי בגיליון.
              </>
            ) : (
              <>
                טרם חובר מסמך Google Sheets. חבר מסמך סטטיסטיקה קיים או צור מסמך חדש בכרטיס למטה כדי לנהל את המשתמשים ישירות בגיליון.
              </>
            )}
          </p>
        </div>

        {/* Role Guide Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          {ROLE_OPTIONS.map((r) => (
            <div
              key={r.value}
              className="rounded-lg border border-[#ECEAE4] bg-[#FAF9F7] px-3 py-2 space-y-0.5"
            >
              <div className="font-bold text-[#14181F]">{r.label}</div>
              <div className="text-[#5B6472] leading-snug">{r.hint}</div>
            </div>
          ))}
        </div>

        {loadError && (
          <div
            role="alert"
            className="text-xs font-semibold text-[#B91C1C] bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] rounded-lg px-3 py-2"
          >
            {loadError}
          </div>
        )}

        {/* 1. Pending Join Requests Queue */}
        {pendingUsers.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#14181F]">
              <Clock className="w-4 h-4 text-[#D94E1F]" />
              <span>ממתינים לאישור ({pendingUsers.length})</span>
            </div>
            <div className="space-y-2.5">
              {pendingUsers.map((u) => {
                const draft = getPendingDraft(u);
                const isBusy = busyEmail === u.email;
                return (
                  <div
                    key={u.email}
                    className="rounded-xl border border-[#D94E1F]/35 bg-[#FDF2EE]/55 p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-white text-[#5B6472] border border-[#E4E1DA] flex items-center justify-center shrink-0">
                          <UserCircle2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#14181F] truncate">
                            {u.name || u.email}
                          </div>
                          <div className="text-xs text-[#5B6472] font-mono truncate" dir="ltr">
                            {u.email}
                          </div>
                        </div>
                      </div>
                      {u.createdAt && (
                        <span className="text-[11px] text-[#5B6472] font-mono tabular-nums">
                          {formatShortDate(u.createdAt)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                      <div className="md:col-span-3">
                        <label className="block text-[11px] font-medium text-[#5B6472] mb-1">
                          הרשאה לאישור
                        </label>
                        <select
                          value={draft.role}
                          onChange={(e) =>
                            setPendingDraft(u.email, { role: e.target.value as UserRole }, u)
                          }
                          disabled={isBusy}
                          className="w-full min-h-[38px] rounded-lg border border-[#E4E1DA] bg-white px-2.5 text-xs font-medium text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/35"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-9">
                        <span className="block text-[11px] font-medium text-[#5B6472] mb-1">
                          קבוצות מורשות
                        </span>
                        <TeamSelector
                          availableTeams={availableTeams}
                          selectedTeams={draft.assignedTeams}
                          disabled={draft.role === 'admin'}
                          onChange={(nextTeams) =>
                            setPendingDraft(u.email, { assignedTeams: nextTeams }, u)
                          }
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleApprovePending(u)}
                        disabled={isBusy}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>אשר כ{getRoleShortLabel(draft.role)} ושמור בגיליון</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectPending(u)}
                        disabled={isBusy}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-[#B91C1C] text-xs font-medium transition-colors disabled:opacity-60"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>דחה</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Pre-add User Form */}
        <form
          onSubmit={(e) => void handleInviteSubmit(e)}
          className="rounded-xl border border-[#E4E1DA] bg-[#FAF9F7] p-4 space-y-3"
        >
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#14181F]">
            <UserPlus className="w-4 h-4 text-[#14181F]" />
            <span>הוספת משתמש ללשונית &apos;{USERS_SHEET_TITLE}&apos;</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <label
                htmlFor="sheet-user-email"
                className="block text-[11px] font-medium text-[#5B6472] mb-1"
              >
                חשבון Google (Gmail)
              </label>
              <input
                id="sheet-user-email"
                type="email"
                dir="ltr"
                required
                placeholder="name@gmail.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-[#E4E1DA] bg-white px-3 text-sm text-[#14181F] font-mono focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/35"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="sheet-user-name"
                className="block text-[11px] font-medium text-[#5B6472] mb-1"
              >
                שם תצוגה (אופציונלי)
              </label>
              <input
                id="sheet-user-name"
                type="text"
                maxLength={120}
                placeholder="למשל: דני כהן"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-[#E4E1DA] bg-white px-3 text-sm text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/35"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="sheet-user-role"
                className="block text-[11px] font-medium text-[#5B6472] mb-1"
              >
                הרשאה
              </label>
              <select
                id="sheet-user-role"
                value={inviteRole}
                onChange={(e) => {
                  const next = e.target.value as UserRole;
                  setInviteRole(next);
                  if (next === 'admin') setInviteTeams([]);
                }}
                className="w-full min-h-[40px] rounded-lg border border-[#E4E1DA] bg-white px-3 text-sm font-medium text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/35"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#5B6472]">קבוצות מורשות</span>
            <TeamSelector
              availableTeams={availableTeams}
              selectedTeams={inviteTeams}
              disabled={inviteRole === 'admin'}
              onChange={setInviteTeams}
            />
          </div>

          <div className="pt-1 flex justify-end">
            <button
              type="submit"
              disabled={isInviting}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#14181F] hover:bg-[#232933] text-white text-xs sm:text-sm font-medium transition-colors disabled:opacity-60"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isInviting ? 'מוסיף...' : 'הוסף משתמש לגיליון'}</span>
            </button>
          </div>
        </form>

        {/* 3. Active Approved Users */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#14181F]">
              <Shield className="w-4 h-4 text-[#15803D]" />
              <span>משתמשים פעילים ({approvedUsers.length + 1})</span>
            </div>
          </div>

          <div className="divide-y divide-[#ECEAE4] rounded-xl border border-[#E4E1DA] overflow-hidden">
            {/* Built-in Bootstrap Admin row (always shown at top, immutable "מלבד האדמין") */}
            <div className="bg-[#FAF9F7] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-full bg-[#14181F] text-white flex items-center justify-center shrink-0">
                    <Shield className="w-5 h-5 text-[#D94E1F]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[#14181F] truncate">
                        מנהל ראשי (מובנה במערכת)
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#14181F] text-white">
                        מנהל
                      </span>
                    </div>
                    <div className="text-xs text-[#5B6472] font-mono truncate" dir="ltr">
                      {INITIAL_ADMIN_EMAIL}
                    </div>
                    <div className="text-[11px] text-[#5B6472] mt-0.5">
                      הרשאה קבועה ומאובטחת בקוד · גישה מלאה לכל הקבוצות והניהול
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Other approved users stored in Google Sheets */}
            {approvedUsers.map((u) => {
              const emailNorm = normalizeEmail(u.email);
              const isMe = emailNorm === normalizedMe;
              const isBusy = busyEmail === u.email;
              const showTeamsEditor = editingTeamsEmail === u.email;

              return (
                <div key={u.email} className="bg-white p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-[#14181F]/8 text-[#14181F] flex items-center justify-center shrink-0">
                        <UserCircle2 className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-[#14181F] truncate">
                            {u.name || u.email}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${getRoleBadgeStyle(
                              u.role
                            )}`}
                          >
                            {getRoleShortLabel(u.role)}
                          </span>
                        </div>
                        <div className="text-xs text-[#5B6472] font-mono truncate" dir="ltr">
                          {u.email}
                        </div>
                        <div className="text-[11px] text-[#5B6472] mt-0.5">
                          קבוצות:{' '}
                          <span className="font-medium text-[#232933]">
                            {u.role === 'admin' || u.assignedTeams.length === 0
                              ? 'כל הקבוצות'
                              : u.assignedTeams.join(', ')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`הרשאה עבור ${u.email}`}
                        value={u.role}
                        disabled={isBusy}
                        onChange={(e) => void handleChangeRole(u, e.target.value as UserRole)}
                        className="min-h-[36px] rounded-lg border border-[#E4E1DA] bg-white px-2.5 text-xs font-medium text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/35"
                      >
                        {ROLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {u.role !== 'admin' && availableTeams.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTeamsEmail(showTeamsEditor ? null : u.email)
                          }
                          className="min-h-[36px] px-2.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-medium text-[#232933] whitespace-nowrap"
                        >
                          {showTeamsEditor ? 'סגור' : 'קבוצות'}
                        </button>
                      )}

                      {!isMe && (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveUser(u)}
                          disabled={isBusy}
                          aria-label={`הסר את ${u.email}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FDF2EE] text-[#B91C1C] transition-colors disabled:opacity-60"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {showTeamsEditor && u.role !== 'admin' && (
                    <div className="pt-2 border-t border-[#ECEAE4] space-y-1.5">
                      <span className="block text-[11px] font-medium text-[#5B6472]">
                        בחר קבוצות מורשות (ללא בחירה = כל הקבוצות):
                      </span>
                      <TeamSelector
                        availableTeams={availableTeams}
                        selectedTeams={u.assignedTeams}
                        onChange={(nextTeams) => void handleUpdateTeams(u, nextTeams)}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Rejected Requests */}
        {rejectedUsers.length > 0 && (
          <div className="border-t border-[#ECEAE4] pt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowRejected((prev) => !prev)}
              className="w-full flex items-center justify-between text-xs font-semibold text-[#5B6472] hover:text-[#14181F]"
            >
              <span>בקשות שנדחו ({rejectedUsers.length})</span>
              {showRejected ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showRejected && (
              <div className="divide-y divide-[#ECEAE4] rounded-xl border border-[#E4E1DA] overflow-hidden">
                {rejectedUsers.map((u) => (
                  <div
                    key={u.email}
                    className="bg-[#FAF9F7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#232933] truncate">
                        {u.name || u.email}
                      </div>
                      <div className="text-[11px] text-[#5B6472] font-mono truncate" dir="ltr">
                        {u.email}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyEmail === u.email}
                        onClick={() => void handleChangeRole(u, 'viewer')}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-[11px] font-medium text-[#15803D]"
                      >
                        אשר כצופה
                      </button>
                      <button
                        type="button"
                        disabled={busyEmail === u.email}
                        onClick={() => setConfirmRemoveUser(u)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FDF2EE] text-[11px] font-medium text-[#B91C1C]"
                      >
                        מחק
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirm Remove Dialog */}
      {confirmRemoveUser &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[70] bg-[#14181F]/65 md:backdrop-blur-[2px] overscroll-contain flex items-center justify-center p-4"
            onClick={() => {
              if (!busyEmail) setConfirmRemoveUser(null);
            }}
          >
            <div
              className="bg-white border border-[#E4E1DA] rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-[#14181F]">הסרת משתמש מ-Google Sheets</h3>
                <p className="text-sm text-[#5B6472] leading-relaxed">
                  האם להסיר את <span className="font-semibold text-[#14181F]" dir="ltr">{confirmRemoveUser.email}</span> מלשונית &apos;{USERS_SHEET_TITLE}&apos;? הגישה תישלל ממנו באופן מיידי.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyEmail)}
                  onClick={() => setConfirmRemoveUser(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7]"
                >
                  ביטול
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyEmail)}
                  onClick={() => void handleDelete(confirmRemoveUser)}
                  className="min-h-[40px] px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                >
                  הסר משתמש
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
