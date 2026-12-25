import {
  GamePlayerStat,
  GameQuarterScore,
  GameStatEntry,
  LeagueId,
  LogligCupBracket,
  LogligGame,
  LogligGameDetail,
  LogligGameResult,
  LogligPlayerBoxRow,
  LogligScheduleResponse,
  LogligStanding,
  LogligTeamGameSummary,
  LogligTeamMapping,
  LogligTeamStatsResponse,
  SavedLineup,
} from '../types/basketball';
import { DEMO_PLAYERS, DEMO_TEAMS } from './demoData';

const HEBREW_WEEKDAYS = ['יום א׳', 'יום ב׳', 'יום ג׳', 'יום ד׳', 'יום ה׳', 'יום ו׳', 'שבת'];

function relativeDateInfo(offsetDays: number, timeStr: string) {
  const now = new Date();
  const target = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, 19, 30, 0)
  );
  const dd = String(target.getUTCDate()).padStart(2, '0');
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = target.getUTCFullYear();
  return {
    dateStr: `${dd}/${mm}/${yyyy}`,
    timeStr,
    isoTimestamp: target.getTime(),
    dayOfWeekHe: HEBREW_WEEKDAYS[target.getUTCDay()] ?? 'יום ב׳',
  };
}

export const DEMO_TEAM_LEAGUES: Record<string, LeagueId> = {
  [DEMO_TEAMS[0]]: 'A',
  [DEMO_TEAMS[1]]: 'B',
};

export const DEMO_LOGLIG_MAPPINGS: LogligTeamMapping[] = [
  {
    appTeamName: DEMO_TEAMS[0],
    teamId: 90101,
    leagueId: 9901,
    seasonId: 1795,
    unionId: 31,
    logligName: DEMO_TEAMS[0],
    leagueLabel: 'לאומית א׳ (הדגמה)',
  },
  {
    appTeamName: DEMO_TEAMS[1],
    teamId: 90201,
    leagueId: 9902,
    seasonId: 1795,
    unionId: 31,
    logligName: DEMO_TEAMS[1],
    leagueLabel: 'לאומית ב׳ (הדגמה)',
  },
];

export function resolveDemoMappingForTeam(teamName: string): LogligTeamMapping | null {
  const clean = teamName.trim();
  return DEMO_LOGLIG_MAPPINGS.find((m) => m.appTeamName === clean) ?? null;
}

export const DEMO_STANDINGS_BY_LEAGUE: Record<number, LogligStanding[]> = {
  9901: [
    {
      rank: 1,
      teamId: 90102,
      teamName: 'מכבי אריות חיפה',
      games: 4,
      wins: 4,
      losses: 0,
      technicalLosses: 0,
      basketRatio: '272-221',
      diff: 51,
      points: 8,
    },
    {
      rank: 2,
      teamId: 90101,
      teamName: DEMO_TEAMS[0],
      games: 4,
      wins: 3,
      losses: 1,
      technicalLosses: 0,
      basketRatio: '248-219',
      diff: 29,
      points: 7,
    },
    {
      rank: 3,
      teamId: 90103,
      teamName: 'אליצור שחקני השרון',
      games: 4,
      wins: 2,
      losses: 2,
      technicalLosses: 0,
      basketRatio: '231-226',
      diff: 5,
      points: 6,
    },
    {
      rank: 4,
      teamId: 90104,
      teamName: 'הפועל מעיין הגליל',
      games: 4,
      wins: 2,
      losses: 2,
      technicalLosses: 0,
      basketRatio: '218-229',
      diff: -11,
      points: 6,
    },
    {
      rank: 5,
      teamId: 90105,
      teamName: 'א.ס. רמת אפעל',
      games: 4,
      wins: 1,
      losses: 3,
      technicalLosses: 0,
      basketRatio: '204-239',
      diff: -35,
      points: 5,
    },
    {
      rank: 6,
      teamId: 90106,
      teamName: 'בית״ר סלי מודיעין',
      games: 4,
      wins: 0,
      losses: 4,
      technicalLosses: 0,
      basketRatio: '192-231',
      diff: -39,
      points: 4,
    },
  ],
  9902: [
    {
      rank: 1,
      teamId: 90201,
      teamName: DEMO_TEAMS[1],
      games: 4,
      wins: 3,
      losses: 1,
      technicalLosses: 0,
      basketRatio: '234-198',
      diff: 36,
      points: 7,
    },
    {
      rank: 2,
      teamId: 90202,
      teamName: 'מכבי גלים אשדוד',
      games: 4,
      wins: 3,
      losses: 1,
      technicalLosses: 0,
      basketRatio: '229-203',
      diff: 26,
      points: 7,
    },
    {
      rank: 3,
      teamId: 90203,
      teamName: 'הפועל עמק חפר',
      games: 4,
      wins: 2,
      losses: 2,
      technicalLosses: 0,
      basketRatio: '215-212',
      diff: 3,
      points: 6,
    },
    {
      rank: 4,
      teamId: 90204,
      teamName: 'אליצור באר שבע',
      games: 4,
      wins: 2,
      losses: 2,
      technicalLosses: 0,
      basketRatio: '208-219',
      diff: -11,
      points: 6,
    },
    {
      rank: 5,
      teamId: 90205,
      teamName: 'עירוני קריית אונו',
      games: 4,
      wins: 1,
      losses: 3,
      technicalLosses: 0,
      basketRatio: '196-222',
      diff: -26,
      points: 5,
    },
    {
      rank: 6,
      teamId: 90206,
      teamName: 'מכבי צור הדסה',
      games: 4,
      wins: 1,
      losses: 3,
      technicalLosses: 0,
      basketRatio: '189-217',
      diff: -28,
      points: 5,
    },
  ],
};

function makeBoxRowsFromGamePlayers(players: GamePlayerStat[]): LogligPlayerBoxRow[] {
  return players.map((p) => {
    const fgMade = p.twoPointers + p.threePointers;
    const fgAtt = fgMade + Math.max(1, Math.round(fgMade * 0.7));
    const threeAtt = p.threePointers + (p.threePointers > 0 ? 2 : 1);
    const ftAtt = p.freeThrows + (p.freeThrows > 0 ? 1 : 0);
    return {
      name: p.name,
      min: p.points >= 10 ? '31:20' : p.points > 0 ? '21:40' : '10:15',
      pts: p.points,
      fg: `${fgMade}/${fgAtt}`,
      threePt: `${p.threePointers}/${threeAtt}`,
      ft: `${p.freeThrows}/${ftAtt}`,
      reb: Math.max(1, Math.round(p.points / 3) + (p.jerseyNumber.length % 2)),
      ast: Math.max(0, Math.round(p.points / 4)),
      stl: p.fouls > 0 ? 1 : 0,
      pf: p.fouls,
      eff: Math.max(1, p.points + 2 - p.fouls),
    };
  });
}

