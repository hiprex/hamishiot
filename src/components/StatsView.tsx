import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  BarChart3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  GameStatEntry,
  LogligGameResult,
  LogligScheduleResponse,
  LogligStanding,
  Player,
} from '../types/basketball';
import { resolveLogligMappingForTeam } from '../utils/logligMapping';
import { getDemoScheduleResponse, resolveDemoMappingForTeam } from '../data/demoFullDataset';
import { buildCombinedSeasonGamesForTeam } from '../utils/logligSync';
import { makePlayerId, normalizePlayerKey, playerMatchesTeam } from '../utils/normalize';
import { OpponentStatsModal } from './OpponentStatsModal';

interface StatsViewProps {
  authToken?: string;
  isDemo?: boolean;
  teams: string[];
  selectedTeam: string;
  onSelectTeam: (team: string) => void;
  allGames: GameStatEntry[];
  rosterPlayers?: Player[];
  logligResults?: LogligGameResult[];
  isLoading: boolean;
  loadError: string | null;
  onRefreshGames: () => Promise<void>;
  onSessionExpired?: () => void;
  googleConnected?: boolean;
  hasLinkedSheet?: boolean;
  isSheetBusy?: boolean;
  sheetError?: string | null;
  onConnectGoogle?: () => Promise<void>;
  onRefreshFromSheet?: () => Promise<void>;
}

type PlayerSortField =
  | 'default'
  | 'playerId'
  | 'jersey'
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

