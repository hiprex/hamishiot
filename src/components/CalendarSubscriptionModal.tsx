import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  HelpCircle,
  Loader2,
  Radio,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import { LogligGame } from '../types/basketball';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleSignIn,
  initGoogleAuth,
  type GoogleUser,
} from '../utils/googleSheetsAuth';
import {
  buildCalendarSyncPlan,
  CalendarAuthError,
  executeCalendarSyncPlan,
  isGameUpcoming,
  listWritableGoogleCalendars,
  loadSavedCalendarMappings,
  saveCalendarMapping,
  type CalendarSyncPlan,
  type CalendarSyncResult,
  type GoogleCalendarItem,
} from '../utils/googleCalendarSync';

export interface CalendarTeamOption {
  slug: string;
  feedSlug?: string;
  appTeamName: string;
  teamId: number;
  leagueLabel: string;
  title: string;
}

export const CALENDAR_TEAMS: CalendarTeamOption[] = [
  {
    slug: 'leumit-a',
    appTeamName: 'לאומית א',
    teamId: 676,
    leagueLabel: 'ליגה לאומית א׳',
    title: 'בית הלוחם ירושלים — לאומית א׳',
  },
  {
    slug: 'leumit-b-vet',
    feedSlug: 'leumit-b-veterans',
    appTeamName: 'לאומית ב ותיקים',
    teamId: 684,
    leagueLabel: 'ליגה לאומית ב׳',
    title: 'בית הלוחם ירושלים — לאומית ב׳ ותיקים',
  },
  {
    slug: 'leumit-b-young',
    appTeamName: 'לאומית ב צעירים',
    teamId: 39471,
    leagueLabel: 'ליגה לאומית ב׳',
    title: 'שומר החומות — לאומית ב׳ צעירים',
  },
];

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

function resolveTeamSlug(teamName: string): string {
  const trimmed = (teamName || '').trim().toLowerCase();
  const match = CALENDAR_TEAMS.find(
    (t) =>
      t.appTeamName === teamName ||
      trimmed.includes(t.appTeamName.toLowerCase()) ||
      (trimmed.includes('ותיק') && t.slug === 'leumit-b-vet') ||
      ((trimmed.includes('צעיר') || trimmed.includes('שומר')) && t.slug === 'leumit-b-young')
  );
  return match?.slug ?? CALENDAR_TEAMS[0].slug;
}

interface CalendarSubscriptionModalProps {
  open: boolean;
  initialTeamName?: string;
  activeTeamName?: string;
  activeTeamGames?: LogligGame[];
  isLoadingGames?: boolean;
  isDemo?: boolean;
  onSelectTeam?: (teamName: string) => void;
  onClose: () => void;
  onNotify?: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export function CalendarSubscriptionModal({
  open,
  initialTeamName = 'לאומית א',
  activeTeamName,
  activeTeamGames = [],
  isLoadingGames = false,
  isDemo = false,
  onSelectTeam,
  onClose,
  onNotify,
}: CalendarSubscriptionModalProps) {
  useBodyScrollLock(open);

  const [mode, setMode] = useState<'sync' | 'feed'>('feed');
  const [selectedSlug, setSelectedSlug] = useState<string>(() => resolveTeamSlug(initialTeamName));

  // Feed tab state
  const [copied, setCopied] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [activeGuideTab, setActiveGuideTab] = useState<'google' | 'outlook'>('google');

  // Direct Google Calendar sync state (token stays strictly in memory inside googleSheetsAuth)
  const [googleUser, setGoogleUser] = useState<GoogleUser | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(() => Boolean(getGoogleAccessToken()));
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [calendars, setCalendars] = useState<GoogleCalendarItem[]>([]);
  const [isLoadingCalendars, setIsLoadingCalendars] = useState(false);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('');
  const [syncScope, setSyncScope] = useState<'upcoming' | 'all'>('upcoming');
  const [savedMappings, setSavedMappings] = useState<
    Record<string, { calendarId: string; summary: string }>
  >(() => loadSavedCalendarMappings());

  const [syncPlan, setSyncPlan] = useState<CalendarSyncPlan | null>(null);
  const [isBuildingPlan, setIsBuildingPlan] = useState(false);
  const [isExecutingSync, setIsExecutingSync] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number } | null>(null);
  const [syncResult, setSyncResult] = useState<CalendarSyncResult | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  // Sync active team selection from parent when opened or parent team changes
  useEffect(() => {
    if (!open) return;
    setSelectedSlug(resolveTeamSlug(activeTeamName || initialTeamName));
  }, [open, activeTeamName, initialTeamName]);

  // Listen to in-memory Google auth state
  useEffect(() => {
    if (!open) return;
    return initGoogleAuth(
      (user, token) => {
        setGoogleUser(user);
        setHasGoogleToken(Boolean(token));
      },
      () => {
        setGoogleUser(null);
        setHasGoogleToken(false);
      }
    );
  }, [open]);

