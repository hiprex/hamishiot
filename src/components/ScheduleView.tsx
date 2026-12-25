import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarDays,
  MapPin,
  Navigation,
  Trophy,
} from 'lucide-react';
import {
  GameStatEntry,
  LogligGame,
  LogligGameResult,
  LogligScheduleResponse,
  LogligTeamMapping,
  ParsedScoresheetDraft,
  Player,
  StatsGameFocusRequest,
} from '../types/basketball';
import { LOGLIG_TEAM_MAPPINGS, resolveLogligMappingForTeam } from '../utils/logligMapping';
import { getDemoScheduleResponse, resolveDemoMappingForTeam } from '../data/demoFullDataset';
import { findLogligResultForFocus } from '../utils/logligSync';
import { findMatchingGameForFocus } from '../utils/statsMatching';
import { CupBracketSection } from './CupBracketSection';
import { GameStatsModal } from './GameStatsModal';
import { OpponentStatsModal } from './OpponentStatsModal';
import { ScoresheetScannerModal } from './ScoresheetScannerModal';
import { CalendarSubscriptionModal } from './CalendarSubscriptionModal';
import type { UserRole } from './AppAuthGate';

type ScheduleFilter = 'all' | 'upcoming' | 'finished' | 'cup';

interface ScheduleViewProps {
  authToken: string;
  userRole: UserRole;
  isDemo?: boolean;
  teams: string[];
  selectedTeam: string;
  teamPlayers: Player[];
  rosterPlayers?: Player[];
  statsGames: GameStatEntry[];
  statsLoaded: boolean;
  logligResults?: LogligGameResult[];
  onRefreshStats: () => Promise<void>;
  onSaveStatsGame: (game: GameStatEntry) => Promise<void>;
  onDeleteStatsGame: (game: GameStatEntry) => Promise<void>;
  onSelectTeam: (team: string) => void;
  onSessionExpired: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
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

function getTodayDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

function toComparableDateKey(dateStr: string): string | null {
  const m = dateStr.trim().match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (!m) return null;
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  return `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function getOpponentName(game: LogligGame): string {
  return game.isHome ? game.guestTeamName : game.homeTeamName;
}

function getOpponentTeamId(game: LogligGame): number | null {
  return game.isHome ? game.guestTeamId : game.homeTeamId;
}

function formatScorePair(game: LogligGame): string {
  if (game.homeScore === null || game.guestScore === null) return '—';
  const myScore = game.isHome ? game.homeScore : game.guestScore;
  const oppScore = game.isHome ? game.guestScore : game.homeScore;
  return `${myScore} - ${oppScore}`;
}

function formatResultLabel(result: LogligGame['teamResult']): string {
  if (result === 'W') return 'ניצחון';
  if (result === 'L') return 'הפסד';
  if (result === 'D') return 'תיקו';
  return 'טרם שוחק';
}

export function ScheduleView({
  authToken,
  userRole,
  isDemo = false,
  teams,
  selectedTeam,
  teamPlayers,
  rosterPlayers = [],
  statsGames,
  statsLoaded,
  logligResults = [],
  onRefreshStats,
  onSaveStatsGame,
  onDeleteStatsGame,
  onSelectTeam,
  onSessionExpired,
  onNotify,
}: ScheduleViewProps) {
  const mapping: LogligTeamMapping | null = useMemo(
    () =>
      isDemo
        ? resolveDemoMappingForTeam(selectedTeam)
        : resolveLogligMappingForTeam(selectedTeam),
    [isDemo, selectedTeam]
  );

  const [cacheByKey, setCacheByKey] = useState<Record<string, LogligScheduleResponse>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<ScheduleFilter>('all');

  const [activeStatsOverlay, setActiveStatsOverlay] = useState<{
    request: Omit<StatsGameFocusRequest, 'nonce'>;
    venue?: string;
    logligGame: LogligGame;
  } | null>(null);
  const [opponentModalTarget, setOpponentModalTarget] = useState<{
    teamId: number;
    teamName: string;
    leagueId: number;
    seasonId: number;
    unionId: number;
  } | null>(null);
  const [isDeletingGame, setIsDeletingGame] = useState(false);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [scannerModalState, setScannerModalState] = useState<{
    open: boolean;
    editingGame: GameStatEntry | null;
    prefillDraft?: Partial<ParsedScoresheetDraft> | null;
  }>({ open: false, editingGame: null, prefillDraft: null });

  const mappingKey = mapping ? `${mapping.teamId}:${mapping.leagueId}:${mapping.seasonId}` : null;
  const scheduleData = mappingKey ? cacheByKey[mappingKey] ?? null : null;
  const isLoading = Boolean(mappingKey && loadingKey === mappingKey);

  const fetchSchedule = useCallback(
    async (target: LogligTeamMapping, force = false) => {
      const key = `${target.teamId}:${target.leagueId}:${target.seasonId}`;
      if (!force && cacheByKey[key]) return;

      if (isDemo) {
        setErrorMsg(null);
        setCacheByKey((prev) => ({
          ...prev,
          [key]: getDemoScheduleResponse(target),
        }));
        return;
      }

      setLoadingKey(key);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          teamId: String(target.teamId),
          leagueId: String(target.leagueId),
          seasonId: String(target.seasonId),
          unionId: String(target.unionId),
        });
        const res = await fetch(`/api/loglig/schedule?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers: buildAuthHeaders(authToken),
        });

        if (res.status === 401) {
          onSessionExpired();
          return;
        }

        const data = (await res.json().catch(() => ({}))) as LogligScheduleResponse;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'לא ניתן לטעון את לוח המשחקים מ-Loglig.');
        }

        setCacheByKey((prev) => ({ ...prev, [key]: data }));
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'שגיאה בטעינת לוח המשחקים מ-Loglig.'
        );
      } finally {
        setLoadingKey((cur) => (cur === key ? null : cur));
      }
    },
    [authToken, cacheByKey, isDemo, onSessionExpired]
  );

  useEffect(() => {
    if (!mapping) {
      setErrorMsg(null);
      return;
    }
    void fetchSchedule(mapping, false);
  }, [mapping, fetchSchedule]);

  useEffect(() => {
    if (isDemo) return;
    void onRefreshStats();
  }, [isDemo, onRefreshStats]);

  const games = useMemo(() => scheduleData?.games ?? [], [scheduleData]);

  const chronologicalGames = useMemo(
    () => [...games].sort((a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0)),
    [games]
  );

  const buildFocusRequestForGame = useCallback(
    (game: LogligGame): Omit<StatsGameFocusRequest, 'nonce'> => {
      const stageDigits = game.isCup ? null : game.stage.match(/\d+/);
      const idxInSchedule = chronologicalGames.findIndex(
        (g) =>
          (g.gameId && game.gameId && g.gameId === game.gameId) ||
          (g.dateStr === game.dateStr && getOpponentName(g) === getOpponentName(game))
      );
      const roundHint = game.isCup
        ? null
        : stageDigits
          ? Number(stageDigits[0])
          : idxInSchedule >= 0
            ? idxInSchedule + 1
            : null;

      const ourScore =
        game.homeScore !== null && game.guestScore !== null
          ? game.isHome
            ? game.homeScore
            : game.guestScore
          : null;
      const opponentScore =
        game.homeScore !== null && game.guestScore !== null
          ? game.isHome
            ? game.guestScore
            : game.homeScore
          : null;

      return {
        logligGameId: game.gameId ?? null,
        team: selectedTeam,
        dateStr: game.dateStr,
        opponent: getOpponentName(game),
        isHome: game.isHome,
        ourScore,
        opponentScore,
        roundHint,
      };
    },
    [chronologicalGames, selectedTeam]
  );

  const todayDateKey = useMemo(() => getTodayDateKey(), []);

  const hasUploadedScoresheet = useCallback(
    (game: LogligGame): boolean => {
      const req = buildFocusRequestForGame(game);
      return Boolean(findMatchingGameForFocus(statsGames, req));
    },
    [buildFocusRequestForGame, statsGames]
  );

  const canOpenStatsForGame = useCallback(
    (game: LogligGame, hasForm: boolean): boolean => {
      if (
        game.isFinished ||
        (game.homeScore !== null && game.guestScore !== null) ||
        hasForm
      ) {
        return true;
      }
      const dateKey = toComparableDateKey(game.dateStr);
      if (dateKey !== null) {
        return dateKey <= todayDateKey;
      }
      return game.isoTimestamp !== null && game.isoTimestamp <= Date.now();
    },
    [todayDateKey]
  );

  const handleOpenGameStats = (game: LogligGame) => {
    setActiveStatsOverlay({
      request: buildFocusRequestForGame(game),
      venue: game.venue || undefined,
      logligGame: game,
    });
  };

  const handleOpenOpponentStats = (game: LogligGame) => {
    const oppId = getOpponentTeamId(game);
    if (!oppId || !mapping) return;
    setOpponentModalTarget({
      teamId: oppId,
      teamName: getOpponentName(game),
      leagueId: game.leagueId ?? mapping.leagueId,
      seasonId: mapping.seasonId,
      unionId: mapping.unionId,
    });
  };

  const activeOverlayGame = useMemo(() => {
    if (!activeStatsOverlay) return null;
    return findMatchingGameForFocus(statsGames, activeStatsOverlay.request);
  }, [activeStatsOverlay, statsGames]);

  const teamStatsGames = useMemo(
    () => statsGames.filter((g) => g.team.trim() === selectedTeam.trim()),
    [statsGames, selectedTeam]
  );

  const nextRoundSuggestion = useMemo(() => {
    if (teamStatsGames.length === 0) return 1;
    return Math.max(...teamStatsGames.map((g) => g.round)) + 1;
  }, [teamStatsGames]);

  const handleDeleteStatsGame = async (game: GameStatEntry) => {
    setIsDeletingGame(true);
    try {
      await onDeleteStatsGame(game);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'שגיאה במחיקת המשחק.');
    } finally {
      setIsDeletingGame(false);
    }
  };

  const upcomingGames = useMemo(
    () =>
      games
        .filter((g) => !g.isFinished)
        .sort((a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0)),
    [games]
  );

  const finishedGames = useMemo(
    () =>
      games
        .filter((g) => g.isFinished)
        .sort((a, b) => (b.isoTimestamp ?? 0) - (a.isoTimestamp ?? 0)),
    [games]
  );

  const nextGame = upcomingGames[0] ?? null;

  const filteredGames = useMemo(() => {
    if (filter === 'upcoming') return upcomingGames;
    if (filter === 'finished') return finishedGames;
    // All games ordered chronologically with upcoming next games highlighted naturally
    return [...games].sort((a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0));
  }, [filter, games, upcomingGames, finishedGames]);

  const cupBracket = scheduleData?.cupBracket ?? null;
  const effectiveFilter: ScheduleFilter = filter === 'cup' && !cupBracket ? 'all' : filter;

  const filterOptions: Array<{
    id: ScheduleFilter;
    label: string;
    shortLabel: string;
    count?: number;
  }> = [
    { id: 'all', label: 'כל המשחקים', shortLabel: 'הכול', count: games.length },
    { id: 'upcoming', label: 'משחקים קרובים', shortLabel: 'קרובים', count: upcomingGames.length },
    { id: 'finished', label: 'הסתיימו', shortLabel: 'הסתיימו', count: finishedGames.length },
    ...(cupBracket ? [{ id: 'cup' as const, label: 'עץ הגביע', shortLabel: 'גביע' }] : []),
  ];

  return (
    <div data-tour="schedule-view" className="space-y-2.5 sm:space-y-3">
      {/* Team Selection Bar (single row, no count badges) */}
      <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-2 sm:p-3">
        <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2" role="group" aria-label="קבוצות">
          {teams.length === 0 ? (
            <span className="text-xs text-[#5B6472] py-2">אין קבוצות זמינות.</span>
          ) : (
            teams.map((t) => {
              const isActive = selectedTeam.trim() === t.trim();
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => onSelectTeam(t)}
                  aria-pressed={isActive}
                  className={`flex-1 sm:flex-none min-w-0 min-h-[40px] px-2 sm:px-4 py-2 rounded-lg border text-xs sm:text-sm font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35 ${
                    isActive
                      ? 'bg-[#14181F] border-[#14181F] text-white'
                      : 'bg-white border-[#E4E1DA] text-[#232933] hover:bg-[#FAF9F7] hover:border-[#D5D1C8]'
                  }`}
                >
                  <span className="truncate">{t}</span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Unmapped Team Empty State */}
      {!mapping ? (
        <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#F0EEE9] text-[#14181F] flex items-center justify-center mx-auto">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#14181F]">
              אין יומן Loglig מקושר לקבוצה &quot;{selectedTeam}&quot;
            </h2>
            <p className="text-sm text-[#5B6472] max-w-lg mx-auto">
              יומן המשחקים מ-Loglig מקושר לקבוצות הליגה הפעילות. בחר אחת מהקבוצות המקושרות כדי לצפות בלוח המשחקים שלה.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {LOGLIG_TEAM_MAPPINGS.map((m) => (
              <button
                key={m.teamId}
                type="button"
                onClick={() => onSelectTeam(m.appTeamName)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#14181F] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
              >
                {m.appTeamName}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm font-medium text-[#B91C1C]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchSchedule(mapping, true)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] whitespace-nowrap w-fit"
              >
                נסה שוב
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isLoading && !scheduleData ? (
            <div className="space-y-2.5 sm:space-y-3">
              <div className="bg-white border border-[#E4E1DA] rounded-xl overflow-hidden">
                <div className="h-11 bg-[#232933]" />
                {[0, 1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    className="h-14 border-b border-[#ECEAE4] last:border-b-0 px-4 flex items-center justify-between gap-4 animate-pulse"
                  >
                    <div className="h-3.5 w-28 bg-[#ECEAE4] rounded" />
                    <div className="h-3.5 w-44 bg-[#ECEAE4] rounded" />
                    <div className="h-3.5 w-24 bg-[#ECEAE4] rounded hidden sm:block" />
                    <div className="h-3.5 w-16 bg-[#ECEAE4] rounded" />
                  </div>
                ))}
              </div>
            </div>
          ) : scheduleData ? (
            <>
              {/* Next Upcoming Game Spotlight */}
              {nextGame && (
                <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B6472]">
                      <span className="text-sm font-bold text-[#15803D]">המשחק הקרוב</span>
                      {(nextGame.isCup ? nextGame.competitionName || nextGame.stage : nextGame.stage) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {nextGame.isCup && nextGame.competitionName
                              ? nextGame.stage
                                ? `${nextGame.competitionName} · ${nextGame.stage}`
                                : nextGame.competitionName
                              : nextGame.stage}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{nextGame.isHome ? 'משחק בית' : 'משחק חוץ'}</span>
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#14181F] text-balance flex flex-wrap items-center gap-2">
                      {nextGame.isCup && (
                        <span
                          title={nextGame.competitionName || 'משחק גביע'}
                          className="inline-flex shrink-0"
                        >
                          <Trophy className="w-5 h-5 text-[#D94E1F]" aria-label="משחק גביע" />
                        </span>
                      )}
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {!nextGame.isHome && nextGame.homeTeamId ? (
                          <button
                            type="button"
                            onClick={() => handleOpenOpponentStats(nextGame)}
                            title={`סטטיסטיקת ${nextGame.homeTeamName}`}
                            className="px-2.5 py-0.5 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] shadow-[0_1px_2px_rgba(20,24,31,0.03)] transition-colors inline-flex items-center text-start cursor-pointer"
                          >
                            {nextGame.homeTeamName}
                          </button>
                        ) : (
                          <span>{nextGame.homeTeamName}</span>
                        )}
                        <span aria-hidden="true">—</span>
                        {nextGame.isHome && nextGame.guestTeamId ? (
                          <button
                            type="button"
                            onClick={() => handleOpenOpponentStats(nextGame)}
                            title={`סטטיסטיקת ${nextGame.guestTeamName}`}
                            className="px-2.5 py-0.5 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] shadow-[0_1px_2px_rgba(20,24,31,0.03)] transition-colors inline-flex items-center text-start cursor-pointer"
                          >
                            {nextGame.guestTeamName}
                          </button>
                        ) : (
                          <span>{nextGame.guestTeamName}</span>
                        )}
                      </span>
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#232933]">
                      <span className="font-mono tabular-nums font-medium">
                        {nextGame.dayOfWeekHe ? `${nextGame.dayOfWeekHe}, ` : ''}
                        {nextGame.dateStr}
                        {nextGame.timeStr ? ` · ${nextGame.timeStr}` : ''}
                      </span>
                      {nextGame.venue && (
                        <>
                          <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                          <span className="inline-flex items-center gap-1 text-[#5B6472]">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>{nextGame.venue}</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {nextGame.wazeQuery && (
                    <a
                      href={`https://waze.com/ul?q=${encodeURIComponent(nextGame.wazeQuery)}&navigate=yes`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] hover:bg-[#ECEAE4] text-sm font-medium text-[#14181F] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 w-fit"
                    >
                      <Navigation className="w-4 h-4 text-[#D94E1F]" />
                      <span>ניווט לאולם</span>
                    </a>
                  )}
                </section>
              )}

              {/* Filter Tabs & Subscription Trigger */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex sm:inline-flex items-center gap-0.5 sm:gap-1 p-1 bg-[#ECEAE4] rounded-lg w-full sm:w-fit">
                  {filterOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFilter(opt.id)}
                      aria-label={opt.label}
                      className={`flex-1 sm:flex-none min-w-0 min-h-[36px] px-1.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1 sm:gap-1.5 ${
                        effectiveFilter === opt.id
                          ? 'bg-white text-[#14181F] font-semibold shadow-[0_1px_2px_rgba(20,24,31,0.06)]'
                          : 'text-[#5B6472] hover:text-[#14181F]'
                      }`}
                    >
                      {opt.id === 'cup' && (
                        <Trophy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#D94E1F] shrink-0" />
                      )}
                      <span className="sm:hidden">{opt.shortLabel}</span>
                      <span className="hidden sm:inline">{opt.label}</span>
                      {typeof opt.count === 'number' && (
                        <span className="font-mono tabular-nums text-[10px] sm:text-xs text-[#5B6472]">
                          {opt.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 ms-auto sm:ms-0">
                  <button
                    type="button"
                    data-tour="schedule-calendar"
                    onClick={() => setShowCalendarModal(true)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-semibold text-[#14181F] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                    title="סנכרון ליומן Google קיים או מנוי חי"
                  >
                    <CalendarDays className="w-3.5 h-3.5 text-[#D94E1F]" />
                    <span>סנכרון ליומן</span>
                  </button>
                </div>
              </div>

              {/* Games List / Table (hidden when viewing Cup Bracket exclusively) */}
              {effectiveFilter !== 'cup' && (filteredGames.length === 0 ? (
                <div className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-8 text-center space-y-2">
                  <p className="text-base font-bold text-[#14181F]">
                    לא נמצאו משחקים בסינון הנוכחי
                  </p>
                  <p className="text-sm text-[#5B6472]">
                    נסה להחליף לסינון &quot;כל המשחקים&quot; או לרענן את הנתונים מול Loglig.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
                    <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-3">
                      <h2 className="text-sm font-bold tracking-tight">
                        יומן משחקים — {selectedTeam}
                      </h2>
                      <span className="font-mono tabular-nums text-xs text-white/80">
                        {filteredGames.length} משחקים
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full table-fixed text-sm border-collapse">
                        <colgroup>
                          <col className="w-[108px] lg:w-[138px]" />
                          <col className="w-[27%] lg:w-[26%]" />
                          <col className="w-[54px] lg:w-[68px]" />
                          <col />
                          <col className="w-[74px] lg:w-[96px]" />
                          <col className="w-[112px] lg:w-[184px]" />
                        </colgroup>
                        <thead>
                          <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] text-[11px] lg:text-xs font-semibold">
                            <th className="py-2.5 px-2 lg:px-3 text-start">מועד</th>
                            <th className="py-2.5 px-2 lg:px-3 text-start">יריבה</th>
                            <th className="py-2.5 px-1.5 lg:px-2 text-center whitespace-nowrap">בית/חוץ</th>
                            <th className="py-2.5 px-2 lg:px-3 text-start">אולם</th>
                            <th className="py-2.5 px-2 lg:px-3 text-end">תוצאה</th>
                            <th className="py-2.5 px-2 lg:px-3 text-center">נתוני משחק</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredGames.map((game, idx) => {
                            const opponent = getOpponentName(game);
                            const isNext = nextGame?.gameId && nextGame.gameId === game.gameId;
                            const hasForm = hasUploadedScoresheet(game);
                            const canOpenStats = canOpenStatsForGame(game, hasForm);
                            const missingForm = canOpenStats && statsLoaded && !hasForm;
                            return (
                              <tr
                                key={game.gameId ?? `${game.dateStr}-${idx}`}
                                className={`border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] transition-colors hover:bg-[#F3F1EC] ${
                                  isNext ? 'bg-[#FDF2EE]/45' : ''
                                }`}
                              >
                                <td className="py-2.5 lg:py-3 px-2 lg:px-3 align-middle">
                                  <div className="font-mono tabular-nums text-[11px] lg:text-xs font-semibold text-[#14181F] leading-tight">
                                    <span>{game.dateStr}</span>
                                    {game.timeStr && (
                                      <span className="block lg:inline text-[#5B6472] lg:text-[#14181F]">
                                        <span className="hidden lg:inline"> · </span>
                                        {game.timeStr}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#5B6472] mt-0.5 truncate">
                                    {game.dayOfWeekHe || game.stage}
                                    {isNext && ' · הבא'}
                                  </div>
                                </td>

                                <td className="py-2.5 lg:py-3 px-2 lg:px-3 font-semibold text-[#14181F] min-w-0 align-middle">
                                  {getOpponentTeamId(game) ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOpponentStats(game)}
                                      title={`צפה בסטטיסטיקת ${opponent}`}
                                      className="min-h-[34px] max-w-full px-2 lg:px-3 py-1 rounded-lg border border-[#E4E1DA] bg-white text-xs lg:text-sm font-semibold text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] shadow-[0_1px_2px_rgba(20,24,31,0.03)] transition-colors inline-flex items-center gap-1.5 text-start cursor-pointer"
                                    >
                                      {game.isCup && (
                                        <span
                                          title={game.competitionName || 'משחק גביע'}
                                          className="inline-flex shrink-0"
                                        >
                                          <Trophy
                                            className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#D94E1F]"
                                            aria-label="משחק גביע"
                                          />
                                        </span>
                                      )}
                                      <span className="truncate">{opponent}</span>
                                    </button>
                                  ) : (
                                    <div className="flex items-center gap-1.5 max-w-full min-w-0 text-xs lg:text-sm">
                                      {game.isCup && (
                                        <span
                                          title={game.competitionName || 'משחק גביע'}
                                          className="inline-flex shrink-0"
                                        >
                                          <Trophy
                                            className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-[#D94E1F]"
                                            aria-label="משחק גביע"
                                          />
                                        </span>
                                      )}
                                      <span className="truncate">{opponent}</span>
                                    </div>
                                  )}
                                  <div className="text-[11px] font-normal text-[#5B6472] mt-1 truncate">
                                    {game.isCup && game.competitionName
                                      ? game.stage
                                        ? `${game.competitionName} · ${game.stage}`
                                        : game.competitionName
                                      : game.stage}
                                  </div>
                                </td>

                                <td className="py-2.5 lg:py-3 px-1.5 lg:px-2 text-center text-xs font-medium text-[#5B6472] whitespace-nowrap align-middle">
                                  {game.isHome ? 'בית' : 'חוץ'}
                                </td>

                                <td className="py-2.5 lg:py-3 px-2 lg:px-3 text-xs text-[#232933] min-w-0 align-middle">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span className="truncate flex-1 min-w-0" title={game.venue || undefined}>
                                      {game.venue || '—'}
                                    </span>
                                    {game.wazeQuery && (
                                      <a
                                        href={`https://waze.com/ul?q=${encodeURIComponent(game.wazeQuery)}&navigate=yes`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="ניווט ב-Waze"
                                        aria-label={`ניווט ב-Waze אל ${game.venue}`}
                                        className="p-1 rounded text-[#5B6472] hover:text-[#D94E1F] hover:bg-[#ECEAE4] shrink-0"
                                      >
                                        <Navigation className="w-3.5 h-3.5" />
                                      </a>
                                    )}
                                  </div>
                                </td>

                                <td className="py-2.5 lg:py-3 px-2 lg:px-3 text-end whitespace-nowrap align-middle">
                                  {game.isFinished ? (
                                    <div>
                                      <div className="font-mono tabular-nums text-xs lg:text-sm font-bold text-[#14181F]">
                                        {formatScorePair(game)}
                                      </div>
                                      <div
                                        className={`text-[11px] font-semibold ${
                                          game.teamResult === 'W'
                                            ? 'text-[#15803D]'
                                            : game.teamResult === 'L'
                                            ? 'text-[#B91C1C]'
                                            : 'text-[#5B6472]'
                                        }`}
                                      >
                                        {formatResultLabel(game.teamResult)}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] lg:text-xs text-[#5B6472]">{game.status}</span>
                                  )}
                                </td>

                                <td className="py-2.5 lg:py-3 px-2 lg:px-3 text-center align-middle">
                                  <div className="flex flex-col items-center gap-0.5">
                                    <button
                                      type="button"
                                      disabled={!canOpenStats}
                                      onClick={() => {
                                        if (canOpenStats) handleOpenGameStats(game);
                                      }}
                                      title={
                                        !canOpenStats
                                          ? 'משחק עתידי — הסטטיסטיקה תהיה זמינה לאחר תחילת המשחק'
                                          : missingForm
                                            ? 'צפה בנתוני Loglig (טרם עלה טופס משחק)'
                                            : 'צפה בסטטיסטיקת המשחק'
                                      }
                                      className={`min-h-[34px] px-2.5 lg:px-3 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                                        !canOpenStats
                                          ? 'border-[#E4E1DA] bg-[#F3F1EC] text-[#9AA2AE] opacity-60 cursor-not-allowed'
                                          : missingForm
                                            ? 'border-[#D94E1F]/45 bg-[#FDF2EE] text-[#14181F] hover:bg-[#FCE6DE]'
                                            : 'border-[#E4E1DA] bg-white text-[#14181F] hover:bg-[#FAF9F7]'
                                      }`}
                                    >
                                      {missingForm && (
                                        <span
                                          aria-hidden="true"
                                          className="w-2 h-2 rounded-full bg-[#D94E1F] shrink-0"
                                        />
                                      )}
                                      <span>סטטיסטיקה</span>
                                      {missingForm && (
                                        <span className="hidden lg:inline text-[11px] font-semibold text-[#D94E1F]">
                                          · טרם עלה טופס
                                        </span>
                                      )}
                                    </button>
                                    {missingForm && (
                                      <span className="lg:hidden text-[10px] font-semibold text-[#D94E1F] whitespace-nowrap">
                                        טרם עלה טופס
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile Touch List */}
                  <div className="md:hidden bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
                    <div className="bg-[#232933] text-white px-4 py-2.5 flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold tracking-tight truncate">
                        יומן משחקים — {selectedTeam}
                      </h2>
                      <span className="font-mono tabular-nums text-xs text-white/80 shrink-0">
                        {filteredGames.length}
                      </span>
                    </div>
                    <div>
                      {filteredGames.map((game, idx) => {
                        const opponent = getOpponentName(game);
                        const isNext = nextGame?.gameId && nextGame.gameId === game.gameId;
                        const hasForm = hasUploadedScoresheet(game);
                        const canOpenStats = canOpenStatsForGame(game, hasForm);
                        const missingForm = canOpenStats && statsLoaded && !hasForm;
                        return (
                          <div
                            key={game.gameId ?? `${game.dateStr}-${idx}`}
                            className={`px-3.5 py-3 border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] space-y-2 ${
                              isNext ? 'bg-[#FDF2EE]/45' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[11px] text-[#5B6472] font-mono tabular-nums">
                                  {game.dayOfWeekHe ? `${game.dayOfWeekHe} · ` : ''}
                                  {game.dateStr}
                                  {game.timeStr ? ` · ${game.timeStr}` : ''}
                                  {' · '}
                                  <span className="font-sans">{game.isHome ? 'בית' : 'חוץ'}</span>
                                </div>
                                <div className="mt-1 min-w-0">
                                  {getOpponentTeamId(game) ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOpponentStats(game)}
                                      title={`צפה בסטטיסטיקת ${opponent}`}
                                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#E4E1DA] bg-white text-xs font-bold text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] shadow-[0_1px_2px_rgba(20,24,31,0.03)] transition-colors inline-flex items-center gap-1.5 max-w-full text-start cursor-pointer"
                                    >
                                      {game.isCup && (
                                        <span
                                          title={game.competitionName || 'משחק גביע'}
                                          className="inline-flex shrink-0"
                                        >
                                          <Trophy
                                            className="w-3.5 h-3.5 text-[#D94E1F]"
                                            aria-label="משחק גביע"
                                          />
                                        </span>
                                      )}
                                      <span className="truncate">{opponent}</span>
                                    </button>
                                  ) : (
                                    <div className="font-bold text-sm text-[#14181F] flex items-center gap-1.5 min-w-0">
                                      {game.isCup && (
                                        <span
                                          title={game.competitionName || 'משחק גביע'}
                                          className="inline-flex shrink-0"
                                        >
                                          <Trophy
                                            className="w-3.5 h-3.5 text-[#D94E1F]"
                                            aria-label="משחק גביע"
                                          />
                                        </span>
                                      )}
                                      <span className="truncate">{opponent}</span>
                                    </div>
                                  )}
                                </div>
                                {game.isCup && (game.competitionName || game.stage) && (
                                  <div className="text-[11px] text-[#5B6472] mt-0.5 truncate">
                                    {game.competitionName
                                      ? game.stage
                                        ? `${game.competitionName} · ${game.stage}`
                                        : game.competitionName
                                      : game.stage}
                                  </div>
                                )}
                              </div>

                              <div className="text-end shrink-0">
                                {game.isFinished ? (
                                  <div>
                                    <div className="font-mono tabular-nums text-sm font-bold text-[#14181F]">
                                      {formatScorePair(game)}
                                    </div>
                                    <div
                                      className={`text-[11px] font-semibold ${
                                        game.teamResult === 'W'
                                          ? 'text-[#15803D]'
                                          : game.teamResult === 'L'
                                          ? 'text-[#B91C1C]'
                                          : 'text-[#5B6472]'
                                      }`}
                                    >
                                      {formatResultLabel(game.teamResult)}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs font-medium text-[#D94E1F]">
                                    {isNext ? 'הבא' : game.status}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                              <span className="truncate">{game.venue || '—'}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                {game.wazeQuery && (
                                  <a
                                    href={`https://waze.com/ul?q=${encodeURIComponent(game.wazeQuery)}&navigate=yes`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] inline-flex items-center gap-1"
                                  >
                                    <Navigation className="w-3 h-3 text-[#D94E1F]" />
                                    <span>ניווט</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  disabled={!canOpenStats}
                                  onClick={() => {
                                    if (canOpenStats) handleOpenGameStats(game);
                                  }}
                                  title={
                                    !canOpenStats
                                      ? 'משחק עתידי — הסטטיסטיקה תהיה זמינה לאחר תחילת המשחק'
                                      : missingForm
                                        ? 'צפה בנתוני Loglig (טרם עלה טופס משחק)'
                                        : 'צפה בסטטיסטיקת המשחק'
                                  }
                                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                                    !canOpenStats
                                      ? 'border border-[#E4E1DA] bg-[#F3F1EC] text-[#9AA2AE] opacity-60 cursor-not-allowed'
                                      : missingForm
                                        ? 'border border-[#D94E1F]/45 bg-[#FDF2EE] text-[#14181F]'
                                        : 'bg-[#14181F] text-white'
                                  }`}
                                >
                                  {missingForm && (
                                    <span
                                      aria-hidden="true"
                                      className="w-2 h-2 rounded-full bg-[#D94E1F] shrink-0"
                                    />
                                  )}
                                  <span>סטטיסטיקה</span>
                                  {missingForm && (
                                    <span className="text-[11px] font-semibold text-[#D94E1F]">
                                      · טרם עלה טופס
                                    </span>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ))}

              {/* Cup Bracket Tree (visible in both 'all' and 'cup' views) */}
              {cupBracket && (effectiveFilter === 'all' || effectiveFilter === 'cup') && (
                <CupBracketSection
                  bracket={cupBracket}
                  teamId={mapping.teamId}
                  teamName={selectedTeam}
                  onSelectOpponent={(opp) =>
                    setOpponentModalTarget({
                      teamId: opp.teamId,
                      teamName: opp.teamName,
                      leagueId: mapping.leagueId,
                      seasonId: mapping.seasonId,
                      unionId: mapping.unionId,
                    })
                  }
                />
              )}
            </>
          ) : null}
        </>
      )}
      {activeStatsOverlay && (
        <GameStatsModal
          authToken={authToken}
          isDemo={isDemo}
          selectedTeam={selectedTeam}
          request={activeStatsOverlay.request}
          venue={activeStatsOverlay.venue}
          game={activeOverlayGame}
          logligGame={activeStatsOverlay.logligGame}
          logligMapping={mapping}
          logligResult={
            activeStatsOverlay.logligGame.isCup
              ? null
              : findLogligResultForFocus(logligResults, activeStatsOverlay.request)
          }
          userRole={userRole}
          isDeleting={isDeletingGame}
          onSessionExpired={onSessionExpired}
          onClose={() => setActiveStatsOverlay(null)}
          onManualNew={() => {
            if (userRole === 'viewer') return;
            const logligMatch = activeStatsOverlay.logligGame.isCup
              ? null
              : findLogligResultForFocus(logligResults, activeStatsOverlay.request);
            setScannerModalState({
              open: true,
              editingGame: null,
              prefillDraft: {
                logligGameId:
                  logligMatch?.gameId ?? activeStatsOverlay.request.logligGameId ?? null,
                round: activeStatsOverlay.request.roundHint ?? nextRoundSuggestion,
                dateStr: activeStatsOverlay.request.dateStr,
                opponent: activeStatsOverlay.request.opponent,
                isHome: activeStatsOverlay.request.isHome,
                ourScore:
                  logligMatch?.ourScore ?? activeStatsOverlay.request.ourScore ?? 0,
                opponentScore:
                  logligMatch?.opponentScore ?? activeStatsOverlay.request.opponentScore ?? 0,
                quarters: logligMatch?.quarters.map((q) => ({ ...q })),
              },
            });
          }}
          onEditGame={(g) => {
            if (userRole !== 'admin') return;
            setScannerModalState({
              open: true,
              editingGame: g,
              prefillDraft: null,
            });
          }}
          onDeleteGame={async (g) => {
            if (userRole !== 'admin') return;
            await handleDeleteStatsGame(g);
          }}
        />
      )}

      {opponentModalTarget && (
        <OpponentStatsModal
          authToken={authToken}
          isDemo={isDemo}
          teamId={opponentModalTarget.teamId}
          teamName={opponentModalTarget.teamName}
          leagueId={opponentModalTarget.leagueId}
          seasonId={opponentModalTarget.seasonId}
          unionId={opponentModalTarget.unionId}
          ourTeamName={selectedTeam}
          ourLogligTeamId={mapping?.teamId ?? null}
          statsGames={statsGames}
          rosterPlayers={rosterPlayers}
          onSessionExpired={onSessionExpired}
          onClose={() => setOpponentModalTarget(null)}
        />
      )}

      {scannerModalState.open && (
        <ScoresheetScannerModal
          selectedTeam={selectedTeam}
          teamPlayers={teamPlayers}
          nextRoundSuggestion={nextRoundSuggestion}
          initialGame={scannerModalState.editingGame}
          prefillDraft={scannerModalState.prefillDraft}
          onClose={() =>
            setScannerModalState({
              open: false,
              editingGame: null,
              prefillDraft: null,
            })
          }
          onSaveGame={onSaveStatsGame}
        />
      )}

      {showCalendarModal && (
        <CalendarSubscriptionModal
          open={showCalendarModal}
          initialTeamName={selectedTeam}
          activeTeamName={selectedTeam}
          activeTeamGames={games}
          isLoadingGames={isLoading}
          isDemo={isDemo}
          onSelectTeam={onSelectTeam}
          onClose={() => setShowCalendarModal(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
