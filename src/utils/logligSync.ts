import {
  GameQuarterScore,
  GameStatEntry,
  LogligGameResult,
  LogligQuarterScore,
  LogligResultsResponse,
  StatsGameFocusRequest,
} from '../types/basketball';
import { LOGLIG_TEAM_MAPPINGS, resolveLogligMappingForTeam } from './logligMapping';
import { normalizeDayMonth, opponentsSimilar } from './statsMatching';

const LOGLIG_RESULTS_CACHE_KEY = 'hamishiot_loglig_results_v1';

export function loadLogligResultsCache(): LogligGameResult[] {
  try {
    const raw = localStorage.getItem(LOGLIG_RESULTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LogligGameResult[]) : [];
  } catch {
    return [];
  }
}

export function saveLogligResultsCache(results: LogligGameResult[]): void {
  try {
    localStorage.setItem(LOGLIG_RESULTS_CACHE_KEY, JSON.stringify(results));
  } catch {
    // Ignore storage quota errors
  }
}

function hasUsableLogligScoreAndQuarters(result: LogligGameResult): boolean {
  return (
    typeof result.ourScore === 'number' &&
    Number.isFinite(result.ourScore) &&
    typeof result.opponentScore === 'number' &&
    Number.isFinite(result.opponentScore) &&
    Array.isArray(result.quarters) &&
    result.quarters.length > 0 &&
    result.quarters.every(
      (q) =>
        typeof q.ours === 'number' &&
        Number.isFinite(q.ours) &&
        typeof q.opponent === 'number' &&
        Number.isFinite(q.opponent)
    )
  );
}

