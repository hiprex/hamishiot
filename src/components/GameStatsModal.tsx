import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardList,
  Edit3,
  Plus,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  GameQuarterScore,
  GameStatEntry,
  GameTeamBreakdown,
  LogligGame,
  LogligGameDetail,
  LogligGameResult,
  LogligTeamMapping,
  StatsGameFocusRequest,
} from '../types/basketball';
import { normalizeLogligDetailQuarters } from '../utils/logligSync';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import { getDemoLogligGameDetail } from '../data/demoFullDataset';
import type { UserRole } from './AppAuthGate';

export interface ExternalSheetGameSummary {
  oursStats: GameTeamBreakdown;
  opponentStats: GameTeamBreakdown;
  quarters: GameQuarterScore[];
  hasShooting: boolean;
  hasFouls: boolean;
  hasTimeouts: boolean;
}

interface GameStatsModalProps {
  authToken?: string;
  isDemo?: boolean;
  selectedTeam: string;
  request: Omit<StatsGameFocusRequest, 'nonce'>;
  venue?: string;
  game: GameStatEntry | null;
  logligGame?: LogligGame | null;
  logligMapping?: LogligTeamMapping | null;
  logligResult?: LogligGameResult | null;
  externalSheetSummary?: ExternalSheetGameSummary | null;
  userRole?: UserRole;
  isDeleting?: boolean;
  isExternalTeam?: boolean;
  onSessionExpired?: () => void;
  onBack?: () => void;
  onClose: () => void;
  onManualNew: () => void;
  onEditGame: (game: GameStatEntry) => void;
  onDeleteGame: (game: GameStatEntry) => Promise<void>;
}

type BoxSortField =
  | 'points'
  | 'jersey'
  | 'name'
  | 'classification'
  | 'twoPointers'
  | 'threePointers'
  | 'freeThrows'
  | 'fouls';

