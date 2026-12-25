export const UNTAGGED_TEAM_BUCKET = 'ללא שיוך';

export interface Player {
  id: string;
  team: string;
  teamsList?: string[];   // Optional list of all team tags when a player belongs to multiple teams
  name: string;
  jerseyNumber?: string;  // Final jersey number (מספר גופיה סופי)
  score: number;          // Original points
  discount: number;       // Discount points (>= 0)
  isUnclassified: boolean;// True if health/classification flag is true OR בריא? truthy OR score >= 5
  present: boolean;       // Default attendance from sheet (or localStorage override)
  duplicateCount?: number;// Number of merged duplicate entries in master sheet (> 1 if duplicated)
}

export interface RulesPayload {
  maxLineupsToShow: number | null; // From cell J4
  params: Record<string, number>;  // From F3:H22
}

export interface AppsScriptPayload {
  ok: boolean;
  sourceSheet?: string;
  selectedTeam?: string;
  teams?: string[];
  players: Player[];
  rules: RulesPayload;
  generatedAt?: string;
  error?: string;
}

export type LeagueId = 'A' | 'B' | 'PREMIER_14_5' | 'PREMIER_17';
export type CapMode = 'REGULAR' | 'NEW_FEMALE' | 'BASE';
export type SortMode = 'NET_DESC' | 'RAW_DESC' | 'DISCOUNT_DESC' | 'NET_ASC';
export type UnclassifiedFilter = 'ANY' | 'NONE' | 'AT_LEAST_ONE';
export type DataSourceKind = 'demo' | 'live' | 'file';
export type NavTab = 'roster' | 'generator' | 'court' | 'schedule' | 'stats' | 'settings';

export interface GameQuarterScore {
  quarter: number; // 1..4 (or 5+ for OT)
  label: string;   // ר1, ר2, ר3, ר4, הארכה
  ours: number;
  opponent: number;
}

export interface GameTeamBreakdown {
  twoPointers: number;   // סלי 2
  threePointers: number; // שלשות
  freeThrows: number;    // עונשין
  teamFouls: number;     // עבירות קבוצה
  timeouts: number;      // פסקי זמן
}

export interface GamePlayerStat {
  id: string;
  playerId?: string;
  jerseyNumber: string;
  name: string;
  classification?: number | null;
  twoPointers: number;
  threePointers: number;
  freeThrows: number;
  points: number;
  fouls: number;
  disqualified: boolean;
  uncertain?: boolean; // Flagged when handwriting recognition was uncertain
}