function buildOpponentRoster(teamId: number): Array<{ jersey: string; name: string; basePts: number }> {
  const pools: Record<number, Array<{ jersey: string; name: string; basePts: number }>> = {
    90102: [
      { jersey: '6', name: 'גיא שגב', basePts: 18 },
      { jersey: '10', name: 'אורי ברק', basePts: 15 },
      { jersey: '13', name: 'תומר אלון', basePts: 12 },
      { jersey: '19', name: 'מיכל סלע', basePts: 10 },
      { jersey: '22', name: 'עמית זוהר', basePts: 8 },
      { jersey: '27', name: 'דן פלג', basePts: 5 },
    ],
    90103: [
      { jersey: '4', name: 'ליאור גפן', basePts: 16 },
      { jersey: '8', name: 'שחר בן עמי', basePts: 13 },
      { jersey: '12', name: 'יהונתן לב', basePts: 11 },
      { jersey: '17', name: 'רעות אילן', basePts: 9 },
      { jersey: '25', name: 'בועז נאור', basePts: 7 },
      { jersey: '31', name: 'קרן דגן', basePts: 4 },
    ],
    90104: [
      { jersey: '5', name: 'רז טל', basePts: 15 },
      { jersey: '9', name: 'אייל ברוך', basePts: 12 },
      { jersey: '14', name: 'ניר שני', basePts: 10 },
      { jersey: '20', name: 'מעיין צור', basePts: 8 },
      { jersey: '28', name: 'אדיר קפלן', basePts: 6 },
      { jersey: '35', name: 'עדי רמון', basePts: 4 },
    ],
    90105: [
      { jersey: '7', name: 'יואב כרמל', basePts: 14 },
      { jersey: '11', name: 'טליה הראל', basePts: 11 },
      { jersey: '16', name: 'שגיא נדב', basePts: 9 },
      { jersey: '21', name: 'סער ארז', basePts: 8 },
      { jersey: '29', name: 'דורון חן', basePts: 5 },
      { jersey: '34', name: 'ורד שיר', basePts: 4 },
    ],
    90106: [
      { jersey: '3', name: 'אלעד תמיר', basePts: 13 },
      { jersey: '8', name: 'נועם סגל', basePts: 11 },
      { jersey: '15', name: 'לירון משה', basePts: 9 },
      { jersey: '23', name: 'איתן גולן', basePts: 7 },
      { jersey: '30', name: 'שיר אסף', basePts: 5 },
      { jersey: '36', name: 'גלעד רון', basePts: 3 },
    ],
    90202: [
      { jersey: '4', name: 'תום עזר', basePts: 16 },
      { jersey: '9', name: 'ברק יהודה', basePts: 13 },
      { jersey: '14', name: 'רוני ממן', basePts: 10 },
      { jersey: '20', name: 'ענבר שלם', basePts: 8 },
      { jersey: '26', name: 'אלמוג דביר', basePts: 6 },
      { jersey: '33', name: 'יאיר נחום', basePts: 4 },
    ],
    90203: [
      { jersey: '6', name: 'עומרי אבן', basePts: 15 },
      { jersey: '11', name: 'אופיר סופר', basePts: 12 },
      { jersey: '15', name: 'גל בראון', basePts: 10 },
      { jersey: '22', name: 'עדן ירון', basePts: 7 },
      { jersey: '28', name: 'צחי גבאי', basePts: 6 },
      { jersey: '37', name: 'מיקה חן', basePts: 3 },
    ],
    90204: [
      { jersey: '5', name: 'שי בן חמו', basePts: 14 },
      { jersey: '10', name: 'מאור כהנא', basePts: 12 },
      { jersey: '17', name: 'ליאב צדוק', basePts: 9 },
      { jersey: '21', name: 'נעמי קדוש', basePts: 7 },
      { jersey: '29', name: 'דרור יצחקי', basePts: 5 },
      { jersey: '38', name: 'אלי גור', basePts: 4 },
    ],
    90205: [
      { jersey: '7', name: 'יוסי ברנר', basePts: 14 },
      { jersey: '12', name: 'אלה שקד', basePts: 11 },
      { jersey: '18', name: 'רם ישראלי', basePts: 8 },
      { jersey: '24', name: 'עופר וייס', basePts: 7 },
      { jersey: '31', name: 'בן זיו', basePts: 5 },
      { jersey: '40', name: 'עדי פז', basePts: 3 },
    ],
    90206: [
      { jersey: '4', name: 'אמיר חסון', basePts: 13 },
      { jersey: '9', name: 'אורן גל', basePts: 10 },
      { jersey: '13', name: 'טוביה לביא', basePts: 9 },
      { jersey: '19', name: 'שני מורד', basePts: 7 },
      { jersey: '25', name: 'גדי פורת', basePts: 5 },
      { jersey: '32', name: 'רויטל צור', basePts: 4 },
    ],
  };
  return (
    pools[teamId] ?? [
      { jersey: '5', name: 'שחקן אורח א׳', basePts: 14 },
      { jersey: '9', name: 'שחקן אורח ב׳', basePts: 11 },
      { jersey: '14', name: 'שחקן אורח ג׳', basePts: 9 },
      { jersey: '21', name: 'שחקן אורח ד׳', basePts: 7 },
      { jersey: '27', name: 'שחקן אורח ה׳', basePts: 5 },
    ]
  );
}

function buildDistributedBoxRows(
  roster: Array<{ jersey: string; name: string; basePts: number }>,
  totalPts: number,
  seed: number
): LogligPlayerBoxRow[] {
  const weights = roster.map((r, i) => Math.max(2, r.basePts + ((seed + i) % 3) - 1));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const ptsArr = weights.map((w) => Math.floor((w / weightSum) * totalPts));
  let remainder = totalPts - ptsArr.reduce((a, b) => a + b, 0);
  let cursor = 0;
  while (remainder > 0) {
    ptsArr[cursor % ptsArr.length] += 1;
    remainder -= 1;
    cursor += 1;
  }

  return roster.map((p, idx) => {
    const pts = ptsArr[idx];
    const threes = pts >= 12 && (idx + seed) % 2 === 0 ? 1 : 0;
    const remAfter3 = pts - threes * 3;
    const ft = Math.min(remAfter3 % 2 === 1 ? 1 : Math.min(2, remAfter3), remAfter3);
    const twos = Math.floor((remAfter3 - ft) / 2);
    const actualPts = twos * 2 + threes * 3 + ft;
    const fgMade = twos + threes;
    const fgAtt = fgMade + Math.max(1, Math.round(fgMade * 0.65));
    const pf = ((seed + idx) % 4) + 1;
    return {
      name: p.name,
      min: idx < 4 ? '30:10' : '18:45',
      pts: actualPts,
      fg: `${fgMade}/${fgAtt}`,
      threePt: `${threes}/${threes + 1}`,
      ft: `${ft}/${ft + (ft > 0 ? 1 : 0)}`,
      reb: Math.max(1, Math.round(actualPts / 3)),
      ast: Math.max(0, Math.round(actualPts / 4)),
      stl: idx % 2,
      pf,
      eff: Math.max(1, actualPts + 3 - pf),
    };
  });
}

// Compute consistent relative dates once on module load
const D_T1_G1 = relativeDateInfo(-42, '20:00');
const D_T1_G2 = relativeDateInfo(-28, '19:30');
const D_T1_G3 = relativeDateInfo(-17, '20:15');
const D_T1_CUP = relativeDateInfo(-9, '19:00');
const D_T1_NEXT1 = relativeDateInfo(5, '20:00');
const D_T1_NEXT2 = relativeDateInfo(14, '19:30');

const D_T2_G1 = relativeDateInfo(-39, '19:30');
const D_T2_G2 = relativeDateInfo(-25, '20:30');
const D_T2_G3 = relativeDateInfo(-14, '19:45');
const D_T2_CUP = relativeDateInfo(-6, '20:00');
const D_T2_NEXT1 = relativeDateInfo(6, '19:30');
const D_T2_NEXT2 = relativeDateInfo(16, '20:15');

