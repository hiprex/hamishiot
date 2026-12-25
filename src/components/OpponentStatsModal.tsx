import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  BarChart3,
  RefreshCw,
  Trophy,
  X,
} from 'lucide-react';
import {
  GamePlayerStat,
  GameQuarterScore,
  GameStatEntry,
  GameTeamBreakdown,
  LogligGame,
  LogligGameResult,
  LogligTeamGameSummary,
  LogligTeamMapping,
  LogligTeamStatsResponse,
  Player,
  StatsGameFocusRequest,
} from '../types/basketball';
import { GameStatsModal, ExternalSheetGameSummary } from './GameStatsModal';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import { getDemoTeamStatsResponse } from '../data/demoFullDataset';
import { LOGLIG_TEAM_MAPPINGS, resolveLogligMappingForTeam } from '../utils/logligMapping';
import { normalizeDayMonth, opponentsSimilar } from '../utils/statsMatching';
import { makePlayerId, normalizePlayerKey, playerMatchesTeam } from '../utils/normalize';

interface OpponentStatsModalProps {
  authToken?: string;
  isDemo?: boolean;
  teamId: number;
  teamName: string;
  leagueId: number;
  seasonId: number;
  unionId: number;
  ourTeamName?: string;
  ourLogligTeamId?: number | null;
  statsGames?: GameStatEntry[];
  rosterPlayers?: Player[];
  onSessionExpired?: () => void;
  onClose: () => void;
}

type CompetitionScope = 'all' | 'league' | 'cup';

type PlayerSortField =
  | 'default'
  | 'playerId'
  | 'name'
  | 'classification'
  | 'games'
  | 'ppg'
  | 'totalPts'
  | 'ptsShare'
  | 'seasonHigh'
  | 'twoPpg'
  | 'threePpg'
  | 'ftPpg'
  | 'foulsPpg';

interface AggregatedOpponentPlayerRow {
  key: string;
  playerId: string;
  name: string;
  classification: number | null;
  inLogligRoster: boolean;
  inSheetPlayers: boolean;
  inAppRoster: boolean;
  games: number;
  totalPts: number;
  ptsShare: number;
  seasonHigh: number;
  ppg: number;
  twoPpg: number;
  threePpg: number;
  ftPpg: number;
  foulsPpg: number;
}

interface SheetMatchRecord {
  game: GameStatEntry;
  isPrimaryTeamInSheet: boolean;
  isVsOurTeam: boolean;
  ourTeamMapping: LogligTeamMapping | null;
  ourTeamLogligId: number | null;
  opponentName: string;
  isHome: boolean;
  score: number;
  oppScore: number;
  stats: GameTeamBreakdown;
  oppStats: GameTeamBreakdown;
  quarters: GameQuarterScore[];
  players: GamePlayerStat[];
  hasScore: boolean;
  hasShooting: boolean;
  hasFouls: boolean;
  hasTimeouts: boolean;
  hasQuarters: boolean;
}

interface DisplayGameItem extends LogligTeamGameSummary {
  sheetRecord: SheetMatchRecord | null;
  isSheetOnlyGame: boolean;
}

function fmtAvg(val: number): string {
  return val.toFixed(1);
}

function fmtDiff(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  if (rounded > 0) return `+${rounded.toFixed(1)}`;
  if (rounded < 0) return `−${Math.abs(rounded).toFixed(1)}`;
  return '0.0';
}

