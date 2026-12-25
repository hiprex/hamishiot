import {
  ActiveRuleConfig,
  CapMode,
  GeneratedLineup,
  GenerationResult,
  LeagueId,
  LineupEvaluation,
  LineupTotals,
  Player,
  RulesPayload,
  SortMode,
  UnclassifiedFilter,
} from '../types/basketball';
import { formatPts, roundPts } from './normalize';

export function getEffectiveScore(player: Player): number {
  return Math.max(0, roundPts(player.score - Math.max(0, player.discount)));
}

export function isPlayerUnclassified(player: Player): boolean {
  return Boolean(player.isUnclassified) || player.score >= 5;
}

export function detectLeagueForTeam(teamName: string): LeagueId | null {
  const t = teamName.trim();
  if (!t) return null;
  if (t.includes('14.5') || t.includes('14_5')) return 'PREMIER_14_5';
  if (t.includes('ליגת על') && t.includes('17')) return 'PREMIER_17';
  if (t.includes('על 17')) return 'PREMIER_17';
  if (t.includes('לאומית ב') || t.includes("ב'") || t.includes('ב׳')) return 'B';
  if (t.includes('לאומית א') || t.includes("א'") || t.includes('א׳')) return 'A';
  return null;
}

export function getLeagueLabel(league: LeagueId): string {
  if (league === 'A') return 'לאומית א׳';
  if (league === 'B') return 'לאומית ב׳';
  if (league === 'PREMIER_14_5') return 'ליגת על 14.5';
  return 'ליגת על 17';
}

export function resolveActiveRules(
  rules: RulesPayload,
  league: LeagueId,
  capMode: CapMode,
  enforceRawCap: boolean
): ActiveRuleConfig {
  const p = rules.params;
  let baseMaxPoints: number;
  let regularMaxPoints: number;
  let newFemaleMaxPoints: number;
  let maxUnclassified: number;

  if (league === 'B') {
    baseMaxPoints = p.BASE_MAX_POINTS_LEUMIT_B ?? 19.5;
    regularMaxPoints = p.MAX_POINTS_LEUMIT_B_REGULAR ?? 22;
    newFemaleMaxPoints = p.MAX_POINTS_LEUMIT_B_NEW_FEMALE ?? 23;
    maxUnclassified = p.MAX_UNCLASSIFIED_ON_COURT_B ?? 3;
  } else if (league === 'PREMIER_14_5') {
    baseMaxPoints = p.BASE_MAX_POINTS_PREMIER_14_5 ?? 14.5;
    regularMaxPoints = p.MAX_POINTS_PREMIER_14_5_REG ?? 17.5;
    newFemaleMaxPoints = p.MAX_POINTS_PREMIER_14_5_FEM ?? 18.5;
    maxUnclassified = p.MAX_UNCLASSIFIED_ON_COURT_PREMIER ?? p.MAX_UNCLASSIFIED_ON_COURT_A ?? 2;
  } else if (league === 'PREMIER_17') {
    baseMaxPoints = p.BASE_MAX_POINTS_PREMIER_17 ?? 17;
    regularMaxPoints = p.MAX_POINTS_PREMIER_17_REG ?? 19;
    newFemaleMaxPoints = p.MAX_POINTS_PREMIER_17_FEM ?? 21;
    maxUnclassified = p.MAX_UNCLASSIFIED_ON_COURT_PREMIER ?? p.MAX_UNCLASSIFIED_ON_COURT_A ?? 2;
  } else {
    baseMaxPoints = p.BASE_MAX_POINTS_LEUMIT_A ?? 17;
    regularMaxPoints = p.MAX_POINTS_LEUMIT_A_REGULAR ?? 20;
    newFemaleMaxPoints = p.MAX_POINTS_LEUMIT_A_NEW_FEMALE ?? 21;
    maxUnclassified = p.MAX_UNCLASSIFIED_ON_COURT_A ?? 2;
  }

  const maxRawPoints = !enforceRawCap
    ? null
    : capMode === 'NEW_FEMALE'
    ? roundPts(newFemaleMaxPoints)
    : capMode === 'BASE'
    ? roundPts(baseMaxPoints)
    : roundPts(regularMaxPoints);

  return {
    league,
    capMode,
    maxPoints: roundPts(baseMaxPoints),
    maxRawPoints,
    baseMaxPoints: roundPts(baseMaxPoints),
    regularMaxPoints: roundPts(regularMaxPoints),
    newFemaleMaxPoints: roundPts(newFemaleMaxPoints),
    maxUnclassified: Math.max(0, Math.floor(maxUnclassified)),
    maxLineupsToShow: rules.maxLineupsToShow,
    enforceRawCap,
  };
}