export const DEMO_STATS_GAMES: GameStatEntry[] = [
  // הפועל כוכבי הצפון — 3 uploaded scoresheets
  {
    id: 'demo-stat-t1-1',
    logligGameId: 880101,
    team: DEMO_TEAMS[0],
    round: 1,
    dateStr: D_T1_G1.dateStr,
    opponent: 'אליצור שחקני השרון',
    isHome: true,
    ourScore: 64,
    opponentScore: 55,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 16, opponent: 12 },
      { quarter: 2, label: 'ר2', ours: 18, opponent: 15 },
      { quarter: 3, label: 'ר3', ours: 14, opponent: 16 },
      { quarter: 4, label: 'ר4', ours: 16, opponent: 12 },
    ],
    oursStats: { twoPointers: 25, threePointers: 2, freeThrows: 8, teamFouls: 15, timeouts: 3 },
    opponentStats: { twoPointers: 21, threePointers: 2, freeThrows: 7, teamFouls: 17, timeouts: 4 },
    players: [
      { id: 'd1-1', jerseyNumber: '23', name: 'מאיה גולדמן', twoPointers: 7, threePointers: 1, freeThrows: 2, points: 19, fouls: 2, disqualified: false },
      { id: 'd1-2', jerseyNumber: '21', name: 'רועי שפירא', twoPointers: 6, threePointers: 0, freeThrows: 2, points: 14, fouls: 3, disqualified: false },
      { id: 'd1-3', jerseyNumber: '15', name: 'יונתן חדד', twoPointers: 4, threePointers: 1, freeThrows: 1, points: 12, fouls: 2, disqualified: false },
      { id: 'd1-4', jerseyNumber: '14', name: 'עומר פרידמן', twoPointers: 3, threePointers: 0, freeThrows: 2, points: 8, fouls: 4, disqualified: false },
      { id: 'd1-5', jerseyNumber: '11', name: 'תמר אברהם', twoPointers: 2, threePointers: 0, freeThrows: 1, points: 5, fouls: 1, disqualified: false },
      { id: 'd1-6', jerseyNumber: '9', name: 'דניאל מזרחי', twoPointers: 2, threePointers: 0, freeThrows: 0, points: 4, fouls: 2, disqualified: false },
      { id: 'd1-7', jerseyNumber: '4', name: 'איתי כהן', twoPointers: 1, threePointers: 0, freeThrows: 0, points: 2, fouls: 1, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    notes: 'פתיחת עונה חזקה בשליטה בריבאונד ההגנה.',
    createdAt: '2026-11-10T20:00:00.000Z',
    updatedAt: '2026-11-10T20:00:00.000Z',
  },
  {
    id: 'demo-stat-t1-2',
    logligGameId: 880102,
    team: DEMO_TEAMS[0],
    round: 2,
    dateStr: D_T1_G2.dateStr,
    opponent: 'מכבי אריות חיפה',
    isHome: false,
    ourScore: 58,
    opponentScore: 63,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 14, opponent: 17 },
      { quarter: 2, label: 'ר2', ours: 13, opponent: 14 },
      { quarter: 3, label: 'ר3', ours: 18, opponent: 15 },
      { quarter: 4, label: 'ר4', ours: 13, opponent: 17 },
    ],
    oursStats: { twoPointers: 22, threePointers: 2, freeThrows: 8, teamFouls: 19, timeouts: 4 },
    opponentStats: { twoPointers: 24, threePointers: 3, freeThrows: 6, teamFouls: 16, timeouts: 3 },
    players: [
      { id: 'd2-1', jerseyNumber: '21', name: 'רועי שפירא', twoPointers: 7, threePointers: 0, freeThrows: 3, points: 17, fouls: 4, disqualified: false },
      { id: 'd2-2', jerseyNumber: '23', name: 'מאיה גולדמן', twoPointers: 5, threePointers: 1, freeThrows: 2, points: 15, fouls: 3, disqualified: false },
      { id: 'd2-3', jerseyNumber: '15', name: 'יונתן חדד', twoPointers: 4, threePointers: 1, freeThrows: 1, points: 12, fouls: 5, disqualified: true },
      { id: 'd2-4', jerseyNumber: '30', name: 'גל ביטון', twoPointers: 3, threePointers: 0, freeThrows: 0, points: 6, fouls: 2, disqualified: false },
      { id: 'd2-5', jerseyNumber: '14', name: 'עומר פרידמן', twoPointers: 2, threePointers: 0, freeThrows: 2, points: 6, fouls: 3, disqualified: false },
      { id: 'd2-6', jerseyNumber: '7', name: 'נועה לוי', twoPointers: 1, threePointers: 0, freeThrows: 0, points: 2, fouls: 2, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    notes: 'משחק צמוד עד דקות הסיום; קאמבק מצוין ברבע השלישי.',
    createdAt: '2026-11-24T20:00:00.000Z',
    updatedAt: '2026-11-24T20:00:00.000Z',
  },
  {
    id: 'demo-stat-t1-3',
    logligGameId: 880103,
    team: DEMO_TEAMS[0],
    round: 3,
    dateStr: D_T1_G3.dateStr,
    opponent: 'הפועל מעיין הגליל',
    isHome: true,
    ourScore: 67,
    opponentScore: 52,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 19, opponent: 11 },
      { quarter: 2, label: 'ר2', ours: 16, opponent: 14 },
      { quarter: 3, label: 'ר3', ours: 17, opponent: 13 },
      { quarter: 4, label: 'ר4', ours: 15, opponent: 14 },
    ],
    oursStats: { twoPointers: 26, threePointers: 3, freeThrows: 6, teamFouls: 14, timeouts: 2 },
    opponentStats: { twoPointers: 20, threePointers: 1, freeThrows: 9, teamFouls: 18, timeouts: 4 },
    players: [
      { id: 'd3-1', jerseyNumber: '23', name: 'מאיה גולדמן', twoPointers: 8, threePointers: 1, freeThrows: 1, points: 20, fouls: 2, disqualified: false },
      { id: 'd3-2', jerseyNumber: '15', name: 'יונתן חדד', twoPointers: 6, threePointers: 1, freeThrows: 2, points: 17, fouls: 2, disqualified: false },
      { id: 'd3-3', jerseyNumber: '21', name: 'רועי שפירא', twoPointers: 5, threePointers: 0, freeThrows: 2, points: 12, fouls: 3, disqualified: false },
      { id: 'd3-4', jerseyNumber: '11', name: 'תמר אברהם', twoPointers: 3, threePointers: 1, freeThrows: 0, points: 9, fouls: 2, disqualified: false },
      { id: 'd3-5', jerseyNumber: '30', name: 'גל ביטון', twoPointers: 2, threePointers: 0, freeThrows: 1, points: 5, fouls: 2, disqualified: false },
      { id: 'd3-6', jerseyNumber: '4', name: 'איתי כהן', twoPointers: 2, threePointers: 0, freeThrows: 0, points: 4, fouls: 3, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    notes: 'רוטציה רחבה ושליטה בקצב המשחק מהפתיחה.',
    createdAt: '2026-12-05T20:00:00.000Z',
    updatedAt: '2026-12-05T20:00:00.000Z',
  },

  // עצמה דרום תל אביב — 3 uploaded scoresheets
  {
    id: 'demo-stat-t2-1',
    logligGameId: 880201,
    team: DEMO_TEAMS[1],
    round: 1,
    dateStr: D_T2_G1.dateStr,
    opponent: 'הפועל עמק חפר',
    isHome: true,
    ourScore: 61,
    opponentScore: 49,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 16, opponent: 11 },
      { quarter: 2, label: 'ר2', ours: 15, opponent: 13 },
      { quarter: 3, label: 'ר3', ours: 17, opponent: 12 },
      { quarter: 4, label: 'ר4', ours: 13, opponent: 13 },
    ],
    oursStats: { twoPointers: 24, threePointers: 2, freeThrows: 7, teamFouls: 13, timeouts: 2 },
    opponentStats: { twoPointers: 19, threePointers: 1, freeThrows: 8, teamFouls: 16, timeouts: 3 },
    players: [
      { id: 'd21-1', jerseyNumber: '24', name: 'אריאל פרץ', twoPointers: 8, threePointers: 1, freeThrows: 2, points: 21, fouls: 2, disqualified: false },
      { id: 'd21-2', jerseyNumber: '12', name: 'עידו אוחיון', twoPointers: 6, threePointers: 0, freeThrows: 2, points: 14, fouls: 3, disqualified: false },
      { id: 'd21-3', jerseyNumber: '18', name: 'ליה בן דוד', twoPointers: 5, threePointers: 0, freeThrows: 2, points: 12, fouls: 2, disqualified: false },
      { id: 'd21-4', jerseyNumber: '10', name: 'נדב שלום', twoPointers: 3, threePointers: 1, freeThrows: 1, points: 10, fouls: 3, disqualified: false },
      { id: 'd21-5', jerseyNumber: '8', name: 'הילה מור', twoPointers: 2, threePointers: 0, freeThrows: 0, points: 4, fouls: 3, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    createdAt: '2026-11-12T20:00:00.000Z',
    updatedAt: '2026-11-12T20:00:00.000Z',
  },
  {
    id: 'demo-stat-t2-2',
    logligGameId: 880202,
    team: DEMO_TEAMS[1],
    round: 2,
    dateStr: D_T2_G2.dateStr,
    opponent: 'מכבי גלים אשדוד',
    isHome: false,
    ourScore: 54,
    opponentScore: 57,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 12, opponent: 15 },
      { quarter: 2, label: 'ר2', ours: 15, opponent: 13 },
      { quarter: 3, label: 'ר3', ours: 13, opponent: 16 },
      { quarter: 4, label: 'ר4', ours: 14, opponent: 13 },
    ],
    oursStats: { twoPointers: 21, threePointers: 2, freeThrows: 6, teamFouls: 17, timeouts: 4 },
    opponentStats: { twoPointers: 22, threePointers: 2, freeThrows: 7, teamFouls: 15, timeouts: 3 },
    players: [
      { id: 'd22-1', jerseyNumber: '24', name: 'אריאל פרץ', twoPointers: 7, threePointers: 1, freeThrows: 1, points: 18, fouls: 4, disqualified: false },
      { id: 'd22-2', jerseyNumber: '18', name: 'ליה בן דוד', twoPointers: 5, threePointers: 1, freeThrows: 2, points: 15, fouls: 3, disqualified: false },
      { id: 'd22-3', jerseyNumber: '12', name: 'עידו אוחיון', twoPointers: 5, threePointers: 0, freeThrows: 2, points: 12, fouls: 4, disqualified: false },
      { id: 'd22-4', jerseyNumber: '32', name: 'מתן לוי', twoPointers: 2, threePointers: 0, freeThrows: 1, points: 5, fouls: 3, disqualified: false },
      { id: 'd22-5', jerseyNumber: '5', name: 'יובל רז', twoPointers: 2, threePointers: 0, freeThrows: 0, points: 4, fouls: 3, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    createdAt: '2026-11-26T20:00:00.000Z',
    updatedAt: '2026-11-26T20:00:00.000Z',
  },
  {
    id: 'demo-stat-t2-3',
    logligGameId: 880203,
    team: DEMO_TEAMS[1],
    round: 3,
    dateStr: D_T2_G3.dateStr,
    opponent: 'אליצור באר שבע',
    isHome: true,
    ourScore: 63,
    opponentScore: 47,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 18, opponent: 10 },
      { quarter: 2, label: 'ר2', ours: 16, opponent: 14 },
      { quarter: 3, label: 'ר3', ours: 14, opponent: 11 },
      { quarter: 4, label: 'ר4', ours: 15, opponent: 12 },
    ],
    oursStats: { twoPointers: 25, threePointers: 2, freeThrows: 7, teamFouls: 12, timeouts: 2 },
    opponentStats: { twoPointers: 18, threePointers: 2, freeThrows: 5, teamFouls: 16, timeouts: 3 },
    players: [
      { id: 'd23-1', jerseyNumber: '24', name: 'אריאל פרץ', twoPointers: 7, threePointers: 1, freeThrows: 3, points: 20, fouls: 2, disqualified: false },
      { id: 'd23-2', jerseyNumber: '12', name: 'עידו אוחיון', twoPointers: 7, threePointers: 0, freeThrows: 2, points: 16, fouls: 2, disqualified: false },
      { id: 'd23-3', jerseyNumber: '18', name: 'ליה בן דוד', twoPointers: 5, threePointers: 1, freeThrows: 1, points: 14, fouls: 3, disqualified: false },
      { id: 'd23-4', jerseyNumber: '10', name: 'נדב שלום', twoPointers: 4, threePointers: 0, freeThrows: 1, points: 9, fouls: 2, disqualified: false },
      { id: 'd23-5', jerseyNumber: '8', name: 'הילה מור', twoPointers: 2, threePointers: 0, freeThrows: 0, points: 4, fouls: 3, disqualified: false },
    ],
    scoreSource: 'scoresheet',
    createdAt: '2026-12-07T20:00:00.000Z',
    updatedAt: '2026-12-07T20:00:00.000Z',
  },
];