function fmtPct(part: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((part / total) * 100)}%`;
}

function parseMadeValue(fraction: string): number {
  const m = String(fraction || '').match(/^(\d+)/);
  return m ? Number(m[1]) || 0 : 0;
}

function parseBasketRatio(
  basketRatio: string,
  expectedDiff: number
): { scored: number; conceded: number } | null {
  const m = String(basketRatio || '').match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!m) return null;
  const n1 = Number(m[1]);
  const n2 = Number(m[2]);
  if (!Number.isFinite(n1) || !Number.isFinite(n2)) return null;
  if (n1 - n2 === expectedDiff) return { scored: n1, conceded: n2 };
  if (n2 - n1 === expectedDiff) return { scored: n2, conceded: n1 };
  return { scored: n1, conceded: n2 };
}

function formatResultLabel(result: LogligTeamGameSummary['teamResult']): string {
  if (result === 'W') return 'ניצחון';
  if (result === 'L') return 'הפסד';
  if (result === 'D') return 'תיקו';
  return 'טרם שוחק';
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

function parseDateToTimestamp(dateStr: string): number | null {
  const key = toComparableDateKey(dateStr);
  if (key) {
    const ts = Date.parse(`${key}T18:00:00`);
    return Number.isNaN(ts) ? null : ts;
  }
  const m = dateStr.trim().match(/(\d{1,2})[./-](\d{1,2})/);
  if (!m) return null;
  const now = new Date();
  const month = Number(m[2]);
  const day = Number(m[1]);
  const year = month >= 9 && now.getMonth() + 1 < 7 ? now.getFullYear() - 1 : now.getFullYear();
  const ts = new Date(year, month - 1, day, 18, 0, 0).getTime();
  return Number.isNaN(ts) ? null : ts;
}

function formatGameTitle(g: LogligTeamGameSummary): string {
  if (g.homeTeamName && g.guestTeamName) {
    return `${g.homeTeamName} — ${g.guestTeamName}`;
  }
  return g.opponent || 'משחק';
}

function hasTeamMarkerMismatch(a: string, b: string): boolean {
  const na = a.trim();
  const nb = b.trim();
  const shomerA = /שומר|חומות/.test(na);
  const shomerB = /שומר|חומות/.test(nb);
  if (shomerA !== shomerB) return true;

  const vetA = na.includes('ותיקים');
  const vetB = nb.includes('ותיקים');
  const youngA = na.includes('צעירים');
  const youngB = nb.includes('צעירים');
  if ((vetA && youngB) || (vetB && youngA)) return true;

  const leumitAA = na.includes('לאומית א');
  const leumitAB = nb.includes('לאומית א');
  const leumitBA = na.includes('לאומית ב');
  const leumitBB = nb.includes('לאומית ב');
  if ((leumitAA && leumitBB) || (leumitAB && leumitBA)) return true;

  const suffixA = na.match(/(?:^|\s)([אבג])['׳"]?$/)?.[1];
  const suffixB = nb.match(/(?:^|\s)([אבג])['׳"]?$/)?.[1];
  if (suffixA && suffixB && suffixA !== suffixB) return true;

  return false;
}

function sheetTeamMatchesTarget(sheetName: string, targetNames: string[]): boolean {
  if (!sheetName.trim()) return false;
  return targetNames.some(
    (target) =>
      target.trim() &&
      !hasTeamMarkerMismatch(sheetName, target) &&
      opponentsSimilar(sheetName, target)
  );
}

function CaveatLine({ notes }: { notes: string[] }) {
  const filtered = notes.filter(Boolean);
  if (filtered.length === 0) return null;
  return (
    <p className="text-[11px] leading-snug text-[#9A2C08] bg-[#FDF2EE]/80 border border-[#F3D2C4] rounded-md px-2 py-1">
      סייג: {filtered.join(' · ')}
    </p>
  );
}

export function OpponentStatsModal({
  authToken = '',
  isDemo = false,
  teamId,
  teamName,
  leagueId,
  seasonId,
  unionId,
  ourTeamName,
  ourLogligTeamId = null,
  statsGames = [],
  rosterPlayers = [],
  onSessionExpired,
  onClose,
}: OpponentStatsModalProps) {
  const [data, setData] = useState<LogligTeamStatsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scope, setScope] = useState<CompetitionScope>('all');
  const [playerSort, setPlayerSort] = useState<PlayerSortField>('default');
  const [playerSortAsc, setPlayerSortAsc] = useState(false);
  const [selectedGame, setSelectedGame] = useState<DisplayGameItem | null>(null);

  useBodyScrollLock(true);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !selectedGame) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, selectedGame]);

  const loadTeamStats = useCallback(
    async (signal?: AbortSignal) => {
      if (isDemo) {
        setErrorMsg(null);
        setData(getDemoTeamStatsResponse(teamId, leagueId, seasonId));
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          teamId: String(teamId),
          seasonId: String(seasonId),
          unionId: String(unionId),
        });
        if (leagueId > 0) {
          params.set('leagueId', String(leagueId));
        }

        const headers: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }

        const res = await fetch(`/api/loglig/team-stats?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers,
          signal,
        });

        if (res.status === 401) {
          onSessionExpired?.();
          return;
        }

        const json = (await res.json().catch(() => ({}))) as LogligTeamStatsResponse;
        if (!res.ok || !json.ok) {
          throw new Error(json.error || 'לא ניתן לטעון את סטטיסטיקת הקבוצה מ-Loglig.');
        }

        setData(json);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(
          err instanceof Error ? err.message : 'שגיאה בטעינת סטטיסטיקת הקבוצה מ-Loglig.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [authToken, isDemo, leagueId, onSessionExpired, seasonId, teamId, unionId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadTeamStats(controller.signal);
    return () => controller.abort();
  }, [loadTeamStats]);

  // Pure Loglig games list & scope filtering
  const logligGames = useMemo(() => data?.games ?? [], [data]);
  const hasCupGames = useMemo(() => logligGames.some((g) => g.isCup), [logligGames]);

  const scopedLogligGames = useMemo(() => {
    if (scope === 'league') return logligGames.filter((g) => !g.isCup);
    if (scope === 'cup') return logligGames.filter((g) => g.isCup);
    return logligGames;
  }, [logligGames, scope]);

  const playedLogligGames = useMemo(
    () =>
      scopedLogligGames.filter(
        (g) => g.ourScore !== null && g.opponentScore !== null
      ),
    [scopedLogligGames]
  );

  const upcomingCount = scopedLogligGames.length - playedLogligGames.length;
  const leaguePlayedCount = useMemo(
    () => logligGames.filter((g) => !g.isCup && g.ourScore !== null && g.opponentScore !== null).length,
    [logligGames]
  );
  const cupPlayedCount = useMemo(
    () => logligGames.filter((g) => g.isCup && g.ourScore !== null && g.opponentScore !== null).length,
    [logligGames]
  );

  // Match ALL games in the Google Sheet involving the viewed team (as primary `g.team` OR as `g.opponent`, across all opponents — not only vs us)
  const matchedSheetRecords = useMemo<SheetMatchRecord[]>(() => {
    if (!statsGames || statsGames.length === 0) return [];

    const viewedOwnMapping = LOGLIG_TEAM_MAPPINGS.find((m) => m.teamId === teamId) ?? null;
    const targetNamesSet = new Set<string>();
    if (teamName.trim()) targetNamesSet.add(teamName.trim());
    if (data?.teamName?.trim()) targetNamesSet.add(data.teamName.trim());
    if (viewedOwnMapping?.logligName) targetNamesSet.add(viewedOwnMapping.logligName);
    for (const lg of logligGames) {
      const selfName = lg.isHome ? lg.homeTeamName : lg.guestTeamName;
      if (selfName?.trim()) targetNamesSet.add(selfName.trim());
    }
    const targetNames = Array.from(targetNamesSet);

    const rawRecords: SheetMatchRecord[] = [];
    for (const g of statsGames) {
      const gTeamMapping = resolveLogligMappingForTeam(g.team);
      const isPrimaryMappedTeam = Boolean(viewedOwnMapping && gTeamMapping?.teamId === teamId);
      const isPrimaryExternalTeam =
        !gTeamMapping && sheetTeamMatchesTarget(g.team, targetNames);
      const isPrimaryTeamInSheet = isPrimaryMappedTeam || isPrimaryExternalTeam;

      if (!isPrimaryTeamInSheet) {
        if (!sheetTeamMatchesTarget(g.opponent, targetNames)) continue;
        if (leagueId > 0 && gTeamMapping) {
          const sameLeague = gTeamMapping.leagueId === leagueId;
          const playedInLoglig = logligGames.some(
            (lg) =>
              lg.leagueId === gTeamMapping.leagueId ||
              lg.opponentTeamId === gTeamMapping.teamId ||
              (g.logligGameId && lg.gameId === g.logligGameId)
          );
          if (!sameLeague && !playedInLoglig) continue;
        }
      }

      const oppMapping = resolveLogligMappingForTeam(g.opponent);
      const isVsOurTeam = isPrimaryTeamInSheet ? Boolean(oppMapping) : Boolean(gTeamMapping);

      const stats = isPrimaryTeamInSheet ? g.oursStats : g.opponentStats;
      const oppStats = isPrimaryTeamInSheet ? g.opponentStats : g.oursStats;
      const score = isPrimaryTeamInSheet ? g.ourScore : g.opponentScore;
      const oppScore = isPrimaryTeamInSheet ? g.opponentScore : g.ourScore;
      const isHome = isPrimaryTeamInSheet ? g.isHome : !g.isHome;
      const quarters = isPrimaryTeamInSheet
        ? g.quarters ?? []
        : (g.quarters ?? []).map((q) => ({
            ...q,
            ours: q.opponent,
            opponent: q.ours,
          }));
      const players = isPrimaryTeamInSheet ? g.players ?? [] : [];
      const opponentName = isPrimaryTeamInSheet
        ? g.opponent
        : gTeamMapping?.logligName || g.team;

      const madeShots =
        (stats?.twoPointers ?? 0) + (stats?.threePointers ?? 0) + (stats?.freeThrows ?? 0);
      const hasShooting = madeShots > 0;
      const hasFouls =
        (stats?.teamFouls ?? 0) > 0 || (hasShooting && (stats?.timeouts ?? 0) > 0);
      const hasTimeouts =
        (stats?.timeouts ?? 0) > 0 || (hasShooting && (stats?.teamFouls ?? 0) > 0);
      const hasQuarters =
        quarters.length > 0 && quarters.some((q) => q.ours > 0 || q.opponent > 0);
      const hasScore = score > 0 || oppScore > 0;

      if (!hasScore && !hasShooting && !hasFouls && !hasTimeouts && !hasQuarters && players.length === 0) {
        continue;
      }

      rawRecords.push({
        game: g,
        isPrimaryTeamInSheet,
        isVsOurTeam,
        ourTeamMapping: isPrimaryTeamInSheet ? gTeamMapping : gTeamMapping,
        ourTeamLogligId: gTeamMapping?.teamId ?? null,
        opponentName,
        isHome,
        score,
        oppScore,
        stats: stats ?? {
          twoPointers: 0,
          threePointers: 0,
          freeThrows: 0,
          teamFouls: 0,
          timeouts: 0,
        },
        oppStats: oppStats ?? {
          twoPointers: 0,
          threePointers: 0,
          freeThrows: 0,
          teamFouls: 0,
          timeouts: 0,
        },
        quarters,
        players,
        hasScore,
        hasShooting,
        hasFouls,
        hasTimeouts,
        hasQuarters,
      });
    }

    // Prioritize records where this team is the primary sheet team (so player rows are kept) and deduplicate same derby matchup
    rawRecords.sort((a, b) => Number(b.isPrimaryTeamInSheet) - Number(a.isPrimaryTeamInSheet));
    const deduped: SheetMatchRecord[] = [];
    for (const rec of rawRecords) {
      const recDm = normalizeDayMonth(rec.game.dateStr);
      const duplicate = deduped.some((existing) => {
        if (rec.game.logligGameId && existing.game.logligGameId === rec.game.logligGameId) {
          return true;
        }
        const exDm = normalizeDayMonth(existing.game.dateStr);
        return Boolean(
          recDm &&
            exDm &&
            recDm === exDm &&
            opponentsSimilar(existing.opponentName, rec.opponentName)
        );
      });
      if (!duplicate) {
        deduped.push(rec);
      }
    }

    return deduped;
  }, [data?.teamName, leagueId, logligGames, statsGames, teamId, teamName]);

  // 1. LOGLIG SUMMARY (Top 4 KPIs, Quarters & Trends, Attack/Defense Range, Home/Away & Roster)
  const logligSummary = useMemo(() => {
    const standing = data?.standing ?? null;
    const nGames = playedLogligGames.length;
    const parsedRatio = standing
      ? parseBasketRatio(standing.basketRatio, standing.diff)
      : null;

    const useStandingsTotals = Boolean(
      standing &&
        standing.games > 0 &&
        parsedRatio &&
        (scope === 'league' || (scope === 'all' && !hasCupGames) || nGames === 0)
    );

    if (!useStandingsTotals && nGames === 0) {
      return null;
    }

    let wins = 0;
    let losses = 0;
    let ourPtsTotal = 0;
    let oppPtsTotal = 0;
    let kpiGamesCount = nGames;
    let kpisFromStandings = false;

    if (useStandingsTotals && standing && parsedRatio) {
      wins = standing.wins;
      losses = standing.losses;
      ourPtsTotal = parsedRatio.scored;
      oppPtsTotal = parsedRatio.conceded;
      kpiGamesCount = standing.games;
      kpisFromStandings = true;
    } else {
      for (const g of playedLogligGames) {
        const myScore = g.ourScore ?? 0;
        const oppScore = g.opponentScore ?? 0;
        if (myScore > oppScore) wins += 1;
        else if (myScore < oppScore) losses += 1;
        ourPtsTotal += myScore;
        oppPtsTotal += oppScore;
      }
    }

    let homeWins = 0;
    let homeLosses = 0;
    let awayWins = 0;
    let awayLosses = 0;

    const quarterTotals = [1, 2, 3, 4].map((q) => ({
      quarter: q,
      label: `ר${q}`,
      oursSum: 0,
      oppSum: 0,
      count: 0,
    }));
    let quarterGamesCount = 0;

    let logligFoulsTotal = 0;
    let logligFoulsCount = 0;

    for (const g of playedLogligGames) {
      const myScore = g.ourScore ?? 0;
      const oppScore = g.opponentScore ?? 0;
      if (myScore > oppScore) {
        if (g.isHome) homeWins += 1;
        else awayWins += 1;
      } else if (myScore < oppScore) {
        if (g.isHome) homeLosses += 1;
        else awayLosses += 1;
      }

      let gameHasQuarter = false;
      for (const qt of quarterTotals) {
        const match = g.quarters?.find((item) => item.quarter === qt.quarter);
        if (match) {
          qt.oursSum += match.ours;
          qt.oppSum += match.opponent;
          qt.count += 1;
          gameHasQuarter = true;
        }
      }
      if (gameHasQuarter) quarterGamesCount += 1;

      if (g.teamPlayers.some((p) => p.pf > 0)) {
        logligFoulsCount += 1;
        for (const p of g.teamPlayers) {
          logligFoulsTotal += p.pf || 0;
        }
      }
    }

    const quarterAvgs = quarterTotals.map((q) => ({
      quarter: q.quarter,
      label: q.label,
      count: q.count,
      oursAvg: q.count > 0 ? q.oursSum / q.count : 0,
      oppAvg: q.count > 0 ? q.oppSum / q.count : 0,
      diffAvg: q.count > 0 ? (q.oursSum - q.oppSum) / q.count : 0,
    }));
    const activeQuarterAvgs = quarterAvgs.filter((q) => q.count > 0);
    const hasQuarterData = activeQuarterAvgs.length > 0;
    const sortedByDiff = [...activeQuarterAvgs].sort((a, b) => b.diffAvg - a.diffAvg);
    const strongestQuarter = sortedByDiff[0] ?? null;
    const weakestQuarter = sortedByDiff[sortedByDiff.length - 1] ?? null;
    const quarterUnevenSample =
      activeQuarterAvgs.length > 1 &&
      new Set(activeQuarterAvgs.map((q) => q.count)).size > 1;

    const ourScores = playedLogligGames.map((g) => g.ourScore ?? 0);
    const oppScores = playedLogligGames.map((g) => g.opponentScore ?? 0);

    return {
      gamesCount: kpiGamesCount,
      playedGamesListCount: nGames,
      kpisFromStandings,
      wins,
      losses,
      winPct: kpiGamesCount > 0 ? Math.round((wins / kpiGamesCount) * 100) : 0,
      ourPtsTotal,
      oppPtsTotal,
      ourAvg: kpiGamesCount > 0 ? ourPtsTotal / kpiGamesCount : 0,
      oppAvg: kpiGamesCount > 0 ? oppPtsTotal / kpiGamesCount : 0,
      diffAvg: kpiGamesCount > 0 ? (ourPtsTotal - oppPtsTotal) / kpiGamesCount : 0,
      homeWins,
      homeLosses,
      awayWins,
      awayLosses,
      quarterAvgs,
      hasQuarterData,
      quarterGamesCount,
      quarterUnevenSample,
      strongestQuarter,
      weakestQuarter,
      hasScoreRange: nGames > 0,
      minOurScore: nGames > 0 ? Math.min(...ourScores) : 0,
      maxOurScore: nGames > 0 ? Math.max(...ourScores) : 0,
      minOppScore: nGames > 0 ? Math.min(...oppScores) : 0,
      maxOppScore: nGames > 0 ? Math.max(...oppScores) : 0,
      logligFoulsCount,
      logligFoulsAvg: logligFoulsCount > 0 ? logligFoulsTotal / logligFoulsCount : 0,
    };
  }, [data?.standing, hasCupGames, playedLogligGames, scope]);

  const teamRosterPlayers = useMemo(() => {
    if (!rosterPlayers || rosterPlayers.length === 0) return [];
    const ownMapping = LOGLIG_TEAM_MAPPINGS.find((m) => m.teamId === teamId) ?? null;
    const candidateNames = ownMapping
      ? [ownMapping.appTeamName]
      : [data?.teamName, teamName].filter((n): n is string => Boolean(n && n.trim()));
    if (candidateNames.length === 0) return [];
    return rosterPlayers.filter((rp) =>
      candidateNames.some((cand) => playerMatchesTeam(rp, cand))
    );
  }, [data?.teamName, rosterPlayers, teamId, teamName]);

  // 2. SHEET SUMMARY (Shooting breakdown from ALL sheet games of this team + Top 3 scorers from 'שחקנים' tab)
  const sheetSummary = useMemo(() => {
    if (matchedSheetRecords.length === 0) {
      return null;
    }

    const viewedDisplayName = (data?.teamName || teamName || '').trim();
    const findMasterRosterMatch = (playerId?: string, name?: string): Player | undefined => {
      if (teamRosterPlayers.length === 0) return undefined;
      if (playerId) {
        const byId = teamRosterPlayers.find((rp) => rp.id === playerId);
        if (byId) return byId;
      }
      const nk = normalizePlayerKey(name ?? '');
      if (!nk) return undefined;
      return teamRosterPlayers.find((rp) => normalizePlayerKey(rp.name) === nk);
    };

    let shootingCount = 0;
    let shootingVsUsCount = 0;
    let shootingVsOthersCount = 0;
    let our2Total = 0;
    let our3Total = 0;
    let ourFtTotal = 0;
    let shootingScoreTotal = 0;

    let foulsCount = 0;
    let foulsTotal = 0;

    let timeoutsCount = 0;
    let timeoutsTotal = 0;

    let playerGamesCount = 0;
    let playerGamesPtsTotal = 0;
    let playerVsUsCount = 0;
    let playerVsOthersCount = 0;

    const byPlayerKey = new Map<
      string,
      {
        playerId: string;
        name: string;
        classification: number | null;
        inAppRoster: boolean;
        games: number;
        totalPts: number;
        seasonHigh: number;
        twoSum: number;
        threeSum: number;
        ftSum: number;
        foulsSum: number;
      }
    >();

    for (const rec of matchedSheetRecords) {
      if (rec.hasShooting) {
        shootingCount += 1;
        if (rec.isVsOurTeam) shootingVsUsCount += 1;
        else shootingVsOthersCount += 1;
        our2Total += rec.stats.twoPointers;
        our3Total += rec.stats.threePointers;
        ourFtTotal += rec.stats.freeThrows;
        if (rec.hasScore) {
          shootingScoreTotal += rec.score;
        }
      }

      if (rec.hasFouls) {
        foulsCount += 1;
        foulsTotal += rec.stats.teamFouls;
      }

      if (rec.hasTimeouts) {
        timeoutsCount += 1;
        timeoutsTotal += rec.stats.timeouts;
      }

      if (rec.isPrimaryTeamInSheet && rec.players.length > 0) {
        playerGamesCount += 1;
        if (rec.hasScore) playerGamesPtsTotal += rec.score;
        if (rec.isVsOurTeam) playerVsUsCount += 1;
        else playerVsOthersCount += 1;

        for (const p of rec.players) {
          const cleanName = p.name.trim();
          if (!cleanName) continue;
          const normKey = normalizePlayerKey(cleanName);
          const rosterMatch = findMasterRosterMatch(p.playerId, cleanName);
          const resolvedId =
            p.playerId?.trim() ||
            rosterMatch?.id ||
            makePlayerId(rec.game.team || viewedDisplayName, cleanName);
          const key = normKey || resolvedId;
          const existing = byPlayerKey.get(key) ?? {
            playerId: resolvedId,
            name: cleanName,
            classification:
              typeof p.classification === 'number'
                ? p.classification
                : rosterMatch && Number.isFinite(rosterMatch.score)
                  ? rosterMatch.score
                  : null,
            inAppRoster: Boolean(rosterMatch),
            games: 0,
            totalPts: 0,
            seasonHigh: 0,
            twoSum: 0,
            threeSum: 0,
            ftSum: 0,
            foulsSum: 0,
          };

          if (!existing.playerId && resolvedId) existing.playerId = resolvedId;
          if (existing.classification === null && typeof p.classification === 'number') {
            existing.classification = p.classification;
          }
          if (rosterMatch) existing.inAppRoster = true;

          existing.games += 1;
          existing.totalPts += p.points;
          if (p.points > existing.seasonHigh) existing.seasonHigh = p.points;
          existing.twoSum += p.twoPointers;
          existing.threeSum += p.threePointers;
          existing.ftSum += p.freeThrows;
          existing.foulsSum += p.fouls;
          byPlayerKey.set(key, existing);
        }
      }
    }

    const our2PtsTotal = our2Total * 2;
    const our3PtsTotal = our3Total * 3;
    const ourFtPtsTotal = ourFtTotal;
    const ourScoringSum = our2PtsTotal + our3PtsTotal + ourFtPtsTotal;
    const shootingScoreGap = shootingScoreTotal > 0 ? shootingScoreTotal - ourScoringSum : 0;

    const sheetPlayers: AggregatedOpponentPlayerRow[] = Array.from(byPlayerKey.entries()).map(
      ([key, item]) => ({
        key,
        playerId: item.playerId,
        name: item.name,
        classification: item.classification,
        inLogligRoster: false,
        inSheetPlayers: true,
        inAppRoster: item.inAppRoster,
        games: item.games,
        totalPts: item.totalPts,
        ptsShare: playerGamesPtsTotal > 0 ? (item.totalPts / playerGamesPtsTotal) * 100 : 0,
        seasonHigh: item.seasonHigh,
        ppg: item.games > 0 ? item.totalPts / item.games : 0,
        twoPpg: item.games > 0 ? item.twoSum / item.games : 0,
        threePpg: item.games > 0 ? item.threeSum / item.games : 0,
        ftPpg: item.games > 0 ? item.ftSum / item.games : 0,
        foulsPpg: item.games > 0 ? item.foulsSum / item.games : 0,
      })
    );

    const top3Scorers = [...sheetPlayers]
      .sort((a, b) => b.ppg - a.ppg || b.totalPts - a.totalPts || b.games - a.games)
      .slice(0, 3);

    return {
      totalSheetGamesCount: matchedSheetRecords.length,
      shootingCount,
      shootingOnlyVsUs: shootingCount > 0 && shootingVsOthersCount === 0 && shootingVsUsCount > 0,
      our2Total,
      our3Total,
      ourFtTotal,
      our2Avg: shootingCount > 0 ? our2Total / shootingCount : 0,
      our3Avg: shootingCount > 0 ? our3Total / shootingCount : 0,
      ourFtAvg: shootingCount > 0 ? ourFtTotal / shootingCount : 0,
      our2PtsAvg: shootingCount > 0 ? our2PtsTotal / shootingCount : 0,
      our3PtsAvg: shootingCount > 0 ? our3PtsTotal / shootingCount : 0,
      ourFtPtsAvg: shootingCount > 0 ? ourFtPtsTotal / shootingCount : 0,
      our2PtsTotal,
      our3PtsTotal,
      ourFtPtsTotal,
      ourScoringSum,
      shootingScoreGap,
      foulsCount,
      foulsAvg: foulsCount > 0 ? foulsTotal / foulsCount : 0,
      timeoutsCount,
      timeoutsAvg: timeoutsCount > 0 ? timeoutsTotal / timeoutsCount : 0,
      playerGamesCount,
      playersOnlyVsUs: playerGamesCount > 0 && playerVsOthersCount === 0 && playerVsUsCount > 0,
      sheetPlayers,
      top3Scorers,
    };
  }, [data?.teamName, matchedSheetRecords, teamName, teamRosterPlayers]);

  // Display list of games (Loglig games enriched with matched sheet records + any sheet-only games tagged cleanly)
  const displayGames = useMemo<DisplayGameItem[]>(() => {
    const usedSheetIds = new Set<string>();
    const merged: DisplayGameItem[] = [];

    for (const lg of scopedLogligGames) {
      let matched: SheetMatchRecord | null = null;
      let bestMatchScore = 0;

      for (const rec of matchedSheetRecords) {
        if (usedSheetIds.has(rec.game.id)) continue;

        if (rec.game.logligGameId && lg.gameId && rec.game.logligGameId === lg.gameId) {
          matched = rec;
          bestMatchScore = 100;
          break;
        }

        const sameOpponent =
          (!rec.isPrimaryTeamInSheet &&
            rec.ourTeamLogligId !== null &&
            lg.opponentTeamId === rec.ourTeamLogligId) ||
          (!hasTeamMarkerMismatch(lg.opponent, rec.opponentName) &&
            opponentsSimilar(lg.opponent, rec.opponentName));

        if (!sameOpponent) continue;

        const lgDm = normalizeDayMonth(lg.dateStr);
        const recDm = normalizeDayMonth(rec.game.dateStr);
        const hasBothDates = Boolean(lgDm && recDm);
        const sameDate = Boolean(hasBothDates && lgDm === recDm);
        const sameScore =
          lg.ourScore !== null &&
          lg.opponentScore !== null &&
          rec.hasScore &&
          lg.ourScore === rec.score &&
          lg.opponentScore === rec.oppScore;
        const stageRound = !lg.isCup ? Number(lg.stage.match(/\d+/)?.[0] ?? 0) : 0;
        const sameRound = stageRound > 0 && stageRound === rec.game.round;

        const qualifies =
          sameDate ||
          (sameScore && (!hasBothDates || lgDm === recDm)) ||
          (!hasBothDates && sameRound);

        if (!qualifies) continue;

        const candidateScore =
          (sameDate ? 5 : 0) +
          (sameScore ? 4 : 0) +
          (sameRound ? 2 : 0) +
          (lg.isHome === rec.isHome ? 1 : 0);

        if (candidateScore > bestMatchScore) {
          bestMatchScore = candidateScore;
          matched = rec;
        }
      }

      if (matched) usedSheetIds.add(matched.game.id);

      merged.push({
        ...lg,
        sheetRecord: matched,
        isSheetOnlyGame: false,
      });
    }

    if (scope !== 'cup') {
      const viewedTeamDisplayName = data?.teamName || teamName;
      for (const rec of matchedSheetRecords) {
        if (usedSheetIds.has(rec.game.id)) continue;
        if (scope === 'league' && rec.game.notes?.includes('גביע')) continue;

        const isCupNote = Boolean(rec.game.notes?.includes('גביע'));
        const ts = parseDateToTimestamp(rec.game.dateStr);
        const teamResult: 'W' | 'L' | 'D' =
          rec.score > rec.oppScore ? 'W' : rec.score < rec.oppScore ? 'L' : 'D';

        merged.push({
          gameId: rec.game.logligGameId ?? null,
          leagueId: rec.ourTeamMapping?.leagueId ?? leagueId,
          isCup: isCupNote,
          competitionName: isCupNote ? 'גביע (גיליון)' : 'גיליון המשחקים',
          stage: rec.game.round > 0 ? `מחזור ${rec.game.round}` : 'תועד בגיליון',
          status: 'תועד בגיליון',
          isFinished: true,
          dateStr: rec.game.dateStr,
          timeStr: '',
          isoTimestamp: ts,
          dayOfWeekHe: '',
          venue: '',
          homeTeamId: rec.isHome ? teamId : rec.ourTeamLogligId,
          homeTeamName: rec.isHome ? viewedTeamDisplayName : rec.opponentName,
          guestTeamId: rec.isHome ? rec.ourTeamLogligId : teamId,
          guestTeamName: rec.isHome ? rec.opponentName : viewedTeamDisplayName,
          opponentTeamId: rec.ourTeamLogligId,
          opponent: rec.opponentName,
          isHome: rec.isHome,
          ourScore: rec.hasScore ? rec.score : null,
          opponentScore: rec.hasScore ? rec.oppScore : null,
          teamResult: rec.hasScore ? teamResult : null,
          quarters: rec.quarters,
          teamPlayers: [],
          sheetRecord: rec,
          isSheetOnlyGame: true,
        });
      }
    }

    merged.sort((a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0));
    return merged;
  }, [data?.teamName, leagueId, matchedSheetRecords, scope, scopedLogligGames, teamId, teamName]);

  const rosterNames = useMemo(() => data?.rosterNames ?? [], [data?.rosterNames]);
  const displayTeamName = data?.teamName || teamName;

  // Full player table + Roster comparison (merges 'שחקנים' tab or Loglig Box Scores with Loglig rosterNames & master app roster)
  const { sortedPlayersTable, playersTableSource, rosterComparison } = useMemo<{
    sortedPlayersTable: AggregatedOpponentPlayerRow[];
    playersTableSource: 'sheet' | 'loglig' | 'roster' | 'none';
    rosterComparison: {
      logligRosterCount: number;
      sheetPlayersCount: number;
      appRosterCount: number;
      matchedLogligAndSheet: number;
      logligOnlyCount: number;
      sheetOnlyCount: number;
    };
  }>(() => {
    const mergedMap = new Map<string, AggregatedOpponentPlayerRow>();
    let source: 'sheet' | 'loglig' | 'roster' | 'none' = 'none';
    const viewedName = displayTeamName.trim();

    const findRosterMatch = (playerId?: string, name?: string): Player | undefined => {
      if (teamRosterPlayers.length === 0) return undefined;
      if (playerId) {
        const byId = teamRosterPlayers.find((rp) => rp.id === playerId);
        if (byId) return byId;
      }
      const nk = normalizePlayerKey(name ?? '');
      if (!nk) return undefined;
      return teamRosterPlayers.find((rp) => normalizePlayerKey(rp.name) === nk);
    };

    if (sheetSummary && sheetSummary.sheetPlayers.length > 0) {
      source = 'sheet';
      for (const row of sheetSummary.sheetPlayers) {
        const key = normalizePlayerKey(row.name) || row.key;
        mergedMap.set(key, { ...row, key });
      }
    } else {
      const boxGames = playedLogligGames.filter((g) =>
        g.teamPlayers.some(
          (p) =>
            p.pts > 0 ||
            parseMadeValue(p.fg) > 0 ||
            parseMadeValue(p.threePt) > 0 ||
            parseMadeValue(p.ft) > 0 ||
            p.pf > 0
        )
      );
      if (boxGames.length > 0) {
        const boxPtsTotal = boxGames.reduce((s, g) => s + (g.ourScore ?? 0), 0);
        const byKey = new Map<
          string,
          {
            name: string;
            games: number;
            totalPts: number;
            seasonHigh: number;
            twoSum: number;
            threeSum: number;
            ftSum: number;
            foulsSum: number;
          }
        >();

        for (const g of boxGames) {
          for (const p of g.teamPlayers) {
            const cleanName = p.name.trim();
            if (!cleanName) continue;
            const fgm = parseMadeValue(p.fg);
            const tpm = parseMadeValue(p.threePt);
            const ftm = parseMadeValue(p.ft);
            const played =
              p.pts > 0 ||
              fgm > 0 ||
              tpm > 0 ||
              ftm > 0 ||
              p.pf > 0 ||
              (p.min && p.min !== '0' && p.min !== '—');
            if (!played) continue;

            const key = normalizePlayerKey(cleanName) || cleanName.toLowerCase();
            const existing = byKey.get(key) ?? {
              name: cleanName,
              games: 0,
              totalPts: 0,
              seasonHigh: 0,
              twoSum: 0,
              threeSum: 0,
              ftSum: 0,
              foulsSum: 0,
            };
            existing.games += 1;
            existing.totalPts += p.pts;
            if (p.pts > existing.seasonHigh) existing.seasonHigh = p.pts;
            existing.twoSum += Math.max(0, fgm - tpm);
            existing.threeSum += tpm;
            existing.ftSum += ftm;
            existing.foulsSum += p.pf || 0;
            byKey.set(key, existing);
          }
        }

        if (byKey.size > 0) {
          source = 'loglig';
          for (const [key, item] of byKey.entries()) {
            const rosterMatch = findRosterMatch(undefined, item.name);
            mergedMap.set(key, {
              key,
              playerId: rosterMatch?.id || makePlayerId(viewedName, item.name),
              name: item.name,
              classification:
                rosterMatch && Number.isFinite(rosterMatch.score) ? rosterMatch.score : null,
              inLogligRoster: false,
              inSheetPlayers: false,
              inAppRoster: Boolean(rosterMatch),
              games: item.games,
              totalPts: item.totalPts,
              ptsShare: boxPtsTotal > 0 ? (item.totalPts / boxPtsTotal) * 100 : 0,
              seasonHigh: item.seasonHigh,
              ppg: item.games > 0 ? item.totalPts / item.games : 0,
              twoPpg: item.games > 0 ? item.twoSum / item.games : 0,
              threePpg: item.games > 0 ? item.threeSum / item.games : 0,
              ftPpg: item.games > 0 ? item.ftSum / item.games : 0,
              foulsPpg: item.games > 0 ? item.foulsSum / item.games : 0,
            });
          }
        }
      }
    }

    // Merge Loglig registered squad names to compare directly against 'שחקנים' tab
    for (const rawRosterName of rosterNames) {
      const cleanName = rawRosterName.trim();
      if (!cleanName) continue;
      const key = normalizePlayerKey(cleanName) || cleanName.toLowerCase();
      const existing = mergedMap.get(key);
      const rosterMatch = findRosterMatch(existing?.playerId, cleanName);
      if (existing) {
        existing.inLogligRoster = true;
        if (!existing.playerId) {
          existing.playerId = rosterMatch?.id || makePlayerId(viewedName, cleanName);
        }
        if (existing.classification === null && rosterMatch && Number.isFinite(rosterMatch.score)) {
          existing.classification = rosterMatch.score;
        }
        if (rosterMatch) existing.inAppRoster = true;
      } else {
        mergedMap.set(key, {
          key,
          playerId: rosterMatch?.id || makePlayerId(viewedName, cleanName),
          name: cleanName,
          classification:
            rosterMatch && Number.isFinite(rosterMatch.score) ? rosterMatch.score : null,
          inLogligRoster: true,
          inSheetPlayers: false,
          inAppRoster: Boolean(rosterMatch),
          games: 0,
          totalPts: 0,
          ptsShare: 0,
          seasonHigh: 0,
          ppg: 0,
          twoPpg: 0,
          threePpg: 0,
          ftPpg: 0,
          foulsPpg: 0,
        });
      }
    }

    // Merge our master app roster players when viewing one of our own teams
    for (const rp of teamRosterPlayers) {
      const cleanName = rp.name.trim();
      if (!cleanName) continue;
      const key = normalizePlayerKey(cleanName) || rp.id;
      const existing = mergedMap.get(key);
      if (existing) {
        existing.inAppRoster = true;
        if (!existing.playerId) existing.playerId = rp.id;
        if (existing.classification === null && Number.isFinite(rp.score)) {
          existing.classification = rp.score;
        }
      } else {
        mergedMap.set(key, {
          key,
          playerId: rp.id,
          name: cleanName,
          classification: Number.isFinite(rp.score) ? rp.score : null,
          inLogligRoster: false,
          inSheetPlayers: false,
          inAppRoster: true,
          games: 0,
          totalPts: 0,
          ptsShare: 0,
          seasonHigh: 0,
          ppg: 0,
          twoPpg: 0,
          threePpg: 0,
          ftPpg: 0,
          foulsPpg: 0,
        });
      }
    }

    const baseRows = Array.from(mergedMap.values());
    if (source === 'none' && baseRows.length > 0) {
      source = 'roster';
    }

    const logligRosterCount = baseRows.filter((r) => r.inLogligRoster).length;
    const sheetPlayersCount = baseRows.filter((r) => r.inSheetPlayers).length;
    const appRosterCount = baseRows.filter((r) => r.inAppRoster).length;
    const matchedLogligAndSheet = baseRows.filter(
      (r) => r.inLogligRoster && r.inSheetPlayers
    ).length;
    const logligOnlyCount = baseRows.filter((r) => r.inLogligRoster && !r.inSheetPlayers).length;
    const sheetOnlyCount = baseRows.filter((r) => !r.inLogligRoster && r.inSheetPlayers).length;

    baseRows.sort((a, b) => {
      const dir = playerSortAsc ? 1 : -1;
      if (playerSort === 'default' || playerSort === 'ppg') {
        if (playerSort === 'default') {
          const aHasGames = a.games > 0 ? 1 : 0;
          const bHasGames = b.games > 0 ? 1 : 0;
          if (aHasGames !== bHasGames) return bHasGames - aHasGames;
          return b.ppg - a.ppg || b.totalPts - a.totalPts || a.name.localeCompare(b.name, 'he');
        }
        return (a.ppg - b.ppg) * dir || b.totalPts - a.totalPts;
      }
      if (playerSort === 'playerId') return a.playerId.localeCompare(b.playerId, 'en') * dir;
      if (playerSort === 'classification') {
        const ca = typeof a.classification === 'number' ? a.classification : -1;
        const cb = typeof b.classification === 'number' ? b.classification : -1;
        return (ca - cb) * dir;
      }
      if (playerSort === 'totalPts') return (a.totalPts - b.totalPts) * dir;
      if (playerSort === 'ptsShare') return (a.ptsShare - b.ptsShare) * dir;
      if (playerSort === 'seasonHigh') return (a.seasonHigh - b.seasonHigh) * dir;
      if (playerSort === 'games') return (a.games - b.games) * dir;
      if (playerSort === 'twoPpg') return (a.twoPpg - b.twoPpg) * dir;
      if (playerSort === 'threePpg') return (a.threePpg - b.threePpg) * dir;
      if (playerSort === 'ftPpg') return (a.ftPpg - b.ftPpg) * dir;
      if (playerSort === 'foulsPpg') return (a.foulsPpg - b.foulsPpg) * dir;
      return a.name.localeCompare(b.name, 'he') * dir;
    });

    return {
      sortedPlayersTable: baseRows,
      playersTableSource: source,
      rosterComparison: {
        logligRosterCount,
        sheetPlayersCount,
        appRosterCount,
        matchedLogligAndSheet,
        logligOnlyCount,
        sheetOnlyCount,
      },
    };
  }, [
    displayTeamName,
    playedLogligGames,
    playerSort,
    playerSortAsc,
    rosterNames,
    sheetSummary,
    teamRosterPlayers,
  ]);

  const maxQuarterAvg = useMemo(() => {
    if (!logligSummary) return 20;
    const maxVal = Math.max(
      12,
      ...logligSummary.quarterAvgs.flatMap((q) => [q.oursAvg, q.oppAvg])
    );
    return Math.ceil(maxVal / 5) * 5;
  }, [logligSummary]);

  const togglePlayerSort = (field: PlayerSortField) => {
    if (playerSort === field) {
      setPlayerSortAsc((prev) => !prev);
    } else {
      setPlayerSort(field);
      setPlayerSortAsc(field === 'name' || field === 'playerId');
    }
  };

  const standing = data?.standing ?? null;
  const totalLogligSeasonGames = logligSummary?.gamesCount ?? 0;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-[#14181F]/65 md:backdrop-blur-[2px] overscroll-contain flex items-stretch justify-stretch p-1.5 sm:p-2.5 md:p-3"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="opponent-stats-modal-title"
        className="relative w-full h-full bg-[#F6F5F2] border border-[#D5D1C8] rounded-xl shadow-[0_24px_60px_rgba(20,24,31,0.28)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <header className="bg-[#232933] text-white px-3.5 sm:px-5 py-3 flex flex-col gap-2 shrink-0">
          <div className="flex flex-nowrap items-start justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0 flex-1 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                aria-label="חזרה למסך הקודם"
                title="חזרה למסך הקודם"
                className="min-h-[36px] min-w-[36px] px-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors shrink-0"
              >
                <ArrowRight className="w-4 h-4" />
                <span className="hidden sm:inline">חזרה</span>
              </button>
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-white/75">
                <span className="font-medium text-white/90">סטטיסטיקת יריבה</span>
                {data?.leagueName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{data.leagueName}</span>
                  </>
                )}
                {!isLoading && data && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {logligSummary?.gamesCount ?? playedLogligGames.length} משחקים שוחקו
                      {upcomingCount > 0 ? ` · ${upcomingCount} קרובים` : ''}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="ms-auto self-start flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadTeamStats()}
                disabled={isLoading}
                aria-label="רענן נתוני קבוצה"
                title="רענן מ-Loglig"
                className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">רענן</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="סגור חלונית"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="w-full">
            <h2
              id="opponent-stats-modal-title"
              className="text-base sm:text-xl font-extrabold leading-snug break-words"
            >
              {displayTeamName}
            </h2>
          </div>
        </header>

        {/* Scrollable Inner Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 space-y-4">
          {/* Context Header Card */}
          <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-3 sm:p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[#5B6472]">
                סטטיסטיקת <span className="font-semibold text-[#14181F]">{displayTeamName}</span>
                {!isLoading && data && (
                  <>
                    <span aria-hidden="true" className="mx-1.5 text-[#D5D1C8]">·</span>
                    <span className="font-mono tabular-nums">
                      {logligSummary?.gamesCount ?? playedLogligGames.length} משחקים ב-Loglig
                    </span>
                    {hasCupGames && (
                      <>
                        <span aria-hidden="true" className="mx-1.5 text-[#D5D1C8]">·</span>
                        <span className="font-mono tabular-nums">
                          {leaguePlayedCount} ליגה, {cupPlayedCount} גביע
                        </span>
                      </>
                    )}
                    {sheetSummary && (
                      <>
                        <span aria-hidden="true" className="mx-1.5 text-[#D5D1C8]">·</span>
                        <span className="text-[#D94E1F] font-medium">
                          {sheetSummary.totalSheetGamesCount} טפסים בגיליון המשחקים
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>

              {hasCupGames && (
                <div
                  className="flex items-center gap-1 p-1 bg-[#ECEAE4] rounded-lg w-fit"
                  role="group"
                  aria-label="סינון מסגרת"
                >
                  {(
                    [
                      { id: 'all', label: 'הכל' },
                      { id: 'league', label: 'ליגה' },
                      { id: 'cup', label: 'גביע' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setScope(opt.id)}
                      className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        scope === opt.id
                          ? 'bg-white text-[#14181F] font-semibold shadow-[0_1px_2px_rgba(20,24,31,0.06)]'
                          : 'text-[#5B6472] hover:text-[#14181F]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#ECEAE4] text-[11px] text-[#5B6472]" dir="rtl">
              ממוצעי נקודות, טווחים, בית/חוץ ורבעים מבוססים על{' '}
              <span dir="ltr" className="inline-block">
                Loglig
              </span>{' '}
              · פילוח קליעות והקולעים המובילים מבוססים על כל המשחקים המתועדים בגיליון המשחקים
            </div>
          </section>

          {/* Standings Summary Strip */}
          {isLoading && !data ? (
            <div className="bg-white border border-[#E4E1DA] rounded-xl grid grid-cols-4 divide-x divide-x-reverse divide-[#ECEAE4]">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-[58px] sm:h-[74px] p-2.5 sm:p-4 animate-pulse space-y-1.5 flex flex-col items-center sm:items-start justify-center"
                >
                  <div className="h-2.5 w-10 sm:w-14 bg-[#ECEAE4] rounded" />
                  <div className="h-4 sm:h-5 w-8 sm:w-12 bg-[#ECEAE4] rounded" />
                </div>
              ))}
            </div>
          ) : standing ? (
            <section
              aria-label="סיכום מצב בטבלה"
              className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden"
            >
              <div className="grid grid-cols-4 divide-x divide-x-reverse divide-[#ECEAE4]">
                <div className="px-2 py-2 sm:px-4 sm:py-2.5 text-center sm:text-start min-w-0">
                  <div className="text-[11px] sm:text-xs text-[#5B6472] truncate">מיקום</div>
                  <div className="mt-0.5 font-display text-base sm:text-xl font-bold font-mono tabular-nums text-[#14181F] leading-tight">
                    {standing.rank > 0 ? (
                      <span dir="ltr" className="inline-block">
                        #{standing.rank}
                      </span>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
                <div className="px-2 py-2 sm:px-4 sm:py-2.5 text-center sm:text-start min-w-0">
                  <div className="text-[11px] sm:text-xs text-[#5B6472] truncate">מאזן</div>
                  <div className="mt-0.5 font-display text-base sm:text-xl font-bold font-mono tabular-nums text-[#14181F] leading-tight whitespace-nowrap">
                    {standing.wins}-{standing.losses}
                  </div>
                </div>
                <div className="px-1.5 py-2 sm:px-4 sm:py-2.5 text-center sm:text-start min-w-0">
                  <div className="text-[11px] sm:text-xs text-[#5B6472] truncate">יחס סלים</div>
                  <div className="mt-0.5 flex flex-wrap items-baseline justify-center sm:justify-start gap-x-1 leading-tight">
                    <span
                      dir="ltr"
                      className="font-display text-xs sm:text-lg font-bold font-mono tabular-nums text-[#14181F] whitespace-nowrap"
                    >
                      {standing.basketRatio ? standing.basketRatio.replace(/\s*-\s*/g, '-') : '—'}
                    </span>
                    <span
                      dir="ltr"
                      className={`text-[10px] sm:text-xs font-mono tabular-nums font-semibold whitespace-nowrap ${
                        standing.diff > 0
                          ? 'text-[#15803D]'
                          : standing.diff < 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#5B6472]'
                      }`}
                    >
                      ({standing.diff > 0 ? `+${standing.diff}` : standing.diff})
                    </span>
                  </div>
                </div>
                <div className="px-2 py-2 sm:px-4 sm:py-2.5 text-center sm:text-start min-w-0">
                  <div className="text-[11px] sm:text-xs text-[#5B6472] truncate">נקודות</div>
                  <div className="mt-0.5 font-display text-base sm:text-xl font-bold font-mono tabular-nums text-[#14181F] leading-tight">
                    {standing.points}
                  </div>
                </div>
              </div>
              {hasCupGames && scope === 'all' && (
                <div className="px-3 py-1.5 bg-[#FAF9F7] border-t border-[#ECEAE4] text-[11px] text-[#9A2C08]">
                  סייג: סיכום הטבלה מתייחס לטבלת הליגה הרשמית ב-Loglig בלבד (ללא משחקי גביע).
                </div>
              )}
            </section>
          ) : null}

          {errorMsg && (
            <div
              role="alert"
              className="bg-white border border-[#E4E1DA] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-[#B91C1C]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {errorMsg}
                  {sheetSummary ? ' מוצגים הנתונים הקיימים מטפסי המשחק בגיליון.' : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void loadTeamStats()}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] whitespace-nowrap w-fit"
              >
                נסה שוב
              </button>
            </div>
          )}

          {isLoading && !data && !sheetSummary ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-[#E4E1DA] rounded-xl p-4 h-24 animate-pulse space-y-2"
                  >
                    <div className="h-3 w-20 bg-[#ECEAE4] rounded" />
                    <div className="h-7 w-16 bg-[#ECEAE4] rounded" />
                  </div>
                ))}
              </div>
              <div className="bg-white border border-[#E4E1DA] rounded-xl p-8 text-center text-sm text-[#5B6472]">
                טוען נתוני משחקים ורבעים מ-Loglig עבור {displayTeamName}...
              </div>
            </div>
          ) : !logligSummary && !sheetSummary ? (
            <section className="bg-white border border-[#E4E1DA] rounded-xl p-8 sm:p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-[#F0EEE9] text-[#14181F] flex items-center justify-center mx-auto">
                <BarChart3 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-[#14181F]">
                לא נמצאו משחקים שהסתיימו עבור {displayTeamName}
              </h3>
              <p className="text-sm text-[#5B6472] max-w-md mx-auto">
                טרם פורסמו תוצאות משחקים של קבוצה זו במסגרת שנבחרה ב-Loglig ולא נמצא תיעוד שלה בגיליון המשחקים.
              </p>
            </section>
          ) : (
            <>
              {/* Top 4-Column Season KPIs (Strictly from Loglig: total points / games played) */}
              {logligSummary ? (
                <section className="space-y-2">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                    <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                        <span>ניצחונות–הפסדים</span>
                        <span className="font-mono tabular-nums font-semibold text-[#14181F]">
                          {logligSummary.winPct}%
                        </span>
                      </div>
                      <div
                        dir="rtl"
                        className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-[#14181F] flex items-baseline justify-start gap-1"
                      >
                        <span
                          className={
                            logligSummary.wins > logligSummary.losses
                              ? 'text-[#15803D]'
                              : 'text-[#14181F]'
                          }
                        >
                          {logligSummary.wins}
                        </span>
                        <span>–</span>
                        <span
                          className={
                            logligSummary.losses > logligSummary.wins
                              ? 'text-[#B91C1C]'
                              : 'text-[#14181F]'
                          }
                        >
                          {logligSummary.losses}
                        </span>
                      </div>
                      <div
                        dir="rtl"
                        className="text-[11px] text-[#5B6472] mt-1 font-mono tabular-nums flex flex-wrap items-center gap-x-1"
                      >
                        <span>{logligSummary.gamesCount} משחקים</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          מתוך{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                      <div className="text-xs text-[#5B6472]">
                        קלעה בממוצע (סה״כ {logligSummary.ourPtsTotal})
                      </div>
                      <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1">
                        {fmtAvg(logligSummary.ourAvg)}
                      </div>
                      <div
                        dir="rtl"
                        className="text-[11px] text-[#5B6472] mt-1 font-mono tabular-nums flex flex-wrap items-center gap-x-1"
                      >
                        <span>
                          <span dir="ltr" className="inline-block">
                            {logligSummary.ourPtsTotal}/{logligSummary.gamesCount}
                          </span>{' '}
                          מש׳
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          מתוך{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                      <div className="text-xs text-[#5B6472]">
                        ספגה בממוצע (סה״כ {logligSummary.oppPtsTotal})
                      </div>
                      <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#5B6472] mt-1">
                        {fmtAvg(logligSummary.oppAvg)}
                      </div>
                      <div
                        dir="rtl"
                        className="text-[11px] text-[#5B6472] mt-1 font-mono tabular-nums flex flex-wrap items-center gap-x-1"
                      >
                        <span>
                          <span dir="ltr" className="inline-block">
                            {logligSummary.oppPtsTotal}/{logligSummary.gamesCount}
                          </span>{' '}
                          מש׳
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          מתוך{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
                      <div className="text-xs text-[#5B6472]">הפרש נקודות ממוצע</div>
                      <div
                        dir="ltr"
                        className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-end ${
                          logligSummary.diffAvg >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {fmtDiff(logligSummary.diffAvg)}
                      </div>
                      <div
                        dir="rtl"
                        className="text-[11px] text-[#5B6472] mt-1 font-mono tabular-nums flex flex-wrap items-center gap-x-1"
                      >
                        <span>
                          הפרש{' '}
                          <span dir="ltr" className="inline-block">
                            {logligSummary.ourPtsTotal - logligSummary.oppPtsTotal > 0 ? '+' : ''}
                            {logligSummary.ourPtsTotal - logligSummary.oppPtsTotal}/
                            {logligSummary.gamesCount}
                          </span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          מתוך{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {((scope === 'all' && hasCupGames) ||
                    (logligSummary.kpisFromStandings &&
                      logligSummary.playedGamesListCount > 0 &&
                      logligSummary.playedGamesListCount !== logligSummary.gamesCount)) && (
                    <CaveatLine
                      notes={[
                        scope === 'all' && hasCupGames ? 'כולל משחקי ליגה וגביע ב-Loglig' : '',
                        logligSummary.kpisFromStandings &&
                        logligSummary.playedGamesListCount !== logligSummary.gamesCount
                          ? `מבוסס על טבלת הליגה ב-Loglig (${logligSummary.gamesCount} משחקים)`
                          : '',
                      ]}
                    />
                  )}
                </section>
              ) : (
                <section className="bg-white border border-[#E4E1DA] rounded-xl p-4 text-xs text-[#5B6472]">
                  לא נמצאו עדיין תוצאות משחקים ב-Loglig עבור מסגרת זו — מוצגים מטה הנתונים הקיימים מגיליון המשחקים.
                </section>
              )}

              {/* Shooting Breakdown from Scoresheets ('פילוח קליעות מטפסי משחק') + Fouls & Timeouts */}
              {(() => {
                const shootingCount = sheetSummary?.shootingCount ?? 0;
                const shootingCaveats: string[] = [];
                if (shootingCount > 0) {
                  if (totalLogligSeasonGames > 0 && shootingCount < totalLogligSeasonGames) {
                    shootingCaveats.push(
                      `מדגם חלקי: ${shootingCount} מתוך ${totalLogligSeasonGames} משחקי העונה ב-Loglig`
                    );
                  } else {
                    shootingCaveats.push(`מבוסס על ${shootingCount} משחקים בגיליון המשחקים`);
                  }
                  if (sheetSummary?.shootingOnlyVsUs) {
                    shootingCaveats.push('בגיליון מתועדים כרגע רק משחקים מולנו');
                  }
                  if (sheetSummary && Math.abs(sheetSummary.shootingScoreGap) > 2) {
                    shootingCaveats.push(
                      `פער של ${Math.abs(sheetSummary.shootingScoreGap)} נק׳ בין תיעוד הזריקות לתוצאה במשחקים`
                    );
                  }
                }

                const foulsFromSheet = (sheetSummary?.foulsCount ?? 0) > 0;
                const foulsFromLoglig = !foulsFromSheet && (logligSummary?.logligFoulsCount ?? 0) > 0;
                const foulsCount = foulsFromSheet
                  ? sheetSummary!.foulsCount
                  : foulsFromLoglig
                    ? logligSummary!.logligFoulsCount
                    : 0;
                const foulsAvg = foulsFromSheet
                  ? sheetSummary!.foulsAvg
                  : foulsFromLoglig
                    ? logligSummary!.logligFoulsAvg
                    : 0;
                const foulsCaveats: string[] = [];
                if (foulsFromSheet) {
                  foulsCaveats.push('מגיליון המשחקים');
                  if (totalLogligSeasonGames > 0 && foulsCount < totalLogligSeasonGames) {
                    foulsCaveats.push(`${foulsCount} מתוך ${totalLogligSeasonGames} משחקים`);
                  }
                } else if (foulsFromLoglig) {
                  foulsCaveats.push('מ-Loglig (לא תועד בגיליון)');
                  if (totalLogligSeasonGames > 0 && foulsCount < totalLogligSeasonGames) {
                    foulsCaveats.push(`${foulsCount} מתוך ${totalLogligSeasonGames} משחקים`);
                  }
                }

                const timeoutsCount = sheetSummary?.timeoutsCount ?? 0;
                const timeoutsCaveats: string[] = [];
                if (timeoutsCount > 0) {
                  timeoutsCaveats.push('מגיליון המשחקים');
                  if (totalLogligSeasonGames > 0 && timeoutsCount < totalLogligSeasonGames) {
                    timeoutsCaveats.push(`${timeoutsCount} מתוך ${totalLogligSeasonGames} משחקים`);
                  }
                }

                return (
                  <section className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div className="lg:col-span-2 bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4 space-y-3 min-w-0 flex flex-col justify-between">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#14181F]">
                          פילוח קליעות מטפסי משחק
                        </h3>
                        {shootingCount > 0 ? (
                          <span className="text-xs text-[#5B6472] font-mono tabular-nums">
                            ממוצע נק׳ ל-{shootingCount} משחקים בגיליון
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#D94E1F]">
                            אין טפסי משחק בגיליון
                          </span>
                        )}
                      </div>

                      {shootingCount > 0 && sheetSummary ? (
                        <>
                          <div className="grid grid-cols-3 gap-2 sm:gap-3">
                            {[
                              {
                                label: 'נק׳ מ-2',
                                val: sheetSummary.our2PtsAvg,
                                totalPts: sheetSummary.our2PtsTotal,
                              },
                              {
                                label: 'נק׳ משלשות',
                                val: sheetSummary.our3PtsAvg,
                                totalPts: sheetSummary.our3PtsTotal,
                              },
                              {
                                label: 'נק׳ מעונשין',
                                val: sheetSummary.ourFtPtsAvg,
                                totalPts: sheetSummary.ourFtPtsTotal,
                              },
                            ].map((stat) => (
                              <div
                                key={stat.label}
                                className="min-w-0 p-2.5 sm:p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1"
                              >
                                <div className="text-xs font-medium text-[#5B6472] truncate">
                                  {stat.label}
                                </div>
                                <div className="font-mono tabular-nums text-base sm:text-xl font-bold text-[#14181F]">
                                  {fmtAvg(stat.val)}{' '}
                                  <span className="text-xs font-normal text-[#5B6472]">נק׳</span>
                                </div>
                                <div className="text-[11px] font-mono tabular-nums text-[#5B6472]">
                                  סה״כ {stat.totalPts} נק׳
                                </div>
                              </div>
                            ))}
                          </div>
                          <CaveatLine notes={shootingCaveats} />
                        </>
                      ) : (
                        <div className="p-5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] text-center space-y-1">
                          <p className="text-sm font-bold text-[#D94E1F]">
                            אין תיעוד קליעות בגיליון המשחקים
                          </p>
                          <p className="text-xs text-[#5B6472]">
                            טרם הועלו טפסי משחק עם פירוט סלי 2, שלשות ועונשין עבור קבוצה זו בגיליון.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="bg-white border border-[#E4E1DA] rounded-xl p-4 grid grid-cols-2 gap-3">
                      <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-xs font-medium text-[#5B6472]">
                            עבירות קבוצה למשחק
                          </div>
                          {foulsCount > 0 ? (
                            <div className="mt-2 font-mono tabular-nums text-lg font-bold text-[#14181F]">
                              {fmtAvg(foulsAvg)}
                            </div>
                          ) : (
                            <div className="mt-3 text-xs sm:text-sm font-bold text-[#D94E1F]">
                              לא זמין בגיליון וב-Loglig
                            </div>
                          )}
                        </div>
                        {foulsCount > 0 && <CaveatLine notes={foulsCaveats} />}
                      </div>

                      <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-xs font-medium text-[#5B6472]">
                            פסקי זמן למשחק
                          </div>
                          {timeoutsCount > 0 && sheetSummary ? (
                            <div className="mt-2 font-mono tabular-nums text-lg font-bold text-[#14181F]">
                              {fmtAvg(sheetSummary.timeoutsAvg)}
                            </div>
                          ) : (
                            <div className="mt-3 text-xs sm:text-sm font-bold text-[#D94E1F]">
                              לא זמין בגיליון
                            </div>
                          )}
                        </div>
                        {timeoutsCount > 0 && <CaveatLine notes={timeoutsCaveats} />}
                      </div>
                    </div>
                  </section>
                );
              })()}

              {/* Aggregated Charts: Scoring Sources Mix (Sheet) & Quarter Averages (Loglig Only) */}
              {(() => {
                const distCaveats: string[] = [];
                if (sheetSummary && sheetSummary.shootingCount > 0) {
                  if (
                    totalLogligSeasonGames > 0 &&
                    sheetSummary.shootingCount < totalLogligSeasonGames
                  ) {
                    distCaveats.push(
                      `מדגם חלקי: ${sheetSummary.shootingCount} מתוך ${totalLogligSeasonGames} משחקים מהגיליון`
                    );
                  } else {
                    distCaveats.push(
                      `מבוסס על ${sheetSummary.shootingCount} משחקים מהגיליון`
                    );
                  }
                  if (sheetSummary.shootingOnlyVsUs) {
                    distCaveats.push('מתועדים בגיליון משחקים מולנו בלבד');
                  }
                  if (Math.abs(sheetSummary.shootingScoreGap) > 2) {
                    distCaveats.push(
                      `חלק מהנקודות (${Math.abs(sheetSummary.shootingScoreGap)}) אינן משויכות לסוג זריקה`
                    );
                  }
                }

                const quarterCaveats: string[] = [];
                if (logligSummary?.hasQuarterData) {
                  if (logligSummary.quarterGamesCount < logligSummary.gamesCount) {
                    quarterCaveats.push(
                      `מדגם חלקי: ${logligSummary.quarterGamesCount} מתוך ${logligSummary.gamesCount} משחקים ב-Loglig`
                    );
                  }
                  if (logligSummary.quarterUnevenSample) {
                    quarterCaveats.push('חלק מהרבעים מבוססים על מספר שונה של משחקים');
                  }
                }

                return (
                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-6 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3 flex flex-col justify-between">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#14181F]">
                          התפלגות מקורות הקליעה בעונה
                        </h3>
                        {sheetSummary && sheetSummary.ourScoringSum > 0 ? (
                          <span className="text-xs text-[#5B6472] font-mono tabular-nums">
                            {sheetSummary.ourScoringSum} נק׳ מטפסי הגיליון
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-[#D94E1F]">
                            אין פירוט זריקות בגיליון
                          </span>
                        )}
                      </div>

                      {sheetSummary && sheetSummary.ourScoringSum > 0 ? (
                        <div className="space-y-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-[#14181F]">{displayTeamName}</span>
                              <span className="font-mono tabular-nums text-[#5B6472]">
                                {sheetSummary.ourScoringSum} נק׳
                              </span>
                            </div>
                            <div className="h-5 w-full rounded-md bg-[#ECEAE4] overflow-hidden flex">
                              <div
                                title={`נק׳ מ-2: ${sheetSummary.our2PtsTotal} נק׳`}
                                style={{
                                  width: `${(sheetSummary.our2PtsTotal / sheetSummary.ourScoringSum) * 100}%`,
                                }}
                                className="bg-[#14181F] h-full"
                              />
                              <div
                                title={`נק׳ משלשות: ${sheetSummary.our3PtsTotal} נק׳`}
                                style={{
                                  width: `${(sheetSummary.our3PtsTotal / sheetSummary.ourScoringSum) * 100}%`,
                                }}
                                className="bg-[#D94E1F] h-full"
                              />
                              <div
                                title={`נק׳ מעונשין: ${sheetSummary.ourFtPtsTotal} נק׳`}
                                style={{
                                  width: `${(sheetSummary.ourFtPtsTotal / sheetSummary.ourScoringSum) * 100}%`,
                                }}
                                className="bg-[#9CA3AF] h-full"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-1">
                            {[
                              {
                                label: 'נק׳ מ-2',
                                color: 'bg-[#14181F]',
                                pts: sheetSummary.our2PtsTotal,
                              },
                              {
                                label: 'נק׳ משלשות',
                                color: 'bg-[#D94E1F]',
                                pts: sheetSummary.our3PtsTotal,
                              },
                              {
                                label: 'נק׳ מעונשין',
                                color: 'bg-[#9CA3AF]',
                                pts: sheetSummary.ourFtPtsTotal,
                              },
                            ].map((item) => (
                              <div
                                key={item.label}
                                className="p-2.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-0.5 text-xs"
                              >
                                <div className="flex items-center gap-1.5 text-[#5B6472]">
                                  <span className={`w-2.5 h-2.5 rounded-sm ${item.color}`} />
                                  <span>{item.label}</span>
                                </div>
                                <div className="font-mono tabular-nums font-bold text-[#14181F]">
                                  {fmtPct(item.pts, sheetSummary.ourScoringSum)}
                                  <span className="font-normal text-[#5B6472] ms-1">
                                    ({item.pts} נק׳)
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>

                          <CaveatLine notes={distCaveats} />
                        </div>
                      ) : (
                        <div className="flex-1 flex flex-col items-center justify-center p-6 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] text-center space-y-1">
                          <p className="text-sm font-bold text-[#D94E1F]">
                            אין פירוט זריקות בגיליון
                          </p>
                          <p className="text-xs text-[#5B6472]">
                            פירוט הנקודות מסלי 2, שלשות ועונשין יוצג כאן כשיתועד בטפסי המשחק בגיליון.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Quarter Averages Chart (Strictly from Loglig) */}
                    <div className="lg:col-span-6 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#14181F]">
                            ממוצע נקודות והפרש לפי רבע (
                            <span dir="ltr" className="inline-block">
                              Loglig
                            </span>
                            )
                          </h3>
                          <div className="flex items-center gap-3 text-xs text-[#5B6472]">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-[#D94E1F]" />
                              <span>הקבוצה</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-[#C7C2B8]" />
                              <span>יריבותיה</span>
                            </span>
                          </div>
                        </div>

                        {logligSummary?.hasQuarterData ? (
                          <div className="pt-2">
                            <div className="flex items-end gap-4 h-44 border-b border-[#E4E1DA] pb-2 px-2">
                              {logligSummary.quarterAvgs.map((q) => {
                                const ourPct = Math.max(6, (q.oursAvg / maxQuarterAvg) * 100);
                                const oppPct = Math.max(6, (q.oppAvg / maxQuarterAvg) * 100);
                                return (
                                  <div
                                    key={q.quarter}
                                    className="flex-1 h-full flex flex-col justify-end items-center gap-1.5"
                                  >
                                    <div className="w-full flex-1 flex items-end justify-center gap-1.5">
                                      <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[26px]">
                                        <span className="text-[10px] font-mono tabular-nums font-bold text-[#14181F] mb-0.5">
                                          {fmtAvg(q.oursAvg)}
                                        </span>
                                        <div
                                          style={{ height: `${ourPct}%` }}
                                          className="w-full rounded-t bg-[#D94E1F]"
                                        />
                                      </div>
                                      <div className="flex flex-col items-center justify-end h-full flex-1 max-w-[26px]">
                                        <span className="text-[10px] font-mono tabular-nums text-[#5B6472] mb-0.5">
                                          {fmtAvg(q.oppAvg)}
                                        </span>
                                        <div
                                          style={{ height: `${oppPct}%` }}
                                          className="w-full rounded-t bg-[#C7C2B8]"
                                        />
                                      </div>
                                    </div>
                                    <div className="text-center leading-tight">
                                      <div className="text-xs font-semibold text-[#14181F]">
                                        {q.label}
                                      </div>
                                      <div
                                        dir="ltr"
                                        className={`text-[10px] font-mono tabular-nums font-bold ${
                                          q.diffAvg > 0
                                            ? 'text-[#15803D]'
                                            : q.diffAvg < 0
                                              ? 'text-[#B91C1C]'
                                              : 'text-[#5B6472]'
                                        }`}
                                      >
                                        {fmtDiff(q.diffAvg)}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div className="h-44 flex items-center justify-center text-xs text-[#5B6472]">
                            אין עדיין נתוני רבעים זמינים ב-Loglig.
                          </div>
                        )}
                      </div>

                      <CaveatLine notes={quarterCaveats} />
                    </div>
                  </section>
                );
              })()}

              {/* Full Season Analysis */}
              <section className="bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#14181F]">ניתוח עונה מלא</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* Card 1: Top 3 Scorers strictly from Google Sheet across all sheet games of this team */}
                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[#5B6472]">
                        הקולעים המובילים (טופ 3)
                      </div>
                      {sheetSummary && sheetSummary.top3Scorers.length > 0 ? (
                        <ol className="space-y-1.5">
                          {sheetSummary.top3Scorers.map((player, idx) => (
                            <li
                              key={player.key}
                              className="flex items-baseline justify-between gap-2 text-xs border-b border-[#ECEAE4] last:border-b-0 pb-1 last:pb-0"
                            >
                              <div className="min-w-0 font-semibold text-[#14181F] truncate">
                                <span className="font-mono text-[#D94E1F] me-1">{idx + 1}.</span>
                                {player.name}
                              </div>
                              <div className="shrink-0 text-end font-mono tabular-nums">
                                <span className="font-bold text-[#14181F]">
                                  {fmtAvg(player.ppg)}
                                </span>{' '}
                                <span className="text-[10px] text-[#5B6472]">
                                  נק׳/מש׳ ({player.games})
                                </span>
                              </div>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <>
                          <div className="text-sm font-bold text-[#D94E1F]">לא זמין בגיליון</div>
                          <p className="text-xs text-[#5B6472] leading-relaxed">
                            {sheetSummary && sheetSummary.totalSheetGamesCount > 0
                              ? 'בגיליון המשחקים מתועדים כרגע רק משחקים מולנו ללא פירוט שחקני היריבה.'
                              : 'לא נמצא תיעוד שחקנים של קבוצה זו בגיליון המשחקים.'}
                          </p>
                        </>
                      )}
                    </div>
                    {sheetSummary && sheetSummary.top3Scorers.length > 0 && (
                      <CaveatLine
                        notes={[
                          'חושב מלשונית ״שחקנים״ בגיליון',
                          `ממוצע למשחק מ-${sheetSummary.playerGamesCount} משחקים${
                            totalLogligSeasonGames > 0 &&
                            sheetSummary.playerGamesCount < totalLogligSeasonGames
                              ? ` (מתוך ${totalLogligSeasonGames} משחקי העונה)`
                              : ''
                          }`,
                          sheetSummary.playersOnlyVsUs ? 'משחקים מולנו בלבד' : '',
                        ]}
                      />
                    )}
                  </div>

                  {/* Card 2: Quarters & Trends (Strictly from Loglig) */}
                  {logligSummary?.hasQuarterData &&
                  logligSummary.strongestQuarter &&
                  logligSummary.weakestQuarter ? (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="text-xs font-medium text-[#5B6472]">
                          רבעים ומגמות (
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                          )
                        </div>
                        <div className="text-sm font-bold text-[#14181F]">
                          רבע {logligSummary.strongestQuarter.quarter} הכי חזק (
                          <span dir="ltr" className="font-mono tabular-nums">
                            {fmtDiff(logligSummary.strongestQuarter.diffAvg)}
                          </span>
                          )
                        </div>
                        <p className="text-xs text-[#5B6472] leading-relaxed">
                          ממוצע {fmtAvg(logligSummary.strongestQuarter.oursAvg)} מול{' '}
                          {fmtAvg(logligSummary.strongestQuarter.oppAvg)}. הרבע הפגיע ביותר: רבע{' '}
                          {logligSummary.weakestQuarter.quarter} (הפרש ממוצע{' '}
                          <span dir="ltr" className="font-mono tabular-nums">
                            {fmtDiff(logligSummary.weakestQuarter.diffAvg)}
                          </span>
                          ).
                        </p>
                        <p className="text-[11px] text-[#5B6472] leading-relaxed border-t border-[#ECEAE4] pt-1.5 mt-1">
                          חישוב: לכל רבע (1–4) חושב הפרש הנקודות הממוצע (קלעה פחות ספגה) מנתוני הרבעים ב-
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                          ; החזק ביותר הוא בעל ההפרש הגבוה ביותר והפגיע ביותר הוא בעל ההפרש הנמוך ביותר.
                        </p>
                      </div>
                      {logligSummary.quarterGamesCount < logligSummary.gamesCount && (
                        <CaveatLine
                          notes={[
                            `מדגם חלקי: ${logligSummary.quarterGamesCount} מתוך ${logligSummary.gamesCount} משחקים ב-Loglig`,
                          ]}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">
                        רבעים ומגמות (
                        <span dir="ltr" className="inline-block">
                          Loglig
                        </span>
                        )
                      </div>
                      <div className="text-sm font-semibold text-[#5B6472]">
                        אין עדיין נתוני רבעים ב-Loglig
                      </div>
                    </div>
                  )}

                  {/* Card 3: Attack & Defense Range (Strictly from Loglig) */}
                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-[#5B6472]">
                        טווח התקפה והגנה (
                        <span dir="ltr" className="inline-block">
                          Loglig
                        </span>
                        )
                      </div>
                      {logligSummary ? (
                        <>
                          <div className="text-sm font-bold text-[#14181F]">
                            הפרש ממוצע{' '}
                            <span dir="ltr" className="font-mono tabular-nums">
                              {fmtDiff(logligSummary.diffAvg)}
                            </span>
                          </div>
                          {logligSummary.hasScoreRange ? (
                            <p className="text-xs text-[#5B6472] leading-relaxed" dir="rtl">
                              התקפה: טווח{' '}
                              <span dir="ltr" className="inline-block font-mono tabular-nums">
                                {logligSummary.minOurScore}–{logligSummary.maxOurScore}
                              </span>{' '}
                              נק׳ למשחק. הגנה: טווח ספיגה{' '}
                              <span dir="ltr" className="inline-block font-mono tabular-nums">
                                {logligSummary.minOppScore}–{logligSummary.maxOppScore}
                              </span>{' '}
                              נק׳.
                            </p>
                          ) : (
                            <p className="text-xs text-[#5B6472] leading-relaxed">
                              מבוסס על סיכום הטבלה ב-Loglig ללא פירוט תוצאות בודדות.
                            </p>
                          )}
                        </>
                      ) : (
                        <div className="text-sm font-semibold text-[#5B6472]">
                          לא זמין ב-Loglig
                        </div>
                      )}
                    </div>
                    {logligSummary && scope === 'all' && hasCupGames && (
                      <CaveatLine notes={['כולל משחקי ליגה וגביע ב-Loglig']} />
                    )}
                  </div>

                  {/* Card 4: Home, Away & Roster (Strictly from Loglig) */}
                  <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[#5B6472]">
                        מאזן בית, חוץ וסגל (
                        <span dir="ltr" className="inline-block">
                          Loglig
                        </span>
                        )
                      </div>
                      {logligSummary ? (
                        <>
                          <div
                            dir="rtl"
                            className="space-y-0.5 text-xs sm:text-sm font-bold text-[#14181F]"
                          >
                            <div>
                              בית:{' '}
                              <span className="font-mono tabular-nums text-[#15803D]">
                                {logligSummary.homeWins}
                              </span>{' '}
                              ניצחונות,{' '}
                              <span className="font-mono tabular-nums text-[#B91C1C]">
                                {logligSummary.homeLosses}
                              </span>{' '}
                              הפסדים
                            </div>
                            <div>
                              חוץ:{' '}
                              <span className="font-mono tabular-nums text-[#15803D]">
                                {logligSummary.awayWins}
                              </span>{' '}
                              ניצחונות,{' '}
                              <span className="font-mono tabular-nums text-[#B91C1C]">
                                {logligSummary.awayLosses}
                              </span>{' '}
                              הפסדים
                            </div>
                          </div>
                          <p className="text-xs text-[#5B6472] leading-relaxed">
                            {rosterNames.length > 0
                              ? `${rosterNames.length} שחקנים רשומים בסגל הקבוצה ב-Loglig.`
                              : 'נתוני סגל הקבוצה אינם מפורטים ב-Loglig.'}
                          </p>
                        </>
                      ) : (
                        <div className="text-sm font-semibold text-[#5B6472]">
                          לא זמין ב-Loglig
                        </div>
                      )}
                    </div>
                    {logligSummary &&
                      logligSummary.kpisFromStandings &&
                      logligSummary.playedGamesListCount > 0 &&
                      logligSummary.playedGamesListCount !== logligSummary.gamesCount && (
                        <CaveatLine
                          notes={[
                            `מאזן בית/חוץ מבוסס על ${logligSummary.playedGamesListCount} מתוך ${logligSummary.gamesCount} משחקים ב-Loglig`,
                          ]}
                        />
                      )}
                  </div>
                </div>
              </section>

              {/* Players & Roster Comparison Section (Unified: Loglig Squad vs 'שחקנים' Sheet Tab + App Master Roster) */}
              <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
                <div className="bg-[#232933] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    שחקני הקבוצה וסגל (השוואה מול לשונית ״שחקנים״)
                  </h3>
                  <span
                    dir="rtl"
                    className="text-xs text-white/80 font-mono tabular-nums inline-flex flex-wrap items-center gap-x-2 gap-y-0.5"
                  >
                    <span>{sortedPlayersTable.length} שחקנים בסה״כ</span>
                    {rosterComparison.logligRosterCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          בסגל{' '}
                          <span dir="ltr" className="inline-block">
                            Loglig
                          </span>
                          : {rosterComparison.logligRosterCount}
                        </span>
                      </>
                    )}
                    {rosterComparison.sheetPlayersCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>בלשונית ״שחקנים״: {rosterComparison.sheetPlayersCount}</span>
                      </>
                    )}
                    {rosterComparison.logligRosterCount > 0 &&
                      rosterComparison.sheetPlayersCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>תואמים: {rosterComparison.matchedLogligAndSheet}</span>
                        </>
                      )}
                  </span>
                </div>

                {sortedPlayersTable.length > 0 ? (
                  <>
                    {(rosterComparison.logligRosterCount > 0 ||
                      rosterComparison.sheetPlayersCount > 0 ||
                      playersTableSource === 'loglig') && (
                      <div className="px-4 py-2.5 bg-[#FAF9F7] border-b border-[#E4E1DA] flex flex-wrap items-center gap-2 text-[11px] text-[#5B6472]">
                        {rosterComparison.logligRosterCount > 0 &&
                          rosterComparison.sheetPlayersCount > 0 && (
                            <>
                              <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#166534] font-semibold">
                                תואמים לסגל ול״שחקנים״: {rosterComparison.matchedLogligAndSheet}
                              </span>
                              {rosterComparison.logligOnlyCount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-[#ECEAE4] text-[#475569] font-medium">
                                  רשומים בסגל וטרם תועדו ב״שחקנים״: {rosterComparison.logligOnlyCount}
                                </span>
                              )}
                              {rosterComparison.sheetOnlyCount > 0 && (
                                <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] font-medium">
                                  תועדו ב״שחקנים״ ללא סגל Loglig: {rosterComparison.sheetOnlyCount}
                                </span>
                              )}
                            </>
                          )}
                        {playersTableSource === 'sheet' &&
                          totalLogligSeasonGames > 0 &&
                          (sheetSummary?.playerGamesCount ?? 0) < totalLogligSeasonGames && (
                            <span className="text-[#9A2C08]">
                              סייג: הסטטיסטיקה מבוססת על {sheetSummary?.playerGamesCount ?? 0} משחקים מתוך{' '}
                              {totalLogligSeasonGames} משחקי העונה ב-
                              <span dir="ltr" className="inline-block">
                                Loglig
                              </span>
                              .
                            </span>
                          )}
                        {playersTableSource === 'loglig' && (
                          <span className="text-[#9A2C08]">
                            סייג: מבוסס על נתוני Box Score חלקיים ב-
                            <span dir="ltr" className="inline-block">
                              Loglig
                            </span>{' '}
                            (לא נמצאו טפסי שחקנים לקבוצה זו בלשונית ״שחקנים״).
                          </span>
                        )}
                        {playersTableSource === 'roster' && (
                          <span className="text-[#9A2C08]">
                            סייג: טרם תועדו נתוני נקודות לשחקני קבוצה זו בלשונית ״שחקנים״ או ב-Box Score ב-
                            <span dir="ltr" className="inline-block">
                              Loglig
                            </span>
                            .
                          </span>
                        )}
                      </div>
                    )}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse min-w-[960px]">
                        <thead>
                          <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                            {(
                              [
                                { field: 'playerId', label: 'מזהה', align: 'center' },
                                { field: 'name', label: 'שחקן', align: 'start' },
                                { field: 'classification', label: 'קלסיפיקציה', align: 'center' },
                                { field: 'games', label: 'משחקים', align: 'center' },
                                { field: 'ppg', label: 'ממוצע נק׳ למשחק', align: 'center' },
                                { field: 'seasonHigh', label: 'מקסימום נק׳ במשחק', align: 'center' },
                                { field: 'totalPts', label: 'סה״כ נק׳', align: 'center' },
                                { field: 'ptsShare', label: '% מנק׳ הקבוצה', align: 'center' },
                                { field: 'twoPpg', label: 'סלי 2', align: 'center' },
                                { field: 'threePpg', label: 'שלשות', align: 'center' },
                                { field: 'ftPpg', label: 'עונשין', align: 'center' },
                                { field: 'foulsPpg', label: 'עבירות', align: 'center' },
                              ] as const
                            ).map((col) => (
                              <th key={col.field} className={`py-2.5 px-2.5 text-${col.align}`}>
                                <button
                                  type="button"
                                  onClick={() => togglePlayerSort(col.field)}
                                  className="inline-flex items-center gap-1 hover:text-[#D94E1F] transition-colors"
                                >
                                  <span>{col.label}</span>
                                  {playerSort === col.field && (
                                    <ArrowDownUp className="w-3 h-3 text-[#D94E1F]" />
                                  )}
                                </button>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPlayersTable.map((row) => (
                            <tr
                              key={row.key}
                              className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] hover:bg-[#F3F1EC]"
                            >
                              <td className="py-2.5 px-2 text-center font-mono text-[11px] text-[#5B6472] whitespace-nowrap">
                                <span dir="ltr" className="inline-block">
                                  {row.playerId || '—'}
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 font-semibold text-[#14181F]">
                                <div className="flex flex-col gap-0.5">
                                  <span>{row.name}</span>
                                  {(row.inLogligRoster || row.inSheetPlayers || row.inAppRoster) && (
                                    <span className="text-[10px] font-medium text-[#5B6472]">
                                      {row.inLogligRoster && row.inSheetPlayers
                                        ? 'בסגל + בלשונית ״שחקנים״'
                                        : row.inSheetPlayers
                                          ? rosterComparison.logligRosterCount > 0
                                            ? 'בלשונית ״שחקנים״ (לא בסגל Loglig)'
                                            : 'בלשונית ״שחקנים״'
                                          : row.inLogligRoster
                                            ? row.games > 0
                                              ? 'בסגל Loglig + Box Score'
                                              : 'בסגל Loglig (טרם תועד ב״שחקנים״)'
                                            : 'בסגל האפליקציה'}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {typeof row.classification === 'number' ? row.classification : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                                {row.games}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-bold text-[#14181F]">
                                {row.games > 0 ? fmtAvg(row.ppg) : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-semibold text-[#14181F]">
                                {row.games > 0 ? row.seasonHigh : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-semibold">
                                {row.games > 0 ? row.totalPts : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {row.games > 0 && row.ptsShare > 0
                                  ? `${Math.round(row.ptsShare)}%`
                                  : row.games > 0
                                    ? '0%'
                                    : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {row.games > 0 ? fmtAvg(row.twoPpg) : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {row.games > 0 ? fmtAvg(row.threePpg) : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {row.games > 0 ? fmtAvg(row.ftPpg) : '—'}
                              </td>
                              <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                                {row.games > 0 ? fmtAvg(row.foulsPpg) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="p-6 text-center space-y-1">
                    <p className="text-sm font-bold text-[#D94E1F]">אין פירוט שחקנים זמין</p>
                    <p className="text-xs text-[#5B6472]">
                      לא נמצא תיעוד שחקנים של קבוצה זו בגיליון המשחקים או ב-Loglig.
                    </p>
                  </div>
                )}
              </section>

              {/* Opponent Games Log */}
              {displayGames.length > 0 && (() => {
                const todayKey = getTodayDateKey();
                const canOpenOpponentGameStats = (g: DisplayGameItem): boolean => {
                  if (
                    g.isFinished ||
                    g.sheetRecord !== null ||
                    (g.ourScore !== null && g.opponentScore !== null)
                  ) {
                    return true;
                  }
                  const dk = toComparableDateKey(g.dateStr);
                  if (dk !== null) return dk <= todayKey;
                  return g.isoTimestamp !== null && g.isoTimestamp <= Date.now();
                };

                return (
                  <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
                    <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">משחקי {displayTeamName} בעונה</h3>
                      <span className="text-xs text-white/75 font-mono tabular-nums">
                        {displayGames.length} משחקים
                      </span>
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs sm:text-sm border-collapse">
                        <thead>
                          <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] text-xs font-semibold">
                            <th className="py-2.5 px-3 text-start w-36">תאריך</th>
                            <th className="py-2.5 px-3 text-start">משחק</th>
                            <th className="py-2.5 px-3 text-start w-20">בית/חוץ</th>
                            <th className="py-2.5 px-3 text-end w-28">תוצאה</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayGames.map((g, idx) => {
                            const hasScore = g.ourScore !== null && g.opponentScore !== null;
                            const isVsUs = Boolean(
                              (ourLogligTeamId && g.opponentTeamId === ourLogligTeamId) ||
                                g.sheetRecord?.isVsOurTeam
                            );
                            const canOpen = canOpenOpponentGameStats(g);
                            const gameTitle = formatGameTitle(g);

                            return (
                              <tr
                                key={g.sheetRecord?.game.id ?? g.gameId ?? `${g.dateStr}-${idx}`}
                                className={`border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] ${
                                  isVsUs ? 'bg-[#FDF2EE]/55' : ''
                                }`}
                              >
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <div className="font-mono tabular-nums text-xs font-semibold text-[#14181F]">
                                    {g.dateStr}
                                    {g.timeStr ? ` · ${g.timeStr}` : ''}
                                  </div>
                                  <div className="text-[11px] text-[#5B6472]">{g.stage}</div>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <button
                                      type="button"
                                      disabled={!canOpen}
                                      onClick={() => {
                                        if (canOpen) setSelectedGame(g);
                                      }}
                                      title={
                                        canOpen
                                          ? `צפה בסטטיסטיקת המשחק: ${gameTitle}`
                                          : 'משחק עתידי — הסטטיסטיקה תהיה זמינה לאחר תחילת המשחק'
                                      }
                                      className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 max-w-full text-start transition-colors ${
                                        canOpen
                                          ? 'border-[#E4E1DA] bg-white text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] cursor-pointer shadow-[0_1px_2px_rgba(20,24,31,0.03)]'
                                          : 'border-[#E4E1DA] bg-[#F3F1EC] text-[#9AA2AE] opacity-65 cursor-not-allowed'
                                      }`}
                                    >
                                      {g.isCup && (
                                        <span
                                          title={g.competitionName || 'משחק גביע'}
                                          className="inline-flex shrink-0"
                                        >
                                          <Trophy
                                            className={`w-3.5 h-3.5 ${
                                              canOpen ? 'text-[#D94E1F]' : 'text-[#9AA2AE]'
                                            }`}
                                            aria-label="משחק גביע"
                                          />
                                        </span>
                                      )}
                                      <span className="truncate">{gameTitle}</span>
                                    </button>
                                    {isVsUs && (g.sheetRecord?.ourTeamMapping?.appTeamName || ourTeamName) && (
                                      <span className="text-[11px] font-semibold text-[#D94E1F] shrink-0">
                                        מולנו ({g.sheetRecord?.ourTeamMapping?.appTeamName || ourTeamName})
                                      </span>
                                    )}
                                    {g.sheetRecord && (
                                      <span className="text-[11px] text-[#5B6472] shrink-0">
                                        · {g.isSheetOnlyGame ? 'מגיליון המשחקים בלבד' : 'מתועד בגיליון'}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-xs text-[#5B6472] whitespace-nowrap">
                                  {g.isHome ? 'בית' : 'חוץ'}
                                </td>
                                <td className="py-2.5 px-3 text-end whitespace-nowrap">
                                  {hasScore ? (
                                    <div>
                                      <div className="font-mono tabular-nums font-bold text-[#14181F]">
                                        {g.ourScore} - {g.opponentScore}
                                      </div>
                                      <div
                                        className={`text-[11px] font-semibold ${
                                          g.teamResult === 'W'
                                            ? 'text-[#15803D]'
                                            : g.teamResult === 'L'
                                              ? 'text-[#B91C1C]'
                                              : 'text-[#5B6472]'
                                        }`}
                                      >
                                        {formatResultLabel(g.teamResult)}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-[#5B6472]">{g.status}</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Touch List */}
                    <div className="md:hidden">
                      {displayGames.map((g, idx) => {
                        const hasScore = g.ourScore !== null && g.opponentScore !== null;
                        const isVsUs = Boolean(
                          (ourLogligTeamId && g.opponentTeamId === ourLogligTeamId) ||
                            g.sheetRecord?.isVsOurTeam
                        );
                        const canOpen = canOpenOpponentGameStats(g);
                        const gameTitle = formatGameTitle(g);

                        return (
                          <div
                            key={g.sheetRecord?.game.id ?? g.gameId ?? `${g.dateStr}-${idx}`}
                            className={`px-3.5 py-3 border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] space-y-2 ${
                              isVsUs ? 'bg-[#FDF2EE]/55' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[11px] text-[#5B6472] font-mono tabular-nums">
                                  {g.dateStr}
                                  {g.timeStr ? ` · ${g.timeStr}` : ''}
                                  {' · '}
                                  <span className="font-sans">{g.isHome ? 'בית' : 'חוץ'}</span>
                                  {g.stage ? (
                                    <>
                                      {' · '}
                                      <span className="font-sans">{g.stage}</span>
                                    </>
                                  ) : null}
                                </div>
                                {(isVsUs || g.sheetRecord) && (
                                  <div className="text-[11px] font-semibold text-[#D94E1F] mt-0.5">
                                    {isVsUs && (g.sheetRecord?.ourTeamMapping?.appTeamName || ourTeamName)
                                      ? `מולנו (${g.sheetRecord?.ourTeamMapping?.appTeamName || ourTeamName})`
                                      : ''}
                                    {g.sheetRecord
                                      ? `${isVsUs ? ' · ' : ''}${
                                          g.isSheetOnlyGame ? 'מגיליון המשחקים בלבד' : 'מתועד בגיליון'
                                        }`
                                      : ''}
                                  </div>
                                )}
                              </div>

                              <div className="text-end shrink-0">
                                {hasScore ? (
                                  <div>
                                    <div className="font-mono tabular-nums text-sm font-bold text-[#14181F]">
                                      {g.ourScore} - {g.opponentScore}
                                    </div>
                                    <div
                                      className={`text-[11px] font-semibold ${
                                        g.teamResult === 'W'
                                          ? 'text-[#15803D]'
                                          : g.teamResult === 'L'
                                            ? 'text-[#B91C1C]'
                                            : 'text-[#5B6472]'
                                      }`}
                                    >
                                      {formatResultLabel(g.teamResult)}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs font-medium text-[#5B6472]">
                                    {g.status}
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={!canOpen}
                              onClick={() => {
                                if (canOpen) setSelectedGame(g);
                              }}
                              title={
                                canOpen
                                  ? `צפה בסטטיסטיקת המשחק: ${gameTitle}`
                                  : 'משחק עתידי — הסטטיסטיקה תהיה זמינה לאחר תחילת המשחק'
                              }
                              className={`w-full min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-start gap-1.5 text-start transition-colors ${
                                canOpen
                                  ? 'border-[#E4E1DA] bg-white text-[#14181F] hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE]'
                                  : 'border-[#E4E1DA] bg-[#F3F1EC] text-[#9AA2AE] opacity-65 cursor-not-allowed'
                              }`}
                            >
                              {g.isCup && (
                                <span
                                  title={g.competitionName || 'משחק גביע'}
                                  className="inline-flex shrink-0"
                                >
                                  <Trophy
                                    className={`w-3.5 h-3.5 ${
                                      canOpen ? 'text-[#D94E1F]' : 'text-[#9AA2AE]'
                                    }`}
                                    aria-label="משחק גביע"
                                  />
                                </span>
                              )}
                              <span className="truncate">{gameTitle}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })()}
            </>
          )}
        </div>
      </div>

      {selectedGame && (() => {
        const stageDigits = selectedGame.isCup ? null : selectedGame.stage.match(/\d+/);
        const roundHint = stageDigits ? Number(stageDigits[0]) : null;
        const focusRequest: Omit<StatsGameFocusRequest, 'nonce'> = {
          logligGameId: selectedGame.gameId,
          team: displayTeamName,
          dateStr: selectedGame.dateStr,
          opponent: selectedGame.opponent,
          isHome: selectedGame.isHome,
          ourScore: selectedGame.ourScore,
          opponentScore: selectedGame.opponentScore,
          roundHint,
        };
        const logligGameObj: LogligGame = {
          gameId: selectedGame.gameId,
          leagueId: selectedGame.leagueId,
          isCup: selectedGame.isCup,
          competitionName: selectedGame.competitionName,
          stage: selectedGame.stage,
          status: selectedGame.status,
          isFinished: selectedGame.isFinished,
          dateStr: selectedGame.dateStr,
          timeStr: selectedGame.timeStr,
          isoTimestamp: selectedGame.isoTimestamp,
          dayOfWeekHe: selectedGame.dayOfWeekHe,
          venue: selectedGame.venue,
          address: '',
          wazeQuery: '',
          homeTeamId: selectedGame.homeTeamId,
          homeTeamName: selectedGame.homeTeamName,
          guestTeamId: selectedGame.guestTeamId,
          guestTeamName: selectedGame.guestTeamName,
          homeScore:
            selectedGame.ourScore !== null && selectedGame.opponentScore !== null
              ? selectedGame.isHome
                ? selectedGame.ourScore
                : selectedGame.opponentScore
              : null,
          guestScore:
            selectedGame.ourScore !== null && selectedGame.opponentScore !== null
              ? selectedGame.isHome
                ? selectedGame.opponentScore
                : selectedGame.ourScore
              : null,
          isHome: selectedGame.isHome,
          teamResult: selectedGame.teamResult,
        };
        const mappingObj: LogligTeamMapping = {
          appTeamName: displayTeamName,
          teamId,
          leagueId: selectedGame.leagueId || leagueId,
          seasonId,
          unionId,
          logligName: displayTeamName,
          leagueLabel: data?.leagueName || '',
        };
        const logligResultObj: LogligGameResult | null =
          selectedGame.gameId &&
          selectedGame.ourScore !== null &&
          selectedGame.opponentScore !== null
            ? {
                teamId,
                leagueId: selectedGame.leagueId || leagueId,
                seasonId,
                gameId: selectedGame.gameId,
                status: selectedGame.status,
                isFinished: selectedGame.isFinished,
                dateStr: selectedGame.dateStr,
                isHome: selectedGame.isHome,
                homeTeamName: selectedGame.homeTeamName,
                guestTeamName: selectedGame.guestTeamName,
                opponent: selectedGame.opponent,
                homeScore: selectedGame.isHome
                  ? selectedGame.ourScore
                  : selectedGame.opponentScore,
                guestScore: selectedGame.isHome
                  ? selectedGame.opponentScore
                  : selectedGame.ourScore,
                ourScore: selectedGame.ourScore,
                opponentScore: selectedGame.opponentScore,
                roundHint,
                quarters: selectedGame.quarters,
              }
            : null;

        const ownFullGame =
          selectedGame.sheetRecord?.isPrimaryTeamInSheet &&
          selectedGame.sheetRecord.players.length > 0
            ? selectedGame.sheetRecord.game
            : null;
        const externalSheetSummary: ExternalSheetGameSummary | null =
          !ownFullGame && selectedGame.sheetRecord
            ? {
                oursStats: selectedGame.sheetRecord.stats,
                opponentStats: selectedGame.sheetRecord.oppStats,
                quarters: selectedGame.sheetRecord.quarters,
                hasShooting: selectedGame.sheetRecord.hasShooting,
                hasFouls: selectedGame.sheetRecord.hasFouls,
                hasTimeouts: selectedGame.sheetRecord.hasTimeouts,
              }
            : null;

        return (
          <GameStatsModal
            authToken={authToken}
            isDemo={isDemo}
            selectedTeam={displayTeamName}
            request={focusRequest}
            venue={selectedGame.venue || undefined}
            game={ownFullGame}
            logligGame={logligGameObj}
            logligMapping={mappingObj}
            logligResult={logligResultObj}
            externalSheetSummary={externalSheetSummary}
            userRole="viewer"
            isExternalTeam={!ownFullGame}
            onSessionExpired={onSessionExpired}
            onBack={() => setSelectedGame(null)}
            onClose={() => setSelectedGame(null)}
            onManualNew={() => {}}
            onEditGame={() => {}}
            onDeleteGame={async () => {}}
          />
        );
      })()}
    </div>,
    document.body
  );
}