export interface GameStatEntry {
  id: string;
  logligGameId?: number | null;
  team: string;
  round: number;
  dateStr: string;        // e.g. "15.12" or "15/12/2025"
  opponent: string;
  isHome: boolean;
  ourScore: number;
  opponentScore: number;
  quarters: GameQuarterScore[];
  oursStats: GameTeamBreakdown;
  opponentStats: GameTeamBreakdown;
  players: GamePlayerStat[];
  scoreSource?: 'loglig' | 'scoresheet';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedScoresheetDraft {
  logligGameId?: number | null;
  round: number | null;
  dateStr: string;
  opponent: string;
  isHome: boolean;
  ourScore: number;
  opponentScore: number;
  quarters: GameQuarterScore[];
  oursStats: GameTeamBreakdown;
  opponentStats: GameTeamBreakdown;
  players: GamePlayerStat[];
  confidenceNotes?: string;
}

export interface StatsGameFocusRequest {
  nonce: number;
  logligGameId?: number | null;
  team: string;
  dateStr: string;
  opponent: string;
  isHome: boolean;
  ourScore: number | null;
  opponentScore: number | null;
  roundHint: number | null;
}

export interface LogligTeamMapping {
  appTeamName: string;
  teamId: number;
  leagueId: number;
  seasonId: number;
  unionId: number;
  logligName: string;
  leagueLabel: string;
}

export interface LogligStanding {
  rank: number;
  teamId: number;
  teamName: string;
  games: number;
  wins: number;
  losses: number;
  technicalLosses: number;
  basketRatio: string;
  diff: number;
  points: number;
}

export interface LogligGame {
  gameId: number | null;
  leagueId?: number;
  isCup?: boolean;
  competitionName?: string;
  stage: string;
  status: string;
  isFinished: boolean;
  dateStr: string;
  timeStr: string;
  isoTimestamp: number | null;
  dayOfWeekHe: string;
  venue: string;
  address: string;
  wazeQuery: string;
  homeTeamId: number | null;
  homeTeamName: string;
  guestTeamId: number | null;
  guestTeamName: string;
  homeScore: number | null;
  guestScore: number | null;
  isHome: boolean;
  teamResult: 'W' | 'L' | 'D' | null;
}

export interface LogligCupMatch {
  gameId: number | null;
  round: 'prelim' | 'qf' | 'sf' | 'final';
  roundLabel: string;
  status: string;
  isFinished: boolean;
  dateStr: string;
  timeStr: string;
  isoTimestamp: number | null;
  dayOfWeekHe: string;
  venue: string;
  homeTeamId: number | null;
  homeTeamName: string;
  guestTeamId: number | null;
  guestTeamName: string;
  homeScore: number | null;
  guestScore: number | null;
  winnerSide: 'home' | 'guest' | null;
}

export interface LogligCupBracket {
  cupLeagueId: number;
  cupName: string;
  sourceUrl: string;
  matches: LogligCupMatch[];
}

export interface LogligScheduleResponse {
  ok: boolean;
  teamId: number;
  leagueId: number;
  seasonId: number;
  teamTitle: string;
  standing: LogligStanding | null;
  standings?: LogligStanding[];
  games: LogligGame[];
  cupBracket?: LogligCupBracket | null;
  sourceUrl: string;
  leagueTableUrl: string;
  fetchedAt: string;
  error?: string;
}

export interface LogligQuarterScore {
  quarter: string;
  home: number;
  guest: number;
}

export interface LogligPlayerBoxRow {
  name: string;
  min: string;
  pts: number;
  fg: string;
  threePt: string;
  ft: string;
  reb: number;
  ast: number;
  stl: number;
  pf: number;
  eff: number;
}

export interface LogligGameDetail {
  ok: boolean;
  gameId: number;
  status: string;
  dateStr: string;
  venue: string;
  homeTeamName: string;
  guestTeamName: string;
  homeScore: number | null;
  guestScore: number | null;
  quarters: LogligQuarterScore[];
  homePlayers: LogligPlayerBoxRow[];
  guestPlayers: LogligPlayerBoxRow[];
  sourceUrl: string;
  error?: string;
}

export interface LogligGameResult {
  teamId: number;
  leagueId: number;
  seasonId: number;
  gameId: number;
  status: string;
  isFinished: boolean;
  dateStr: string;
  isHome: boolean;
  homeTeamName: string;
  guestTeamName: string;
  opponent: string;
  homeScore: number;
  guestScore: number;
  ourScore: number;
  opponentScore: number;
  roundHint: number | null;
  quarters: GameQuarterScore[];
}

export interface LogligResultsResponse {
  ok: boolean;
  results: LogligGameResult[];
  fetchedAt: string;
  partialErrors?: number;
  error?: string;
}

export interface LogligTeamGameSummary {
  gameId: number | null;
  leagueId: number;
  isCup: boolean;
  competitionName: string;
  stage: string;
  status: string;
  isFinished: boolean;
  dateStr: string;
  timeStr: string;
  isoTimestamp: number | null;
  dayOfWeekHe: string;
  venue: string;
  homeTeamId: number | null;
  homeTeamName: string;
  guestTeamId: number | null;
  guestTeamName: string;
  opponentTeamId: number | null;
  opponent: string;
  isHome: boolean;
  ourScore: number | null;
  opponentScore: number | null;
  teamResult: 'W' | 'L' | 'D' | null;
  quarters: GameQuarterScore[];
  teamPlayers: LogligPlayerBoxRow[];
}

export interface LogligTeamStatsResponse {
  ok: boolean;
  teamId: number;
  leagueId: number;
  seasonId: number;
  teamName: string;
  leagueName: string;
  standing: LogligStanding | null;
  games: LogligTeamGameSummary[];
  rosterNames: string[];
  fetchedAt: string;
  error?: string;
}

export const LEAGUE_OPTIONS: Array<{
  id: LeagueId;
  label: string;
  ruleKeys: readonly string[];
}> = [
  {
    id: 'A',
    label: 'לאומית א׳',
    ruleKeys: [
      'BASE_MAX_POINTS_LEUMIT_A',
      'MAX_POINTS_LEUMIT_A_REGULAR',
      'MAX_POINTS_LEUMIT_A_NEW_FEMALE',
      'MAX_UNCLASSIFIED_ON_COURT_A',
    ],
  },
  {
    id: 'B',
    label: 'לאומית ב׳',
    ruleKeys: [
      'BASE_MAX_POINTS_LEUMIT_B',
      'MAX_POINTS_LEUMIT_B_REGULAR',
      'MAX_POINTS_LEUMIT_B_NEW_FEMALE',
      'MAX_UNCLASSIFIED_ON_COURT_B',
    ],
  },
  {
    id: 'PREMIER_14_5',
    label: 'ליגת על 14.5',
    ruleKeys: [
      'BASE_MAX_POINTS_PREMIER_14_5',
      'MAX_POINTS_PREMIER_14_5_REG',
      'MAX_POINTS_PREMIER_14_5_FEM',
      'MAX_UNCLASSIFIED_ON_COURT_A',
    ],
  },
  {
    id: 'PREMIER_17',
    label: 'ליגת על 17',
    ruleKeys: [
      'BASE_MAX_POINTS_PREMIER_17',
      'MAX_POINTS_PREMIER_17_REG',
      'MAX_POINTS_PREMIER_17_FEM',
      'MAX_UNCLASSIFIED_ON_COURT_A',
    ],
  },
];

export interface ActiveRuleConfig {
  league: LeagueId;
  capMode: CapMode;
  maxPoints: number;          // Active net cap (base in combined mode, or selected cap in single-cap mode)
  maxRawPoints: number | null;// Ceiling for original points before discounts (e.g., 20 regular / 21 new female)
  baseMaxPoints: number;
  regularMaxPoints: number;
  newFemaleMaxPoints: number;
  maxUnclassified: number;
  maxLineupsToShow: number | null;
  enforceRawCap: boolean;
}

export interface LineupTotals {
  rawTotal: number;
  discountTotal: number;
  netTotal: number;
  unclassifiedCount: number;
  headroom: number; // maxPoints - netTotal
  rawHeadroom: number | null;
}

export interface LineupEvaluation extends LineupTotals {
  isLegal: boolean;
  hasFivePlayers: boolean;
  isOverPoints: boolean;
  isOverRawPoints: boolean;
  isOverUnclassified: boolean;
  reasons: string[];
}

export interface GeneratedLineup extends LineupTotals {
  key: string;
  players: Player[];
}

export interface GenerationResult {
  lineups: GeneratedLineup[];
  totalLegalFound: number;
  combinationsChecked: number;
  truncatedByLimit: boolean;
  displayLimit: number | null;
  impossibilityReason: string | null;
}

export interface SavedLineup {
  id: string;
  label: string;
  team: string;
  league: LeagueId;
  capMode: CapMode;
  playerIds: string[];
  playerNames: string[];
  netTotal: number;
  rawTotal: number;
  discountTotal: number;
  unclassifiedCount: number;
  createdAt: string;
}

export interface ConnectionSettings {
  endpointUrl: string;
  token: string;
  rememberToken: boolean;
}

export interface ImportReport {
  sourceLabel: string;
  sourceSheet?: string;
  loadedCount: number;
  rawReceivedCount: number;
  totalPlayersFromSheet: number;
  taggedCount: number;
  untaggedCount: number;
  duplicatesMergedCount: number;
  skippedCount: number;
  ignoredLegacyField: boolean;
  teamsFound: string[];
  countByTeam: Record<string, number>;
  serverSelectedTeam?: string;
  warning?: string;
}

export const KNOWN_RULE_KEYS = [
  'BASE_MAX_POINTS_LEUMIT_A',
  'MAX_POINTS_LEUMIT_A_REGULAR',
  'MAX_POINTS_LEUMIT_A_NEW_FEMALE',
  'MAX_UNCLASSIFIED_ON_COURT_A',
  'BASE_MAX_POINTS_LEUMIT_B',
  'MAX_POINTS_LEUMIT_B_REGULAR',
  'MAX_POINTS_LEUMIT_B_NEW_FEMALE',
  'MAX_UNCLASSIFIED_ON_COURT_B',
] as const;

export const RULE_LABELS_HE: Record<string, { label: string; description: string }> = {
  BASE_MAX_POINTS_LEUMIT_A: {
    label: 'ניקוד בסיס — לאומית א׳',
    description: 'מקסימום נקודות נטו (לאחר הנחות) על המגרש בלאומית א׳',
  },
  MAX_POINTS_LEUMIT_A_REGULAR: {
    label: 'תקרה עם הנחות — לאומית א׳',
    description: 'תקרה עליונה לניקוד מקורי לפני הנחות (משחק רגיל)',
  },
  MAX_POINTS_LEUMIT_A_NEW_FEMALE: {
    label: 'תקרה עם שחקנית — לאומית א׳',
    description: 'תקרה עליונה לניקוד מקורי כאשר משתתפת שחקנית חדשה',
  },
  MAX_UNCLASSIFIED_ON_COURT_A: {
    label: 'מקס׳ ללא סיווג — לאומית א׳',
    description: 'מספר מרבי של שחקנים ללא סיווג (או ניקוד 5+) על המגרש',
  },
  BASE_MAX_POINTS_LEUMIT_B: {
    label: 'ניקוד בסיס — לאומית ב׳',
    description: 'מקסימום נקודות נטו (לאחר הנחות) על המגרש בלאומית ב׳',
  },
  MAX_POINTS_LEUMIT_B_REGULAR: {
    label: 'תקרה עם הנחות — לאומית ב׳',
    description: 'תקרה עליונה לניקוד מקורי לפני הנחות (משחק רגיל)',
  },
  MAX_POINTS_LEUMIT_B_NEW_FEMALE: {
    label: 'תקרה עם שחקנית — לאומית ב׳',
    description: 'תקרה עליונה לניקוד מקורי כאשר משתתפת שחקנית חדשה',
  },
  MAX_UNCLASSIFIED_ON_COURT_B: {
    label: 'מקס׳ ללא סיווג — לאומית ב׳',
    description: 'מספר מרבי של שחקנים ללא סיווג (או ניקוד 5+) על המגרש',
  },
  BASE_MAX_POINTS_PREMIER_14_5: {
    label: 'בסיס — ליגת על 14.5',
    description: 'תקרת בסיס לליגת העל (מסלול 14.5)',
  },
  MAX_POINTS_PREMIER_14_5_REG: {
    label: 'רגיל — ליגת על 14.5',
    description: 'תקרה רגילה לליגת העל (מסלול 14.5)',
  },
  MAX_POINTS_PREMIER_14_5_FEM: {
    label: 'שחקנית חדשה — ליגת על 14.5',
    description: 'תקרה עם שחקנית חדשה (מסלול 14.5)',
  },
  BASE_MAX_POINTS_PREMIER_17: {
    label: 'בסיס — ליגת על 17',
    description: 'תקרת בסיס לליגת העל (מסלול 17)',
  },
  MAX_POINTS_PREMIER_17_REG: {
    label: 'רגיל — ליגת על 17',
    description: 'תקרה רגילה לליגת העל (מסלול 17)',
  },
  MAX_POINTS_PREMIER_17_FEM: {
    label: 'שחקנית חדשה — ליגת על 17',
    description: 'תקרה עם שחקנית חדשה (מסלול 17)',
  },
  BONUS_YOUNG_MALE_DISABLED: {
    label: 'בונוס צעיר (גבר נכה)',
    description: 'הנחה מקסימלית לשחקן צעיר נכה',
  },
  BONUS_YOUNG_FEMALE_DISABLED: {
    label: 'בונוס צעירה (אישה נכה)',
    description: 'הנחה מקסימלית לשחקנית צעירה נכה',
  },
  BONUS_YOUNG_FEMALE_UNDER_19: {
    label: 'בונוס צעירה מתחת ל-19',
    description: 'הנחה מקסימלית לשחקנית מתחת לגיל 19',
  },
  BONUS_NEW_MALE_PLAYER: {
    label: 'בונוס שחקן חדש',
    description: 'הנחה לשחקן חדש בעונה',
  },
  BONUS_NEW_FEMALE_PLAYER: {
    label: 'בונוס שחקנית חדשה',
    description: 'הנחה לשחקנית חדשה בעונה',
  },
  BONUS_UNCLASSIFIED_HEALTHY: {
    label: 'בונוס ללא סיווג (בריא)',
    description: 'הנחה לשחקן ללא סיווג בריא',
  },
};