export function computeLineupTotals(
  players: Player[],
  maxPoints: number,
  maxRawPoints: number | null = null
): LineupTotals {
  let rawTotal = 0;
  let discountTotal = 0;
  let netTotal = 0;
  let unclassifiedCount = 0;

  for (const player of players) {
    rawTotal += player.score;
    discountTotal += Math.max(0, player.discount);
    netTotal += getEffectiveScore(player);
    if (isPlayerUnclassified(player)) {
      unclassifiedCount += 1;
    }
  }

  rawTotal = roundPts(rawTotal);
  discountTotal = roundPts(discountTotal);
  netTotal = roundPts(netTotal);
  const headroom = roundPts(maxPoints - netTotal);
  const rawHeadroom = maxRawPoints !== null ? roundPts(maxRawPoints - rawTotal) : null;

  return { rawTotal, discountTotal, netTotal, unclassifiedCount, headroom, rawHeadroom };
}

export function evaluateLineup(players: Player[], activeRules: ActiveRuleConfig): LineupEvaluation {
  const totals = computeLineupTotals(players, activeRules.maxPoints, activeRules.maxRawPoints);
  const hasFivePlayers = players.length === 5;
  const EPS = 0.001;
  const isOverPoints = totals.netTotal > activeRules.maxPoints + EPS;
  const isOverRawPoints =
    activeRules.maxRawPoints !== null && totals.rawTotal > activeRules.maxRawPoints + EPS;
  const isOverUnclassified = totals.unclassifiedCount > activeRules.maxUnclassified;

  const reasons: string[] = [];
  if (!hasFivePlayers) {
    reasons.push(`חסרים ${5 - players.length} שחקנים להשלמת חמישייה`);
  }
  if (isOverPoints) {
    const excess = roundPts(totals.netTotal - activeRules.maxPoints);
    reasons.push(`חריגת ניקוד נטו של ${formatPts(excess)} נק׳ (תקרת בסיס ${formatPts(activeRules.maxPoints)})`);
  }
  if (isOverRawPoints && activeRules.maxRawPoints !== null) {
    const excess = roundPts(totals.rawTotal - activeRules.maxRawPoints);
    reasons.push(`חריגת ניקוד מקורי של ${formatPts(excess)} נק׳ (תקרה ${formatPts(activeRules.maxRawPoints)})`);
  }
  if (isOverUnclassified) {
    reasons.push(
      `יותר מדי שחקנים ללא סיווג (${totals.unclassifiedCount} מתוך מקס׳ ${activeRules.maxUnclassified})`
    );
  }

  return {
    ...totals,
    hasFivePlayers,
    isOverPoints,
    isOverRawPoints,
    isOverUnclassified,
    isLegal: hasFivePlayers && !isOverPoints && !isOverRawPoints && !isOverUnclassified,
    reasons,
  };
}

export interface GeneratorOptions {
  presentPlayers: Player[];
  lockedIds: Set<string>;
  excludedIds: Set<string>;
  activeRules: ActiveRuleConfig;
  sortMode: SortMode;
  unclassifiedFilter: UnclassifiedFilter;
  respectDisplayLimit: boolean;
  maxInternalResults?: number;
}