export const DEMO_LOGLIG_RESULTS: LogligGameResult[] = [
  {
    teamId: 90101,
    leagueId: 9901,
    seasonId: 1795,
    gameId: 880101,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T1_G1.dateStr,
    isHome: true,
    homeTeamName: DEMO_TEAMS[0],
    guestTeamName: 'אליצור שחקני השרון',
    opponent: 'אליצור שחקני השרון',
    homeScore: 64,
    guestScore: 55,
    ourScore: 64,
    opponentScore: 55,
    roundHint: 1,
    quarters: DEMO_STATS_GAMES[0].quarters,
  },
  {
    teamId: 90101,
    leagueId: 9901,
    seasonId: 1795,
    gameId: 880102,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T1_G2.dateStr,
    isHome: false,
    homeTeamName: 'מכבי אריות חיפה',
    guestTeamName: DEMO_TEAMS[0],
    opponent: 'מכבי אריות חיפה',
    homeScore: 63,
    guestScore: 58,
    ourScore: 58,
    opponentScore: 63,
    roundHint: 2,
    quarters: DEMO_STATS_GAMES[1].quarters,
  },
  {
    teamId: 90101,
    leagueId: 9901,
    seasonId: 1795,
    gameId: 880103,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T1_G3.dateStr,
    isHome: true,
    homeTeamName: DEMO_TEAMS[0],
    guestTeamName: 'הפועל מעיין הגליל',
    opponent: 'הפועל מעיין הגליל',
    homeScore: 67,
    guestScore: 52,
    ourScore: 67,
    opponentScore: 52,
    roundHint: 3,
    quarters: DEMO_STATS_GAMES[2].quarters,
  },
  {
    teamId: 90101,
    leagueId: 9901,
    seasonId: 1795,
    gameId: 880104,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T1_CUP.dateStr,
    isHome: false,
    homeTeamName: 'א.ס. רמת אפעל',
    guestTeamName: DEMO_TEAMS[0],
    opponent: 'א.ס. רמת אפעל',
    homeScore: 49,
    guestScore: 59,
    ourScore: 59,
    opponentScore: 49,
    roundHint: 4,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 15, opponent: 11 },
      { quarter: 2, label: 'ר2', ours: 14, opponent: 13 },
      { quarter: 3, label: 'ר3', ours: 16, opponent: 12 },
      { quarter: 4, label: 'ר4', ours: 14, opponent: 13 },
    ],
  },
  {
    teamId: 90201,
    leagueId: 9902,
    seasonId: 1795,
    gameId: 880201,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T2_G1.dateStr,
    isHome: true,
    homeTeamName: DEMO_TEAMS[1],
    guestTeamName: 'הפועל עמק חפר',
    opponent: 'הפועל עמק חפר',
    homeScore: 61,
    guestScore: 49,
    ourScore: 61,
    opponentScore: 49,
    roundHint: 1,
    quarters: DEMO_STATS_GAMES[3].quarters,
  },
  {
    teamId: 90201,
    leagueId: 9902,
    seasonId: 1795,
    gameId: 880202,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T2_G2.dateStr,
    isHome: false,
    homeTeamName: 'מכבי גלים אשדוד',
    guestTeamName: DEMO_TEAMS[1],
    opponent: 'מכבי גלים אשדוד',
    homeScore: 57,
    guestScore: 54,
    ourScore: 54,
    opponentScore: 57,
    roundHint: 2,
    quarters: DEMO_STATS_GAMES[4].quarters,
  },
  {
    teamId: 90201,
    leagueId: 9902,
    seasonId: 1795,
    gameId: 880203,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T2_G3.dateStr,
    isHome: true,
    homeTeamName: DEMO_TEAMS[1],
    guestTeamName: 'אליצור באר שבע',
    opponent: 'אליצור באר שבע',
    homeScore: 63,
    guestScore: 47,
    ourScore: 63,
    opponentScore: 47,
    roundHint: 3,
    quarters: DEMO_STATS_GAMES[5].quarters,
  },
  {
    teamId: 90201,
    leagueId: 9902,
    seasonId: 1795,
    gameId: 880204,
    status: 'נגמר',
    isFinished: true,
    dateStr: D_T2_CUP.dateStr,
    isHome: false,
    homeTeamName: 'עירוני קריית אונו',
    guestTeamName: DEMO_TEAMS[1],
    opponent: 'עירוני קריית אונו',
    homeScore: 45,
    guestScore: 56,
    ourScore: 56,
    opponentScore: 45,
    roundHint: 4,
    quarters: [
      { quarter: 1, label: 'ר1', ours: 14, opponent: 10 },
      { quarter: 2, label: 'ר2', ours: 13, opponent: 12 },
      { quarter: 3, label: 'ר3', ours: 15, opponent: 11 },
      { quarter: 4, label: 'ר4', ours: 14, opponent: 12 },
    ],
  },
];

