import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CalendarDays, Compass, HelpCircle, LayoutGrid, ListChecks, LogOut, Settings, Users } from 'lucide-react';
import { ArenaBackdrop } from './components/ArenaBackdrop';
import {
  AppAccountSettingsCard,
  AppAuthGate,
  AuthUser,
} from './components/AppAuthGate';
import { CourtView } from './components/CourtView';
import { DemoGuidedTour, DemoHelpModal } from './components/DemoOnboarding';
import { LeagueRulesCard } from './components/LeagueRulesCard';
import { LineupGeneratorTables } from './components/LineupGeneratorTables';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RosterView } from './components/RosterView';
import { ScheduleView } from './components/ScheduleView';
import { SettingsView } from './components/SettingsView';
import {
  PendingSheetMutationDialog,
  StatsGoogleSheetsCard,
  useStatsGoogleSheets,
} from './components/StatsGoogleSheetsCard';
import { StatsView } from './components/StatsView';
import { LocalUsersCard } from './components/LocalUsersCard';
import { googleSignOut } from './utils/googleSheetsAuth';
import {
  DEFAULT_RULES,
  DEMO_GENERATED_AT,
  DEMO_PLAYERS,
  DEMO_SELECTED_TEAM,
  DEMO_TEAMS,
} from './data/demoData';
import { DEMO_SAVED_LINEUPS, DEMO_TEAM_LEAGUES } from './data/demoFullDataset';
import {
  CapMode,
  ConnectionSettings,
  DataSourceKind,
  ImportReport,
  LeagueId,
  NavTab,
  Player,
  RulesPayload,
  SavedLineup,
  UNTAGGED_TEAM_BUCKET,
} from './types/basketball';
import { computeLineupTotals, detectLeagueForTeam, resolveActiveRules } from './utils/lineupEngine';
import {
  getPlayerTeams,
  normalizeAppsScriptPayload,
  normalizePlayerKey,
  normalizeTeamKey,
  playerMatchesTeam,
} from './utils/normalize';
import {
  AttendanceOverridesByTeam,
  clearConnectionSettings,
  loadAttendanceOverrides,
  loadConnectionSettings,
  loadSavedLineups,
  loadSelectedTeam,
  loadShowCourtTab,
  loadStoredDataset,
  saveAttendanceOverrides,
  saveConnectionSettings,
  saveSavedLineups,
  saveSelectedTeam,
  saveShowCourtTab,
  saveStoredDataset,
} from './utils/storage';

type ToastState = { kind: 'success' | 'error' | 'info'; message: string } | null;

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof Users }> = [
  { id: 'schedule', label: 'לוח משחקים', shortLabel: 'משחקים', icon: CalendarDays },
  { id: 'stats', label: 'סטטיסטיקה', shortLabel: 'סטטיסטיקה', icon: BarChart3 },
  { id: 'roster', label: 'סגל ונוכחות', shortLabel: 'סגל', icon: Users },
  { id: 'generator', label: 'מחולל חמישיות', shortLabel: 'חמישיות', icon: ListChecks },
  { id: 'court', label: 'לוח מגרש', shortLabel: 'מגרש', icon: LayoutGrid },
];

interface AuthenticatedAppProps {
  authToken: string;
  user: AuthUser;
  onLogout: () => void;
}