export function generateLegalLineups(options: GeneratorOptions): GenerationResult {
  const {
    presentPlayers,
    lockedIds,
    excludedIds,
    activeRules,
    sortMode,
    unclassifiedFilter,
    respectDisplayLimit,
    maxInternalResults = 2500,
  } = options;

  const EPS = 0.001;
  const displayLimit = respectDisplayLimit ? activeRules.maxLineupsToShow : null;

  const locked = presentPlayers.filter((p) => lockedIds.has(p.id) && !excludedIds.has(p.id));
  const pool = presentPlayers.filter((p) => !lockedIds.has(p.id) && !excludedIds.has(p.id));

  if (locked.length > 5) {
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: 'נעלת יותר מ-5 שחקנים. שחרר שחקן אחד לפחות כדי לייצר חמישיות.',
    };
  }

  if (locked.length + pool.length < 5) {
    const missing = 5 - (locked.length + pool.length);
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: `ישנם רק ${locked.length + pool.length} שחקנים זמינים (נוכחים ולא מוחרגים). חסרים ${missing} שחקנים.`,
    };
  }

  // Pre-validate locked players alone
  const lockedTotals = computeLineupTotals(locked, activeRules.maxPoints, activeRules.maxRawPoints);
  if (lockedTotals.netTotal > activeRules.maxPoints + EPS) {
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: `השחקנים הנעולים כבר חורגים מתקרת הנקודות (${formatPts(lockedTotals.netTotal)} / ${formatPts(activeRules.maxPoints)}).`,
    };
  }
  if (activeRules.maxRawPoints !== null && lockedTotals.rawTotal > activeRules.maxRawPoints + EPS) {
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: `הניקוד המקורי של השחקנים הנעולים חורג מהתקרה (${formatPts(lockedTotals.rawTotal)} / ${formatPts(activeRules.maxRawPoints)}).`,
    };
  }
  if (lockedTotals.unclassifiedCount > activeRules.maxUnclassified) {
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: `נעלת ${lockedTotals.unclassifiedCount} שחקנים ללא סיווג, אך המגבלה היא ${activeRules.maxUnclassified}.`,
    };
  }
  if (unclassifiedFilter === 'NONE' && lockedTotals.unclassifiedCount > 0) {
    return {
      lineups: [],
      totalLegalFound: 0,
      combinationsChecked: 0,
      truncatedByLimit: false,
      displayLimit,
      impossibilityReason: 'הפילטר מבקש 0 שחקנים ללא סיווג, אך נעלת שחקן ללא סיווג.',
    };
  }

  // Pre-sort pool by effective score ascending for fast branch-and-bound pruning
  const sortedPool = [...pool].sort((a, b) => getEffectiveScore(a) - getEffectiveScore(b));
  const poolEff = sortedPool.map(getEffectiveScore);
  const poolRaw = sortedPool.map((p) => p.score);
  const poolDisc = sortedPool.map((p) => Math.max(0, p.discount));
  const poolUnc = sortedPool.map((p) => (isPlayerUnclassified(p) ? 1 : 0));

  const needed = 5 - locked.length;
  const maxPoolUnc = unclassifiedFilter === 'NONE' ? 0 : activeRules.maxUnclassified;

  const chosen: Player[] = [...locked];
  const results: GeneratedLineup[] = [];
  let combinationsChecked = 0;
  let totalLegalFound = 0;

  // Suffix minimum sums for exact pruning
  const dfs = (
    startIdx: number,
    pickedCount: number,
    curNet: number,
    curRaw: number,
    curDisc: number,
    curUnc: number
  ) => {
    const remainingNeeded = needed - pickedCount;
    if (remainingNeeded === 0) {
      combinationsChecked += 1;
      if (unclassifiedFilter === 'AT_LEAST_ONE' && curUnc === 0) return;

      totalLegalFound += 1;
      if (results.length < maxInternalResults) {
        const netTotal = roundPts(curNet);
        const rawTotal = roundPts(curRaw);
        const discountTotal = roundPts(curDisc);
        const orderedPlayers = [...chosen].sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, 'he'));
        results.push({
          key: orderedPlayers.map((p) => p.id).sort().join('|'),
          players: orderedPlayers,
          rawTotal,
          discountTotal,
          netTotal,
          unclassifiedCount: curUnc,
          headroom: roundPts(activeRules.maxPoints - netTotal),
          rawHeadroom:
            activeRules.maxRawPoints !== null ? roundPts(activeRules.maxRawPoints - rawTotal) : null,
        });
      }
      return;
    }

    if (sortedPool.length - startIdx < remainingNeeded) return;

    // Lower bound pruning using cheapest remaining players
    let minPossibleNet = curNet;
    for (let k = 0; k < remainingNeeded; k += 1) {
      minPossibleNet += poolEff[startIdx + k];
    }
    if (minPossibleNet > activeRules.maxPoints + EPS) return;

    for (let i = startIdx; i <= sortedPool.length - remainingNeeded; i += 1) {
      const nextNet = curNet + poolEff[i];
      if (nextNet > activeRules.maxPoints + EPS) break; // sorted ascending, so rest will also exceed

      const nextRaw = curRaw + poolRaw[i];
      if (activeRules.maxRawPoints !== null && nextRaw > activeRules.maxRawPoints + EPS) continue;

      const nextUnc = curUnc + poolUnc[i];
      if (nextUnc > maxPoolUnc) continue;

      chosen.push(sortedPool[i]);
      dfs(i + 1, pickedCount + 1, nextNet, nextRaw, curDisc + poolDisc[i], nextUnc);
      chosen.pop();
    }
  };

  dfs(
    0,
    0,
    lockedTotals.netTotal,
    lockedTotals.rawTotal,
    lockedTotals.discountTotal,
    lockedTotals.unclassifiedCount
  );

  results.sort((a, b) => {
    if (sortMode === 'NET_DESC') {
      return b.netTotal - a.netTotal || b.rawTotal - a.rawTotal || a.unclassifiedCount - b.unclassifiedCount;
    }
    if (sortMode === 'RAW_DESC') {
      return b.rawTotal - a.rawTotal || b.netTotal - a.netTotal || b.discountTotal - a.discountTotal;
    }
    if (sortMode === 'DISCOUNT_DESC') {
      return b.discountTotal - a.discountTotal || b.netTotal - a.netTotal;
    }
    return a.netTotal - b.netTotal || a.unclassifiedCount - b.unclassifiedCount;
  });

  const effectiveResults = displayLimit !== null ? results.slice(0, displayLimit) : results;
  const truncatedByLimit = totalLegalFound > effectiveResults.length;

  let impossibilityReason: string | null = null;
  if (totalLegalFound === 0) {
    impossibilityReason = `לא נמצאה חמישייה חוקית עם ההגבלות הנוכחיות (תקרה ${formatPts(activeRules.maxPoints)} נק׳, מקס׳ ${activeRules.maxUnclassified} ללא סיווג). נסה לשחרר נעילות או לבדוק את נוכחות השחקנים בעלי הניקוד הנמוך.`;
  }

  return {
    lineups: effectiveResults,
    totalLegalFound,
    combinationsChecked,
    truncatedByLimit,
    displayLimit,
    impossibilityReason,
  };
}