const DEMO_SCHEDULE_GAMES_BY_TEAM: Record<number, LogligGame[]> = {
  90101: [
    {
      gameId: 880101,
      leagueId: 9901,
      isCup: false,
      stage: 'מחזור 1',
      status: 'נגמר',
      isFinished: true,
      ...D_T1_G1,
      venue: 'אולם בית הלוחם (הדגמה)',
      address: 'שמואל בייט 1, ירושלים',
      wazeQuery: 'בית הלוחם ירושלים',
      homeTeamId: 90101,
      homeTeamName: DEMO_TEAMS[0],
      guestTeamId: 90103,
      guestTeamName: 'אליצור שחקני השרון',
      homeScore: 64,
      guestScore: 55,
      isHome: true,
      teamResult: 'W',
    },
    {
      gameId: 880102,
      leagueId: 9901,
      isCup: false,
      stage: 'מחזור 2',
      status: 'נגמר',
      isFinished: true,
      ...D_T1_G2,
      venue: 'אולם רוממה חיפה',
      address: 'פיק״א 69, חיפה',
      wazeQuery: 'היכל הספורט רוממה חיפה',
      homeTeamId: 90102,
      homeTeamName: 'מכבי אריות חיפה',
      guestTeamId: 90101,
      guestTeamName: DEMO_TEAMS[0],
      homeScore: 63,
      guestScore: 58,
      isHome: false,
      teamResult: 'L',
    },
    {
      gameId: 880103,
      leagueId: 9901,
      isCup: false,
      stage: 'מחזור 3',
      status: 'נגמר',
      isFinished: true,
      ...D_T1_G3,
      venue: 'אולם בית הלוחם (הדגמה)',
      address: 'שמואל בייט 1, ירושלים',
      wazeQuery: 'בית הלוחם ירושלים',
      homeTeamId: 90101,
      homeTeamName: DEMO_TEAMS[0],
      guestTeamId: 90104,
      guestTeamName: 'הפועל מעיין הגליל',
      homeScore: 67,
      guestScore: 52,
      isHome: true,
      teamResult: 'W',
    },
    {
      gameId: 880104,
      leagueId: 9991,
      isCup: true,
      competitionName: 'גביע המדינה (הדגמה)',
      stage: 'רבע גמר',
      status: 'נגמר',
      isFinished: true,
      ...D_T1_CUP,
      venue: 'אולם רמת אפעל',
      address: 'שדרות האורנים 10, רמת גן',
      wazeQuery: 'רמת אפעל ספורט',
      homeTeamId: 90105,
      homeTeamName: 'א.ס. רמת אפעל',
      guestTeamId: 90101,
      guestTeamName: DEMO_TEAMS[0],
      homeScore: 49,
      guestScore: 59,
      isHome: false,
      teamResult: 'W',
    },
    {
      gameId: 880105,
      leagueId: 9901,
      isCup: false,
      stage: 'מחזור 4',
      status: 'מתוכנן',
      isFinished: false,
      ...D_T1_NEXT1,
      venue: 'אולם בית הלוחם (הדגמה)',
      address: 'שמואל בייט 1, ירושלים',
      wazeQuery: 'בית הלוחם ירושלים',
      homeTeamId: 90101,
      homeTeamName: DEMO_TEAMS[0],
      guestTeamId: 90106,
      guestTeamName: 'בית״ר סלי מודיעין',
      homeScore: null,
      guestScore: null,
      isHome: true,
      teamResult: null,
    },
    {
      gameId: 880106,
      leagueId: 9901,
      isCup: false,
      stage: 'מחזור 5',
      status: 'מתוכנן',
      isFinished: false,
      ...D_T1_NEXT2,
      venue: 'היכל הספורט נתניה',
      address: 'שדרות בן צבי 25, נתניה',
      wazeQuery: 'אולם ספורט שרון',
      homeTeamId: 90103,
      homeTeamName: 'אליצור שחקני השרון',
      guestTeamId: 90101,
      guestTeamName: DEMO_TEAMS[0],
      homeScore: null,
      guestScore: null,
      isHome: false,
      teamResult: null,
    },
  ],
  90201: [
    {
      gameId: 880201,
      leagueId: 9902,
      isCup: false,
      stage: 'מחזור 1',
      status: 'נגמר',
      isFinished: true,
      ...D_T2_G1,
      venue: 'מרכז ספורט דרום ת״א',
      address: 'דרך הטייסים 44, תל אביב',
      wazeQuery: 'מרכז ספורט תל אביב',
      homeTeamId: 90201,
      homeTeamName: DEMO_TEAMS[1],
      guestTeamId: 90203,
      guestTeamName: 'הפועל עמק חפר',
      homeScore: 61,
      guestScore: 49,
      isHome: true,
      teamResult: 'W',
    },
    {
      gameId: 880202,
      leagueId: 9902,
      isCup: false,
      stage: 'מחזור 2',
      status: 'נגמר',
      isFinished: true,
      ...D_T2_G2,
      venue: 'אולם הקריה אשדוד',
      address: 'הציונות 3, אשדוד',
      wazeQuery: 'אולם הקריה אשדוד',
      homeTeamId: 90202,
      homeTeamName: 'מכבי גלים אשדוד',
      guestTeamId: 90201,
      guestTeamName: DEMO_TEAMS[1],
      homeScore: 57,
      guestScore: 54,
      isHome: false,
      teamResult: 'L',
    },
    {
      gameId: 880203,
      leagueId: 9902,
      isCup: false,
      stage: 'מחזור 3',
      status: 'נגמר',
      isFinished: true,
      ...D_T2_G3,
      venue: 'מרכז ספורט דרום ת״א',
      address: 'דרך הטייסים 44, תל אביב',
      wazeQuery: 'מרכז ספורט תל אביב',
      homeTeamId: 90201,
      homeTeamName: DEMO_TEAMS[1],
      guestTeamId: 90204,
      guestTeamName: 'אליצור באר שבע',
      homeScore: 63,
      guestScore: 47,
      isHome: true,
      teamResult: 'W',
    },
    {
      gameId: 880204,
      leagueId: 9992,
      isCup: true,
      competitionName: 'גביע האיגוד (הדגמה)',
      stage: 'רבע גמר',
      status: 'נגמר',
      isFinished: true,
      ...D_T2_CUP,
      venue: 'אולם פסגת אונו',
      address: 'יגאל אלון 12, קריית אונו',
      wazeQuery: 'קריית אונו ספורט',
      homeTeamId: 90205,
      homeTeamName: 'עירוני קריית אונו',
      guestTeamId: 90201,
      guestTeamName: DEMO_TEAMS[1],
      homeScore: 45,
      guestScore: 56,
      isHome: false,
      teamResult: 'W',
    },
    {
      gameId: 880205,
      leagueId: 9902,
      isCup: false,
      stage: 'מחזור 4',
      status: 'מתוכנן',
      isFinished: false,
      ...D_T2_NEXT1,
      venue: 'מרכז ספורט דרום ת״א',
      address: 'דרך הטייסים 44, תל אביב',
      wazeQuery: 'מרכז ספורט תל אביב',
      homeTeamId: 90201,
      homeTeamName: DEMO_TEAMS[1],
      guestTeamId: 90206,
      guestTeamName: 'מכבי צור הדסה',
      homeScore: null,
      guestScore: null,
      isHome: true,
      teamResult: null,
    },
    {
      gameId: 880206,
      leagueId: 9902,
      isCup: false,
      stage: 'מחזור 5',
      status: 'מתוכנן',
      isFinished: false,
      ...D_T2_NEXT2,
      venue: 'אולם רופין עמק חפר',
      address: 'מדרשת רופין',
      wazeQuery: 'מדרשת רופין',
      homeTeamId: 90203,
      homeTeamName: 'הפועל עמק חפר',
      guestTeamId: 90201,
      guestTeamName: DEMO_TEAMS[1],
      homeScore: null,
      guestScore: null,
      isHome: false,
      teamResult: null,
    },
  ],
};