export function findMatchingLogligResultForGame(
  game: GameStatEntry,
  results: LogligGameResult[],
  usedGameIds?: Set<string>
): LogligGameResult | null {
  const mapping = resolveLogligMappingForTeam(game.team);
  if (!mapping) return null;

  const teamResults = results.filter(
    (r) =>
      r.teamId === mapping.teamId &&
      r.leagueId === mapping.leagueId &&
      hasUsableLogligScoreAndQuarters(r)
  );
  if (teamResults.length === 0) return null;

  // 1. Exact logligGameId match always wins
  if (game.logligGameId) {
    const exact = teamResults.find((r) => r.gameId === game.logligGameId);
    if (exact) return exact;
  }

  // 2. Strong heuristic match (date + opponent, score + opponent, round + opponent, or date + score)
  const gDm = normalizeDayMonth(game.dateStr);
  let best: LogligGameResult | null = null;
  let bestScore = 0;

  for (const r of teamResults) {
    const key = `${r.teamId}:${r.gameId}`;
    if (usedGameIds?.has(key)) continue;

    const rDm = normalizeDayMonth(r.dateStr);
    const hasBothDates = Boolean(gDm && rDm);
    const sameDate = Boolean(hasBothDates && gDm === rDm);
    const sameOpp = opponentsSimilar(game.opponent, r.opponent);
    const hasRealScore = r.ourScore > 0 || r.opponentScore > 0;
    const sameScore =
      hasRealScore &&
      game.ourScore === r.ourScore &&
      game.opponentScore === r.opponentScore;
    const sameRound = r.roundHint !== null && game.round === r.roundHint;

    let score = 0;
    if (sameDate) score += 5;
    if (sameOpp) score += 4;
    if (sameScore) score += 4;
    if (sameRound) score += 2;
    if (game.isHome === r.isHome) score += 1;

    const isStrongMatch =
      (sameDate && (sameOpp || sameScore)) ||
      (sameScore && sameOpp) ||
      (!hasBothDates && sameRound && sameOpp);

    if (isStrongMatch && score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  return best;
}

export function findLogligResultForFocus(
  results: LogligGameResult[],
  req: Omit<StatsGameFocusRequest, 'nonce'>
): LogligGameResult | null {
  const mapping = resolveLogligMappingForTeam(req.team);
  if (!mapping) return null;

  const teamResults = results.filter(
    (r) =>
      r.teamId === mapping.teamId &&
      r.leagueId === mapping.leagueId &&
      hasUsableLogligScoreAndQuarters(r)
  );
  if (teamResults.length === 0) return null;

  if (req.logligGameId) {
    const exact = teamResults.find((r) => r.gameId === req.logligGameId);
    if (exact) return exact;
  }

  const reqDm = normalizeDayMonth(req.dateStr);
  for (const r of teamResults) {
    const rDm = normalizeDayMonth(r.dateStr);
    if (reqDm && rDm && reqDm === rDm && opponentsSimilar(req.opponent, r.opponent)) {
      return r;
    }
  }
  return null;
}

export function applyLogligOverridesToGames(
  games: GameStatEntry[],
  logligResults: LogligGameResult[]
): GameStatEntry[] {
  if (!Array.isArray(games) || games.length === 0) return games;
  if (!Array.isArray(logligResults) || logligResults.length === 0) return games;

  // Assign exact logligGameId matches first so heuristics never steal an explicitly linked game
  const usedGameIds = new Set<string>();
  const matchedByIndex = new Map<number, LogligGameResult>();

  games.forEach((game, idx) => {
    if (!game.logligGameId) return;
    const match = findMatchingLogligResultForGame(game, logligResults);
    if (match && match.gameId === game.logligGameId) {
      matchedByIndex.set(idx, match);
      usedGameIds.add(`${match.teamId}:${match.gameId}`);
    }
  });

  games.forEach((game, idx) => {
    if (matchedByIndex.has(idx)) return;
    const match = findMatchingLogligResultForGame(game, logligResults, usedGameIds);
    if (match) {
      matchedByIndex.set(idx, match);
      usedGameIds.add(`${match.teamId}:${match.gameId}`);
    }
  });

  return games.map((game, idx) => {
    const loglig = matchedByIndex.get(idx);
    if (!loglig) {
      return game.scoreSource === 'loglig'
        ? { ...game, scoreSource: 'scoresheet' }
        : game;
    }

    return {
      ...game,
      logligGameId: loglig.gameId,
      ourScore: loglig.ourScore,
      opponentScore: loglig.opponentScore,
      quarters: loglig.quarters.map((q) => ({ ...q })),
      scoreSource: 'loglig',
    };
  });
}

export async function fetchAllLogligResults(
  authToken: string
): Promise<LogligResultsResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch('/api/loglig/results', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      teams: LOGLIG_TEAM_MAPPINGS.map((m) => ({
        teamId: m.teamId,
        leagueId: m.leagueId,
        seasonId: m.seasonId,
      })),
    }),
  });

  if (res.status === 401) {
    const err = new Error('unauthorized');
    (err as { status?: number }).status = 401;
    throw err;
  }

  const data = (await res.json().catch(() => ({}))) as LogligResultsResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'לא ניתן לבדוק תוצאות מול Loglig.');
  }

  return data;
}

export function normalizeLogligDetailQuarters(
  rawQuarters: LogligQuarterScore[],
  isHome: boolean
): GameQuarterScore[] {
  if (!Array.isArray(rawQuarters)) return [];
  return rawQuarters.map((q, idx) => {
    const numMatch = q.quarter.match(/\d+/);
    const qNum = numMatch ? Number(numMatch[0]) : idx + 1;
    const isOvertime = qNum > 4 || /ot|הארכה/i.test(q.quarter);
    const label = isOvertime
      ? qNum > 5
        ? `הארכה ${qNum - 4}`
        : 'הארכה'
      : `ר${qNum}`;
    return {
      quarter: qNum,
      label,
      ours: isHome ? q.home : q.guest,
      opponent: isHome ? q.guest : q.home,
    };
  });
}