export interface SwapPreview {
  benchPlayer: Player;
  newNetTotal: number;
  deltaNet: number;
  newUnclassified: number;
  isLegalAfterSwap: boolean;
  reason?: string;
}

export function computeSwapPreview(
  onCourtPlayers: Player[],
  slotIndex: number,
  benchPlayer: Player,
  activeRules: ActiveRuleConfig
): SwapPreview {
  const currentEval = evaluateLineup(onCourtPlayers, activeRules);
  const nextLineup = [...onCourtPlayers];
  nextLineup[slotIndex] = benchPlayer;
  const nextEval = evaluateLineup(nextLineup, activeRules);

  return {
    benchPlayer,
    newNetTotal: nextEval.netTotal,
    deltaNet: roundPts(nextEval.netTotal - currentEval.netTotal),
    newUnclassified: nextEval.unclassifiedCount,
    isLegalAfterSwap: nextEval.isLegal,
    reason: nextEval.reasons[0],
  };
}

export function formatLineupShareText(
  team: string,
  players: Player[],
  totals: LineupTotals,
  activeRules: ActiveRuleConfig
): string {
  const leagueLabel = getLeagueLabel(activeRules.league);
  const capLabel =
    activeRules.capMode === 'BASE'
      ? 'בסיס'
      : activeRules.capMode === 'NEW_FEMALE'
      ? 'שחקנית חדשה'
      : 'רגיל';
  const rawCapSuffix =
    activeRules.maxRawPoints !== null ? ` · מקורי ≤ ${formatPts(activeRules.maxRawPoints)}` : '';
  const lines = [
    `חמישייה — ${team} (${leagueLabel}, ${capLabel}: נטו ≤ ${formatPts(activeRules.maxPoints)}${rawCapSuffix})`,
    ...players.map((p, idx) => {
      const eff = getEffectiveScore(p);
      const discText = p.discount > 0 ? ` (הנחה ${formatPts(p.discount)}- → ${formatPts(eff)})` : '';
      const uncText = isPlayerUnclassified(p) ? ' [ללא סיווג]' : '';
      return `${idx + 1}. ${p.name} — ${formatPts(p.score)}${discText}${uncText}`;
    }),
    `סה״כ נטו: ${formatPts(totals.netTotal)} / ${formatPts(activeRules.maxPoints)} | מקורי: ${formatPts(totals.rawTotal)}${activeRules.maxRawPoints !== null ? ` / ${formatPts(activeRules.maxRawPoints)}` : ''} | הנחות: ${formatPts(totals.discountTotal)} | ללא סיווג: ${totals.unclassifiedCount}/${activeRules.maxUnclassified}`,
  ];
  return lines.join('\n');
}
