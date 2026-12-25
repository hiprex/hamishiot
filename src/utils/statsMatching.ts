import { GameStatEntry, StatsGameFocusRequest } from '../types/basketball';

export const LOCAL_STATS_STORAGE_KEY = 'hamishiot_stats_games_v1';

export function loadLocalGamesCache(): GameStatEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_STATS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GameStatEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalGamesCache(games: GameStatEntry[]): void {
  try {
    localStorage.setItem(LOCAL_STATS_STORAGE_KEY, JSON.stringify(games));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeGamesById(
  primary: GameStatEntry[],
  secondary: GameStatEntry[]
): GameStatEntry[] {
  const byId = new Map<string, GameStatEntry>();
  for (const g of secondary) {
    if (g?.id) byId.set(g.id, g);
  }
  for (const g of primary) {
    if (!g?.id) continue;
    const existing = byId.get(g.id);
    if (!existing) {
      byId.set(g.id, g);
    } else {
      const pTime = Date.parse(g.updatedAt || g.createdAt || '') || 0;
      const eTime = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
      byId.set(g.id, pTime >= eTime ? g : existing);
    }
  }
  return Array.from(byId.values());
}

export function normalizeDayMonth(dateStr: string): string | null {
  const m = dateStr.trim().match(/(\d{1,2})[./-](\d{1,2})/);
  if (!m) return null;
  return `${Number(m[1])}.${Number(m[2])}`;
}

const GENERIC_TEAM_WORDS = new Set([
  'מועדון',
  'קבוצת',
  'אגודת',
  'ספורט',
  'כדורסל',
  'נבחרת',
  'בוגרים',
  'נוער',
  'גברים',
  'בנים',
  'בנות',
  'vs',
  'של',
  'על',
  'עם',
  'את',
]);

const SUBTEAM_AND_CLUB_MODIFIERS = new Set([
  'בית_הלוחם',
  'הפועל',
  'מכבי',
  'אליצור',
  'עירוני',
  'צהל',
  'חוסן',
  'שלום',
  'אילן',
  'ספיבק',
  'הגולן',
  'ערבה',
  'אלון',
  'שומר',
  'החומות',
  'צעירים',
  'ותיקים',
  'עתודה',
  'נשים',
]);

function normalizeOpponentText(name: string): string {
  return name
    .trim()
    .toLowerCase()
    // Normalize common English/Hebrew club & city variants before stripping punctuation
    .replace(/bet\s+halochem/g, 'בית הלוחם')
    .replace(/beit\s+halochem/g, 'בית הלוחם')
    .replace(/beer\s+sheva/g, 'באר שבע')
    .replace(/be'?er\s+sheva/g, 'באר שבע')
    .replace(/tel\s+aviv/g, 'תל אביב')
    .replace(/jerusalem/g, 'ירושלים')
    .replace(/haifa/g, 'חיפה')
    .replace(/rishon\s+lezion/g, 'ראשון לציון')
    .replace(/ramat\s+gan/g, 'רמת גן')
    .replace(/ביה["״׳']?ל/g, 'בית הלוחם')
    .replace(/ב\.?\s*הלוחם/g, 'בית הלוחם')
    .replace(/ראשל["״׳']?צ/g, 'ראשון לציון')
    .replace(/ת["״׳']א/g, 'תל אביב')
    .replace(/ב["״׳']ש/g, 'באר שבע')
    .replace(/ר["״׳']ג/g, 'רמת גן')
    .replace(/צה["״׳']ל/g, 'צהל')
    .replace(/["'״׳\-–—.,()]/g, ' ')
    .replace(/(^|\s)ים(?=\s|$)/g, '$1ירושלים')
    .replace(/\s+/g, ' ')
    .trim()
    // Combine multi-word club & city names into single compound tokens so same-city clubs never collide
    .replace(/בית הלוחם/g, 'בית_הלוחם')
    .replace(/באר שבע/g, 'באר_שבע')
    .replace(/תל אביב/g, 'תל_אביב')
    .replace(/ראשון לציון/g, 'ראשון_לציון')
    .replace(/רמת גן/g, 'רמת_גן');
}

function getDistinctiveTeamTokens(normalized: string): string[] {
  return Array.from(
    new Set(
      normalized
        .split(' ')
        .filter((w) => w.length >= 2 && !GENERIC_TEAM_WORDS.has(w))
    )
  );
}

function getDivisionSuffix(normalized: string): string | null {
  const m = normalized.match(/(?:^|\s)([אבג])(?:\s|$)/);
  return m ? m[1] : null;
}

export function opponentsSimilar(a: string, b: string): boolean {
  const na = normalizeOpponentText(a);
  const nb = normalizeOpponentText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const divA = getDivisionSuffix(na);
  const divB = getDivisionSuffix(nb);
  if (divA && divB && divA !== divB) return false;
  if ((divA === 'ב' || divA === 'ג') && divB !== divA) return false;
  if ((divB === 'ב' || divB === 'ג') && divA !== divB) return false;

  const distA = getDistinctiveTeamTokens(na);
  const distB = getDistinctiveTeamTokens(nb);

  // Never allow one side's club/subteam modifier (e.g. חוסן vs בית_הלוחם, הגולן vs בית_הלוחם חיפה,
  // שומר החומות vs ירושלים, ערבה vs אלון, נשים/צעירים/ותיקים/עתודה) to match a team lacking it
  const setA = new Set(distA);
  const setB = new Set(distB);
  for (const mod of SUBTEAM_AND_CLUB_MODIFIERS) {
    if (setA.has(mod) !== setB.has(mod)) {
      return false;
    }
  }

  if (distA.length > 0 && distB.length > 0) {
    const overlap = distA.filter((t) => setB.has(t)).length;
    if (overlap === 0) return false;

    const minDist = Math.min(distA.length, distB.length);
    return overlap === minDist;
  }

  if (na.includes(nb) || nb.includes(na)) {
    const shorter = na.length <= nb.length ? na : nb;
    return shorter.split(' ').filter((w) => w.length >= 2).length >= 2;
  }

  return false;
}

export function findMatchingGameForFocus(
  games: GameStatEntry[],
  req: Omit<StatsGameFocusRequest, 'nonce'>
): GameStatEntry | null {
  const candidates = games.filter((g) => g.team.trim() === req.team.trim());
  if (candidates.length === 0) return null;

  if (req.logligGameId) {
    const exactMatches = candidates.filter((g) => g.logligGameId === req.logligGameId);
    if (exactMatches.length > 0) {
      return [...exactMatches].sort((a, b) => {
        const tA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
        const tB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
        return tB - tA;
      })[0];
    }
  }

  const reqDm = normalizeDayMonth(req.dateStr);
  const hasRealReqScore =
    req.ourScore !== null &&
    req.opponentScore !== null &&
    (req.ourScore > 0 || req.opponentScore > 0);
  let bestGame: GameStatEntry | null = null;
  let bestScore = 0;

  for (const g of candidates) {
    let score = 0;
    const gDm = normalizeDayMonth(g.dateStr);
    const hasBothDates = Boolean(reqDm && gDm);
    const sameDate = Boolean(hasBothDates && reqDm === gDm);
    const sameOpp = opponentsSimilar(g.opponent, req.opponent);
    const sameScore =
      hasRealReqScore &&
      g.ourScore === req.ourScore &&
      g.opponentScore === req.opponentScore;
    const sameRound = req.roundHint !== null && g.round === req.roundHint;

    if (sameDate) score += 5;
    if (sameOpp) score += 4;
    if (sameScore) score += 4;
    if (sameRound) score += 2;
    if (g.isHome === req.isHome) score += 1;

    // Never match games from different dates purely on roundHint + opponent
    const isStrongMatch =
      (sameDate && (sameOpp || sameScore)) ||
      (sameScore && sameOpp) ||
      (!hasBothDates && sameRound && sameOpp);

    if (isStrongMatch && score > bestScore) {
      bestScore = score;
      bestGame = g;
    }
  }

  return bestGame;
}