interface AggregatedPlayerRow {
  key: string;
  playerId: string;
  jerseyNumber: string;
  name: string;
  classification: number | null;
  games: number;
  totalPts: number;
  ptsShare: number;
  seasonHigh: number;
  ppg: number;
  twoPpg: number;
  threePpg: number;
  ftPpg: number;
  foulsPpg: number;
  disqualifiedCount: number;
  uncertain: boolean;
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

export function StatsView({
  authToken = '',
  isDemo = false,
  teams,
  selectedTeam,
  onSelectTeam,
  allGames,
  rosterPlayers = [],
  logligResults = [],
  isLoading,
  loadError,
  onRefreshGames,
  onSessionExpired,
  googleConnected = false,
  hasLinkedSheet = false,
  isSheetBusy = false,
  sheetError = null,
  onConnectGoogle,
  onRefreshFromSheet,
}: StatsViewProps) {
  const [playerSort, setPlayerSort] = useState<PlayerSortField>('default');
  const [playerSortAsc, setPlayerSortAsc] = useState(false);
  const [standingsByKey, setStandingsByKey] = useState<
    Record<string, { standing: LogligStanding | null; standings: LogligStanding[] }>
  >({});
  const [loadingStandingKey, setLoadingStandingKey] = useState<string | null>(null);
  const [isStandingsCollapsed, setIsStandingsCollapsed] = useState(false);
  const [opponentModalTarget, setOpponentModalTarget] = useState<{
    teamId: number;
    teamName: string;
  } | null>(null);

  const mapping = useMemo(
    () =>
      isDemo
        ? resolveDemoMappingForTeam(selectedTeam)
        : resolveLogligMappingForTeam(selectedTeam),
    [isDemo, selectedTeam]
  );
  const mappingKey = mapping ? `${mapping.teamId}:${mapping.leagueId}:${mapping.seasonId}` : null;
  const standingsEntry = mappingKey ? standingsByKey[mappingKey] ?? null : null;
  const standings = standingsEntry?.standings ?? [];
  const standing = useMemo(() => {
    if (!standingsEntry) return null;
    if (mapping) {
      const matched = standingsEntry.standings.find((row) => row.teamId === mapping.teamId);
      if (matched) return matched;
    }
    return standingsEntry.standing ?? standingsEntry.standings[0] ?? null;
  }, [mapping, standingsEntry]);
  const isLoadingStanding = Boolean(mappingKey && loadingStandingKey === mappingKey);

  useEffect(() => {
    if (isDemo) return;
    void onRefreshGames();
  }, [isDemo, onRefreshGames]);

  useEffect(() => {
    if (!mapping || !mappingKey) return;
    if (Object.prototype.hasOwnProperty.call(standingsByKey, mappingKey)) return;

    if (isDemo) {
      const demoSchedule = getDemoScheduleResponse(mapping);
      setStandingsByKey((prev) => ({
        ...prev,
        [mappingKey]: {
          standing: demoSchedule.standing ?? null,
          standings: Array.isArray(demoSchedule.standings) ? demoSchedule.standings : [],
        },
      }));
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoadingStandingKey(mappingKey);

    const loadStanding = async () => {
      try {
        const params = new URLSearchParams({
          teamId: String(mapping.teamId),
          leagueId: String(mapping.leagueId),
          seasonId: String(mapping.seasonId),
          unionId: String(mapping.unionId),
        });
        const headers: Record<string, string> = {
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authToken) {
          headers.Authorization = `Bearer ${authToken}`;
        }
        const res = await fetch(`/api/loglig/schedule?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers,
          signal: controller.signal,
        });
        if (res.status === 401) {
          if (!cancelled) onSessionExpired?.();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as LogligScheduleResponse;
        if (res.ok && data.ok && !cancelled) {
          const rows = Array.isArray(data.standings) ? data.standings : [];
          setStandingsByKey((prev) => ({
            ...prev,
            [mappingKey]: {
              standing: data.standing ?? null,
              standings: rows,
            },
          }));
        }
      } catch {
        // Silently ignore abort/network error on standings table
      } finally {
        if (!cancelled) {
          setLoadingStandingKey((cur) => (cur === mappingKey ? null : cur));
        }
      }
    };

    void loadStanding();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authToken, isDemo, mapping, mappingKey, onSessionExpired, standingsByKey]);

  const seasonRecords = useMemo(
    () => buildCombinedSeasonGamesForTeam(selectedTeam, allGames, logligResults),
    [selectedTeam, allGames, logligResults]
  );

  const scoresheetGames = useMemo(
    () =>
      seasonRecords
        .filter((r) => r.hasScoresheet && r.sheetGame)
        .map((r) => r.sheetGame!),
    [seasonRecords]
  );

  const logligOnlyCount = seasonRecords.length - scoresheetGames.length;
  const hasScoresheets = scoresheetGames.length > 0;

  // Season Aggregations (general stats over all played games; scoresheet stats strictly over uploaded forms)
  const seasonSummary = useMemo(() => {
    const n = seasonRecords.length;
    if (n === 0) return null;

    let wins = 0;
    let losses = 0;
    let ourPts = 0;
    let oppPts = 0;

    const quarterTotals = [1, 2, 3, 4].map((q) => ({
      quarter: q,
      label: `ר${q}`,
      oursSum: 0,
      oppSum: 0,
      count: 0,
    }));

    for (const g of seasonRecords) {
      if (g.ourScore > g.opponentScore) wins += 1;
      else if (g.ourScore < g.opponentScore) losses += 1;

      ourPts += g.ourScore;
      oppPts += g.opponentScore;

      for (const qt of quarterTotals) {
        const match = g.quarters?.find((item) => item.quarter === qt.quarter);
        if (match) {
          qt.oursSum += match.ours;
          qt.oppSum += match.opponent;
          qt.count += 1;
        }
      }
    }

    const sheetCount = scoresheetGames.length;
    let scoresheetOurPts = 0;
    let our2 = 0;
    let opp2 = 0;
    let our3 = 0;
    let opp3 = 0;
    let ourFt = 0;
    let oppFt = 0;
    let ourFouls = 0;
    let oppFouls = 0;
    let ourTo = 0;
    let oppTo = 0;

    for (const g of scoresheetGames) {
      scoresheetOurPts += g.ourScore;
      our2 += g.oursStats?.twoPointers ?? 0;
      opp2 += g.opponentStats?.twoPointers ?? 0;
      our3 += g.oursStats?.threePointers ?? 0;
      opp3 += g.opponentStats?.threePointers ?? 0;
      ourFt += g.oursStats?.freeThrows ?? 0;
      oppFt += g.opponentStats?.freeThrows ?? 0;
      ourFouls += g.oursStats?.teamFouls ?? 0;
      oppFouls += g.opponentStats?.teamFouls ?? 0;
      ourTo += g.oursStats?.timeouts ?? 0;
      oppTo += g.opponentStats?.timeouts ?? 0;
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
    const sortedByOurQ = [...activeQuarterAvgs].sort((a, b) => b.diffAvg - a.diffAvg);
    const strongestQuarter = sortedByOurQ[0] ?? null;
    const weakestQuarter = sortedByOurQ[sortedByOurQ.length - 1] ?? null;

    const ourScores = seasonRecords.map((g) => g.ourScore);
    const oppScores = seasonRecords.map((g) => g.opponentScore);
    const maxOurScore = Math.max(...ourScores);
    const minOurScore = Math.min(...ourScores);
    const minOppScore = Math.min(...oppScores);
    const maxOppScore = Math.max(...oppScores);

    const our2PtsTotal = our2 * 2;
    const our3PtsTotal = our3 * 3;
    const ourFtPtsTotal = ourFt;
    const ourScoringSum = our2PtsTotal + our3PtsTotal + ourFtPtsTotal;

    const opp2PtsTotal = opp2 * 2;
    const opp3PtsTotal = opp3 * 3;
    const oppFtPtsTotal = oppFt;
    const oppScoringSum = opp2PtsTotal + opp3PtsTotal + oppFtPtsTotal;

    const totalDisqualifications = scoresheetGames.reduce(
      (sum, g) => sum + g.players.filter((p) => p.disqualified || p.fouls >= 5).length,
      0
    );

    const draws = Math.max(0, n - wins - losses);
    const winPct = Math.round((wins / n) * 100);
    const denom = sheetCount > 0 ? sheetCount : 1;

    return {
      gamesCount: n,
      scoresheetCount: sheetCount,
      scoresheetOurPtsTotal: scoresheetOurPts,
      wins,
      losses,
      draws,
      winPct,
      ourPtsTotal: ourPts,
      oppPtsTotal: oppPts,
      ourAvg: ourPts / n,
      oppAvg: oppPts / n,
      diffAvg: (ourPts - oppPts) / n,
      our2Total: our2,
      our3Total: our3,
      ourFtTotal: ourFt,
      our2PtsTotal,
      our3PtsTotal,
      ourFtPtsTotal,
      ourScoringSum,
      opp2PtsTotal,
      opp3PtsTotal,
      oppFtPtsTotal,
      oppScoringSum,
      our2Avg: our2 / denom,
      opp2Avg: opp2 / denom,
      our3Avg: our3 / denom,
      opp3Avg: opp3 / denom,
      ourFtAvg: ourFt / denom,
      oppFtAvg: oppFt / denom,
      ourFoulsAvg: ourFouls / denom,
      oppFoulsAvg: oppFouls / denom,
      ourToAvg: ourTo / denom,
      oppToAvg: oppTo / denom,
      quarterAvgs,
      hasQuarterData,
      strongestQuarter,
      weakestQuarter,
      maxOurScore,
      minOurScore,
      minOppScore,
      maxOppScore,
      totalDisqualifications,
    };
  }, [seasonRecords, scoresheetGames]);

  // Aggregated Player Rows (strictly from uploaded scoresheets)
  const aggregatedPlayers = useMemo<AggregatedPlayerRow[]>(() => {
    if (scoresheetGames.length === 0) return [];
    const teamTotalPts = seasonSummary?.scoresheetOurPtsTotal ?? 0;
    const teamRoster = rosterPlayers.filter((rp) => playerMatchesTeam(rp, selectedTeam));
    const rosterPool = teamRoster.length > 0 ? teamRoster : rosterPlayers;

    const findRosterMatch = (playerId?: string, name?: string): Player | undefined => {
      if (playerId) {
        const byId = rosterPool.find((rp) => rp.id === playerId);
        if (byId) return byId;
      }
      const nk = normalizePlayerKey(name ?? '');
      if (!nk) return undefined;
      return rosterPool.find((rp) => normalizePlayerKey(rp.name) === nk);
    };

    const byKey = new Map<
      string,
      {
        playerId: string;
        jerseyNumber: string;
        name: string;
        classification: number | null;
        games: number;
        totalPts: number;
        seasonHigh: number;
        twoSum: number;
        threeSum: number;
        ftSum: number;
        foulsSum: number;
        disqualifiedCount: number;
        uncertain: boolean;
      }
    >();

    for (const g of scoresheetGames) {
      for (const p of g.players) {
        const cleanName = p.name.trim();
        if (!cleanName) continue;
        const rosterMatch = findRosterMatch(p.playerId, cleanName);
        const resolvedId = p.playerId?.trim() || rosterMatch?.id || '';
        const key = resolvedId || normalizePlayerKey(cleanName) || cleanName.toLowerCase();
        const existing = byKey.get(key) ?? {
          playerId: resolvedId || makePlayerId(selectedTeam, cleanName),
          jerseyNumber: p.jerseyNumber || rosterMatch?.jerseyNumber || '',
          name: cleanName,
          classification:
            typeof p.classification === 'number'
              ? p.classification
              : rosterMatch && Number.isFinite(rosterMatch.score)
                ? rosterMatch.score
                : null,
          games: 0,
          totalPts: 0,
          seasonHigh: 0,
          twoSum: 0,
          threeSum: 0,
          ftSum: 0,
          foulsSum: 0,
          disqualifiedCount: 0,
          uncertain: false,
        };

        existing.games += 1;
        existing.totalPts += p.points;
        if (p.points > existing.seasonHigh) existing.seasonHigh = p.points;
        existing.twoSum += p.twoPointers;
        existing.threeSum += p.threePointers;
        existing.ftSum += p.freeThrows;
        existing.foulsSum += p.fouls;
        if (p.disqualified || p.fouls >= 5) existing.disqualifiedCount += 1;
        if (p.uncertain) existing.uncertain = true;
        if (!existing.jerseyNumber && p.jerseyNumber) {
          existing.jerseyNumber = p.jerseyNumber;
        }
        if (existing.classification === null && typeof p.classification === 'number') {
          existing.classification = p.classification;
        }
        byKey.set(key, existing);
      }
    }

    const rows: AggregatedPlayerRow[] = Array.from(byKey.entries()).map(([key, item]) => ({
      key,
      playerId: item.playerId,
      jerseyNumber: item.jerseyNumber,
      name: item.name,
      classification: item.classification,
      games: item.games,
      totalPts: item.totalPts,
      ptsShare: teamTotalPts > 0 ? (item.totalPts / teamTotalPts) * 100 : 0,
      seasonHigh: item.seasonHigh,
      ppg: item.games > 0 ? item.totalPts / item.games : 0,
      twoPpg: item.games > 0 ? item.twoSum / item.games : 0,
      threePpg: item.games > 0 ? item.threeSum / item.games : 0,
      ftPpg: item.games > 0 ? item.ftSum / item.games : 0,
      foulsPpg: item.games > 0 ? item.foulsSum / item.games : 0,
      disqualifiedCount: item.disqualifiedCount,
      uncertain: item.uncertain,
    }));

    rows.sort((a, b) => {
      const dir = playerSortAsc ? 1 : -1;
      if (playerSort === 'default' || playerSort === 'ppg') {
        return (a.ppg - b.ppg) * (playerSort === 'default' ? -1 : dir) || b.totalPts - a.totalPts;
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
      if (playerSort === 'jersey') {
        const na = Number(a.jerseyNumber) || 999;
        const nb = Number(b.jerseyNumber) || 999;
        return (na - nb) * dir;
      }
      if (playerSort === 'name') {
        return a.name.localeCompare(b.name, 'he') * dir;
      }
      return 0;
    });

    return rows;
  }, [scoresheetGames, seasonSummary?.scoresheetOurPtsTotal, playerSort, playerSortAsc, rosterPlayers, selectedTeam]);

  const leadingScorer = useMemo(() => {
    if (aggregatedPlayers.length === 0) return null;
    return [...aggregatedPlayers].sort((a, b) => b.totalPts - a.totalPts || b.ppg - a.ppg)[0];
  }, [aggregatedPlayers]);

  const maxQuarterAvg = useMemo(() => {
    if (!seasonSummary) return 20;
    const maxVal = Math.max(
      12,
      ...seasonSummary.quarterAvgs.flatMap((q) => [q.oursAvg, q.oppAvg])
    );
    return Math.ceil(maxVal / 5) * 5;
  }, [seasonSummary]);

  const togglePlayerSort = (field: PlayerSortField) => {
    if (playerSort === field) {
      setPlayerSortAsc((prev) => !prev);
    } else {
      setPlayerSort(field);
      setPlayerSortAsc(field === 'jersey' || field === 'name');
    }
  };

  return (
    <div className="space-y-4">
      {/* Team Selection Bar (single row, no count badges) + Scan CTA */}
      <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-2 sm:p-3 space-y-2.5">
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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#ECEAE4]/80">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-[#232933]">
            <span>
              סטטיסטיקת <span className="font-bold text-[#14181F]">{selectedTeam}</span>
              <span aria-hidden="true" className="mx-1.5 text-[#D5D1C8]">·</span>
              <span className="font-mono tabular-nums font-semibold text-[#14181F]">{seasonRecords.length} משחקים</span>
            </span>
            {logligOnlyCount > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#FDF2EE] border border-[#D94E1F]/40 text-[#9A2C08] font-bold text-xs shadow-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D94E1F] shrink-0" aria-hidden="true" />
                <span dir="rtl">
                  {hasScoresheets ? (
                    <>
                      {scoresheetGames.length} עם טופס, {logligOnlyCount} מ-
                      <span dir="ltr" className="inline-block">
                        Loglig
                      </span>{' '}
                      (טרם עלה טופס)
                    </>
                  ) : (
                    <>
                      מבוסס על{' '}
                      <span dir="ltr" className="inline-block">
                        Loglig
                      </span>{' '}
                      · טרם עלה טופס משחק
                    </>
                  )}
                </span>
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium text-[#313A47]" dir="rtl">
            {hasScoresheets ? (
              seasonRecords.some((g) => g.scoreSource === 'loglig') ? (
                <>
                  תוצאות ורבעים משולבים מ-
                  <span dir="ltr" className="inline-block">
                    Loglig
                  </span>{' '}
                  · נתוני זריקות, עבירות ושחקנים מטפסי המשחק שהועלו
                </>
              ) : (
                'סיכום עונתי מצטבר על בסיס טפסי המשחק שהועלו בלשונית ״משחקים״'
              )
            ) : (
              <>
                תוצאות ורבעים מ-
                <span dir="ltr" className="inline-block">
                  Loglig
                </span>{' '}
                · נתוני זריקות ושחקנים יתווספו עם העלאת טופס משחק
              </>
            )}
          </span>
        </div>
      </section>

      {/* League Standings Table (expanded by default) / Collapsible Summary Strip */}
      {isLoadingStanding && !standingsEntry ? (
        <div className="bg-white border border-[#E4E1DA] rounded-xl overflow-hidden animate-pulse">
          <div className="h-10 bg-[#232933]/15 px-4 flex items-center justify-between">
            <div className="h-3.5 w-32 bg-[#D5D1C8] rounded" />
            <div className="h-6 w-24 bg-[#D5D1C8] rounded-lg" />
          </div>
          <div className="divide-y divide-[#ECEAE4]">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-4">
                <div className="h-3.5 w-40 bg-[#ECEAE4] rounded" />
                <div className="h-3.5 w-32 bg-[#ECEAE4] rounded" />
              </div>
            ))}
          </div>
        </div>
      ) : standings.length > 0 && !isStandingsCollapsed ? (
        <section
          data-tour="stats-standings"
          aria-label="טבלת הליגה"
          className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden"
        >
          <div className="bg-[#232933] text-white px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold tracking-tight truncate">
                טבלת הליגה{mapping?.leagueLabel ? ` — ${mapping.leagueLabel}` : ''}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIsStandingsCollapsed(true)}
              aria-expanded={true}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5 shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <span>צמצם תצוגה</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="bg-[#FAF9F7] border-b border-[#E4E1DA] text-[#5B6472] text-[11px] sm:text-xs font-semibold">
                  <th className="py-2 px-2 sm:px-3 text-center w-9">#</th>
                  <th className="py-2 px-2.5 sm:px-3 text-start">קבוצה</th>
                  <th className="py-2 px-1.5 sm:px-2.5 text-center">מש׳</th>
                  <th className="py-2 px-1.5 sm:px-2.5 text-center">נ׳</th>
                  <th className="py-2 px-1.5 sm:px-2.5 text-center">ה׳</th>
                  <th className="py-2 px-2 text-center hidden sm:table-cell">טכני</th>
                  <th className="py-2 px-2.5 text-center hidden sm:table-cell">יחס סלים</th>
                  <th className="py-2 px-1.5 sm:px-2.5 text-center">הפרש</th>
                  <th className="py-2 px-2 sm:px-3 text-center">נק׳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEAE4]">
                {standings.map((row) => {
                  const isOurTeam = Boolean(mapping && row.teamId === mapping.teamId);
                  const canOpenOpponent = Boolean(!isOurTeam && mapping && row.teamId > 0);
                  return (
                    <tr
                      key={`${row.teamId}-${row.rank}`}
                      className={
                        isOurTeam
                          ? 'bg-[#FDF2EE]/75 font-semibold'
                          : 'hover:bg-[#FAF9F7]/70 transition-colors'
                      }
                    >
                      <td className="py-2 px-2 sm:px-3 text-center font-mono tabular-nums font-bold text-[#14181F]">
                        {row.rank > 0 ? row.rank : '—'}
                      </td>
                      <td className="py-2 px-2.5 sm:px-3 text-start">
                        {canOpenOpponent ? (
                          <button
                            type="button"
                            onClick={() =>
                              setOpponentModalTarget({
                                teamId: row.teamId,
                                teamName: row.teamName,
                              })
                            }
                            className="inline-flex items-center px-2 py-1 -mx-1 rounded-lg border border-[#E4E1DA] bg-white hover:border-[#D94E1F]/55 hover:bg-[#FDF2EE] text-xs sm:text-sm font-medium text-[#14181F] text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35"
                          >
                            <span>{row.teamName}</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-baseline gap-1.5 text-[#14181F]">
                            <span className={isOurTeam ? 'font-bold text-[#D94E1F]' : 'font-medium'}>
                              {row.teamName}
                            </span>
                            {isOurTeam && (
                              <span className="text-[11px] font-medium text-[#5B6472]">
                                · אנחנו
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-1.5 sm:px-2.5 text-center font-mono tabular-nums text-[#232933]">
                        {row.games}
                      </td>
                      <td className="py-2 px-1.5 sm:px-2.5 text-center font-mono tabular-nums text-[#15803D] font-semibold">
                        {row.wins}
                      </td>
                      <td className="py-2 px-1.5 sm:px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                        {row.losses}
                      </td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums text-[#5B6472] hidden sm:table-cell">
                        {row.technicalLosses}
                      </td>
                      <td
                        dir="ltr"
                        className="py-2 px-2.5 text-center font-mono tabular-nums text-[#5B6472] whitespace-nowrap hidden sm:table-cell"
                      >
                        {row.basketRatio ? row.basketRatio.replace(/\s*-\s*/g, '-') : '—'}
                      </td>
                      <td
                        dir="ltr"
                        className={`py-2 px-1.5 sm:px-2.5 text-center font-mono tabular-nums font-semibold whitespace-nowrap ${
                          row.diff > 0
                            ? 'text-[#15803D]'
                            : row.diff < 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#5B6472]'
                        }`}
                      >
                        {row.diff > 0 ? `+${row.diff}` : row.diff}
                      </td>
                      <td className="py-2 px-2 sm:px-3 text-center font-mono tabular-nums font-bold text-[#14181F]">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : standing ? (
        <section
          data-tour="stats-standings"
          aria-label="סיכום מצב בטבלה"
          className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden"
        >
          {standings.length > 0 && (
            <div className="px-3.5 py-2 bg-[#FAF9F7] border-b border-[#ECEAE4] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6472] truncate">
                סיכום בטבלה{mapping?.leagueLabel ? ` — ${mapping.leagueLabel}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setIsStandingsCollapsed(false)}
                aria-expanded={false}
                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FDF2EE] hover:border-[#D94E1F]/55 text-xs font-medium text-[#14181F] inline-flex items-center gap-1.5 shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35"
              >
                <span>הצג טבלת ליגה</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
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
        </section>
      ) : null}

      {loadError && (
        <div
          role="alert"
          className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 flex items-center gap-2 text-xs sm:text-sm font-medium text-[#B91C1C]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && seasonRecords.length === 0 ? (
        <div className="bg-white border border-[#E4E1DA] rounded-xl p-8 text-center text-sm text-[#5B6472]">
          טוען נתוני סטטיסטיקה...
        </div>
      ) : seasonRecords.length === 0 || !seasonSummary ? (
        /* Empty State */
        <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#F0EEE9] text-[#14181F] flex items-center justify-center mx-auto">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#14181F]">
              אין עדיין משחקים מתועדים עבור {selectedTeam}
            </h2>
            <p className="text-sm text-[#5B6472] max-w-lg mx-auto leading-relaxed">
              כדי להציג כאן נתוני עונה מצטברים וניתוח מלא, יש להעלות טופס משחק או להזין נתונים מתוך חלונית הסטטיסטיקה של המשחק בלשונית ״משחקים״.
            </p>
          </div>
          {sheetError && (
            <p className="text-xs font-medium text-[#B91C1C] max-w-lg mx-auto">
              {sheetError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {!googleConnected && onConnectGoogle ? (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() => void onConnectGoogle()}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs sm:text-sm font-medium hover:bg-[#232933] disabled:opacity-60"
              >
                {hasLinkedSheet ? 'התחבר ל-Google לטעינת הנתונים' : 'חבר Google Sheets'}
              </button>
            ) : googleConnected && hasLinkedSheet && onRefreshFromSheet ? (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() => void onRefreshFromSheet()}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-[#14181F] text-xs sm:text-sm font-medium hover:bg-[#FAF9F7] disabled:opacity-60"
              >
                {isSheetBusy ? 'טוען מהגיליון...' : 'רענן נתונים מהגיליון'}
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <>
          {/* Top 4-Column Season KPIs */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-[#5B6472]">
                <span>ניצחונות–הפסדים</span>
                <span className="font-mono tabular-nums font-semibold text-[#14181F]">
                  {seasonSummary.winPct}%
                </span>
              </div>
              <div
                dir="rtl"
                className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-[#14181F] flex items-baseline justify-start gap-1"
              >
                <span
                  className={
                    seasonSummary.wins > seasonSummary.losses ? 'text-[#15803D]' : 'text-[#14181F]'
                  }
                >
                  {seasonSummary.wins}
                </span>
                <span>–</span>
                <span
                  className={
                    seasonSummary.losses > seasonSummary.wins ? 'text-[#B91C1C]' : 'text-[#14181F]'
                  }
                >
                  {seasonSummary.losses}
                </span>
              </div>
            </div>
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-[#5B6472]">קלענו בממוצע (סה״כ {seasonSummary.ourPtsTotal})</div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#14181F] mt-1">
                {fmtAvg(seasonSummary.ourAvg)}
              </div>
            </div>
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-[#5B6472]">ספגנו בממוצע (סה״כ {seasonSummary.oppPtsTotal})</div>
              <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-[#5B6472] mt-1">
                {fmtAvg(seasonSummary.oppAvg)}
              </div>
            </div>
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-[#5B6472]">הפרש נקודות ממוצע</div>
              <div
                dir="ltr"
                className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums mt-1 text-end ${
                  seasonSummary.diffAvg >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                }`}
              >
                {fmtDiff(seasonSummary.diffAvg)}
              </div>
            </div>
          </section>

          {/* Shooting, Fouls & Timeouts Averages Comparison */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#14181F]">קליעות בממוצע למשחק</h2>
                {hasScoresheets ? (
                  <div className="flex items-center gap-2 text-xs text-[#5B6472]">
                    {logligOnlyCount > 0 && (
                      <>
                        <span>מבוסס על {seasonSummary.scoresheetCount} טפסים</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="font-semibold text-[#14181F]">שלנו</span>
                    <span aria-hidden="true">/</span>
                    <span>יריבות</span>
                  </div>
                ) : (
                  <span className="text-xs font-bold text-[#9A2C08]">טרם עלה טופס</span>
                )}
              </div>
              {hasScoresheets ? (
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {[
                    { label: 'סלי 2', ours: seasonSummary.our2Avg, opp: seasonSummary.opp2Avg },
                    { label: 'שלשות', ours: seasonSummary.our3Avg, opp: seasonSummary.opp3Avg },
                    { label: 'עונשין', ours: seasonSummary.ourFtAvg, opp: seasonSummary.oppFtAvg },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="min-w-0 p-2.5 sm:p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1 overflow-hidden"
                    >
                      <div className="text-xs font-medium text-[#5B6472] truncate">
                        {stat.label}
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-2 font-mono tabular-nums min-w-0">
                        <span className="text-base sm:text-xl font-bold text-[#14181F] leading-tight">
                          {fmtAvg(stat.ours)}
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-[#5B6472] leading-tight">
                          {fmtAvg(stat.opp)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] text-center space-y-1">
                  <p className="text-sm font-bold text-[#9A2C08]">טרם עלה טופס</p>
                  <p className="text-xs text-[#5B6472]">
                    ממוצעי סלי 2, שלשות ועונשין יוצגו לאחר העלאת טופס משחק בלשונית ״משחקים״.
                  </p>
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E4E1DA] rounded-xl p-4 grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between">
                <div className="text-xs font-medium text-[#5B6472]">עבירות קבוצה למשחק</div>
                {hasScoresheets ? (
                  <div className="space-y-0.5 mt-2 font-mono tabular-nums">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-xs text-[#5B6472]">שלנו</span>
                      <span className="font-bold text-[#14181F]">
                        {fmtAvg(seasonSummary.ourFoulsAvg)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-xs text-[#5B6472]">יריבות</span>
                      <span className="font-semibold text-[#5B6472]">
                        {fmtAvg(seasonSummary.oppFoulsAvg)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 text-xs sm:text-sm font-bold text-[#9A2C08]">
                    טרם עלה טופס
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] flex flex-col justify-between">
                <div className="text-xs font-medium text-[#5B6472]">פסקי זמן למשחק</div>
                {hasScoresheets ? (
                  <div className="space-y-0.5 mt-2 font-mono tabular-nums">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-xs text-[#5B6472]">שלנו</span>
                      <span className="font-bold text-[#14181F]">
                        {fmtAvg(seasonSummary.ourToAvg)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-xs text-[#5B6472]">יריבות</span>
                      <span className="font-semibold text-[#5B6472]">
                        {fmtAvg(seasonSummary.oppToAvg)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 text-xs sm:text-sm font-bold text-[#D94E1F]">
                    טרם עלה טופס
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Aggregated Charts: Scoring Sources Mix & Quarter Averages */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Season Scoring Source Distribution */}
            <div className="lg:col-span-6 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-4 flex flex-col justify-between">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#14181F]">התפלגות מקורות הקליעה בעונה</h2>
                {hasScoresheets ? (
                  <span className="text-xs text-[#5B6472] font-mono tabular-nums">
                    {seasonSummary.ourScoringSum} נק׳ מקוטלגות
                    {logligOnlyCount > 0 ? ` (${seasonSummary.scoresheetCount} טפסים)` : ''}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-[#9A2C08]">טרם עלה טופס</span>
                )}
              </div>

              {hasScoresheets ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#14181F]">שלנו</span>
                      <span className="font-mono tabular-nums text-[#5B6472]">
                        {seasonSummary.ourScoringSum} נק׳
                      </span>
                    </div>
                    <div className="h-5 w-full rounded-md bg-[#ECEAE4] overflow-hidden flex">
                      {seasonSummary.ourScoringSum > 0 && (
                        <>
                          <div
                            title={`סלי 2: ${seasonSummary.our2PtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.our2PtsTotal / seasonSummary.ourScoringSum) * 100}%`,
                            }}
                            className="bg-[#14181F] h-full"
                          />
                          <div
                            title={`שלשות: ${seasonSummary.our3PtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.our3PtsTotal / seasonSummary.ourScoringSum) * 100}%`,
                            }}
                            className="bg-[#D94E1F] h-full"
                          />
                          <div
                            title={`עונשין: ${seasonSummary.ourFtPtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.ourFtPtsTotal / seasonSummary.ourScoringSum) * 100}%`,
                            }}
                            className="bg-[#9CA3AF] h-full"
                          />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#5B6472]">יריבות</span>
                      <span className="font-mono tabular-nums text-[#5B6472]">
                        {seasonSummary.oppScoringSum} נק׳
                      </span>
                    </div>
                    <div className="h-4 w-full rounded-md bg-[#ECEAE4] overflow-hidden flex opacity-80">
                      {seasonSummary.oppScoringSum > 0 && (
                        <>
                          <div
                            title={`סלי 2 יריבות: ${seasonSummary.opp2PtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.opp2PtsTotal / seasonSummary.oppScoringSum) * 100}%`,
                            }}
                            className="bg-[#4B5563] h-full"
                          />
                          <div
                            title={`שלשות יריבות: ${seasonSummary.opp3PtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.opp3PtsTotal / seasonSummary.oppScoringSum) * 100}%`,
                            }}
                            className="bg-[#D94E1F]/70 h-full"
                          />
                          <div
                            title={`עונשין יריבות: ${seasonSummary.oppFtPtsTotal} נק׳`}
                            style={{
                              width: `${(seasonSummary.oppFtPtsTotal / seasonSummary.oppScoringSum) * 100}%`,
                            }}
                            className="bg-[#9CA3AF] h-full"
                          />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {[
                      {
                        label: 'נק׳ מ-2',
                        color: 'bg-[#14181F]',
                        oursPts: seasonSummary.our2PtsTotal,
                        oppPts: seasonSummary.opp2PtsTotal,
                      },
                      {
                        label: 'נק׳ משלשות',
                        color: 'bg-[#D94E1F]',
                        oursPts: seasonSummary.our3PtsTotal,
                        oppPts: seasonSummary.opp3PtsTotal,
                      },
                      {
                        label: 'נק׳ מעונשין',
                        color: 'bg-[#9CA3AF]',
                        oursPts: seasonSummary.ourFtPtsTotal,
                        oppPts: seasonSummary.oppFtPtsTotal,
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
                          {fmtPct(item.oursPts, seasonSummary.ourScoringSum)}
                          <span className="font-normal text-[#5B6472] ms-1">
                            ({item.oursPts} נק׳)
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#5B6472]">
                          יריבות: {fmtPct(item.oppPts, seasonSummary.oppScoringSum)} ({item.oppPts} נק׳)
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-6 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] text-center space-y-1">
                  <p className="text-sm font-bold text-[#9A2C08]">טרם עלה טופס</p>
                  <p className="text-xs text-[#5B6472]">
                    התפלגות הנקודות מסלי 2, שלשות ועונשין תוצג לאחר העלאת טופס משחק.
                  </p>
                </div>
              )}
            </div>

            {/* Quarter Averages Chart */}
            <div className="lg:col-span-6 bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#14181F]">ממוצע נקודות והפרש לפי רבע</h2>
                <div className="flex items-center gap-3 text-xs text-[#5B6472]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#D94E1F]" />
                    <span>שלנו</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#C7C2B8]" />
                    <span>יריבות</span>
                  </span>
                </div>
              </div>

              {seasonSummary.hasQuarterData ? (
                <div className="pt-2">
                  <div className="flex items-end gap-4 h-44 border-b border-[#E4E1DA] pb-2 px-2">
                    {seasonSummary.quarterAvgs.map((q) => {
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
                            <div className="text-xs font-semibold text-[#14181F]">{q.label}</div>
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
                  אין עדיין נתוני רבעים זמינים.
                </div>
              )}
            </div>
          </section>

          {/* Full Season Analysis (ניתוח עונה מלא) */}
          <section className="bg-white border border-[#E4E1DA] rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-[#14181F]">ניתוח עונה מלא</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                <div className="text-xs font-medium text-[#5B6472]">הקולע המוביל</div>
                {hasScoresheets && leadingScorer ? (
                  <>
                    <div className="text-sm font-bold text-[#14181F]">
                      {leadingScorer.name}{' '}
                      {leadingScorer.jerseyNumber ? `(#${leadingScorer.jerseyNumber})` : ''} ·{' '}
                      <span className="font-mono tabular-nums">
                        {fmtAvg(leadingScorer.ppg)} נק׳/מש׳
                      </span>
                    </div>
                    <p className="text-xs text-[#5B6472] leading-relaxed">
                      {leadingScorer.totalPts} נקודות ב-{leadingScorer.games} משחקים (
                      {fmtPct(leadingScorer.totalPts, seasonSummary.scoresheetOurPtsTotal)} מנק׳
                      הטפסים, שיא עונתי: {leadingScorer.seasonHigh}).
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-bold text-[#9A2C08]">טרם עלה טופס</div>
                    <p className="text-xs text-[#5B6472] leading-relaxed">
                      נתוני הקולע המוביל יוצגו לאחר העלאת טופס משחק.
                    </p>
                  </>
                )}
              </div>

              {seasonSummary.hasQuarterData &&
              seasonSummary.strongestQuarter &&
              seasonSummary.weakestQuarter ? (
                <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                  <div className="text-xs font-medium text-[#5B6472]">רבעים ומגמות</div>
                  <div className="text-sm font-bold text-[#14181F]">
                    רבע {seasonSummary.strongestQuarter.quarter} הכי יעיל (
                    <span dir="ltr" className="font-mono tabular-nums">
                      {fmtDiff(seasonSummary.strongestQuarter.diffAvg)}
                    </span>
                    )
                  </div>
                  <p className="text-xs text-[#5B6472] leading-relaxed">
                    ממוצע {fmtAvg(seasonSummary.strongestQuarter.oursAvg)} מול{' '}
                    {fmtAvg(seasonSummary.strongestQuarter.oppAvg)}. הרבע המאתגר ביותר: רבע{' '}
                    {seasonSummary.weakestQuarter.quarter} עם הפרש ממוצע{' '}
                    <span dir="ltr" className="font-mono tabular-nums">
                      {fmtDiff(seasonSummary.weakestQuarter.diffAvg)}
                    </span>
                    .
                  </p>
                </div>
              ) : (
                <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                  <div className="text-xs font-medium text-[#5B6472]">רבעים ומגמות</div>
                  <div className="text-sm font-semibold text-[#5B6472]">
                    אין עדיין נתוני רבעים
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                <div className="text-xs font-medium text-[#5B6472]">טווח התקפה והגנה</div>
                <div className="text-sm font-bold text-[#14181F]">
                  הפרש ממוצע{' '}
                  <span dir="ltr" className="font-mono tabular-nums">
                    {fmtDiff(seasonSummary.diffAvg)}
                  </span>
                </div>
                <p className="text-xs text-[#5B6472] leading-relaxed">
                  התקפה: טווח {seasonSummary.minOurScore}–{seasonSummary.maxOurScore} נק׳ למשחק.
                  הגנה: טווח ספיגה {seasonSummary.minOppScore}–{seasonSummary.maxOppScore} נק׳
                  למשחק.
                </p>
              </div>

              <div className="p-3.5 rounded-lg bg-[#FAF9F7] border border-[#ECEAE4] space-y-1">
                <div className="text-xs font-medium text-[#5B6472]">משמעת ורוטציה</div>
                {hasScoresheets ? (
                  <>
                    <div className="text-sm font-bold text-[#14181F]">
                      {aggregatedPlayers.length} שחקנים שותפו העונה
                    </div>
                    <p className="text-xs text-[#5B6472] leading-relaxed">
                      ממוצע {fmtAvg(seasonSummary.ourFoulsAvg)} עבירות קבוצתיות למשחק (יריבות:{' '}
                      {fmtAvg(seasonSummary.oppFoulsAvg)}) ·{' '}
                      {seasonSummary.totalDisqualifications} הרחקות ב-5 עבירות העונה.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-bold text-[#9A2C08]">טרם עלה טופס</div>
                    <p className="text-xs text-[#5B6472] leading-relaxed">
                      נתוני רוטציה, עבירות קבוצתיות והרחקות יוצגו לאחר העלאת טופס משחק.
                    </p>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Players Season Stats Table (strictly aggregated from uploaded forms) */}
          <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
            <div className="bg-[#232933] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">שחקני הקבוצה: נתונים מצטברים וממוצעים למשחק</h2>
              <span
                dir="rtl"
                className="text-xs text-white/75 font-mono tabular-nums inline-flex flex-wrap items-center gap-x-1.5"
              >
                {hasScoresheets ? (
                  <>
                    <span>{aggregatedPlayers.length} שחקנים</span>
                    <span aria-hidden="true">·</span>
                    <span>{seasonSummary.scoresheetCount} טפסים</span>
                  </>
                ) : (
                  <>
                    <span>טרם עלה טופס</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {seasonSummary.gamesCount} משחקים ב-
                      <span dir="ltr" className="inline-block">
                        Loglig
                      </span>
                    </span>
                  </>
                )}
              </span>
            </div>

            {!hasScoresheets ? (
              <div className="p-6 text-center space-y-1">
                <p className="text-sm font-bold text-[#9A2C08]">טרם עלה טופס</p>
                <p className="text-xs text-[#5B6472]">
                  נתוני השחקנים המצטברים יוצגו לאחר העלאת טופס משחק בלשונית ״משחקים״.
                </p>
              </div>
            ) : aggregatedPlayers.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#5B6472]">
                טרם הוזנו נתוני שחקנים בטפסי העונה.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[920px]">
                    <thead>
                      <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                        {(
                          [
                            { field: 'playerId', label: 'מזהה', align: 'center' },
                            { field: 'jersey', label: '#', align: 'center' },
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
                      {aggregatedPlayers.map((row) => (
                        <tr
                          key={row.key}
                          className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] hover:bg-[#F3F1EC]"
                        >
                          <td className="py-2.5 px-2 text-center font-mono text-[11px] text-[#5B6472] whitespace-nowrap">
                            <span dir="ltr" className="inline-block">
                              {row.playerId || '—'}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {row.jerseyNumber || '—'}
                          </td>
                          <td className="py-2.5 px-2.5 font-semibold text-[#14181F]">
                            <div className="flex flex-col">
                              <span
                                className={
                                  row.uncertain
                                    ? 'underline decoration-dashed decoration-[#D94E1F] w-fit'
                                    : ''
                                }
                              >
                                {row.name}
                              </span>
                              {row.disqualifiedCount > 0 && (
                                <span className="text-[10px] font-medium text-[#B91C1C]">
                                  הורחק{' '}
                                  {row.disqualifiedCount === 1
                                    ? 'פעם אחת'
                                    : `${row.disqualifiedCount} פעמים`}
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
                            {row.totalPts > 0 ? fmtAvg(row.ppg) : '—'}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-semibold text-[#14181F]">
                            {row.seasonHigh}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums font-semibold">
                            {row.totalPts}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {row.ptsShare > 0 ? `${Math.round(row.ptsShare)}%` : '0%'}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {fmtAvg(row.twoPpg)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {fmtAvg(row.threePpg)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {fmtAvg(row.ftPpg)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono tabular-nums text-[#5B6472]">
                            {fmtAvg(row.foulsPpg)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 py-2.5 bg-[#FAF9F7] border-t border-[#E4E1DA] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6472]">
                  <span>
                    {logligOnlyCount > 0
                      ? `מבוסס על ${seasonSummary.scoresheetCount} טפסים שהועלו (${logligOnlyCount} משחקים מ-Loglig טרם עלה עבורם טופס).`
                      : 'לפירוט וניתוח מלא של משחק בודד, לחץ על כפתור ״סטטיסטיקה״ בלשונית ״משחקים״.'}
                  </span>
                  <span>קו מקווקו מתחת לשם = קריאה לא ודאית של כתב היד.</span>
                </div>
              </>
            )}
          </section>
        </>
      )}
      {opponentModalTarget && mapping && (
        <OpponentStatsModal
          authToken={authToken}
          isDemo={isDemo}
          teamId={opponentModalTarget.teamId}
          teamName={opponentModalTarget.teamName}
          leagueId={mapping.leagueId}
          seasonId={mapping.seasonId}
          unionId={mapping.unionId}
          ourTeamName={selectedTeam}
          ourLogligTeamId={mapping.teamId}
          statsGames={allGames}
          rosterPlayers={rosterPlayers}
          onSessionExpired={onSessionExpired}
          onClose={() => setOpponentModalTarget(null)}
        />
      )}
    </div>
  );
}