function AuthenticatedApp({
  authToken,
  user,
  onLogout,
}: AuthenticatedAppProps) {
  const isDemoMode = Boolean(user.isDemo || user.authSource === 'demo');
  const initialStored = useMemo(() => (isDemoMode ? null : loadStoredDataset()), [isDemoMode]);

  const [activeTab, setActiveTab] = useState<NavTab>('schedule');
  const [rawPlayers, setRawPlayers] = useState<Player[]>(
    isDemoMode ? DEMO_PLAYERS : initialStored?.players ?? DEMO_PLAYERS
  );
  const [attendanceOverrides, setAttendanceOverrides] = useState<AttendanceOverridesByTeam>(() =>
    isDemoMode ? {} : loadAttendanceOverrides()
  );
  const [rules, setRules] = useState<RulesPayload>(
    isDemoMode ? DEFAULT_RULES : initialStored?.rules ?? DEFAULT_RULES
  );
  const [selectedTeam, setSelectedTeam] = useState<string>(() =>
    isDemoMode
      ? DEMO_SELECTED_TEAM
      : loadSelectedTeam() || initialStored?.selectedTeam || DEMO_SELECTED_TEAM
  );
  const [serverTeams, setServerTeams] = useState<string[]>(
    isDemoMode ? [...DEMO_TEAMS] : initialStored?.serverTeams ?? []
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    isDemoMode ? DEMO_GENERATED_AT : initialStored?.generatedAt ?? DEMO_GENERATED_AT
  );
  const [dataSourceKind, setDataSourceKind] = useState<DataSourceKind>(
    isDemoMode ? 'demo' : initialStored?.sourceKind ?? 'demo'
  );
  const [dataSourceLabel, setDataSourceLabel] = useState<string>(
    isDemoMode ? 'מצב הדגמה' : initialStored?.sourceLabel ?? 'נתוני הדגמה'
  );

  // League & generator rules (with per-team league mapping)
  const [league, setLeague] = useState<LeagueId>('A');
  const [teamLeagues, setTeamLeagues] = useState<Record<string, LeagueId>>(() =>
    isDemoMode ? DEMO_TEAM_LEAGUES : {}
  );
  const [capMode] = useState<CapMode>('REGULAR');
  const [enforceRawCap] = useState(true);

  // Constraints & court state
  const [lockedIds, setLockedIds] = useState<Set<string>>(() => new Set());
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [courtPlayerIds, setCourtPlayerIds] = useState<(string | null)[]>([
    null,
    null,
    null,
    null,
    null,
  ]);

  // Saved lineups & connection settings
  const [savedLineups, setSavedLineups] = useState<SavedLineup[]>(() =>
    isDemoMode ? DEMO_SAVED_LINEUPS : loadSavedLineups()
  );
  const [connection, setConnection] = useState<ConnectionSettings>(() =>
    isDemoMode
      ? { endpointUrl: '', token: '', rememberToken: false }
      : loadConnectionSettings()
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);

  // UI visibility settings
  const [showCourtTab, setShowCourtTab] = useState<boolean>(() => loadShowCourtTab());
  const [isSavingUiSettings, setIsSavingUiSettings] = useState(false);

  // Demo-only onboarding dialogs (never auto-opened)
  const [isDemoHelpOpen, setIsDemoHelpOpen] = useState(false);
  const [isDemoTourOpen, setIsDemoTourOpen] = useState(false);

  // Toast banner
  const [toast, setToast] = useState<ToastState>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  const showToast = useCallback((kind: 'success' | 'error' | 'info', message: string) => {
    setToast({ kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const statsSheets = useStatsGoogleSheets({
    authToken,
    userRole: user.role,
    isDemo: isDemoMode,
    rosterPlayers: rawPlayers,
    onSessionExpired: onLogout,
    onNotify: showToast,
  });

  // Sync shared UI display settings from server on app load
  useEffect(() => {
    let cancelled = false;
    const fetchUiSettings = async () => {
      try {
        const headers: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }
        const res = await fetch('/api/ui-settings', {
          method: 'GET',
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          settings?: { showCourtTab?: unknown };
        };
        if (!cancelled && data.ok && typeof data.settings?.showCourtTab === 'boolean') {
          setShowCourtTab(data.settings.showCourtTab);
          if (!isDemoMode) {
            saveShowCourtTab(data.settings.showCourtTab);
          }
        }
      } catch {
        // Keep cached value if offline
      }
    };
    void fetchUiSettings();
    return () => {
      cancelled = true;
    };
  }, [authToken, isDemoMode]);

  useEffect(() => {
    if (!showCourtTab && activeTab === 'court') {
      setActiveTab('roster');
    }
  }, [showCourtTab, activeTab]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => item.id !== 'court' || showCourtTab),
    [showCourtTab]
  );

  const handleToggleShowCourtTab = useCallback(
    async (nextShow: boolean) => {
      setIsSavingUiSettings(true);
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }
        const res = await fetch('/api/ui-settings', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ showCourtTab: nextShow }),
        });
        if (res.status === 401) {
          onLogout();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          settings?: { showCourtTab?: boolean };
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'לא ניתן לעדכן את הגדרות התצוגה.');
        }
        const saved = typeof data.settings?.showCourtTab === 'boolean' ? data.settings.showCourtTab : nextShow;
        setShowCourtTab(saved);
        saveShowCourtTab(saved);
        showToast(
          'success',
          saved ? 'לשונית ״מגרש״ מוצגת כעת בתפריט.' : 'לשונית ״מגרש״ הוסתרה מהתפריט.'
        );
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'לא ניתן לעדכן את הגדרות התצוגה.');
      } finally {
        setIsSavingUiSettings(false);
      }
    },
    [authToken, onLogout, showToast]
  );

  // Effective players with per-team localStorage attendance overrides applied.
  // When viewing a specific team, prefer that team's override so multi-team players
  // maintain independent attendance per team tab.
  const players = useMemo(() => {
    const activeTeamKey = normalizeTeamKey(selectedTeam);
    return rawPlayers.map((p) => {
      const pKey = normalizePlayerKey(p.name);
      const primaryTeamKey = normalizeTeamKey(p.team);
      const override = playerMatchesTeam(p, selectedTeam)
        ? attendanceOverrides[activeTeamKey]?.[pKey] ??
          attendanceOverrides[primaryTeamKey]?.[pKey]
        : attendanceOverrides[primaryTeamKey]?.[pKey];
      if (override === undefined) return p;
      return { ...p, present: override };
    });
  }, [rawPlayers, attendanceOverrides, selectedTeam]);

  // Persist dataset changes locally (skipped in Demo Mode so real data is never touched)
  useEffect(() => {
    if (isDemoMode) return;
    saveStoredDataset({
      players: rawPlayers,
      rules,
      selectedTeam,
      serverTeams,
      generatedAt: lastSyncedAt ?? new Date().toISOString(),
      sourceKind: dataSourceKind,
      sourceLabel: dataSourceLabel,
    });
  }, [isDemoMode, rawPlayers, rules, selectedTeam, serverTeams, lastSyncedAt, dataSourceKind, dataSourceLabel]);

  // Persist selectedTeam in localStorage
  useEffect(() => {
    if (isDemoMode) return;
    saveSelectedTeam(selectedTeam);
  }, [isDemoMode, selectedTeam]);

  // Persist per-team attendance overrides
  useEffect(() => {
    if (isDemoMode) return;
    saveAttendanceOverrides(attendanceOverrides);
  }, [isDemoMode, attendanceOverrides]);

  // Persist saved lineups
  useEffect(() => {
    if (isDemoMode) return;
    saveSavedLineups(savedLineups);
  }, [isDemoMode, savedLineups]);

  // Derived collections (real tagged teams only)
  const allTeams = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    const addUnique = (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || trimmed === UNTAGGED_TEAM_BUCKET) return;
      if (seen.has(trimmed)) return;
      seen.add(trimmed);
      merged.push(trimmed);
    };
    serverTeams.forEach(addUnique);
    players.forEach((p) => getPlayerTeams(p).forEach(addUnique));
    return merged;
  }, [players, serverTeams]);

  const teams = useMemo(() => {
    if (user.role === 'admin' || !user.assignedTeams || user.assignedTeams.length === 0) {
      return allTeams;
    }
    const allowedSet = new Set(user.assignedTeams.map((t) => t.trim()));
    return allTeams.filter((t) => allowedSet.has(t.trim()));
  }, [allTeams, user.assignedTeams, user.role]);

  const allPlayerCountsByTeam = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const teamLabel of teams) {
      counts[teamLabel] = players.filter((p) => playerMatchesTeam(p, teamLabel)).length;
    }
    return counts;
  }, [players, teams]);

  const teamsWithPlayersCount = useMemo(
    () => new Set(players.flatMap((p) => getPlayerTeams(p))).size,
    [players]
  );

  useEffect(() => {
    if (teams.length === 0) return;
    const trimmedSelected = selectedTeam.trim();
    if (!teams.includes(trimmedSelected)) {
      const nextTeam = teams[0];
      setSelectedTeam(nextTeam);
      const detected = teamLeagues[nextTeam] ?? detectLeagueForTeam(nextTeam);
      if (detected) setLeague(detected);
    }
  }, [teams, selectedTeam, teamLeagues]);

  // Strict trimmed exact match filter supporting multi-team `teamsList` (never falls back to all players!)
  const teamPlayers = useMemo(() => {
    return players.filter((p) => playerMatchesTeam(p, selectedTeam));
  }, [players, selectedTeam]);

  const presentPlayers = useMemo(
    () => teamPlayers.filter((p) => p.present),
    [teamPlayers]
  );

  const activeRules = useMemo(
    () => resolveActiveRules(rules, league, capMode, enforceRawCap),
    [rules, league, capMode, enforceRawCap]
  );

  // Handlers
  const handleSelectTeam = (team: string) => {
    const trimmed = team.trim();
    setSelectedTeam(trimmed);
    const mapped = teamLeagues[trimmed] ?? detectLeagueForTeam(trimmed);
    if (mapped) setLeague(mapped);
    setLockedIds(new Set());
    setExcludedIds(new Set());
    setCourtPlayerIds([null, null, null, null, null]);
  };

  const handleCopyPlayersFromTeam = (sourceTeam: string) => {
    const sourcePlayers = rawPlayers.filter((p) => playerMatchesTeam(p, sourceTeam));
    if (sourcePlayers.length === 0) return;
    const timestamp = Date.now();
    const cloned: Player[] = sourcePlayers.map((p, idx) => ({
      ...p,
      id: `clone-${timestamp}-${idx}`,
      team: selectedTeam,
      teamsList: [selectedTeam],
      duplicateCount: 1,
    }));
    setRawPlayers((prev) => [...prev, ...cloned]);
    showToast('success', `הועתקו ${cloned.length} שחקנים מ-${sourceTeam} אל ${selectedTeam}.`);
  };

  const handleTogglePresent = (playerId: string) => {
    const target = players.find((p) => p.id === playerId);
    if (!target) return;
    const nextPresent = !target.present;
    const tKey = normalizeTeamKey(selectedTeam);
    const pKey = normalizePlayerKey(target.name);

    setAttendanceOverrides((prev) => ({
      ...prev,
      [tKey]: {
        ...(prev[tKey] ?? {}),
        [pKey]: nextPresent,
      },
    }));

    if (!nextPresent) {
      // Becoming absent: remove from locks, exclusions, and court
      setLockedIds((prev) => {
        if (!prev.has(playerId)) return prev;
        const next = new Set(prev);
        next.delete(playerId);
        return next;
      });
      setExcludedIds((prev) => {
        if (!prev.has(playerId)) return prev;
        const next = new Set(prev);
        next.delete(playerId);
        return next;
      });
      setCourtPlayerIds((prev) => prev.map((id) => (id === playerId ? null : id)));
    }
  };

  const handleSetAllPresent = (present: boolean) => {
    const tKey = normalizeTeamKey(selectedTeam);
    const nextTeamMap: Record<string, boolean> = {};
    for (const p of teamPlayers) {
      nextTeamMap[normalizePlayerKey(p.name)] = present;
    }
    setAttendanceOverrides((prev) => ({
      ...prev,
      [tKey]: nextTeamMap,
    }));
    if (!present) {
      setLockedIds(new Set());
      setExcludedIds(new Set());
      setCourtPlayerIds([null, null, null, null, null]);
    }
    showToast('info', present ? 'כל שחקני הקבוצה סומנו כנוכחים.' : 'כל שחקני הקבוצה סומנו כחסרים.');
  };

  const handleToggleLock = (playerId: string) => {
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) {
        next.delete(playerId);
      } else {
        if (next.size >= 5) {
          showToast('error', 'ניתן לנעול עד 5 שחקנים בלבד.');
          return prev;
        }
        next.add(playerId);
      }
      return next;
    });
    setExcludedIds((prev) => {
      if (!prev.has(playerId)) return prev;
      const next = new Set(prev);
      next.delete(playerId);
      return next;
    });
  };

  const handleSetCourtSlot = (slotIndex: number, playerId: string | null) => {
    setCourtPlayerIds((prev) => {
      const next = [...prev];
      if (playerId) {
        const existingIdx = next.indexOf(playerId);
        if (existingIdx !== -1) next[existingIdx] = null;
      }
      next[slotIndex] = playerId;
      return next;
    });
  };

  const handleLoadLineupIds = (playerIds: string[]) => {
    const presentSet = new Set(presentPlayers.map((p) => p.id));
    const slots: (string | null)[] = [null, null, null, null, null];
    let missingCount = 0;
    playerIds.slice(0, 5).forEach((id, idx) => {
      if (presentSet.has(id)) {
        slots[idx] = id;
      } else {
        missingCount += 1;
      }
    });
    setCourtPlayerIds(slots);
    if (missingCount > 0) {
      showToast('info', `${missingCount} שחקנים מהחמישייה השמורה אינם נוכחים כרגע.`);
    } else {
      showToast('success', 'החמישייה נטענה ללוח המגרש.');
    }
  };

  const handleSaveCurrentCourt = () => {
    const active = courtPlayerIds
      .map((id) => (id ? presentPlayers.find((p) => p.id === id) ?? null : null))
      .filter((p): p is Player => p !== null);
    if (active.length !== 5) return;

    const key = active.map((p) => p.id).sort().join('|');
    if (savedLineups.some((s) => [...s.playerIds].sort().join('|') === key)) {
      showToast('info', 'חמישייה זו כבר שמורה במועדפות.');
      return;
    }

    const totals = computeLineupTotals(active, activeRules.maxPoints);
    const newSaved: SavedLineup = {
      id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: `חמישייה ${savedLineups.length + 1}`,
      team: selectedTeam,
      league,
      capMode,
      playerIds: active.map((p) => p.id),
      playerNames: active.map((p) => p.name),
      netTotal: totals.netTotal,
      rawTotal: totals.rawTotal,
      discountTotal: totals.discountTotal,
      unclassifiedCount: totals.unclassifiedCount,
      createdAt: new Date().toISOString(),
    };
    setSavedLineups((prev) => [newSaved, ...prev]);
    showToast('success', 'החמישייה מהמגרש נשמרה למועדפות.');
  };

  const handleUpdateConnection = (next: ConnectionSettings) => {
    setConnection(next);
    saveConnectionSettings(next);
  };

  const handleClearConnection = () => {
    const empty: ConnectionSettings = { endpointUrl: '', token: '', rememberToken: false };
    setConnection(empty);
    clearConnectionSettings();
    setSyncError(null);
    showToast('info', 'פרטי החיבור והטוקן נוקו מהמכשיר.');
  };

  const handleLiveSync = useCallback(async () => {
    const rawUrl = connection.endpointUrl.trim();
    if (!rawUrl) {
      setActiveTab('settings');
      showToast('info', 'הזן כתובת Google Apps Script Web App כדי להפעיל סנכרון חי.');
      return;
    }

    let finalUrl: URL;
    try {
      finalUrl = new URL(rawUrl);
    } catch {
      const msg = 'כתובת ה-Endpoint אינה תקינה. ודא שהיא מתחילה ב-https://';
      setSyncError(msg);
      showToast('error', msg);
      setActiveTab('settings');
      return;
    }

    // Request full master roster (`?team=all`) while preserving token if configured
    finalUrl.searchParams.set('team', 'all');
    if (connection.token.trim()) {
      finalUrl.searchParams.set('token', connection.token.trim());
    }

    setIsSyncing(true);
    setSyncError(null);

    try {
      const response = await fetch(finalUrl.toString(), {
        method: 'GET',
      });

      if (!response.ok) {
        throw new Error(`השרת החזיר קוד שגיאה ${response.status}`);
      }

      const rawJson = await response.json();
      const { payload, report } = normalizeAppsScriptPayload(rawJson, 'Google Apps Script');

      const nextTeams = payload.teams ?? [];
      setRawPlayers(payload.players);
      setRules(payload.rules);
      setServerTeams(nextTeams);
      // Prefer persisted selectedTeam if still present in incoming teams, else API selectedTeam, else first team
      const savedTeamChoice = loadSelectedTeam();
      const chosenTeam =
        (savedTeamChoice && nextTeams.includes(savedTeamChoice) ? savedTeamChoice : '') ||
        (payload.selectedTeam && nextTeams.includes(payload.selectedTeam) ? payload.selectedTeam : '') ||
        nextTeams[0] ||
        '';
      if (chosenTeam) {
        setSelectedTeam(chosenTeam);
        const detected = detectLeagueForTeam(chosenTeam);
        if (detected) {
          setLeague(detected);
          setTeamLeagues((prev) => ({ ...prev, [chosenTeam]: detected }));
        }
      }
      setLastSyncedAt(payload.generatedAt || new Date().toISOString());
      setDataSourceKind('live');
      setDataSourceLabel('Google Apps Script');
      setImportReport(report);
      setLockedIds(new Set());
      setExcludedIds(new Set());
      setCourtPlayerIds([null, null, null, null, null]);

      if (report.warning) {
        showToast('error', report.warning);
      } else if (report.loadedCount === 0) {
        showToast('error', 'לא סונכרנו שחקנים בהצלחה.');
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? `שגיאת סנכרון: ${err.message}`
          : 'לא ניתן להתחבר לנקודת הקצה. בדוק הרשאות גישה ו-CORS.';
      setSyncError(message);
      showToast('error', message);
      setActiveTab('settings');
    } finally {
      setIsSyncing(false);
    }
  }, [connection.endpointUrl, connection.token, showToast]);

  // Auto-sync once on initial load if an endpoint URL is configured and we don't have fresh live data cached
  const didAutoSyncRef = useRef(false);
  useEffect(() => {
    if (isDemoMode) return;
    if (didAutoSyncRef.current) return;
    didAutoSyncRef.current = true;
    if (connection.endpointUrl.trim() && dataSourceKind !== 'file') {
      void handleLiveSync();
    }
  }, [connection.endpointUrl, dataSourceKind, handleLiveSync, isDemoMode]);

  const handleApplyImportedData = (
    nextPlayers: Player[],
    nextTeam: string,
    nextRules: RulesPayload,
    generatedAt: string,
    report: ImportReport
  ) => {
    setRawPlayers(nextPlayers);
    setRules(nextRules);
    setServerTeams(report.teamsFound);
    if (nextTeam) {
      setSelectedTeam(nextTeam);
      const detected = detectLeagueForTeam(nextTeam);
      if (detected) {
        setLeague(detected);
        setTeamLeagues((prev) => ({ ...prev, [nextTeam]: detected }));
      }
    }
    setLastSyncedAt(generatedAt);
    setDataSourceKind('file');
    setDataSourceLabel(report.sourceLabel);
    setImportReport(report);
    setLockedIds(new Set());
    setExcludedIds(new Set());
    setCourtPlayerIds([null, null, null, null, null]);
    setSyncError(null);
    showToast('success', `נטענו ${report.loadedCount} שחקנים מתוך ${report.sourceLabel}.`);
  };

  const handleLoadDemoData = () => {
    setRawPlayers(DEMO_PLAYERS);
    setRules(DEFAULT_RULES);
    setServerTeams([]);
    setSelectedTeam(DEMO_SELECTED_TEAM);
    setLastSyncedAt(DEMO_GENERATED_AT);
    setDataSourceKind('demo');
    setDataSourceLabel('נתוני הדגמה');
    setImportReport(null);
    setSyncError(null);
    setLockedIds(new Set());
    setExcludedIds(new Set());
    setCourtPlayerIds([null, null, null, null, null]);
    showToast('info', 'נתוני ההדגמה נטענו.');
  };

  return (
    <div className="relative min-h-dvh flex flex-col text-[#14181F]">
      <ArenaBackdrop variant="app" />

      {/* Top Bar: translucent frosted sticky header */}
      <header className="sticky top-0 z-30 bg-white/48 backdrop-blur-xl border-b border-white/50 shadow-xs">
        <div className="max-w-7xl mx-auto h-[52px] md:h-[56px] px-3 sm:px-6 flex items-center justify-between gap-2.5 sm:gap-4 lg:gap-8">
          {/* Zone 1: Brand logo (right in RTL) + single-line wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/40 rounded-md"
          >
            <img
              src="/assets/aistudio/image_bf0daa9f.png"
              alt="סמל חמישיות"
              className="w-9 h-9 sm:w-10 sm:h-10 lg:w-11 lg:h-11 object-contain shrink-0"
            />
            <span className="font-display text-[13px] sm:text-base md:text-sm lg:text-xl font-extrabold tracking-tight text-[#14181F] whitespace-nowrap truncate">
              חמישיות - סגל, משחקים וסטטיסטיקה
            </span>
          </button>

          {/* Zone 2: Desktop single-line nav links */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-6 h-full" aria-label="ניווט ראשי">
            {visibleNavItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-full inline-flex items-center px-0.5 text-sm text-[#14181F] transition-opacity whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/30 ${
                    isActive
                      ? 'font-bold'
                      : 'font-medium hover:opacity-75'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute bottom-0 inset-x-0 h-[2.5px] bg-[#D94E1F]" />
                  )}
                </button>
              );
            })}
          </nav>

          <PWAInstallButton />
        </div>

        {/* Mobile Sticky Tab Strip inside header (always visible at top & during scroll) */}
        <nav
          className={`md:hidden border-t border-white/45 bg-white/42 backdrop-blur-md grid h-[44px] ${
            visibleNavItems.length === 4 ? 'grid-cols-4' : 'grid-cols-5'
          }`}
          aria-label="ניווט ראשי במובייל"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex items-center justify-center gap-1.5 min-h-[44px] px-1 text-[#14181F] transition-opacity ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 text-[#14181F]" />
                <span className="text-xs leading-none truncate">{item.shortLabel}</span>
                {isActive && (
                  <span className="absolute bottom-0 inset-x-2 h-[2.5px] bg-[#D94E1F]" />
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Subtle Demo Mode Top Strip */}
      {isDemoMode && (
        <div
          role="region"
          aria-label="חיווי מצב הדגמה"
          className="relative z-20 border-b border-white/35 bg-[#FAF9F7]/35 backdrop-blur-lg"
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2 min-w-0 text-xs text-[#232933]">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-[#D94E1F] shrink-0"
              />
              <span className="font-semibold text-[#14181F] shrink-0">מצב הדגמה</span>
              <span className="text-[#5B6472] truncate">
                <span className="sm:hidden">נתונים מדומים · ללא שמירה</span>
                <span className="hidden sm:inline">
                  מוצגים נתונים מדומים בכל הלשוניות — ניתן לנסות נוכחות, נעילות וחמישיות מקומית ללא שמירה בשרת
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ms-auto sm:ms-0">
              <button
                type="button"
                onClick={() => {
                  setIsDemoHelpOpen(false);
                  setIsDemoTourOpen(true);
                }}
                className="min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg border border-[#14181F] bg-[#14181F] hover:bg-[#232933] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/40"
              >
                <Compass className="w-3.5 h-3.5 text-[#D94E1F] shrink-0" />
                <span>סיור מודרך</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsDemoTourOpen(false);
                  setIsDemoHelpOpen(true);
                }}
                className="min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#F3F1EC] text-xs font-semibold text-[#14181F] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#5B6472] shrink-0" />
                <span>עזרה</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#F3F1EC] text-xs font-semibold text-[#14181F] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35"
              >
                <LogOut className="w-3.5 h-3.5 text-[#D94E1F] shrink-0" />
                <span>התנתקות</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slim RTL-accented Toast Banner */}
      {toast && (
        <div className="fixed top-[106px] md:top-[68px] inset-x-0 z-40 px-4 flex justify-center pointer-events-none">
          <div
            role="status"
            className={`pointer-events-auto max-w-md w-full sm:w-auto px-4 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] shadow-[0_2px_8px_rgba(20,24,31,0.08)] text-sm font-medium text-start ${
              toast.kind === 'error'
                ? 'border-s-[#B91C1C] text-[#B91C1C]'
                : toast.kind === 'success'
                ? 'border-s-[#15803D] text-[#14181F]'
                : 'border-s-[#14181F] text-[#14181F]'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`relative z-10 flex-1 w-full mx-auto pb-10 ${
          activeTab === 'generator'
            ? 'max-w-[1600px] px-2 sm:px-4 lg:px-6 pt-4'
            : activeTab === 'schedule'
            ? 'max-w-7xl px-3 sm:px-6 pt-3 sm:pt-4'
            : 'max-w-7xl px-4 sm:px-6 pt-5 sm:pt-6'
        }`}
      >
        {activeTab === 'roster' && (
          <RosterView
            teams={teams}
            selectedTeam={selectedTeam}
            onSelectTeam={handleSelectTeam}
            onCopyPlayersFromTeam={handleCopyPlayersFromTeam}
            activeLeague={league}
            activeRules={activeRules}
            teamPlayers={teamPlayers}
            allPlayerCountsByTeam={allPlayerCountsByTeam}
            singleTeamFromLiveEndpoint={dataSourceKind === 'live' && teamsWithPlayersCount === 1}
            lockedIds={lockedIds}
            excludedIds={excludedIds}
            onTogglePresent={handleTogglePresent}
            onSetAllPresent={handleSetAllPresent}
            onToggleLock={handleToggleLock}
            onGoToGenerator={() => setActiveTab('generator')}
          />
        )}

        {activeTab === 'generator' && (
          <div className="space-y-6">
            <LineupGeneratorTables
              players={teamPlayers}
              teamName={selectedTeam}
              lockedIds={lockedIds}
              rules={{
                baseMaxPoints: activeRules.baseMaxPoints,
                maxPointsRegular: activeRules.regularMaxPoints,
                maxUnclassifiedOnCourt: activeRules.maxUnclassified,
                maxLineupsToShow: activeRules.maxLineupsToShow,
              }}
            />
            <LeagueRulesCard
              selectedTeam={selectedTeam}
              activeLeague={league}
              activeRules={activeRules}
            />
          </div>
        )}

        {showCourtTab && activeTab === 'court' && (
          <CourtView
            selectedTeam={selectedTeam}
            presentPlayers={presentPlayers}
            courtPlayerIds={courtPlayerIds}
            activeRules={activeRules}
            savedLineups={savedLineups}
            onSetCourtSlot={handleSetCourtSlot}
            onLoadLineupIds={handleLoadLineupIds}
            onClearCourt={() => setCourtPlayerIds([null, null, null, null, null])}
            onSaveCurrentLineup={handleSaveCurrentCourt}
            onDeleteSavedLineup={(id) =>
              setSavedLineups((prev) => prev.filter((s) => s.id !== id))
            }
          />
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            authToken={authToken}
            userRole={user.role}
            isDemo={isDemoMode}
            teams={teams}
            selectedTeam={selectedTeam}
            teamPlayers={teamPlayers}
            rosterPlayers={rawPlayers}
            statsGames={statsSheets.allGames}
            statsLoaded={statsSheets.statsLoaded}
            logligResults={statsSheets.logligResults}
            onRefreshStats={statsSheets.fetchGames}
            onSaveStatsGame={statsSheets.handleSaveGame}
            onDeleteStatsGame={statsSheets.handleDeleteGameWithoutConfirm}
            onSelectTeam={handleSelectTeam}
            onSessionExpired={onLogout}
            onNotify={showToast}
          />
        )}

        {activeTab === 'stats' && (
          <StatsView
            authToken={authToken}
            isDemo={isDemoMode}
            teams={teams}
            selectedTeam={selectedTeam}
            onSelectTeam={handleSelectTeam}
            rosterPlayers={rawPlayers}
            allGames={statsSheets.allGames}
            logligResults={statsSheets.logligResults}
            isLoading={statsSheets.isLoading}
            loadError={statsSheets.loadError}
            onRefreshGames={statsSheets.fetchGames}
            onSessionExpired={onLogout}
            googleConnected={isDemoMode ? false : Boolean(statsSheets.googleAccessToken)}
            hasLinkedSheet={isDemoMode ? false : Boolean(statsSheets.sheetConfig)}
            isSheetBusy={statsSheets.isSheetBusy}
            sheetError={statsSheets.sheetError}
            onConnectGoogle={isDemoMode ? undefined : statsSheets.handleGoogleSignIn}
            onRefreshFromSheet={
              !isDemoMode && statsSheets.sheetConfig && statsSheets.googleAccessToken
                ? () =>
                    statsSheets.loadFromGoogleSheet(
                      statsSheets.sheetConfig!,
                      statsSheets.googleAccessToken!,
                      false
                    )
                : undefined
            }
          />
        )}

        {activeTab === 'settings' && (
          <div className="space-y-6">
            {user.role === 'admin' ? (
              <>
                <AppAccountSettingsCard
                  user={user}
                  authToken={authToken}
                  onLogout={onLogout}
                  onNotify={showToast}
                />
                <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-0.5 min-w-0">
                      <h2 className="text-sm sm:text-base font-bold text-[#14181F]">
                        תצוגת לשוניות
                      </h2>
                      <p className="text-xs text-[#5B6472]">
                        בחר האם להציג את לשונית ״מגרש״ בסרגל הניווט לכלל המשתמשים. לקביעה קבועה לאחר פרסום, הוסף Secret בשם{' '}
                        <span dir="ltr" className="font-mono font-semibold text-[#14181F]">SHOW_COURT_TAB</span>{' '}
                        עם הערך <span dir="ltr" className="font-mono">false</span> או <span dir="ltr" className="font-mono">true</span>.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={showCourtTab}
                      aria-label="הצג לשונית מגרש"
                      disabled={isSavingUiSettings}
                      onClick={() => void handleToggleShowCourtTab(!showCourtTab)}
                      className="inline-flex items-center gap-3 shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] hover:bg-[#F3F1EC] transition-colors disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35"
                    >
                      <span className="text-xs sm:text-sm font-medium text-[#14181F] whitespace-nowrap">
                        {showCourtTab ? 'לשונית ״מגרש״ מוצגת' : 'לשונית ״מגרש״ מוסתרת'}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors ${
                          showCourtTab ? 'bg-[#14181F]' : 'bg-[#C7C2B8]'
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                            showCourtTab ? '-translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </section>
                <LocalUsersCard
                  availableTeams={allTeams}
                  authToken={authToken}
                  onNotify={showToast}
                  onSessionExpired={onLogout}
                />
                <StatsGoogleSheetsCard sheets={statsSheets} onNotify={showToast} />
                <SettingsView
                  connection={connection}
                  onUpdateConnection={handleUpdateConnection}
                  onClearConnection={handleClearConnection}
                  onLiveSync={handleLiveSync}
                  isSyncing={isSyncing}
                  syncError={syncError}
                  lastSyncedAt={lastSyncedAt}
                  dataSourceKind={dataSourceKind}
                  dataSourceLabel={dataSourceLabel}
                  importReport={importReport}
                  onApplyImportedData={handleApplyImportedData}
                  onLoadDemoData={handleLoadDemoData}
                  selectedTeam={selectedTeam}
                  activeLeague={league}
                  allPlayers={players}
                  rules={rules}
                  onUpdateRules={setRules}
                  onResetRules={() => {
                    setRules(DEFAULT_RULES);
                    showToast('info', 'חוקי הליגה אופסו לברירות המחדל.');
                  }}
                />
              </>
            ) : (
              <section className="max-w-md mx-auto bg-white border border-[#E4E1DA] rounded-xl p-6 text-center space-y-2">
                <h2 className="text-base font-bold text-[#14181F]">אין הרשאת גישה למסך ניהול</h2>
                <p className="text-sm text-[#5B6472]">
                  מסך זה זמין למשתמשי מנהל בלבד.
                </p>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Bottom Page Footer: Management entry & Build Version across all screens */}
      <footer className="relative z-10 border-t border-white/35 bg-white/35 backdrop-blur-xl">
        <div
          className={`mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 ${
            activeTab === 'generator' ? 'max-w-[1600px]' : 'max-w-7xl'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {!isDemoMode && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setIsDemoHelpOpen(false);
                    setIsDemoTourOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#14181F] bg-[#14181F] hover:bg-[#232933] text-xs sm:text-sm font-medium text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Compass className="w-4 h-4 text-[#D94E1F] shrink-0" />
                  <span>סיור</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsDemoTourOpen(false);
                    setIsDemoHelpOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] hover:border-[#D5D1C8] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <HelpCircle className="w-4 h-4 text-[#5B6472] shrink-0" />
                  <span>עזרה</span>
                </button>
              </>
            )}

            {user.role === 'admin' && (
              <button
                type="button"
                onClick={() =>
                  setActiveTab((prev) => (prev === 'settings' ? 'roster' : 'settings'))
                }
                aria-pressed={activeTab === 'settings'}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg border text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                  activeTab === 'settings'
                    ? 'bg-[#14181F] border-[#14181F] text-white'
                    : 'bg-white border-[#E4E1DA] text-[#232933] hover:bg-[#FAF9F7] hover:border-[#D5D1C8]'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span>{activeTab === 'settings' ? 'ניהול (חזרה לסגל)' : 'ניהול'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#5B6472] hover:text-[#14181F] hover:bg-[#FAF9F7] hover:border-[#D5D1C8] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>
                {isDemoMode
                  ? 'התנתקות ממצב הדגמה'
                  : `התנתקות (${user.role === 'admin' ? 'מנהל' : user.role === 'coach' ? 'מאמן' : 'צופה'})`}
              </span>
            </button>
          </div>

          <span className="text-xs text-[#5B6472]">
            מזהה גרסה:{' '}
            <span dir="ltr" className="font-mono tabular-nums text-[#14181F] font-medium">
              {__APP_VERSION__}
            </span>
          </span>
        </div>
      </footer>

      <DemoHelpModal
        open={isDemoHelpOpen}
        isDemo={isDemoMode}
        showCourtTab={showCourtTab}
        onStartTour={() => {
          setIsDemoHelpOpen(false);
          setIsDemoTourOpen(true);
        }}
        onClose={() => setIsDemoHelpOpen(false)}
      />
      <DemoGuidedTour
        open={isDemoTourOpen}
        isDemo={isDemoMode}
        showCourtTab={showCourtTab}
        activeTab={activeTab}
        onNavigateTab={setActiveTab}
        onClose={() => setIsDemoTourOpen(false)}
      />

      {!isDemoMode && <PendingSheetMutationDialog sheets={statsSheets} />}
    </div>
  );
}

export default function App() {
  // Keep session Bearer token strictly in React memory (never localStorage/sessionStorage)
  const [authState, setAuthState] = useState<{ token: string; user: AuthUser } | null>(null);

  const handleLogout = useCallback(async () => {
    const token = authState?.token;
    setAuthState(null);
    try {
      const headers: Record<string, string> = {
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      await Promise.allSettled([
        fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
        }),
        googleSignOut(),
      ]);
    } catch {
      // Session cleared client-side regardless of network failure
    }
  }, [authState?.token]);

  if (!authState) {
    return (
      <AppAuthGate
        onAuthenticated={(token, user) => setAuthState({ token, user })}
      />
    );
  }

  return (
    <AuthenticatedApp
      authToken={authState.token}
      user={authState.user}
      onLogout={handleLogout}
    />
  );
}