const DEMO_CUP_BRACKET_BY_LEAGUE: Record<number, LogligCupBracket> = {
  9901: {
    cupLeagueId: 9951,
    cupName: 'גביע ליגה לאומית א׳ (הדגמה)',
    sourceUrl: '#demo-cup-bracket',
    matches: [
      {
        gameId: 995101,
        round: 'prelim',
        roundLabel: 'מוקדמות 1',
        status: 'נגמר',
        isFinished: true,
        ...relativeDateInfo(-6, '20:00'),
        venue: 'אולם ספורט העמק (הדגמה)',
        homeTeamId: 90105,
        homeTeamName: 'הפועל הגליל',
        guestTeamId: 90106,
        guestTeamName: 'מכבי השרון',
        homeScore: 61,
        guestScore: 54,
        winnerSide: 'home',
      },
      {
        gameId: 995102,
        round: 'prelim',
        roundLabel: 'מוקדמות 2',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(5, '19:30'),
        venue: 'אולם גן יבנה (הדגמה)',
        homeTeamId: 90104,
        homeTeamName: 'עצמה חיפה',
        guestTeamId: 90107,
        guestTeamName: 'בית״ר הנגב',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995111,
        round: 'qf',
        roundLabel: 'רבע גמר 1',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(8, '20:30'),
        venue: 'אולם הדרים (הדגמה)',
        homeTeamId: 90101,
        homeTeamName: DEMO_TEAMS[0],
        guestTeamId: 90102,
        guestTeamName: 'מכבי רמת גן (הדגמה)',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995112,
        round: 'qf',
        roundLabel: 'רבע גמר 2',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(10, '19:45'),
        venue: 'אולם אלון (הדגמה)',
        homeTeamId: 90103,
        homeTeamName: 'אליצור אשדוד',
        guestTeamId: null,
        guestTeamName: 'הפועל הגליל/מכבי השרון',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995113,
        round: 'qf',
        roundLabel: 'רבע גמר 3',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(12, '19:15'),
        venue: 'אולם כרמל (הדגמה)',
        homeTeamId: 90108,
        homeTeamName: 'הפועל חולון צעירים',
        guestTeamId: null,
        guestTeamName: 'עצמה חיפה/בית״ר הנגב',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995114,
        round: 'qf',
        roundLabel: 'רבע גמר 4',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(11, '20:00'),
        venue: 'אולם מלחה (הדגמה)',
        homeTeamId: 90109,
        homeTeamName: 'בני ירושלים',
        guestTeamId: 90110,
        guestTeamName: 'מכבי אשקלון',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
    ],
  },
  9902: {
    cupLeagueId: 9952,
    cupName: 'גביע ליגה לאומית ב׳ (הדגמה)',
    sourceUrl: '#demo-cup-bracket',
    matches: [
      {
        gameId: 995201,
        round: 'prelim',
        roundLabel: 'מוקדמות 1',
        status: 'נגמר',
        isFinished: true,
        ...relativeDateInfo(-4, '19:30'),
        venue: 'אולם רבין (הדגמה)',
        homeTeamId: 90204,
        homeTeamName: 'מכבי כרמיאל',
        guestTeamId: 90205,
        guestTeamName: 'עדי נגב',
        homeScore: 49,
        guestScore: 44,
        winnerSide: 'home',
      },
      {
        gameId: 995202,
        round: 'prelim',
        roundLabel: 'מוקדמות 2',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(6, '20:15'),
        venue: 'אולם באר שבע (הדגמה)',
        homeTeamId: 90206,
        homeTeamName: 'צעירים דרום',
        guestTeamId: 90207,
        guestTeamName: 'חוסן באר שבע',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995211,
        round: 'qf',
        roundLabel: 'רבע גמר 1',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(9, '20:30'),
        venue: 'אולם רופין (הדגמה)',
        homeTeamId: 90203,
        homeTeamName: 'הפועל עמק חפר',
        guestTeamId: 90201,
        guestTeamName: DEMO_TEAMS[1],
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995212,
        round: 'qf',
        roundLabel: 'רבע גמר 2',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(11, '19:45'),
        venue: 'אולם נטור (הדגמה)',
        homeTeamId: 90202,
        homeTeamName: 'הגולן צפון',
        guestTeamId: null,
        guestTeamName: 'מכבי כרמיאל/עדי נגב',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995213,
        round: 'qf',
        roundLabel: 'רבע גמר 3',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(13, '19:30'),
        venue: 'אולם ראשל״צ (הדגמה)',
        homeTeamId: 90208,
        homeTeamName: 'שלום ראשל״צ',
        guestTeamId: null,
        guestTeamName: 'צעירים דרום/חוסן באר שבע',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
      {
        gameId: 995214,
        round: 'qf',
        roundLabel: 'רבע גמר 4',
        status: 'מתוכנן',
        isFinished: false,
        ...relativeDateInfo(12, '18:30'),
        venue: 'אולם שלום (הדגמה)',
        homeTeamId: 90209,
        homeTeamName: 'שומרי הנגב',
        guestTeamId: 90210,
        guestTeamName: 'נבחרת נשים',
        homeScore: null,
        guestScore: null,
        winnerSide: null,
      },
    ],
  },
};

export function getDemoScheduleResponse(mapping: LogligTeamMapping): LogligScheduleResponse {
  const standings = DEMO_STANDINGS_BY_LEAGUE[mapping.leagueId] ?? [];
  const standing = standings.find((r) => r.teamId === mapping.teamId) ?? null;
  const games = DEMO_SCHEDULE_GAMES_BY_TEAM[mapping.teamId] ?? [];
  const cupBracket = DEMO_CUP_BRACKET_BY_LEAGUE[mapping.leagueId] ?? null;
  return {
    ok: true,
    teamId: mapping.teamId,
    leagueId: mapping.leagueId,
    seasonId: mapping.seasonId,
    teamTitle: mapping.logligName,
    standing,
    standings,
    games,
    cupBracket,
    sourceUrl: '#demo-schedule',
    leagueTableUrl: '#demo-standings',
    fetchedAt: new Date().toISOString(),
  };
}

export function getDemoLogligGameDetail(gameId: number): LogligGameDetail | null {
  const statGame = DEMO_STATS_GAMES.find((g) => g.logligGameId === gameId);
  const allScheduled = [
    ...(DEMO_SCHEDULE_GAMES_BY_TEAM[90101] ?? []),
    ...(DEMO_SCHEDULE_GAMES_BY_TEAM[90201] ?? []),
  ];
  const schedGame = allScheduled.find((g) => g.gameId === gameId) ?? null;

  if (!schedGame && !statGame) {
    // Generic synthetic game detail for opponent vs opponent games inside OpponentStatsModal
    const isLeagueB = gameId >= 920000;
    const baseHome = isLeagueB ? 58 : 62;
    const baseGuest = isLeagueB ? 51 : 56;
    const rosterA = buildOpponentRoster(isLeagueB ? 90202 : 90102);
    const rosterB = buildOpponentRoster(isLeagueB ? 90203 : 90103);
    return {
      ok: true,
      gameId,
      status: 'נגמר',
      dateStr: D_T1_G2.dateStr,
      venue: 'אולם ספורט עירוני (הדגמה)',
      homeTeamName: 'קבוצה מארחת (הדגמה)',
      guestTeamName: 'קבוצה אורחת (הדגמה)',
      homeScore: baseHome,
      guestScore: baseGuest,
      quarters: [
        { quarter: 'ר1', home: 15, guest: 13 },
        { quarter: 'ר2', home: 16, guest: 14 },
        { quarter: 'ר3', home: 14, guest: 13 },
        { quarter: 'ר4', home: baseHome - 45, guest: baseGuest - 40 },
      ],
      homePlayers: buildDistributedBoxRows(rosterA, baseHome, gameId),
      guestPlayers: buildDistributedBoxRows(rosterB, baseGuest, gameId + 3),
      sourceUrl: '#demo-game-detail',
    };
  }

  if (statGame && schedGame) {
    const isHome = schedGame.isHome;
    const ourBox = makeBoxRowsFromGamePlayers(statGame.players);
    const oppTeamId = (isHome ? schedGame.guestTeamId : schedGame.homeTeamId) ?? 90103;
    const oppBox = buildDistributedBoxRows(
      buildOpponentRoster(oppTeamId),
      statGame.opponentScore,
      gameId
    );
    return {
      ok: true,
      gameId,
      status: 'נגמר',
      dateStr: schedGame.dateStr,
      venue: schedGame.venue,
      homeTeamName: schedGame.homeTeamName,
      guestTeamName: schedGame.guestTeamName,
      homeScore: schedGame.homeScore,
      guestScore: schedGame.guestScore,
      quarters: statGame.quarters.map((q) => ({
        quarter: q.label,
        home: isHome ? q.ours : q.opponent,
        guest: isHome ? q.opponent : q.ours,
      })),
      homePlayers: isHome ? ourBox : oppBox,
      guestPlayers: isHome ? oppBox : ourBox,
      sourceUrl: '#demo-game-detail',
    };
  }

  if (schedGame) {
    const isHome = schedGame.isHome;
    const ourTeamName = isHome ? schedGame.homeTeamName : schedGame.guestTeamName;
    const ourRoster = DEMO_PLAYERS.filter((p) => p.team === ourTeamName && p.present)
      .slice(0, 6)
      .map((p, idx) => ({
        jersey: p.jerseyNumber ?? String(10 + idx),
        name: p.name,
        basePts: Math.max(4, 15 - idx * 2),
      }));
    const ourScore = (isHome ? schedGame.homeScore : schedGame.guestScore) ?? 58;
    const oppScore = (isHome ? schedGame.guestScore : schedGame.homeScore) ?? 49;
    const oppTeamId = (isHome ? schedGame.guestTeamId : schedGame.homeTeamId) ?? 90105;
    const ourBox = buildDistributedBoxRows(ourRoster, ourScore, gameId);
    const oppBox = buildDistributedBoxRows(buildOpponentRoster(oppTeamId), oppScore, gameId + 5);
    const logligMatch = DEMO_LOGLIG_RESULTS.find((r) => r.gameId === gameId);
    const qList: GameQuarterScore[] = logligMatch?.quarters ?? [
      { quarter: 1, label: 'ר1', ours: 15, opponent: 12 },
      { quarter: 2, label: 'ר2', ours: 14, opponent: 12 },
      { quarter: 3, label: 'ר3', ours: 15, opponent: 13 },
      { quarter: 4, label: 'ר4', ours: ourScore - 44, opponent: oppScore - 37 },
    ];
    return {
      ok: true,
      gameId,
      status: schedGame.status,
      dateStr: schedGame.dateStr,
      venue: schedGame.venue,
      homeTeamName: schedGame.homeTeamName,
      guestTeamName: schedGame.guestTeamName,
      homeScore: schedGame.homeScore,
      guestScore: schedGame.guestScore,
      quarters: qList.map((q) => ({
        quarter: q.label,
        home: isHome ? q.ours : q.opponent,
        guest: isHome ? q.opponent : q.ours,
      })),
      homePlayers: isHome ? ourBox : oppBox,
      guestPlayers: isHome ? oppBox : ourBox,
      sourceUrl: '#demo-game-detail',
    };
  }

  return null;
}

export function getDemoTeamStatsResponse(
  teamId: number,
  leagueId: number,
  seasonId: number
): LogligTeamStatsResponse {
  const effectiveLeagueId =
    leagueId === 9902 || (teamId >= 90201 && teamId <= 90299) ? 9902 : 9901;
  const standings = DEMO_STANDINGS_BY_LEAGUE[effectiveLeagueId] ?? [];
  const standing = standings.find((s) => s.teamId === teamId) ?? standings[0] ?? null;
  const teamName = standing?.teamName ?? 'קבוצה בליגת הדגמה';
  const leagueLabel = effectiveLeagueId === 9902 ? 'לאומית ב׳ (הדגמה)' : 'לאומית א׳ (הדגמה)';

  const peers = standings.filter((s) => s.teamId !== teamId);
  const roster = buildOpponentRoster(teamId);

  const syntheticGames: LogligTeamGameSummary[] = peers.slice(0, 4).map((opp, idx) => {
    const isHome = idx % 2 === 0;
    const weWin = standing ? idx < standing.wins : idx % 2 === 0;
    const ourScore = weWin ? 61 + (idx % 3) * 3 : 51 + (idx % 2) * 3;
    const oppScore = weWin ? 50 + (idx % 3) * 2 : 59 + (idx % 2) * 2;
    const dInfo = relativeDateInfo(-38 + idx * 10, '19:45');
    const q1Ours = Math.round(ourScore * 0.26);
    const q2Ours = Math.round(ourScore * 0.24);
    const q3Ours = Math.round(ourScore * 0.26);
    const q4Ours = ourScore - q1Ours - q2Ours - q3Ours;
    const q1Opp = Math.round(oppScore * 0.25);
    const q2Opp = Math.round(oppScore * 0.25);
    const q3Opp = Math.round(oppScore * 0.24);
    const q4Opp = oppScore - q1Opp - q2Opp - q3Opp;
    const gameId = (effectiveLeagueId === 9902 ? 920000 : 910000) + teamId % 100 * 10 + idx + 1;

    return {
      gameId,
      leagueId: effectiveLeagueId,
      isCup: idx === 3,
      competitionName: idx === 3 ? 'גביע המדינה (הדגמה)' : leagueLabel,
      stage: idx === 3 ? 'שמינית גמר' : `מחזור ${idx + 1}`,
      status: 'נגמר',
      isFinished: true,
      dateStr: dInfo.dateStr,
      timeStr: dInfo.timeStr,
      isoTimestamp: dInfo.isoTimestamp,
      dayOfWeekHe: dInfo.dayOfWeekHe,
      venue: isHome ? `אולם ${teamName}` : `אולם ${opp.teamName}`,
      homeTeamId: isHome ? teamId : opp.teamId,
      homeTeamName: isHome ? teamName : opp.teamName,
      guestTeamId: isHome ? opp.teamId : teamId,
      guestTeamName: isHome ? opp.teamName : teamName,
      opponentTeamId: opp.teamId,
      opponent: opp.teamName,
      isHome,
      ourScore,
      opponentScore: oppScore,
      teamResult: ourScore > oppScore ? 'W' : ourScore < oppScore ? 'L' : 'D',
      quarters: [
        { quarter: 1, label: 'ר1', ours: q1Ours, opponent: q1Opp },
        { quarter: 2, label: 'ר2', ours: q2Ours, opponent: q2Opp },
        { quarter: 3, label: 'ר3', ours: q3Ours, opponent: q3Opp },
        { quarter: 4, label: 'ר4', ours: q4Ours, opponent: q4Opp },
      ],
      teamPlayers: buildDistributedBoxRows(roster, ourScore, teamId + idx),
    };
  });

  // Add one upcoming game
  const nextOpp = peers[peers.length - 1];
  if (nextOpp) {
    const nextDate = relativeDateInfo(7, '20:00');
    syntheticGames.push({
      gameId: 930000 + (teamId % 100),
      leagueId: effectiveLeagueId,
      isCup: false,
      competitionName: leagueLabel,
      stage: 'מחזור 5',
      status: 'מתוכנן',
      isFinished: false,
      dateStr: nextDate.dateStr,
      timeStr: nextDate.timeStr,
      isoTimestamp: nextDate.isoTimestamp,
      dayOfWeekHe: nextDate.dayOfWeekHe,
      venue: `אולם ${nextOpp.teamName}`,
      homeTeamId: nextOpp.teamId,
      homeTeamName: nextOpp.teamName,
      guestTeamId: teamId,
      guestTeamName: teamName,
      opponentTeamId: nextOpp.teamId,
      opponent: nextOpp.teamName,
      isHome: false,
      ourScore: null,
      opponentScore: null,
      teamResult: null,
      quarters: [],
      teamPlayers: [],
    });
  }

  return {
    ok: true,
    teamId,
    leagueId: effectiveLeagueId,
    seasonId,
    teamName,
    leagueName: leagueLabel,
    standing,
    games: syntheticGames,
    rosterNames: roster.map((r) => r.name),
    fetchedAt: new Date().toISOString(),
  };
}

export const DEMO_SAVED_LINEUPS: SavedLineup[] = [
  {
    id: 'demo-saved-1',
    label: 'חמישייה פותחת מומלצת',
    team: DEMO_TEAMS[0],
    league: 'A',
    capMode: 'REGULAR',
    playerIds: ['demo-1', 'demo-3', 'demo-4', 'demo-6', 'demo-8'],
    playerNames: ['איתי כהן', 'דניאל מזרחי', 'תמר אברהם', 'יונתן חדד', 'מאיה גולדמן'],
    netTotal: 12.5,
    rawTotal: 15.5,
    discountTotal: 3.0,
    unclassifiedCount: 1,
    createdAt: '2026-12-10T18:00:00.000Z',
  },
  {
    id: 'demo-saved-2',
    label: 'חמישיית לחץ מאוזנת',
    team: DEMO_TEAMS[1],
    league: 'B',
    capMode: 'REGULAR',
    playerIds: ['demo-12', 'demo-13', 'demo-14', 'demo-16', 'demo-17'],
    playerNames: ['יובל רז', 'הילה מור', 'נדב שלום', 'ליה בן דוד', 'אריאל פרץ'],
    netTotal: 13.5,
    rawTotal: 16.0,
    discountTotal: 2.5,
    unclassifiedCount: 1,
    createdAt: '2026-12-12T18:00:00.000Z',
  },
];