  // Escape key closes modal (unless actively writing events)
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExecutingSync) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isExecutingSync, onClose]);

  const activeTeam = useMemo(
    () => CALENDAR_TEAMS.find((t) => t.slug === selectedSlug) ?? CALENDAR_TEAMS[0],
    [selectedSlug]
  );

  // Does activeTeamGames currently correspond to the team selected in this modal?
  const isGamesForSelectedTeam = useMemo(() => {
    if (!activeTeamName) return true;
    return resolveTeamSlug(activeTeamName) === activeTeam.slug;
  }, [activeTeamName, activeTeam.slug]);

  const scopedGamesCount = useMemo(() => {
    if (!isGamesForSelectedTeam) return 0;
    return syncScope === 'upcoming'
      ? activeTeamGames.filter(isGameUpcoming).length
      : activeTeamGames.length;
  }, [activeTeamGames, isGamesForSelectedTeam, syncScope]);

  const feedSlug = activeTeam.feedSlug ?? activeTeam.slug;

  const isAndroid = useMemo(
    () => typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || ''),
    []
  );

  const feedUrls = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        httpsUrl: `/api/calendar/feed/${feedSlug}.ics`,
        webcalUrl: `webcal://localhost:3000/api/calendar/feed/${feedSlug}.ics`,
        googleSubscribeUrl: '#',
        isDevPreview: false,
      };
    }
    const origin = window.location.origin;
    const host = window.location.host;
    const isDevPreview = /^ais-dev-/i.test(host);
    const httpsUrl = `${origin}/api/calendar/feed/${feedSlug}.ics`;
    const webcalUrl = `webcal://${host}/api/calendar/feed/${feedSlug}.ics`;
    const googleSubscribeUrl = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl)}`;
    return { httpsUrl, webcalUrl, googleSubscribeUrl, isDevPreview };
  }, [feedSlug]);

  const loadCalendars = useCallback(async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setHasGoogleToken(false);
      return;
    }

    setIsLoadingCalendars(true);
    setSyncError(null);
    setNeedsReauth(false);
    try {
      const list = await listWritableGoogleCalendars(token);
      setCalendars(list);
      setSavedMappings(loadSavedCalendarMappings());
    } catch (err) {
      if (err instanceof CalendarAuthError) {
        if (err.status === 401) {
          clearGoogleAccessToken();
          setHasGoogleToken(false);
        }
        setNeedsReauth(true);
        setSyncError(err.message);
      } else {
        setSyncError(
          err instanceof Error ? err.message : 'שגיאה בטעינת רשימת היומנים מ-Google Calendar.'
        );
      }
    } finally {
      setIsLoadingCalendars(false);
    }
  }, []);

  // Load calendars automatically when modal is open in sync tab and token is available
  useEffect(() => {
    if (!open || mode !== 'sync' || !hasGoogleToken || calendars.length > 0 || needsReauth) return;
    void loadCalendars();
  }, [open, mode, hasGoogleToken, calendars.length, needsReauth, loadCalendars]);

  // Pre-select saved calendar for the active team when calendars or team change
  useEffect(() => {
    if (calendars.length === 0) return;
    const saved = savedMappings[activeTeam.slug];
    if (saved && calendars.some((c) => c.id === saved.calendarId)) {
      setSelectedCalendarId(saved.calendarId);
      return;
    }
    // Try matching by team name inside calendar summary
    const heuristic = calendars.find((c) => {
      const s = (c.summary || '').toLowerCase();
      return (
        s.includes(activeTeam.appTeamName.toLowerCase()) ||
        (activeTeam.slug === 'leumit-b-vet' && s.includes('ותיק')) ||
        (activeTeam.slug === 'leumit-b-young' && (s.includes('צעיר') || s.includes('שומר'))) ||
        (activeTeam.slug === 'leumit-a' && s.includes('לאומית א'))
      );
    });
    if (heuristic) {
      setSelectedCalendarId(heuristic.id);
      return;
    }
    setSelectedCalendarId((prev) =>
      prev && calendars.some((c) => c.id === prev) ? prev : calendars[0].id
    );
  }, [calendars, activeTeam, savedMappings]);

  const handleConnectGoogle = async (forceConsent = false) => {
    setIsConnectingGoogle(true);
    setSyncError(null);
    setSyncResult(null);
    setSyncPlan(null);
    setNeedsReauth(false);
    try {
      const result = await googleSignIn({ forceConsent });
      if (!result) {
        return;
      }
      setGoogleUser(result.user);
      setHasGoogleToken(true);
      setCalendars([]);
      await loadCalendars();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'שגיאה בהתחברות לחשבון Google.';
      if (msg.includes('popup') || msg.includes('cancelled')) {
        setSyncError('חלון ההתחברות נסגר או נחסם על ידי הדפדפן. יש לאפשר חלונות קופצים ולנסות שוב.');
      } else {
        setSyncError(msg);
      }
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleTeamChange = (slug: string) => {
    if (isExecutingSync) return;
    setSelectedSlug(slug);
    setCopied(false);
    setSyncPlan(null);
    setSyncResult(null);
    setSyncError(null);
    const target = CALENDAR_TEAMS.find((t) => t.slug === slug);
    if (target && onSelectTeam && (!activeTeamName || resolveTeamSlug(activeTeamName) !== slug)) {
      onSelectTeam(target.appTeamName);
    }
  };

  const handleCalendarSelect = (calendarId: string) => {
    setSelectedCalendarId(calendarId);
    setSyncPlan(null);
    setSyncResult(null);
    setSyncError(null);
    const cal = calendars.find((c) => c.id === calendarId);
    if (cal) {
      saveCalendarMapping(activeTeam.slug, cal.id, cal.summary);
      setSavedMappings(loadSavedCalendarMappings());
    }
  };

  const handlePreviewSync = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setHasGoogleToken(false);
      setNeedsReauth(true);
      setSyncError('יש להתחבר מחדש ל-Google כדי להמשיך.');
      return;
    }
    const targetCal = calendars.find((c) => c.id === selectedCalendarId);
    if (!targetCal) {
      setSyncError('יש לבחור יומן יעד מתוך הרשימה.');
      return;
    }

    setIsBuildingPlan(true);
    setSyncError(null);
    setSyncResult(null);
    setSyncPlan(null);
    setNeedsReauth(false);
    try {
      saveCalendarMapping(activeTeam.slug, targetCal.id, targetCal.summary);
      setSavedMappings(loadSavedCalendarMappings());

      const plan = await buildCalendarSyncPlan(
        token,
        targetCal.id,
        targetCal.summary || targetCal.id,
        activeTeamGames,
        syncScope,
        activeTeam.leagueLabel
      );
      setSyncPlan(plan);
    } catch (err) {
      if (err instanceof CalendarAuthError) {
        if (err.status === 401) {
          clearGoogleAccessToken();
          setHasGoogleToken(false);
        }
        setNeedsReauth(true);
        setSyncError(err.message);
      } else {
        setSyncError(err instanceof Error ? err.message : 'שגיאה בבדיקת השינויים מול היומן.');
      }
    } finally {
      setIsBuildingPlan(false);
    }
  };

  const handleConfirmSync = async () => {
    if (!syncPlan) return;
    const token = getGoogleAccessToken();
    if (!token) {
      setHasGoogleToken(false);
      setNeedsReauth(true);
      setSyncError('יש להתחבר מחדש ל-Google לפני ביצוע הסנכרון.');
      return;
    }

    const totalOps = syncPlan.toCreate.length + syncPlan.toUpdate.length;
    if (totalOps === 0) return;

    setIsExecutingSync(true);
    setSyncError(null);
    setSyncProgress({ done: 0, total: totalOps });
    try {
      const result = await executeCalendarSyncPlan(token, syncPlan, (done, total) => {
        setSyncProgress({ done, total });
      });
      setSyncResult(result);
      setSyncPlan(null);
      if (result.failed === 0) {
        onNotify?.(
          'success',
          `היומן "${syncPlan.calendarName}" עודכן: נוצרו ${result.created}, עודכנו ${result.updated}.`
        );
      } else {
        onNotify?.(
          'info',
          `הסנכרון הסתיים חלקית: נוצרו ${result.created}, עודכנו ${result.updated}, שגיאות ${result.failed}.`
        );
      }
    } catch (err) {
      if (err instanceof CalendarAuthError) {
        if (err.status === 401) {
          clearGoogleAccessToken();
          setHasGoogleToken(false);
        }
        setNeedsReauth(true);
        setSyncError(err.message);
      } else {
        setSyncError(err instanceof Error ? err.message : 'שגיאה בביצוע הסנכרון ליומן.');
      }
    } finally {
      setIsExecutingSync(false);
      setSyncProgress(null);
    }
  };

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(feedUrls.httpsUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = feedUrls.httpsUrl;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      onNotify?.('success', `קישור המנוי של ${activeTeam.appTeamName} הועתק ללוח!`);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify?.('error', 'לא ניתן להעתיק אוטומטית. באפשרותך לסמן ולהעתיק את הכתובת המוצגת.');
    }
  };

  const handleShareWhatsApp = () => {
    const text = `לוח המשחקים של ${activeTeam.title} ביומן Google:\nהוסיפו את המנוי החי ליומן כדי לקבל עדכוני שעות ואולמות ישירות מ-Loglig:\n${feedUrls.httpsUrl}`;
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  if (!open || typeof document === 'undefined') return null;

  const selectedCalendarObj = calendars.find((c) => c.id === selectedCalendarId) ?? null;

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-subscription-title"
    >
      {/* Backdrop */}
      <div
        onClick={() => {
          if (!isExecutingSync) onClose();
        }}
        className="fixed inset-0 bg-[#14181F]/60 backdrop-blur-xs transition-opacity"
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div className="relative z-10 w-full sm:max-w-xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl border border-[#E4E1DA] bg-white shadow-[0_24px_64px_rgba(20,24,31,0.28)] flex flex-col overflow-hidden text-[#14181F]">
        {/* Header */}
        <div className="bg-[#232933] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5 text-[#D94E1F]" />
            </div>
            <div className="min-w-0">
              <h2
                id="calendar-subscription-title"
                className="font-display text-base sm:text-lg font-bold tracking-tight truncate"
              >
                סנכרון ומנוי ליומן
              </h2>
              <p className="text-xs text-white/80 truncate">
                הזנה ישירה ליומנים הקיימים שלך ב-Google Calendar או קישור מנוי חי
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExecutingSync}
            onClick={onClose}
            aria-label="סגור חלונית יומן"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white/80 hover:bg-white/10 hover:text-white transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 sm:px-6 pt-3 pb-2 bg-[#FAF9F7] border-b border-[#ECEAE4] shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#ECEAE4] rounded-xl" role="tablist" aria-label="שיטת חיבור ליומן">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'feed'}
              disabled={isExecutingSync}
              onClick={() => setMode('feed')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                mode === 'feed'
                  ? 'bg-white text-[#14181F] shadow-[0_1px_2px_rgba(20,24,31,0.08)]'
                  : 'text-[#5B6472] hover:text-[#14181F]'
              }`}
            >
              קישור מנוי חי (.ics)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'sync'}
              disabled={isExecutingSync}
              onClick={() => setMode('sync')}
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                mode === 'sync'
                  ? 'bg-white text-[#14181F] shadow-[0_1px_2px_rgba(20,24,31,0.08)]'
                  : 'text-[#5B6472] hover:text-[#14181F]'
              }`}
            >
              סנכרון ליומן Google קיים
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 px-1">
            <p className="text-[11px] font-semibold text-[#B91C1C] leading-snug">
              מינוי חי ב- Google Calendar מוסיף יומן חיצוני לחשבון ה-Google שלך. יומן זה מתעדכן אוטומטית מ-loglig.
            </p>
            <p className="text-[11px] font-semibold text-[#B91C1C] leading-snug">
              סנכרון ליומן קיים מוסיף את לו&quot;ז המשחקים הקיימים עתה. עדכון הלו&quot;ז יש לבצע ידנית ממסך זה באופן יזום
            </p>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#FAF9F7]">
          {/* Shared Team Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#5B6472]">בחר יומן של קבוצה:</label>
            <div
              className="grid grid-cols-3 gap-1.5 p-1 bg-[#ECEAE4] rounded-xl"
              role="group"
              aria-label="בחירת קבוצה"
            >
              {CALENDAR_TEAMS.map((team) => {
                const isSelected = team.slug === selectedSlug;
                return (
                  <button
                    key={team.slug}
                    type="button"
                    disabled={isExecutingSync}
                    onClick={() => handleTeamChange(team.slug)}
                    aria-pressed={isSelected}
                    className={`min-h-[42px] px-2 py-2 rounded-lg text-xs font-semibold transition-all text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-50 ${
                      isSelected
                        ? 'bg-white text-[#14181F] shadow-[0_1px_3px_rgba(20,24,31,0.08)]'
                        : 'text-[#5B6472] hover:text-[#14181F]'
                    }`}
                  >
                    <span className="truncate w-full">{team.appTeamName}</span>
                    <span className="text-[10px] text-[#5B6472] font-normal truncate w-full hidden sm:inline">
                      {team.leagueLabel}
                    </span>
                  </button>
                );
              })}
            </div>
            {mode === 'feed' && isAndroid && (
              <p className="text-xs font-bold text-[#B91C1C] leading-relaxed pt-1">
                הנך מחובר במכשיר נייד. פה ניתן להוסיף את היומן רק על פי השלבים שלהלן. להרשמה בקליק יש לבצע את פעולת ההרשמה ממחשב ולא ממכשיר נייד.
              </p>
            )}
          </div>

          {mode === 'sync' ? (
            /* Direct Google Calendar Sync Flow */
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
              {isDemo && (
                <div className="rounded-lg border border-[#D94E1F]/30 bg-[#FDF2EE] px-3 py-2 text-xs text-[#9A2C08] leading-relaxed">
                  שים לב: במצב הדגמה יסונכרנו נתוני הדגמה בלבד. לסנכרון המשחקים האמיתיים יש להתחבר מחוץ למצב ההדגמה.
                </div>
              )}

              {!hasGoogleToken ? (
                /* Step 1: Connect Google Account */
                <div className="text-center space-y-4 py-2">
                  <div className="space-y-1.5">
                    <h3 className="text-sm sm:text-base font-bold text-[#14181F]">
                      חבר את חשבון Google Calendar שלך
                    </h3>
                    <p className="text-xs text-[#5B6472] leading-relaxed max-w-sm mx-auto">
                      החיבור מאפשר לבחור את היומן הייעודי הקיים שלך עבור כל קבוצה ולעדכן בו את מועדי המשחקים, האולמות וקישורי Waze — ללא כפילויות וללא תלות בקישור חיצוני.
                    </p>
                  </div>

                  {syncError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B] text-start flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{syncError}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleConnectGoogle(true)}
                    disabled={isConnectingGoogle}
                    className="min-h-[44px] w-full sm:w-auto mx-auto inline-flex items-center justify-center gap-2.5 px-6 py-2.5 rounded-full border border-[#D5D1C8] bg-white hover:bg-[#FAF9F7] active:bg-[#E8EEF7] text-sm font-semibold text-[#1F1F1F] shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {isConnectingGoogle ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#4285F4]" />
                    ) : (
                      <GoogleIcon />
                    )}
                    <span>{isConnectingGoogle ? 'מתחבר...' : 'התחבר עם Google'}</span>
                  </button>
                </div>
              ) : (
                /* Step 2: Connected — Pick Calendar, Scope, Preview & Confirm */
                <div className="space-y-4">
                  {/* Connected account line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#ECEAE4] text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                      <span className="font-semibold text-[#14181F] truncate" dir="ltr">
                        {googleUser?.email || 'מחובר ל-Google Calendar'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void loadCalendars()}
                        disabled={isLoadingCalendars || isExecutingSync}
                        className="inline-flex items-center gap-1 text-[#5B6472] hover:text-[#14181F] font-medium cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isLoadingCalendars ? 'animate-spin' : ''}`}
                        />
                        <span>רענן יומנים</span>
                      </button>
                      <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                      <button
                        type="button"
                        onClick={() => void handleConnectGoogle(true)}
                        disabled={isConnectingGoogle || isExecutingSync}
                        className="text-[#D94E1F] hover:underline font-medium cursor-pointer disabled:opacity-50"
                      >
                        החלף חשבון
                      </button>
                    </div>
                  </div>

                  {syncError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B] space-y-2"
                    >
                      <div className="flex items-start gap-2 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{syncError}</span>
                      </div>
                      {needsReauth && (
                        <button
                          type="button"
                          onClick={() => void handleConnectGoogle(true)}
                          disabled={isConnectingGoogle}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D5D1C8] bg-white hover:bg-[#FAF9F7] text-[#14181F] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <GoogleIcon />
                          <span>התחבר מחדש ואשר הרשאת יומן</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Calendar Dropdown */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="google-calendar-target-select"
                      className="block text-xs font-bold text-[#14181F]"
                    >
                      בחר את היומן הייעודי עבור ״{activeTeam.appTeamName}״:
                    </label>
                    {isLoadingCalendars ? (
                      <div className="h-11 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] px-3 flex items-center gap-2 text-xs text-[#5B6472]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>טוען את רשימת היומנים שלך מ-Google...</span>
                      </div>
                    ) : calendars.length === 0 ? (
                      <div className="rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] px-3 py-2.5 text-xs text-[#5B6472]">
                        לא נמצאו יומנים עם הרשאת עריכה בחשבון זה.
                      </div>
                    ) : (
                      <select
                        id="google-calendar-target-select"
                        value={selectedCalendarId}
                        disabled={isExecutingSync || isBuildingPlan}
                        onChange={(e) => handleCalendarSelect(e.target.value)}
                        className="w-full h-11 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/25 focus:border-[#D94E1F] disabled:opacity-60"
                      >
                        {calendars.map((cal) => (
                          <option key={cal.id} value={cal.id}>
                            {cal.summary}
                            {cal.primary ? ' (ראשי)' : ''}
                          </option>
                        ))}
                      </select>
                    )}
                    {selectedCalendarObj && (
                      <p className="text-[11px] text-[#5B6472]">
                        הבחירה נשמרת אוטומטית עבור ״{activeTeam.appTeamName}״ לעדכונים הבאים.
                      </p>
                    )}
                  </div>

                  {/* Scope Selector */}
                  <div className="space-y-1.5">
                    <span className="block text-xs font-bold text-[#14181F]">
                      אילו משחקים לסנכרן?
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#ECEAE4] rounded-lg">
                      <button
                        type="button"
                        disabled={isExecutingSync}
                        onClick={() => {
                          setSyncScope('upcoming');
                          setSyncPlan(null);
                          setSyncResult(null);
                        }}
                        className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                          syncScope === 'upcoming'
                            ? 'bg-white text-[#14181F] shadow-[0_1px_2px_rgba(20,24,31,0.06)]'
                            : 'text-[#5B6472] hover:text-[#14181F]'
                        }`}
                      >
                        משחקים קרובים בלבד
                      </button>
                      <button
                        type="button"
                        disabled={isExecutingSync}
                        onClick={() => {
                          setSyncScope('all');
                          setSyncPlan(null);
                          setSyncResult(null);
                        }}
                        className={`min-h-[36px] px-2 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                          syncScope === 'all'
                            ? 'bg-white text-[#14181F] shadow-[0_1px_2px_rgba(20,24,31,0.06)]'
                            : 'text-[#5B6472] hover:text-[#14181F]'
                        }`}
                      >
                        כל משחקי העונה
                      </button>
                    </div>
                  </div>

                  {/* Check Changes CTA (before confirmation gate) */}
                  {!syncPlan && !syncResult && (
                    <div className="pt-1 space-y-2">
                      {isLoadingGames || !isGamesForSelectedTeam ? (
                        <div className="min-h-[44px] px-4 rounded-xl bg-[#FAF9F7] border border-[#E4E1DA] flex items-center justify-center gap-2 text-xs text-[#5B6472]">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>טוען את לוח המשחקים של {activeTeam.appTeamName}...</span>
                        </div>
                      ) : scopedGamesCount === 0 ? (
                        <div className="rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] px-3 py-2.5 text-xs text-[#5B6472] text-center">
                          לא נמצאו משחקים בסינון שנבחר עבור {activeTeam.appTeamName}.
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handlePreviewSync()}
                          disabled={!selectedCalendarId || isBuildingPlan || isLoadingCalendars}
                          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#14181F] hover:bg-[#232933] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {isBuildingPlan ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>בודק שינויים מול היומן...</span>
                            </>
                          ) : (
                            <>
                              <CalendarDays className="w-4 h-4 text-[#D94E1F]" />
                              <span className="font-mono tabular-nums">
                                בדוק שינויים לפני סנכרון ({scopedGamesCount} משחקים)
                              </span>
                            </>
                          )}
                        </button>
                      )}
                      <p className="text-[11px] text-[#5B6472] text-center">
                        שום אירוע לא ייווצר או יעודכן לפני שתאשר את סיכום השינויים.
                      </p>
                    </div>
                  )}

                  {/* Explicit Confirmation Gate before mutating Google Calendar */}
                  {syncPlan && (
                    <div className="rounded-xl border border-[#E4E1DA] bg-[#FAF9F7] p-4 space-y-3">
                      <div className="space-y-1">
                        <h3 className="text-sm font-bold text-[#14181F]">
                          אישור עדכון ליומן ״{syncPlan.calendarName}״
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#232933]">
                          <span className="font-mono tabular-nums text-[#15803D] font-bold">
                            חדשים: {syncPlan.toCreate.length}
                          </span>
                          <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                          <span className="font-mono tabular-nums text-[#D94E1F] font-bold">
                            לעדכון: {syncPlan.toUpdate.length}
                          </span>
                          <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                          <span className="font-mono tabular-nums text-[#5B6472]">
                            ללא שינוי: {syncPlan.unchanged.length}
                          </span>
                        </div>
                        {syncPlan.skippedNoDate > 0 && (
                          <p className="text-[11px] text-[#5B6472]">
                            {syncPlan.skippedNoDate} משחקים ללא תאריך תקין דולגו.
                          </p>
                        )}
                      </div>

                      {syncPlan.toCreate.length === 0 && syncPlan.toUpdate.length === 0 ? (
                        <div className="rounded-lg bg-white border border-[#E4E1DA] p-3 text-xs text-[#15803D] font-semibold flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>כל המשחקים ביומן כבר מסונכרנים ומעודכנים לחלוטין.</span>
                        </div>
                      ) : (
                        <>
                          <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-white divide-y divide-[#ECEAE4]">
                            {[...syncPlan.toCreate, ...syncPlan.toUpdate].map((item) => (
                              <div
                                key={item.gameKey}
                                className="px-3 py-2 text-xs flex items-start justify-between gap-2"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-semibold text-[#14181F] truncate">
                                    {item.summary}
                                  </div>
                                  <div className="text-[11px] font-mono tabular-nums text-[#5B6472]">
                                    {item.dateLabel}
                                  </div>
                                </div>
                                <span
                                  className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${
                                    item.action === 'create'
                                      ? 'text-[#15803D]'
                                      : 'text-[#D94E1F]'
                                  }`}
                                >
                                  {item.action === 'create' ? 'יצירה' : `עדכון (${item.changes.join(', ')})`}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isExecutingSync}
                              onClick={() => setSyncPlan(null)}
                              className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-semibold text-[#14181F] cursor-pointer disabled:opacity-50"
                            >
                              ביטול
                            </button>
                            <button
                              type="button"
                              disabled={isExecutingSync}
                              onClick={() => void handleConfirmSync()}
                              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#D94E1F] hover:bg-[#B83D12] text-white text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                            >
                              {isExecutingSync ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  <span className="font-mono tabular-nums">
                                    מסנכרן... {syncProgress?.done ?? 0} / {syncProgress?.total ?? 0}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Check className="w-4 h-4" />
                                  <span>
                                    אישור וסנכרון ליומן ({syncPlan.toCreate.length + syncPlan.toUpdate.length})
                                  </span>
                                </>
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Sync Result Summary */}
                  {syncResult && (
                    <div className="rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#15803D]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>הסנכרון הסתיים בהצלחה</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#14181F]">
                        <span className="font-mono tabular-nums">נוצרו: {syncResult.created}</span>
                        <span aria-hidden="true" className="text-[#BBF7D0]">·</span>
                        <span className="font-mono tabular-nums">עודכנו: {syncResult.updated}</span>
                        {syncResult.failed > 0 && (
                          <>
                            <span aria-hidden="true" className="text-[#BBF7D0]">·</span>
                            <span className="font-mono tabular-nums text-[#B91C1C]">
                              שגיאות: {syncResult.failed}
                            </span>
                          </>
                        )}
                      </div>
                      {syncResult.errors.length > 0 && (
                        <ul className="text-[11px] text-[#991B1B] list-disc list-inside space-y-0.5">
                          {syncResult.errors.slice(0, 5).map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <a
                          href="https://calendar.google.com/calendar"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D] hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>פתח את Google Calendar</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setSyncResult(null)}
                          className="text-xs font-semibold text-[#5B6472] hover:text-[#14181F] cursor-pointer"
                        >
                          סנכרון נוסף
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Live .ics Feed Subscription Flow */
            <>
              <div className="bg-white border border-[#E4E1DA] rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#D94E1F]">
                  <Radio className="w-3.5 h-3.5 shrink-0" />
                  <span>מנוי פעיל עבור: {activeTeam.title}</span>
                </div>

                {feedUrls.isDevPreview && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#D94E1F]/30 bg-[#FDF2EE] px-3 py-2 text-xs text-[#9A2C08] leading-relaxed flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      אתה צופה כעת בגרסת הפיתוח (<code>ais-dev</code>) — Google Calendar לא יכול למשוך ממנה קישור מנוי. פתח את האפליקציה מהכתובת המפורסמת הציבורית כדי להעתיק את קישור המנוי הפעיל.
                    </span>
                  </div>
                )}

                {/* Direct Action Buttons */}
                {isAndroid ? (
                  <div className="space-y-2.5">
                    <div className="rounded-xl border border-[#E4E1DA] bg-[#FAF9F7] p-3 space-y-2.5">
                      <p className="text-xs font-bold text-[#14181F]">
                        הוספת מנוי חי ב־Android (2 לחיצות):
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        <button
                          type="button"
                          onClick={handleCopyLink}
                          className={`min-h-[44px] w-full px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                            copied
                              ? 'bg-[#15803D] text-white'
                              : 'bg-[#14181F] hover:bg-[#232933] text-white'
                          }`}
                        >
                          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4 text-[#D94E1F]" />}
                          <span>{copied ? '1. הקישור הועתק — המשך לשלב 2' : '1. העתק קישור מנוי'}</span>
                        </button>
                        <a
                          href="https://calendar.google.com/calendar/u/0/r/settings/addbyurl"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] w-full px-4 py-2.5 rounded-xl border border-[#14181F]/20 bg-white hover:bg-[#ECEAE4] text-[#14181F] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-4 h-4 text-[#D94E1F]" />
                          <span>2. פתח הוספה ב־Google Calendar</span>
                        </a>
                      </div>
                      <p className="text-[11px] text-[#5B6472] leading-relaxed">
                        אם בדפדפן לא מופיע שדה להדבקת הכתובת — הפעל בתפריט הדפדפן (⋮) <strong>״אתר למחשב״</strong>, הדבק את הקישור ולחץ הוספה. היומן יופיע מיד גם באפליקציה.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMode('sync')}
                      className="min-h-[40px] w-full px-3 py-2 rounded-xl border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-semibold text-[#14181F] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <CalendarDays className="w-4 h-4 text-[#15803D]" />
                      <span>מעדיף בלי העתקה? סנכרן ישירות ליומן Google קיים</span>
                    </button>
                  </div>
                ) : (
                  <a
                    href={feedUrls.googleSubscribeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-[#14181F] hover:bg-[#232933] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs"
                  >
                    <ExternalLink className="w-4 h-4 text-[#D94E1F]" />
                    <span>הוסף כמנוי ב-Google Calendar</span>
                  </a>
                )}

                {/* Feed URL Field */}
                <div className="space-y-2 pt-1">
                  <label htmlFor="calendar-feed-url" className="block text-xs font-semibold text-[#14181F]">
                    כתובת המנוי (להעתקה או שיתוף לשחקנים):
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="calendar-feed-url"
                      type="text"
                      readOnly
                      value={feedUrls.httpsUrl}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] text-xs font-mono text-[#14181F] focus:outline-none focus:ring-1 focus:ring-[#D94E1F] select-all cursor-text"
                      dir="ltr"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      aria-label="העתק כתובת מנוי"
                      className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
                        copied
                          ? 'bg-[#15803D] text-white'
                          : 'border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-[#14181F]'
                      }`}
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'הועתק!' : 'העתק'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleShareWhatsApp}
                      title="שתף קישור מנוי בוואטסאפ"
                      aria-label="שתף קישור מנוי בוואטסאפ"
                      className="min-h-[40px] px-3 py-2 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-[#15803D] transition-colors inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Manual Download ICS option */}
                <div className="pt-2 border-t border-[#ECEAE4] flex items-center justify-between text-xs text-[#5B6472]">
                  <span>מעדיף קובץ ייבוא חד-פעמי?</span>
                  <a
                    href={`/api/calendar/feed/${feedSlug}.ics`}
                    download={`${feedSlug}.ics`}
                    className="font-medium text-[#D94E1F] hover:underline inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>הורד קובץ .ics</span>
                  </a>
                </div>
              </div>

              {/* Collapsible Step-by-Step Instructions */}
              <div className="bg-white border border-[#E4E1DA] rounded-xl overflow-hidden shadow-xs">
                <button
                  type="button"
                  onClick={() => setShowInstructions((prev) => !prev)}
                  aria-expanded={showInstructions}
                  className="w-full px-4 py-3 text-start flex items-center justify-between gap-2 hover:bg-[#FAF9F7] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-[#D94E1F] shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-[#14181F]">
                      איך מוסיפים את היומן באופן ידני? (הוראות לפי אפליקציה)
                    </span>
                  </div>
                  {showInstructions ? (
                    <ChevronUp className="w-4 h-4 text-[#5B6472]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5B6472]" />
                  )}
                </button>

                {showInstructions && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#ECEAE4] space-y-3 bg-[#FAF9F7]">
                    <div className="flex items-center gap-1 border-b border-[#ECEAE4] pb-2">
                      <button
                        type="button"
                        onClick={() => setActiveGuideTab('google')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                          activeGuideTab === 'google'
                            ? 'bg-[#14181F] text-white'
                            : 'text-[#5B6472] hover:text-[#14181F]'
                        }`}
                      >
                        Google Calendar
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveGuideTab('outlook')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                          activeGuideTab === 'outlook'
                            ? 'bg-[#14181F] text-white'
                            : 'text-[#5B6472] hover:text-[#14181F]'
                        }`}
                      >
                        Outlook
                      </button>
                    </div>

                    <div className="text-xs text-[#232933] space-y-2 leading-relaxed">
                      {activeGuideTab === 'google' && (
                        <ol className="list-decimal list-inside space-y-1.5 font-medium">
                          <li>לחץ על כפתור <strong>״העתק״</strong> למעלה כדי להעתיק את הכתובת.</li>
                          <li>היכנס ל-<strong>Google Calendar</strong> בדפדפן במחשב.</li>
                          <li>בצד ימין (בתפריט היומנים), ליד <strong>״יומנים אחרים״</strong> לחץ על סימן ה-<strong>+</strong>.</li>
                          <li>בחר באפשרות <strong>״מכתובת URL״ (From URL)</strong>.</li>
                          <li>הדבק את הכתובת שהעתקת ולחץ <strong>״הוספת יומן״</strong>.</li>
                        </ol>
                      )}

                      {activeGuideTab === 'outlook' && (
                        <ol className="list-decimal list-inside space-y-1.5 font-medium">
                          <li>לחץ על <strong>העתק</strong> כדי להעתיק את הכתובת.</li>
                          <li>היכנס ל-<strong>Outlook</strong> ועבור לתצוגת היומן.</li>
                          <li>לחץ על <strong>הוסף יומן</strong> ובחר <strong>הירשם מהאינטרנט (Subscribe from web)</strong>.</li>
                          <li>הדבק את הכתובת, תן שם ליומן (למשל ״{activeTeam.title}״) ולחץ <strong>ייבא / הירשם</strong>.</li>
                        </ol>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="bg-white border-t border-[#E4E1DA] px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#5B6472]">
            נתוני המשחקים מעודכנים מ-Loglig (אזור זמן ישראל)
          </span>
          <button
            type="button"
            disabled={isExecutingSync}
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-semibold text-[#14181F] transition-colors cursor-pointer disabled:opacity-50"
          >
            סגור
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