function fmtPct(part: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((part / total) * 100)}%`;
}

function fmtDiff(val: number): string {
  if (val > 0) return `+${val}`;
  if (val < 0) return `−${Math.abs(val)}`;
  return '0';
}

export function GameStatsModal({
  authToken = '',
  isDemo = false,
  selectedTeam,
  request,
  venue,
  game,
  logligGame = null,
  logligMapping = null,
  logligResult = null,
  externalSheetSummary = null,
  userRole = 'viewer',
  isDeleting = false,
  isExternalTeam = false,
  onSessionExpired,
  onBack,
  onClose,
  onManualNew,
  onEditGame,
  onDeleteGame,
}: GameStatsModalProps) {
  const canAddGame = userRole === 'admin' || userRole === 'coach';
  const canEditOrDelete = userRole === 'admin';
  const [sortField, setSortField] = useState<BoxSortField>('points');
  const [sortAsc, setSortAsc] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [logligDetail, setLogligDetail] = useState<LogligGameDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Lock background page scroll cleanly with ref-counting while overlay modal is mounted
  useBodyScrollLock(true);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) {
        if (confirmDeleteOpen) {
          setConfirmDeleteOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmDeleteOpen, isDeleting, onClose]);

  const detailGameId = logligGame?.gameId ?? request.logligGameId ?? null;
  const detailLeagueId =
    logligGame?.leagueId ?? logligMapping?.leagueId ?? logligResult?.leagueId ?? null;
  const detailHomeTeamId = logligGame?.homeTeamId ?? null;
  const detailGuestTeamId = logligGame?.guestTeamId ?? null;
  const detailSeasonId = logligMapping?.seasonId ?? logligResult?.seasonId ?? 1795;

  useEffect(() => {
    if (game || !detailGameId || !detailLeagueId || !detailHomeTeamId || !detailGuestTeamId) {
      setLogligDetail(null);
      setIsLoadingDetail(false);
      setDetailError(null);
      return;
    }

    if (isDemo) {
      setIsLoadingDetail(false);
      setDetailError(null);
      setLogligDetail(getDemoLogligGameDetail(detailGameId));
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const loadDetail = async () => {
      setIsLoadingDetail(true);
      setDetailError(null);
      setLogligDetail(null);
      try {
        const params = new URLSearchParams({
          leagueId: String(detailLeagueId),
          homeTeamId: String(detailHomeTeamId),
          guestTeamId: String(detailGuestTeamId),
          seasonId: String(detailSeasonId),
        });
        const headers: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }
        const res = await fetch(`/api/loglig/game/${detailGameId}?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers,
          signal: controller.signal,
        });
        if (res.status === 401) {
          if (!cancelled) onSessionExpired?.();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as LogligGameDetail;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'לא ניתן לטעון את פרטי המשחק מ-Loglig.');
        }
        if (!cancelled) {
          setLogligDetail(data);
        }
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setDetailError(
            err instanceof Error ? err.message : 'שגיאה בטעינת נתוני המשחק מ-Loglig.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDetail(false);
        }
      }
    };

    void loadDetail();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    authToken,
    detailGameId,
    detailGuestTeamId,
    detailHomeTeamId,
    detailLeagueId,
    detailSeasonId,
    game,
    isDemo,
    onSessionExpired,
  ]);

  const analysis = useMemo(() => {
    if (!game) return null;

    const diff = game.ourScore - game.opponentScore;
    const isWin = diff > 0;
    const isLoss = diff < 0;

    const our2Pts = (game.oursStats?.twoPointers ?? 0) * 2;
    const our3Pts = (game.oursStats?.threePointers ?? 0) * 3;
    const ourFtPts = game.oursStats?.freeThrows ?? 0;
    const ourBreakdownSum = our2Pts + our3Pts + ourFtPts;

    const opp2Pts = (game.opponentStats?.twoPointers ?? 0) * 2;
    const opp3Pts = (game.opponentStats?.threePointers ?? 0) * 3;
    const oppFtPts = game.opponentStats?.freeThrows ?? 0;
    const oppBreakdownSum = opp2Pts + opp3Pts + oppFtPts;

    const playerPointsSum = game.players.reduce((s, p) => s + (p.points || 0), 0);
    const player2Sum = game.players.reduce((s, p) => s + (p.twoPointers || 0), 0);
    const player3Sum = game.players.reduce((s, p) => s + (p.threePointers || 0), 0);
    const playerFtSum = game.players.reduce((s, p) => s + (p.freeThrows || 0), 0);
    const playerFoulsSum = game.players.reduce((s, p) => s + (p.fouls || 0), 0);

    const uncertainPlayers = game.players.filter((p) => p.uncertain);
    const disqualifiedPlayers = game.players.filter((p) => p.disqualified || p.fouls >= 5);
    const scorersCount = game.players.filter((p) => p.points > 0).length;

    const topScorer =
      game.players.length > 0
        ? [...game.players].sort((a, b) => b.points - a.points || a.fouls - b.fouls)[0]
        : null;

    const quarters = game.quarters ?? [];
    const maxQuarterScore = Math.max(
      10,
      ...quarters.flatMap((q) => [q.ours, q.opponent])
    );
    const strongestQuarter =
      quarters.length > 0
        ? [...quarters].sort((a, b) => (b.ours - b.opponent) - (a.ours - a.opponent))[0]
        : null;
    const weakestQuarter =
      quarters.length > 0
        ? [...quarters].sort((a, b) => (a.ours - a.opponent) - (b.ours - b.opponent))[0]
        : null;

    const quartersOurSum = quarters.reduce((s, q) => s + q.ours, 0);
    const quartersOppSum = quarters.reduce((s, q) => s + q.opponent, 0);
    const quartersMatchScore =
      quarters.length === 0 ||
      (quartersOurSum === game.ourScore && quartersOppSum === game.opponentScore);

    const playerScoreGap = game.ourScore - playerPointsSum;
    const breakdownScoreGap = game.ourScore - ourBreakdownSum;

    return {
      diff,
      isWin,
      isLoss,
      our2Pts,
      our3Pts,
      ourFtPts,
      ourBreakdownSum,
      opp2Pts,
      opp3Pts,
      oppFtPts,
      oppBreakdownSum,
      playerPointsSum,
      player2Sum,
      player3Sum,
      playerFtSum,
      playerFoulsSum,
      uncertainPlayers,
      disqualifiedPlayers,
      scorersCount,
      topScorer,
      quarters,
      maxQuarterScore,
      strongestQuarter,
      weakestQuarter,
      quartersMatchScore,
      playerScoreGap,
      breakdownScoreGap,
    };
  }, [game]);

  const sortedPlayers = useMemo(() => {
    if (!game) return [];
    const dir = sortAsc ? 1 : -1;
    return [...game.players].sort((a, b) => {
      if (sortField === 'points') return (a.points - b.points) * dir;
      if (sortField === 'classification') {
        const ca = typeof a.classification === 'number' ? a.classification : -1;
        const cb = typeof b.classification === 'number' ? b.classification : -1;
        return (ca - cb) * dir;
      }
      if (sortField === 'twoPointers') return (a.twoPointers - b.twoPointers) * dir;
      if (sortField === 'threePointers') return (a.threePointers - b.threePointers) * dir;
      if (sortField === 'freeThrows') return (a.freeThrows - b.freeThrows) * dir;
      if (sortField === 'fouls') return (a.fouls - b.fouls) * dir;
      if (sortField === 'jersey') {
        const na = Number(a.jerseyNumber) || 999;
        const nb = Number(b.jerseyNumber) || 999;
        return (na - nb) * dir;
      }
      return a.name.localeCompare(b.name, 'he') * dir;
    });
  }, [game, sortField, sortAsc]);

  const toggleSort = (field: BoxSortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'jersey' || field === 'name');
    }
  };

  const displayIsHome = game ? game.isHome : logligGame ? logligGame.isHome : request.isHome;
  const displayDate = game
    ? game.dateStr
    : request.dateStr || logligDetail?.dateStr || logligResult?.dateStr || '';
  const displayOpponent = game
    ? game.opponent
    : request.opponent || logligResult?.opponent || '';
  const displayRound = game ? game.round : request.roundHint;
  const displayVenue = venue || logligDetail?.venue || '';

  const logligFallback = useMemo(() => {
    if (game) return null;

    let ourScore: number | null = null;
    let opponentScore: number | null = null;

    if (
      logligDetail &&
      logligDetail.homeScore !== null &&
      logligDetail.guestScore !== null
    ) {
      ourScore = displayIsHome ? logligDetail.homeScore : logligDetail.guestScore;
      opponentScore = displayIsHome ? logligDetail.guestScore : logligDetail.homeScore;
    } else if (logligResult) {
      ourScore = logligResult.ourScore;
      opponentScore = logligResult.opponentScore;
    } else if (
      logligGame &&
      logligGame.homeScore !== null &&
      logligGame.guestScore !== null
    ) {
      ourScore = displayIsHome ? logligGame.homeScore : logligGame.guestScore;
      opponentScore = displayIsHome ? logligGame.guestScore : logligGame.homeScore;
    } else if (request.ourScore !== null && request.opponentScore !== null) {
      ourScore = request.ourScore;
      opponentScore = request.opponentScore;
    }

    const hasScore = ourScore !== null && opponentScore !== null;
    const diff = hasScore ? ourScore! - opponentScore! : null;

    const logligQuarters =
      logligDetail && logligDetail.quarters.length > 0
        ? normalizeLogligDetailQuarters(logligDetail.quarters, displayIsHome)
        : logligResult && logligResult.quarters.length > 0
          ? logligResult.quarters
          : [];
    const quartersFromSheet =
      logligQuarters.length === 0 && (externalSheetSummary?.quarters?.length ?? 0) > 0;
    const quarters = quartersFromSheet ? externalSheetSummary!.quarters : logligQuarters;

    const maxQuarterScore = Math.max(
      10,
      ...quarters.flatMap((q) => [q.ours, q.opponent])
    );
    const strongestQuarter =
      quarters.length > 0
        ? [...quarters].sort((a, b) => (b.ours - b.opponent) - (a.ours - a.opponent))[0]
        : null;
    const weakestQuarter =
      quarters.length > 0
        ? [...quarters].sort((a, b) => (a.ours - a.opponent) - (b.ours - b.opponent))[0]
        : null;

    const quartersOurSum = quarters.reduce((s, q) => s + q.ours, 0);
    const quartersOppSum = quarters.reduce((s, q) => s + q.opponent, 0);
    const quartersMatchScore =
      !hasScore ||
      quarters.length === 0 ||
      (quartersOurSum === ourScore && quartersOppSum === opponentScore);

    const teamPlayers = logligDetail
      ? displayIsHome
        ? logligDetail.homePlayers
        : logligDetail.guestPlayers
      : [];
    const playerPointsSum = teamPlayers.reduce((s, p) => s + (p.pts || 0), 0);
    const scorersCount = teamPlayers.filter((p) => p.pts > 0).length;
    const topScorer =
      teamPlayers.length > 0
        ? [...teamPlayers].sort((a, b) => b.pts - a.pts || b.eff - a.eff)[0]
        : null;

    const status = logligDetail?.status || logligGame?.status || logligResult?.status || '';

    return {
      ourScore,
      opponentScore,
      hasScore,
      diff,
      quarters,
      quartersFromSheet,
      maxQuarterScore,
      strongestQuarter,
      weakestQuarter,
      quartersMatchScore,
      teamPlayers,
      playerPointsSum,
      scorersCount,
      topScorer,
      status,
    };
  }, [displayIsHome, externalSheetSummary, game, logligDetail, logligGame, logligResult, request]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-50 bg-[#14181F]/65 md:backdrop-blur-[2px] overscroll-contain flex items-stretch justify-stretch p-1.5 sm:p-2.5 md:p-3"
        onClick={() => {
          if (!isDeleting) onClose();
        }}
      >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-stats-modal-title"
        className="relative w-full h-full bg-[#F6F5F2] border border-[#D5D1C8] rounded-xl shadow-[0_24px_60px_rgba(20,24,31,0.28)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <header className="bg-[#232933] text-white px-3.5 sm:px-5 py-3 flex flex-col gap-2 shrink-0">
          {/* Top row: back arrow + metadata (right in RTL) + action buttons pinned top-left */}
          <div className="flex flex-nowrap items-start justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0 flex-1 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onBack ?? onClose}
                disabled={isDeleting}
                aria-label="חזרה למסך הקודם"
                title="חזרה למסך הקודם"
                className="min-h-[36px] min-w-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors shrink-0"
              >
                <ArrowRight className="w-4 h-4" />
                <span className="hidden sm:inline">חזרה</span>
              </button>
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-white/75 font-mono tabular-nums">
                {logligGame?.isCup ? (
                  <>
                    <span className="font-sans text-[#FCD34D] font-medium">
                      {logligGame.competitionName || 'משחק גביע'}
                      {logligGame.stage ? ` · ${logligGame.stage}` : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                ) : (
                  displayRound !== null &&
                  displayRound > 0 && (
                    <>
                      <span>מחזור {displayRound}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )
                )}
                <span>{displayDate || '—'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-sans">{displayIsHome ? 'משחק בית' : 'משחק חוץ'}</span>
                {displayVenue && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans break-words">{displayVenue}</span>
                  </>
                )}
              </div>
            </div>

            <div className="ms-auto self-start flex items-center gap-1.5 sm:gap-2 shrink-0">
              {game && canEditOrDelete && (
                <>
                  <button
                    type="button"
                    onClick={() => onEditGame(game)}
                    aria-label="ערוך נתוני משחק"
                    title="ערוך נתוני משחק"
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">ערוך</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    aria-label="מחק משחק"
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg bg-[#B91C1C]/85 hover:bg-[#B91C1C] text-xs font-medium text-white whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">מחק</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onClose}
                disabled={isDeleting}
                aria-label="סגור חלונית"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Full-width team names row */}
          <div className="w-full">
            <h2
              id="game-stats-modal-title"
              className="text-base sm:text-xl font-extrabold leading-snug break-words flex items-center gap-2"
            >
              {logligGame?.isCup && (
                <span
                  title={logligGame.competitionName || 'משחק גביע'}
                  className="inline-flex shrink-0"
                >
                  <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#FBBF24]" aria-label="משחק גביע" />
                </span>
              )}
              <span>
                {selectedTeam} מול {displayOpponent}
              </span>
            </h2>
          </div>
        </header>

        {/* Scrollable Inner Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-4">
          {!game || !analysis ? (
            /* Loglig Game Data View + Explicit Missing Scoresheet Indicators */
            <>
              <section className="bg-white border border-[#D94E1F]/35 shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#FDF2EE] text-[#D94E1F] flex items-center justify-center shrink-0">
                    <ClipboardList className="w-5 h-5" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3 className="text-sm sm:text-base font-bold text-[#14181F]">
                        {isExternalTeam
                          ? externalSheetSummary
                            ? 'נתוני משחק מ-Loglig ומגיליון המשחקים'
                            : 'נתוני משחק מ-Loglig'
                          : 'טרם עלה טופס משחק'}
                      </h3>
                      {logligFallback?.status && (
                        <>
                          <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                          <span className="text-xs text-[#5B6472]">{logligFallback.status}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#5B6472] leading-relaxed">
                      {isExternalTeam
                        ? externalSheetSummary
                          ? 'מוצגים נתוני המשחק הזמינים מ-Loglig בשילוב התיעוד הקיים בגיליון המשחקים (נתוני הגיליון מתעדים מדדים קבוצתיים בלבד ללא פירוט שחקני היריבה).'
                          : 'מוצגים נתוני המשחק הזמינים מ-Loglig (תוצאה ופירוט רבעים). מדדים הדורשים טופס משחק מלא אינם מפורסמים עבור קבוצות יריבות.'
                        : 'מוצגים נתוני המשחק הזמינים מ-Loglig. בכל מדד הדורש טופס משחק מפורט מצוין שטרם עלה טופס.'}
                    </p>
                    {detailError && (
                      <p className="text-xs font-medium text-[#B91C1C]">{detailError}</p>
                    )}
                  </div>
                </div>

                {!isExternalTeam &&
                  (canAddGame ? (
                    <button
                      type="button"
                      onClick={onManualNew}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs sm:text-sm font-medium hover:bg-[#232933] transition-colors whitespace-nowrap shrink-0 w-fit"
                    >
                      <Plus className="w-4 h-4" />
                      <span>הזן נתונים ידנית</span>
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-[#5B6472] shrink-0">
                      צפייה בלבד · הזנת טופס למאמן או למנהל
                    </span>
                  ))}
              </section>

              {/* Top 4-Card KPI Strip */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                    <span>תוצאה סופית</span>
                    <span dir="ltr" className="text-[11px] font-medium text-[#5B6472]">
                      Loglig
                    </span>
                  </div>
                  {logligFallback?.hasScore ? (
                    <div
                      dir="ltr"
                      className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1 text-end"
                    >
                      {logligFallback.ourScore}–{logligFallback.opponentScore}
                    </div>
                  ) : (
                    <div className="text-sm font-semibold text-[#5B6472] mt-2">
                      {isLoadingDetail ? 'טוען...' : 'טרם עודכנה תוצאה'}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                    <span>הפרש במשחק</span>
                    <span dir="ltr" className="text-[11px] font-medium text-[#5B6472]">
                      Loglig
                    </span>
                  </div>
                  {logligFallback?.diff !== null && logligFallback?.diff !== undefined ? (
                    <div
                      dir="ltr"
                      className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-end ${
                        logligFallback.diff > 0
                          ? 'text-[#15803D]'
                          : logligFallback.diff < 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#14181F]'
                      }`}
                    >
                      {fmtDiff(logligFallback.diff)}
                    </div>
                  ) : (
                    <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#9AA2AE] mt-1">
                      —
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="text-xs text-[#5B6472]">נק׳ שחקנים בטופס</div>
                  {logligFallback && logligFallback.teamPlayers.length > 0 ? (
                    <>
                      <div className="flex items-baseline justify-between gap-2 mt-1">
                        <span className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F]">
                          {logligFallback.playerPointsSum}
                        </span>
                        <span className="text-xs font-medium text-[#5B6472]">
                          {logligFallback.scorersCount} קלעו
                        </span>
                      </div>
                      <div
                        dir="rtl"
                        className="text-[11px] text-[#D94E1F] mt-0.5 flex flex-wrap items-center gap-x-1"
                      >
                        <span>
                          מ-
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>טרם עלה טופס</span>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-sm font-bold text-[#D94E1F]">
                      טרם עלה טופס
                    </div>
                  )}
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="text-xs text-[#5B6472]">עבירות קבוצה / פסקי זמן</div>
                  {externalSheetSummary && (externalSheetSummary.hasFouls || externalSheetSummary.hasTimeouts) ? (
                    <>
                      <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1">
                        {externalSheetSummary.hasFouls ? externalSheetSummary.oursStats.teamFouls : '—'}
                        <span className="text-base font-semibold text-[#5B6472]">
                          {' '}
                          / {externalSheetSummary.hasTimeouts ? externalSheetSummary.oursStats.timeouts : '—'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#D94E1F] mt-0.5">
                        מגיליון המשחקים{!externalSheetSummary.hasTimeouts ? ' (ללא פסקי זמן)' : !externalSheetSummary.hasFouls ? ' (ללא עבירות)' : ''}
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-sm font-bold text-[#D94E1F]">
                      טרם עלה טופס
                    </div>
                  )}
                </div>
              </section>

              {/* Quarters Breakdown: Table + Visual Comparison */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-7 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden flex flex-col">
                  <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#14181F]">פירוט לפי רבעים</h3>
                    <span
                      dir="rtl"
                      className="text-xs text-[#5B6472] font-mono tabular-nums inline-flex flex-wrap items-center gap-x-1"
                    >
                      {logligFallback && logligFallback.quarters.length > 0 ? (
                        <>
                          <span>
                            {logligFallback.quartersFromSheet ? (
                              'נתוני גיליון'
                            ) : (
                              <>
                                נתוני{' '}
                                <span dir="ltr" className="inline-block">
                                  Loglig
                                </span>
                              </>
                            )}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {logligFallback.quartersMatchScore
                              ? 'תואם לתוצאה'
                              : 'פער בסיכום רבעים'}
                          </span>
                        </>
                      ) : (
                        <span>
                          נתוני{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                      )}
                    </span>
                  </div>
                  {logligFallback && logligFallback.quarters.length > 0 ? (
                    <div className="overflow-x-auto flex-1">
                      <table className="w-full text-xs sm:text-sm border-collapse">
                        <thead>
                          <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                            <th className="py-2.5 px-3 text-start">קבוצה</th>
                            {logligFallback.quarters.map((q) => (
                              <th key={q.quarter} className="py-2.5 px-2.5 text-center">
                                {q.label}
                              </th>
                            ))}
                            <th className="py-2.5 px-3 text-center">סה״כ</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-[#ECEAE4] bg-white font-semibold">
                            <td className="py-2.5 px-3 text-[#14181F]">{selectedTeam}</td>
                            {logligFallback.quarters.map((q) => (
                              <td
                                key={q.quarter}
                                className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#14181F]"
                              >
                                {q.ours}
                              </td>
                            ))}
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums font-extrabold text-[#14181F]">
                              {logligFallback.ourScore ?? '—'}
                            </td>
                          </tr>
                          <tr className="border-b border-[#ECEAE4] bg-[#FAF9F7]">
                            <td className="py-2.5 px-3 text-[#5B6472]">{displayOpponent}</td>
                            {logligFallback.quarters.map((q) => (
                              <td
                                key={q.quarter}
                                className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]"
                              >
                                {q.opponent}
                              </td>
                            ))}
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold text-[#5B6472]">
                              {logligFallback.opponentScore ?? '—'}
                            </td>
                          </tr>
                          <tr className="bg-white text-xs">
                            <td className="py-2 px-3 font-medium text-[#5B6472]">הפרש ברבע</td>
                            {logligFallback.quarters.map((q) => {
                              const qDiff = q.ours - q.opponent;
                              return (
                                <td
                                  key={q.quarter}
                                  dir="ltr"
                                  className={`py-2 px-2.5 text-center font-mono tabular-nums font-bold ${
                                    qDiff > 0
                                      ? 'text-[#15803D]'
                                      : qDiff < 0
                                        ? 'text-[#B91C1C]'
                                        : 'text-[#5B6472]'
                                  }`}
                                >
                                  {fmtDiff(qDiff)}
                                </td>
                              );
                            })}
                            <td
                              dir="ltr"
                              className={`py-2 px-3 text-center font-mono tabular-nums font-extrabold ${
                                (logligFallback.diff ?? 0) > 0
                                  ? 'text-[#15803D]'
                                  : (logligFallback.diff ?? 0) < 0
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#5B6472]'
                              }`}
                            >
                              {logligFallback.diff !== null ? fmtDiff(logligFallback.diff) : '—'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-[#5B6472]">
                      {isLoadingDetail
                        ? 'טוען פירוט רבעים מ-Loglig...'
                        : 'טרם פורסם פירוט רבעים ב-Loglig עבור משחק זה.'}
                    </div>
                  )}
                </div>

                {/* Quarter Visual Bar Chart */}
                <div className="lg:col-span-5 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#14181F]">השוואת רבעים</h3>
                    <div className="flex items-center gap-3 text-xs text-[#5B6472]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#D94E1F]" />
                        <span>שלנו</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#C7C2B8]" />
                        <span>יריבה</span>
                      </span>
                    </div>
                  </div>
                  {logligFallback && logligFallback.quarters.length > 0 ? (
                    <div className="flex items-end gap-3 sm:gap-4 h-36 border-b border-[#E4E1DA] pb-2 px-2">
                      {logligFallback.quarters.map((q) => {
                        const ourPct = Math.max(
                          8,
                          (q.ours / logligFallback.maxQuarterScore) * 100
                        );
                        const oppPct = Math.max(
                          8,
                          (q.opponent / logligFallback.maxQuarterScore) * 100
                        );
                        return (
                          <div
                            key={q.quarter}
                            className="flex-1 h-full flex flex-col justify-end items-center gap-1.5"
                          >
                            <div className="w-full flex-1 flex items-end justify-center gap-1.5">
                              <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                                <span className="text-[10px] font-mono tabular-nums font-bold text-[#14181F] mb-0.5">
                                  {q.ours}
                                </span>
                                <div
                                  style={{ height: `${ourPct}%` }}
                                  className="w-full rounded-t bg-[#D94E1F]"
                                />
                              </div>
                              <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                                <span className="text-[10px] font-mono tabular-nums text-[#5B6472] mb-0.5">
                                  {q.opponent}
                                </span>
                                <div
                                  style={{ height: `${oppPct}%` }}
                                  className="w-full rounded-t bg-[#C7C2B8]"
                                />
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-[#14181F]">{q.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="h-36 flex items-center justify-center text-xs text-[#5B6472]">
                      {isLoadingDetail ? 'טוען נתונים מ-Loglig...' : 'אין עדיין נתוני רבעים ב-Loglig.'}
                    </div>
                  )}
                </div>
              </section>

              {/* Team Shooting Comparison + Scoring Source Split */}
              {(() => {
                if (
                  externalSheetSummary &&
                  (externalSheetSummary.hasShooting ||
                    externalSheetSummary.hasFouls ||
                    externalSheetSummary.hasTimeouts)
                ) {
                  const os = externalSheetSummary.oursStats;
                  const ps = externalSheetSummary.opponentStats;
                  const our2Pts = os.twoPointers * 2;
                  const our3Pts = os.threePointers * 3;
                  const ourFtPts = os.freeThrows;
                  const ourSum = our2Pts + our3Pts + ourFtPts;
                  const opp2Pts = ps.twoPointers * 2;
                  const opp3Pts = ps.threePointers * 3;
                  const hasOppShooting =
                    ps.twoPointers + ps.threePointers + ps.freeThrows > 0;
                  const scoreGap =
                    logligFallback?.ourScore !== null &&
                    logligFallback?.ourScore !== undefined &&
                    externalSheetSummary.hasShooting
                      ? logligFallback.ourScore - ourSum
                      : 0;

                  return (
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                      <div className="lg:col-span-7 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden flex flex-col">
                        <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#14181F]">השוואה קבוצתית</h3>
                          <span className="text-[11px] font-medium text-[#D94E1F]">
                            נתוני גיליון המשחקים{!externalSheetSummary.hasShooting ? ' (ללא פירוט זריקות)' : ''}
                          </span>
                        </div>
                        <div className="overflow-x-auto flex-1">
                          <table className="w-full text-xs sm:text-sm border-collapse">
                            <thead>
                              <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                                <th className="py-2.5 px-3 text-start">קבוצה</th>
                                <th className="py-2.5 px-2.5 text-center">סלי 2</th>
                                <th className="py-2.5 px-2.5 text-center">שלשות</th>
                                <th className="py-2.5 px-2.5 text-center">עונשין</th>
                                <th className="py-2.5 px-2.5 text-center">עבירות</th>
                                <th className="py-2.5 px-2.5 text-center">פסקי זמן</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr className="border-b border-[#ECEAE4] bg-white font-semibold">
                                <td className="py-2.5 px-3 text-[#14181F]">{selectedTeam}</td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                  {externalSheetSummary.hasShooting ? (
                                    <>
                                      {os.twoPointers}{' '}
                                      <span className="text-[11px] font-normal text-[#5B6472]">
                                        ({our2Pts})
                                      </span>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                  {externalSheetSummary.hasShooting ? (
                                    <>
                                      {os.threePointers}{' '}
                                      <span className="text-[11px] font-normal text-[#5B6472]">
                                        ({our3Pts})
                                      </span>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                  {externalSheetSummary.hasShooting ? os.freeThrows : '—'}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                  {externalSheetSummary.hasFouls ? os.teamFouls : '—'}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                  {externalSheetSummary.hasTimeouts ? os.timeouts : '—'}
                                </td>
                              </tr>
                              <tr className="bg-[#FAF9F7]">
                                <td className="py-2.5 px-3 text-[#5B6472]">{displayOpponent}</td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                  {hasOppShooting ? (
                                    <>
                                      {ps.twoPointers}{' '}
                                      <span className="text-[11px]">({opp2Pts})</span>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                  {hasOppShooting ? (
                                    <>
                                      {ps.threePointers}{' '}
                                      <span className="text-[11px]">({opp3Pts})</span>
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                  {hasOppShooting ? ps.freeThrows : '—'}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                  {ps.teamFouls > 0 || externalSheetSummary.hasFouls ? ps.teamFouls : '—'}
                                </td>
                                <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                  {ps.timeouts > 0 || externalSheetSummary.hasTimeouts ? ps.timeouts : '—'}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="lg:col-span-5 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3 flex flex-col justify-between">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#14181F]">התפלגות מקורות הקליעה</h3>
                          {externalSheetSummary.hasShooting && ourSum > 0 ? (
                            <span className="text-xs font-mono tabular-nums text-[#5B6472]">
                              {ourSum} נק׳ (מהגיליון)
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-[#D94E1F]">
                              ללא פירוט זריקות בגיליון
                            </span>
                          )}
                        </div>

                        {externalSheetSummary.hasShooting && ourSum > 0 ? (
                          <div className="space-y-3">
                            <div className="h-4 w-full rounded-md bg-[#ECEAE4] overflow-hidden flex">
                              <div
                                title={`סלי 2: ${our2Pts} נק׳`}
                                style={{ width: `${(our2Pts / ourSum) * 100}%` }}
                                className="bg-[#14181F] h-full"
                              />
                              <div
                                title={`שלשות: ${our3Pts} נק׳`}
                                style={{ width: `${(our3Pts / ourSum) * 100}%` }}
                                className="bg-[#D94E1F] h-full"
                              />
                              <div
                                title={`עונשין: ${ourFtPts} נק׳`}
                                style={{ width: `${(ourFtPts / ourSum) * 100}%` }}
                                className="bg-[#9CA3AF] h-full"
                              />
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs">
                              {[
                                { label: 'סלי 2', color: 'bg-[#14181F]', pts: our2Pts, made: os.twoPointers },
                                { label: 'שלשות', color: 'bg-[#D94E1F]', pts: our3Pts, made: os.threePointers },
                                { label: 'עונשין', color: 'bg-[#9CA3AF]', pts: ourFtPts, made: os.freeThrows },
                              ].map((item) => (
                                <div
                                  key={item.label}
                                  className="p-2 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-0.5"
                                >
                                  <div className="flex items-center gap-1.5 text-[#5B6472]">
                                    <span className={`w-2 h-2 rounded-sm ${item.color}`} />
                                    <span>{item.label}</span>
                                  </div>
                                  <div className="font-mono tabular-nums font-bold text-[#14181F]">
                                    {fmtPct(item.pts, ourSum)}{' '}
                                    <span className="font-normal text-[#5B6472]">({item.made})</span>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {Math.abs(scoreGap) > 2 && (
                              <p className="text-[11px] text-[#9A2C08]">
                                פער של {Math.abs(scoreGap)} נק׳ בין תיעוד הזריקות בגיליון לתוצאת המשחק.
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="p-4 text-center space-y-1 flex-1 flex flex-col justify-center">
                            <p className="text-xs text-[#5B6472]">
                              המשחק תועד בגיליון אך ללא פירוט סלי 2, שלשות ועונשין.
                            </p>
                          </div>
                        )}
                      </div>
                    </section>
                  );
                }

                return (
                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-7 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden flex flex-col">
                      <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#14181F]">השוואה קבוצתית</h3>
                        <span className="text-xs font-semibold text-[#D94E1F]">טרם עלה טופס</span>
                      </div>
                      <div className="p-6 text-center space-y-1 flex-1 flex flex-col justify-center">
                        <p className="text-sm font-bold text-[#D94E1F]">טרם עלה טופס</p>
                        <p className="text-xs text-[#5B6472]">
                          סלי 2, שלשות, עונשין, עבירות קבוצה ופסקי זמן יוצגו לאחר העלאת טופס המשחק.
                        </p>
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden flex flex-col">
                      <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#14181F]">התפלגות מקורות הקליעה</h3>
                        <span className="text-xs font-semibold text-[#D94E1F]">טרם עלה טופס</span>
                      </div>
                      <div className="p-6 text-center space-y-1 flex-1 flex flex-col justify-center">
                        <p className="text-sm font-bold text-[#D94E1F]">טרם עלה טופס</p>
                        <p className="text-xs text-[#5B6472]">
                          התפלגות הנקודות מסלי 2, שלשות ועונשין תוצג לאחר העלאת טופס המשחק.
                        </p>
                      </div>
                    </div>
                  </section>
                );
              })()}

              {/* Analysis Cards */}
              <section className="bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#14181F]">ניתוח משחק</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                    <div className="text-xs font-medium text-[#5B6472]">מוביל הקליעה</div>
                    {logligFallback?.topScorer ? (
                      <>
                        <div className="text-sm font-bold text-[#14181F]">
                          {logligFallback.topScorer.name} ·{' '}
                          <span className="font-mono tabular-nums">
                            {logligFallback.topScorer.pts} נק׳
                          </span>
                        </div>
                        <p className="text-xs text-[#5B6472] leading-relaxed">
                          נתוני Loglig (טרם עלה טופס משחק מלא).
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold text-[#D94E1F]">טרם עלה טופס</div>
                        <p className="text-xs text-[#5B6472] leading-relaxed">
                          מוביל הקליעה יוצג לאחר העלאת טופס המשחק.
                        </p>
                      </>
                    )}
                  </div>

                  {logligFallback?.strongestQuarter && logligFallback?.weakestQuarter ? (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">
                        מומנטום רבעים (Loglig)
                      </div>
                      <div className="text-sm font-bold text-[#14181F]">
                        החזק: {logligFallback.strongestQuarter.label} (
                        <span dir="ltr" className="font-mono tabular-nums">
                          {fmtDiff(
                            logligFallback.strongestQuarter.ours -
                              logligFallback.strongestQuarter.opponent
                          )}
                        </span>
                        )
                      </div>
                      <p className="text-xs text-[#5B6472] leading-relaxed">
                        ברבע {logligFallback.strongestQuarter.quarter} הניקוד היה{' '}
                        <span dir="ltr" className="font-mono tabular-nums">
                          {logligFallback.strongestQuarter.ours}–
                          {logligFallback.strongestQuarter.opponent}
                        </span>
                        . הרבע המאתגר: {logligFallback.weakestQuarter.label} (
                        <span dir="ltr" className="font-mono tabular-nums">
                          {logligFallback.weakestQuarter.ours}–
                          {logligFallback.weakestQuarter.opponent}
                        </span>
                        , הפרש{' '}
                        <span dir="ltr" className="font-mono tabular-nums">
                          {fmtDiff(
                            logligFallback.weakestQuarter.ours -
                              logligFallback.weakestQuarter.opponent
                          )}
                        </span>
                        ).
                      </p>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">מומנטום רבעים</div>
                      <div className="text-sm font-semibold text-[#5B6472]">
                        {isLoadingDetail ? 'טוען...' : 'אין עדיין נתוני רבעים'}
                      </div>
                    </div>
                  )}

                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                    <div className="text-xs font-medium text-[#5B6472]">בקרת התאמת טופס</div>
                    <div className="text-sm font-bold text-[#D94E1F]">טרם עלה טופס</div>
                    <p className="text-xs text-[#5B6472] leading-relaxed">
                      אימות סכומי שחקנים וזריקות יתבצע לאחר העלאת טופס המשחק.
                    </p>
                  </div>
                </div>
              </section>

              {/* Players Box Score (Loglig if present, otherwise Missing Form Notice) */}
              <section className="bg-white border border-[#E4E1DA] rounded-xl overflow-hidden">
                <div className="bg-[#232933] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">סטטיסטיקת שחקנים במשחק</h3>
                  <span
                    dir="rtl"
                    className="text-xs text-white/75 font-mono tabular-nums inline-flex flex-wrap items-center gap-x-1"
                  >
                    {logligFallback && logligFallback.teamPlayers.length > 0 ? (
                      <>
                        <span>
                          נתוני{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>{' '}
                          ({logligFallback.teamPlayers.length} שחקנים)
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>טרם עלה טופס</span>
                      </>
                    ) : (
                      'טרם עלה טופס'
                    )}
                  </span>
                </div>

                {logligFallback && logligFallback.teamPlayers.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse min-w-[680px]">
                      <thead>
                        <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                          <th className="py-2.5 px-3 text-start">שחקן</th>
                          <th className="py-2.5 px-2.5 text-center">דק׳</th>
                          <th className="py-2.5 px-2.5 text-center">נק׳</th>
                          <th className="py-2.5 px-2.5 text-center">שדה</th>
                          <th className="py-2.5 px-2.5 text-center">שלשות</th>
                          <th className="py-2.5 px-2.5 text-center">עונשין</th>
                          <th className="py-2.5 px-2.5 text-center">ריב׳</th>
                          <th className="py-2.5 px-2.5 text-center">אס׳</th>
                          <th className="py-2.5 px-2.5 text-center">חט׳</th>
                          <th className="py-2.5 px-2.5 text-center">עב׳</th>
                          <th className="py-2.5 px-2.5 text-center">מדד</th>
                        </tr>
                      </thead>
                      <tbody>
                        {logligFallback.teamPlayers.map((p, idx) => (
                          <tr
                            key={`${p.name}-${idx}`}
                            className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] hover:bg-[#F3F1EC]"
                          >
                            <td className="py-2.5 px-3 font-semibold text-[#14181F]">{p.name}</td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.min || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-extrabold text-[#14181F]">
                              {p.pts}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.fg || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.threePt || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.ft || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.reb}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.ast}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.stl}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.pf}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-semibold text-[#14181F]">
                              {p.eff}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-sm font-bold text-[#D94E1F]">טרם עלה טופס</p>
                    <p className="text-xs text-[#5B6472]">
                      {isLoadingDetail
                        ? 'בודק נתוני שחקנים ב-Loglig...'
                        : 'סטטיסטיקת שחקנים אינה מפורטת ב-Loglig עבור משחק זה ותוצג לאחר העלאת טופס המשחק.'}
                    </p>
                  </div>
                )}
              </section>
            </>
          ) : (
            <>
              {/* Top 4-Card KPI Strip */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                    <span>תוצאה סופית</span>
                    {game.scoreSource === 'loglig' && (
                      <span dir="ltr" className="text-[11px] font-medium text-[#5B6472]">
                        Loglig
                      </span>
                    )}
                  </div>
                  <div
                    dir="ltr"
                    className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1 text-end"
                  >
                    {game.ourScore}–{game.opponentScore}
                  </div>
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="text-xs text-[#5B6472]">הפרש במשחק</div>
                  <div
                    dir="ltr"
                    className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-end ${
                      analysis.diff > 0
                        ? 'text-[#15803D]'
                        : analysis.diff < 0
                          ? 'text-[#B91C1C]'
                          : 'text-[#14181F]'
                    }`}
                  >
                    {fmtDiff(analysis.diff)}
                  </div>
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="text-xs text-[#5B6472]">נק׳ שחקנים בטופס</div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <span className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F]">
                      {analysis.playerPointsSum}
                    </span>
                    <span className="text-xs font-medium text-[#5B6472]">
                      {analysis.scorersCount} קלעו
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                  <div className="text-xs text-[#5B6472]">עבירות קבוצה / פסקי זמן</div>
                  <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1">
                    {game.oursStats.teamFouls}
                    <span className="text-base font-semibold text-[#5B6472]">
                      {' '}
                      / {game.oursStats.timeouts}
                    </span>
                  </div>
                </div>
              </section>

              {/* Quarters Breakdown: Table + Visual Comparison */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-7 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden flex flex-col">
                  <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#14181F]">פירוט לפי רבעים</h3>
                    <span
                      dir="rtl"
                      className="text-xs text-[#5B6472] font-mono tabular-nums inline-flex flex-wrap items-center gap-x-1"
                    >
                      {game.scoreSource === 'loglig' ? (
                        <>
                          <span>
                            נתוני{' '}
                            <span dir="ltr" className="inline-block">
                              Loglig
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {analysis.quartersMatchScore ? 'תואם לתוצאה' : 'פער בסיכום רבעים'}
                          </span>
                        </>
                      ) : analysis.quartersMatchScore ? (
                        'תואם לתוצאה'
                      ) : (
                        'פער בסיכום רבעים'
                      )}
                    </span>
                  </div>
                  <div className="overflow-x-auto flex-1">
                    <table className="w-full text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                          <th className="py-2.5 px-3 text-start">קבוצה</th>
                          {analysis.quarters.map((q) => (
                            <th key={q.quarter} className="py-2.5 px-2.5 text-center">
                              {q.label}
                            </th>
                          ))}
                          <th className="py-2.5 px-3 text-center">סה״כ</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-[#ECEAE4] bg-white font-semibold">
                          <td className="py-2.5 px-3 text-[#14181F]">{selectedTeam}</td>
                          {analysis.quarters.map((q) => (
                            <td
                              key={q.quarter}
                              className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#14181F]"
                            >
                              {q.ours}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums font-extrabold text-[#14181F]">
                            {game.ourScore}
                          </td>
                        </tr>
                        <tr className="border-b border-[#ECEAE4] bg-[#FAF9F7]">
                          <td className="py-2.5 px-3 text-[#5B6472]">{game.opponent}</td>
                          {analysis.quarters.map((q) => (
                            <td
                              key={q.quarter}
                              className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]"
                            >
                              {q.opponent}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold text-[#5B6472]">
                            {game.opponentScore}
                          </td>
                        </tr>
                        <tr className="bg-white text-xs">
                          <td className="py-2 px-3 font-medium text-[#5B6472]">הפרש ברבע</td>
                          {analysis.quarters.map((q) => {
                            const qDiff = q.ours - q.opponent;
                            return (
                              <td
                                key={q.quarter}
                                dir="ltr"
                                className={`py-2 px-2.5 text-center font-mono tabular-nums font-bold ${
                                  qDiff > 0
                                    ? 'text-[#15803D]'
                                    : qDiff < 0
                                      ? 'text-[#B91C1C]'
                                      : 'text-[#5B6472]'
                                }`}
                              >
                                {fmtDiff(qDiff)}
                              </td>
                            );
                          })}
                          <td
                            dir="ltr"
                            className={`py-2 px-3 text-center font-mono tabular-nums font-extrabold ${
                              analysis.diff > 0
                                ? 'text-[#15803D]'
                                : analysis.diff < 0
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#5B6472]'
                            }`}
                          >
                            {fmtDiff(analysis.diff)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Quarter Visual Bar Chart */}
                <div className="lg:col-span-5 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#14181F]">השוואת רבעים</h3>
                    <div className="flex items-center gap-3 text-xs text-[#5B6472]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#D94E1F]" />
                        <span>שלנו</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#C7C2B8]" />
                        <span>יריבה</span>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-end gap-3 sm:gap-4 h-36 border-b border-[#E4E1DA] pb-2 px-2">
                    {analysis.quarters.map((q) => {
                      const ourPct = Math.max(8, (q.ours / analysis.maxQuarterScore) * 100);
                      const oppPct = Math.max(8, (q.opponent / analysis.maxQuarterScore) * 100);
                      return (
                        <div
                          key={q.quarter}
                          className="flex-1 h-full flex flex-col justify-end items-center gap-1.5"
                        >
                          <div className="w-full flex-1 flex items-end justify-center gap-1.5">
                            <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                              <span className="text-[10px] font-mono tabular-nums font-bold text-[#14181F] mb-0.5">
                                {q.ours}
                              </span>
                              <div
                                style={{ height: `${ourPct}%` }}
                                className="w-full rounded-t bg-[#D94E1F]"
                              />
                            </div>
                            <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[24px]">
                              <span className="text-[10px] font-mono tabular-nums text-[#5B6472] mb-0.5">
                                {q.opponent}
                              </span>
                              <div
                                style={{ height: `${oppPct}%` }}
                                className="w-full rounded-t bg-[#C7C2B8]"
                              />
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-[#14181F]">{q.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Team Shooting Comparison + Scoring Source Split */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-7 bg-white border border-[#E4E1DA] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA]">
                    <h3 className="text-sm font-bold text-[#14181F]">השוואה קבוצתית</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                          <th className="py-2.5 px-3 text-start">קבוצה</th>
                          <th className="py-2.5 px-2.5 text-center">סלי 2</th>
                          <th className="py-2.5 px-2.5 text-center">שלשות</th>
                          <th className="py-2.5 px-2.5 text-center">עונשין</th>
                          <th className="py-2.5 px-2.5 text-center">עבירות</th>
                          <th className="py-2.5 px-2.5 text-center">פסקי זמן</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-[#ECEAE4] bg-white font-semibold">
                          <td className="py-2.5 px-3 text-[#14181F]">שלנו</td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                            {game.oursStats.twoPointers}{' '}
                            <span className="text-[11px] font-normal text-[#5B6472]">
                              ({analysis.our2Pts})
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                            {game.oursStats.threePointers}{' '}
                            <span className="text-[11px] font-normal text-[#5B6472]">
                              ({analysis.our3Pts})
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                            {game.oursStats.freeThrows}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                            {game.oursStats.teamFouls}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                            {game.oursStats.timeouts}
                          </td>
                        </tr>
                        <tr className="bg-[#FAF9F7]">
                          <td className="py-2.5 px-3 text-[#5B6472]">{game.opponent}</td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {game.opponentStats.twoPointers}{' '}
                            <span className="text-[11px]">({analysis.opp2Pts})</span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {game.opponentStats.threePointers}{' '}
                            <span className="text-[11px]">({analysis.opp3Pts})</span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {game.opponentStats.freeThrows}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {game.opponentStats.teamFouls}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {game.opponentStats.timeouts}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Scoring Mix Bar */}
                <div className="lg:col-span-5 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#14181F]">התפלגות מקורות הקליעה</h3>
                    <span className="text-xs font-mono tabular-nums text-[#5B6472]">
                      {analysis.ourBreakdownSum} נק׳
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="h-4 w-full rounded-md bg-[#ECEAE4] overflow-hidden flex">
                      {analysis.ourBreakdownSum > 0 && (
                        <>
                          <div
                            title={`סלי 2: ${analysis.our2Pts} נק׳`}
                            style={{
                              width: `${(analysis.our2Pts / analysis.ourBreakdownSum) * 100}%`,
                            }}
                            className="bg-[#14181F] h-full"
                          />
                          <div
                            title={`שלשות: ${analysis.our3Pts} נק׳`}
                            style={{
                              width: `${(analysis.our3Pts / analysis.ourBreakdownSum) * 100}%`,
                            }}
                            className="bg-[#D94E1F] h-full"
                          />
                          <div
                            title={`עונשין: ${analysis.ourFtPts} נק׳`}
                            style={{
                              width: `${(analysis.ourFtPts / analysis.ourBreakdownSum) * 100}%`,
                            }}
                            className="bg-[#9CA3AF] h-full"
                          />
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {[
                        {
                          label: 'סלי 2',
                          color: 'bg-[#14181F]',
                          pts: analysis.our2Pts,
                          made: game.oursStats.twoPointers,
                        },
                        {
                          label: 'שלשות',
                          color: 'bg-[#D94E1F]',
                          pts: analysis.our3Pts,
                          made: game.oursStats.threePointers,
                        },
                        {
                          label: 'עונשין',
                          color: 'bg-[#9CA3AF]',
                          pts: analysis.ourFtPts,
                          made: game.oursStats.freeThrows,
                        },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className="p-2 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4]"
                        >
                          <div className="flex items-center gap-1.5 text-[#5B6472]">
                            <span className={`w-2 h-2 rounded-sm ${item.color}`} />
                            <span>{item.label}</span>
                          </div>
                          <div className="font-mono tabular-nums font-bold text-[#14181F] mt-0.5">
                            {fmtPct(item.pts, analysis.ourBreakdownSum)}
                            <span className="font-normal text-[#5B6472] ms-1">
                              ({item.pts})
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Full Scoresheet Analysis Cards */}
              <section className="bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#14181F]">ניתוח טופס מלא</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {analysis.topScorer && (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">מוביל הקליעה</div>
                      <div className="text-sm font-bold text-[#14181F]">
                        {analysis.topScorer.name}{' '}
                        {analysis.topScorer.jerseyNumber
                          ? `(#${analysis.topScorer.jerseyNumber})`
                          : ''}{' '}
                        ·{' '}
                        <span className="font-mono tabular-nums">
                          {analysis.topScorer.points} נק׳
                        </span>
                      </div>
                      <p className="text-xs text-[#5B6472] leading-relaxed">
                        {fmtPct(analysis.topScorer.points, game.ourScore)} מסך נקודות הקבוצה (
                        {analysis.topScorer.twoPointers} סלי 2, {analysis.topScorer.threePointers}{' '}
                        שלשות, {analysis.topScorer.freeThrows} עונשין).
                      </p>
                    </div>
                  )}

                  {analysis.strongestQuarter && analysis.weakestQuarter && (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">מומנטום רבעים</div>
                      <div className="text-sm font-bold text-[#14181F]">
                        החזק: {analysis.strongestQuarter.label} (
                        <span dir="ltr" className="font-mono tabular-nums">
                          {fmtDiff(
                            analysis.strongestQuarter.ours - analysis.strongestQuarter.opponent
                          )}
                        </span>
                        )
                      </div>
                      <p className="text-xs text-[#5B6472] leading-relaxed">
                        ברבע {analysis.strongestQuarter.quarter} הניקוד היה{' '}
                        <span dir="ltr" className="font-mono tabular-nums">
                          {analysis.strongestQuarter.ours}–{analysis.strongestQuarter.opponent}
                        </span>
                        . הרבע המאתגר: {analysis.weakestQuarter.label} (
                        <span dir="ltr" className="font-mono tabular-nums">
                          {analysis.weakestQuarter.ours}–{analysis.weakestQuarter.opponent}
                        </span>
                        , הפרש{' '}
                        <span dir="ltr" className="font-mono tabular-nums">
                          {fmtDiff(
                            analysis.weakestQuarter.ours - analysis.weakestQuarter.opponent
                          )}
                        </span>
                        ).
                      </p>
                    </div>
                  )}

                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                    <div className="text-xs font-medium text-[#5B6472]">בקרת התאמת טופס</div>
                    <div
                      className={`text-sm font-bold flex items-center gap-1.5 ${
                        analysis.playerScoreGap === 0 &&
                        analysis.breakdownScoreGap === 0 &&
                        analysis.quartersMatchScore &&
                        analysis.uncertainPlayers.length === 0
                          ? 'text-[#15803D]'
                          : 'text-[#D94E1F]'
                      }`}
                    >
                      {analysis.playerScoreGap === 0 &&
                      analysis.breakdownScoreGap === 0 &&
                      analysis.quartersMatchScore &&
                      analysis.uncertainPlayers.length === 0 ? (
                        <>
                          <Check className="w-4 h-4 shrink-0" />
                          <span>כל הסיכומים מאומתים ותקינים</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>נמצאו פערים או הערות לבדיקה</span>
                        </>
                      )}
                    </div>
                    <ul className="text-xs text-[#5B6472] space-y-0.5 leading-relaxed">
                      <li>
                        סכום שחקנים: {analysis.playerPointsSum} מתוך {game.ourScore}
                        {analysis.playerScoreGap !== 0
                          ? ` (פער של ${Math.abs(analysis.playerScoreGap)})`
                          : ' ✓'}
                      </li>
                      <li>
                        חישוב 2/3/עונשין: {analysis.ourBreakdownSum} מתוך {game.ourScore}
                        {analysis.breakdownScoreGap !== 0
                          ? ` (פער של ${Math.abs(analysis.breakdownScoreGap)})`
                          : ' ✓'}
                      </li>
                      {analysis.disqualifiedPlayers.length > 0 && (
                        <li className="text-[#B91C1C] font-medium">
                          הורחקו (5 עבירות):{' '}
                          {analysis.disqualifiedPlayers.map((p) => p.name).join(', ')}
                        </li>
                      )}
                      {analysis.uncertainPlayers.length > 0 && (
                        <li className="text-[#D94E1F] font-medium">
                          קריאה לא ודאית: {analysis.uncertainPlayers.length} שחקנים (מסומנים בקו מקווקו)
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Full Game Box Score */}
              <section className="bg-white border border-[#E4E1DA] rounded-xl overflow-hidden">
                <div className="bg-[#232933] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">סטטיסטיקת שחקנים מלאה במשחק</h3>
                  <span className="text-xs text-white/75 font-mono tabular-nums">
                    {game.players.length} שחקנים בטופס
                  </span>
                </div>

                {game.players.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5B6472]">
                    {canEditOrDelete
                      ? 'טרם הוזנו נתוני שחקנים עבור משחק זה. לחץ על ״ערוך״ כדי להוסיף.'
                      : 'טרם הוזנו נתוני שחקנים עבור משחק זה.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm border-collapse min-w-[600px]">
                      <thead>
                        <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                          {(
                            [
                              { field: 'jersey', label: '#', align: 'center' },
                              { field: 'name', label: 'שחקן', align: 'start' },
                              { field: 'classification', label: 'קלסיפיקציה', align: 'center' },
                              { field: 'points', label: 'נק׳', align: 'center' },
                              { field: 'twoPointers', label: 'סלי 2', align: 'center' },
                              { field: 'threePointers', label: 'שלשות', align: 'center' },
                              { field: 'freeThrows', label: 'עונשין', align: 'center' },
                              { field: 'fouls', label: 'עבירות', align: 'center' },
                            ] as const
                          ).map((col) => (
                            <th
                              key={col.field}
                              className={`py-2.5 px-3 text-${col.align}`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleSort(col.field)}
                                className={`hover:text-[#D94E1F] transition-colors ${
                                  sortField === col.field ? 'text-[#D94E1F] underline' : ''
                                }`}
                              >
                                {col.label}
                              </button>
                            </th>
                          ))}
                          <th className="py-2.5 px-3 text-center">חלק מנק׳</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedPlayers.map((p) => (
                          <tr
                            key={p.id}
                            className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] hover:bg-[#F3F1EC]"
                          >
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#5B6472]">
                              {p.jerseyNumber || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#14181F]">
                              <span
                                className={
                                  p.uncertain
                                    ? 'underline decoration-dashed decoration-[#D94E1F]'
                                    : ''
                                }
                              >
                                {p.name}
                              </span>
                              {(p.disqualified || p.fouls >= 5) && (
                                <span className="ms-2 text-[10px] font-bold text-[#B91C1C]">
                                  הורחק
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#5B6472]">
                              {typeof p.classification === 'number' ? p.classification : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums font-extrabold text-[#14181F]">
                              {p.points}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                              {p.twoPointers}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                              {p.threePointers}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                              {p.freeThrows}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-center font-mono tabular-nums ${
                                p.fouls >= 5
                                  ? 'text-[#B91C1C] font-bold'
                                  : p.fouls >= 4
                                    ? 'text-[#D94E1F] font-semibold'
                                    : 'text-[#5B6472]'
                              }`}
                            >
                              {p.fouls}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono tabular-nums text-[#5B6472]">
                              {game.ourScore > 0 ? fmtPct(p.points, game.ourScore) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#ECEAE4] font-bold text-[#14181F]">
                          <td className="py-2.5 px-3" colSpan={3}>
                            סה״כ שחקנים בטופס
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {analysis.playerPointsSum}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {analysis.player2Sum}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {analysis.player3Sum}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {analysis.playerFtSum}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {analysis.playerFoulsSum}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono tabular-nums">
                            {game.ourScore > 0
                              ? fmtPct(analysis.playerPointsSum, game.ourScore)
                              : '—'}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>

    {confirmDeleteOpen && game && (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-game-title"
        className="fixed inset-0 z-[70] bg-[#14181F]/65 md:backdrop-blur-[1px] overscroll-contain flex items-center justify-center p-4"
        onClick={(e) => {
          e.stopPropagation();
          if (!isDeleting) setConfirmDeleteOpen(false);
        }}
      >
        <div
          className="bg-white border border-[#E4E1DA] rounded-xl shadow-xl max-w-md w-full overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2">
            <h3 id="confirm-delete-game-title" className="text-sm font-bold">
              אישור מחיקת טופס משחק
            </h3>
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => setConfirmDeleteOpen(false)}
              aria-label="סגור"
              className="text-white/75 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 space-y-2 text-sm text-[#232933] leading-relaxed">
            <p>
              האם למחוק את נתוני הטופס של{' '}
              <span className="font-bold text-[#B91C1C]">
                מחזור {game.round} מול {game.opponent}
              </span>{' '}
              מהאפליקציה?
            </p>
            <p className="text-xs text-[#5B6472]">
              לא ניתן לבטל פעולה זו. (למחיקה/סנכרון גם מול Google Sheets ניתן לעדכן בלשונית סטטיסטיקה.)
            </p>
          </div>
          <div className="px-4 py-3 bg-[#FAF9F7] border-t border-[#E4E1DA] flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => setConfirmDeleteOpen(false)}
              className="min-h-[38px] px-4 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#232933] hover:bg-[#F3F1EC]"
            >
              ביטול
            </button>
            <button
              type="button"
              disabled={isDeleting}
              onClick={async () => {
                await onDeleteGame(game);
                setConfirmDeleteOpen(false);
              }}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs sm:text-sm font-medium disabled:opacity-60"
            >
              {isDeleting ? 'מוחק...' : 'אשר ומחק'}
            </button>
          </div>
        </div>
      </div>
    )}
    </>,
    document.body
  );
}