export interface SeasonGameRecord {
  id: string;
  hasScoresheet: boolean;
  scoreSource: 'scoresheet' | 'loglig';
  round: number;
  dateStr: string;
  opponent: string;
  isHome: boolean;
  ourScore: number;
  opponentScore: number;
  quarters: GameQuarterScore[];
  sheetGame: GameStatEntry | null;
}

function parseComparableDateValue(dateStr: string): number {
  const m = dateStr.trim().match(/(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?/);
  if (!m) return 0;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : new Date().getFullYear();
  if (year < 100) year += 2000;
  return year * 10000 + month * 100 + day;
}

export function buildCombinedSeasonGamesForTeam(
  teamName: string,
  sheetGames: GameStatEntry[],
  logligResults: LogligGameResult[]
): SeasonGameRecord[] {
  const trimmedTeam = teamName.trim();
  const teamSheetGames = (sheetGames || []).filter((g) => g.team.trim() === trimmedTeam);

  const usedGameIds = new Set<string>();
  const matchedByIndex = new Map<number, LogligGameResult>();

  if (Array.isArray(logligResults) && logligResults.length > 0) {
    teamSheetGames.forEach((game, idx) => {
      if (!game.logligGameId) return;
      const match = findMatchingLogligResultForGame(game, logligResults);
      if (match && match.gameId === game.logligGameId) {
        matchedByIndex.set(idx, match);
        usedGameIds.add(`${match.teamId}:${match.gameId}`);
      }
    });

    teamSheetGames.forEach((game, idx) => {
      if (matchedByIndex.has(idx)) return;
      const match = findMatchingLogligResultForGame(game, logligResults, usedGameIds);
      if (match) {
        matchedByIndex.set(idx, match);
        usedGameIds.add(`${match.teamId}:${match.gameId}`);
      }
    });
  }

  const combined: SeasonGameRecord[] = teamSheetGames.map((g) => ({
    id: g.id,
    hasScoresheet: true,
    scoreSource: g.scoreSource === 'loglig' ? 'loglig' : 'scoresheet',
    round: g.round,
    dateStr: g.dateStr,
    opponent: g.opponent,
    isHome: g.isHome,
    ourScore: g.ourScore,
    opponentScore: g.opponentScore,
    quarters: Array.isArray(g.quarters) ? g.quarters : [],
    sheetGame: g,
  }));

  const mapping = resolveLogligMappingForTeam(trimmedTeam);
  if (mapping && Array.isArray(logligResults) && logligResults.length > 0) {
    const teamResults = logligResults.filter(
      (r) =>
        r.teamId === mapping.teamId &&
        r.leagueId === mapping.leagueId &&
        (r.isFinished || r.ourScore > 0 || r.opponentScore > 0)
    );

    const seenFallbackIds = new Set<number>();
    for (const r of teamResults) {
      const key = `${r.teamId}:${r.gameId}`;
      if (usedGameIds.has(key) || seenFallbackIds.has(r.gameId)) continue;
      seenFallbackIds.add(r.gameId);

      combined.push({
        id: `loglig-${r.teamId}-${r.gameId}`,
        hasScoresheet: false,
        scoreSource: 'loglig',
        round: r.roundHint ?? 0,
        dateStr: r.dateStr,
        opponent: r.opponent,
        isHome: r.isHome,
        ourScore: r.ourScore,
        opponentScore: r.opponentScore,
        quarters: Array.isArray(r.quarters) ? r.quarters.map((q) => ({ ...q })) : [],
        sheetGame: null,
      });
    }
  }

  combined.sort((a, b) => {
    if (a.round > 0 && b.round > 0 && a.round !== b.round) {
      return a.round - b.round;
    }
    const da = parseComparableDateValue(a.dateStr);
    const db = parseComparableDateValue(b.dateStr);
    if (da !== db) return da - db;
    return a.opponent.localeCompare(b.opponent, 'he');
  });

  return combined;
}

