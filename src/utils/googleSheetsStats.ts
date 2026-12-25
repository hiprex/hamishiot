import { GamePlayerStat, GameQuarterScore, GameStatEntry, Player } from '../types/basketball';
import { makePlayerId, normalizePlayerKey, playerMatchesTeam } from './normalize';

export const GAMES_SHEET_TITLE = 'משחקים';
export const PLAYERS_SHEET_TITLE = 'שחקנים';
export const USERS_SHEET_TITLE = 'משתמשים';
export const DEFAULT_STATS_SPREADSHEET_TITLE = 'סטטיסטיקת משחקים — כדורסל בית הלוחם ירושלים';
export const DEFAULT_STATS_SPREADSHEET_ID = '1MxQFw4Lsa81fMh2ixfcTJ17dh_gOV9pTFrE_C8MjhtE';
export const DEFAULT_STATS_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_STATS_SPREADSHEET_ID}/edit`;

export const INITIAL_ADMIN_EMAIL = 'hiprex@gmail.com';

export interface SheetUserEntry {
  email: string;
  name: string;
  role: 'admin' | 'coach' | 'viewer';
  status: 'approved' | 'pending' | 'rejected';
  assignedTeams: string[];
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export function roleToHebrew(role: SheetUserEntry['role']): string {
  if (role === 'admin') return 'מנהל';
  if (role === 'coach') return 'מאמן';
  return 'צופה';
}

export function hebrewToRole(raw: string): SheetUserEntry['role'] {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('מנהל') || s === 'admin') return 'admin';
  if (s.includes('מאמן') || s === 'coach') return 'coach';
  return 'viewer';
}

export function statusToHebrew(status: SheetUserEntry['status']): string {
  if (status === 'approved') return 'מאושר';
  if (status === 'rejected') return 'נדחה';
  return 'ממתין';
}

export function hebrewToStatus(raw: string): SheetUserEntry['status'] {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('מאושר') || s === 'approved' || s.includes('פעיל')) return 'approved';
  if (s.includes('נדחה') || s === 'rejected' || s.includes('חסום')) return 'rejected';
  return 'pending';
}

export interface SheetConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

const GAMES_HEADERS = [
  'gameId',
  'קבוצה',
  'מחזור',
  'תאריך',
  'יריבה',
  'בית/חוץ',
  'נקודות שלנו',
  'נקודות יריבה',
  'ר1 שלנו',
  'ר1 יריבה',
  'ר2 שלנו',
  'ר2 יריבה',
  'ר3 שלנו',
  'ר3 יריבה',
  'ר4 שלנו',
  'ר4 יריבה',
  'סלי 2 שלנו',
  'שלשות שלנו',
  'עונשין שלנו',
  'עבירות שלנו',
  'פסקי זמן שלנו',
  'סלי 2 יריבה',
  'שלשות יריבה',
  'עונשין יריבה',
  'עבירות יריבה',
  'פסקי זמן יריבה',
  'נוצר ב',
  'עודכן ב',
];

const PLAYERS_HEADERS = [
  'gameId',
  'קבוצה',
  'מחזור',
  'יריבה',
  'מספר חולצה',
  'שם שחקן',
  'סלי 2',
  'שלשות',
  'עונשין',
  'נקודות',
  'עבירות',
  'הורחק',
  'קריאה לא ודאית',
  'מזהה שחקן',
  'ניקוד/קלסיפיקציה',
];

export const USERS_HEADERS = [
  'אימייל',
  'שם',
  'תפקיד',
  'סטטוס',
  'קבוצות מורשות',
  'הערות',
  'נוצר ב',
  'עודכן ב',
];

export class SheetsAuthError extends Error {
  status: number;
  endpoint?: string;
  spreadsheetId?: string;
  constructor(
    message: string,
    status: number,
    details?: { endpoint?: string; spreadsheetId?: string }
  ) {
    super(message);
    this.status = status;
    this.endpoint = details?.endpoint;
    this.spreadsheetId = details?.spreadsheetId;
  }
}

export function isValidSpreadsheetId(id: string): boolean {
  return /^[a-zA-Z0-9-_]{15,}$/.test(id.trim());
}

export function extractSpreadsheetId(input: string): string | null {
  const res = parseSpreadsheetInput(input);
  return 'id' in res ? res.id : null;
}

export function parseSpreadsheetInput(
  input: string
): { id: string } | { error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { error: 'נא להדביק קישור או מזהה של מסמך Google Sheets.' };
  }
  if (/drive\.google\.com\/drive\/folders\//i.test(trimmed)) {
    return {
      error:
        'הודבק קישור לתיקייה ב-Google Drive. יש להדביק קישור למסמך Google Sheets עצמו (או ליצור מסמך ייעודי חדש).',
    };
  }
  if (/\/spreadsheets\/d\/e\//i.test(trimmed)) {
    return {
      error:
        'זהו קישור פרסום לקריאה בלבד (/d/e/...). יש להעתיק את קישור העריכה משורת הכתובת של Google Sheets (/spreadsheets/d/.../edit).',
    };
  }
  if (/docs\.google\.com\/(document|presentation|forms)\/d\//i.test(trimmed)) {
    return {
      error: 'הקישור שייך ל-Docs/Slides/Forms ולא למסמך Google Sheets.',
    };
  }
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,})/);
  if (urlMatch?.[1]) return { id: urlMatch[1] };
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9-_]{15,})/i);
  if (driveFileMatch?.[1]) return { id: driveFileMatch[1] };
  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]{15,})/i);
  if (queryIdMatch?.[1]) return { id: queryIdMatch[1] };
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return { id: trimmed };
  return {
    error: 'לא זוהה מזהה מסמך Google Sheets תקין בקישור שהוזן.',
  };
}

function describeSheetsEndpoint(url: string, init?: RequestInit): {
  endpoint: string;
  spreadsheetId?: string;
} {
  const method = (init?.method || 'GET').toUpperCase();
  try {
    const parsed = new URL(url);
    const idMatch = parsed.pathname.match(/\/v4\/spreadsheets\/([^/:]+)/);
    const spreadsheetId = idMatch?.[1] ? decodeURIComponent(idMatch[1]) : undefined;
    return { endpoint: `${method} ${parsed.pathname}`, spreadsheetId };
  } catch {
    return { endpoint: `${method} ${url.split('?')[0]}` };
  }
}

async function sheetsFetch(url: string, accessToken: string, init?: RequestInit) {
  const { endpoint, spreadsheetId } = describeSheetsEndpoint(url, init);
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new SheetsAuthError('פג תוקף ההתחברות ל-Google. יש להתחבר מחדש.', 401, {
      endpoint,
      spreadsheetId,
    });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiMsg = (data as { error?: { message?: string } })?.error?.message || '';
    if (res.status === 404 || /requested entity was not found/i.test(apiMsg)) {
      const idNote = spreadsheetId ? ` · מזהה: ${spreadsheetId}` : '';
      throw new SheetsAuthError(
        `מסמך ה-Google Sheets לא נמצא — ייתכן שנמחק או הועבר לאשפה בדרייב, שהוזן מזהה של תיקייה במקום גיליון, או שלחשבון Google הנוכחי אין גישה אליו. [${endpoint}${idNote}]`,
        404,
        { endpoint, spreadsheetId }
      );
    }
    if (res.status === 403) {
      if (/insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient.*scope/i.test(apiMsg)) {
        throw new SheetsAuthError(
          'לחשבון המחובר חסרה הרשאת גישה ל-Google Sheets. התנתק והתחבר מחדש ל-Google ואשר את הגישה לגיליונות.',
          403,
          { endpoint, spreadsheetId }
        );
      }
      if (/has not been used in project|is disabled/i.test(apiMsg)) {
        throw new SheetsAuthError(
          'שירות Google Sheets API אינו מופעל בפרויקט הענן. יש לוודא שה-API מופעל.',
          403,
          { endpoint, spreadsheetId }
        );
      }
      throw new SheetsAuthError(
        'אין לחשבון Google המחובר הרשאת גישה או עריכה למסמך זה.',
        403,
        { endpoint, spreadsheetId }
      );
    }
    throw new SheetsAuthError(apiMsg || `שגיאת Google Sheets (${res.status})`, res.status, {
      endpoint,
      spreadsheetId,
    });
  }
  return data;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const cleanId = spreadsheetId.trim();
  if (!isValidSpreadsheetId(cleanId)) {
    throw new SheetsAuthError(
      `מזהה מסמך Google Sheets השמור אינו תקין ("${cleanId}"). יש לנתק את המסמך ולחבר או ליצור מסמך תקין מחדש.`,
      400,
      { endpoint: 'GET /v4/spreadsheets', spreadsheetId: cleanId }
    );
  }
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    cleanId
  )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`;

  const data = (await sheetsFetch(url, accessToken, { method: 'GET' })) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'גיליון סטטיסטיקה',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheetTitles: (data.sheets ?? [])
      .map((s) => (s.properties?.title ?? '').trim())
      .filter(Boolean),
  };
}

function buildHeaderGridData(headers: string[]) {
  return [
    {
      startRow: 0,
      startColumn: 0,
      rowData: [
        {
          values: headers.map((h) => ({
            userEnteredValue: { stringValue: h },
          })),
        },
      ],
    },
  ];
}

export async function createDedicatedStatsSpreadsheet(
  accessToken: string,
  title = DEFAULT_STATS_SPREADSHEET_TITLE
): Promise<SheetConfig> {
  const data = (await sheetsFetch(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title },
        sheets: [
          {
            properties: {
              title: GAMES_SHEET_TITLE,
              rightToLeft: true,
              gridProperties: { frozenRowCount: 1 },
            },
            data: buildHeaderGridData(GAMES_HEADERS),
          },
          {
            properties: {
              title: PLAYERS_SHEET_TITLE,
              rightToLeft: true,
              gridProperties: { frozenRowCount: 1 },
            },
            data: buildHeaderGridData(PLAYERS_HEADERS),
          },
          {
            properties: {
              title: USERS_SHEET_TITLE,
              rightToLeft: true,
              gridProperties: { frozenRowCount: 1 },
            },
            data: buildHeaderGridData(USERS_HEADERS),
          },
        ],
      }),
    }
  )) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
  };

  const spreadsheetId = data.spreadsheetId || '';
  if (!spreadsheetId) {
    throw new Error('לא התקבל מזהה גיליון מ-Google Sheets.');
  }

  return {
    spreadsheetId,
    spreadsheetTitle: data.properties?.title || title,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

async function writeHeadersToSheets(
  spreadsheetId: string,
  accessToken: string,
  sheetsToHeader: string[]
): Promise<void> {
  const data: Array<{ range: string; values: string[][] }> = [];
  if (sheetsToHeader.includes(GAMES_SHEET_TITLE)) {
    data.push({ range: `'${GAMES_SHEET_TITLE}'!A1`, values: [GAMES_HEADERS] });
  }
  if (sheetsToHeader.includes(PLAYERS_SHEET_TITLE)) {
    data.push({ range: `'${PLAYERS_SHEET_TITLE}'!A1`, values: [PLAYERS_HEADERS] });
  }
  if (sheetsToHeader.includes(USERS_SHEET_TITLE)) {
    data.push({ range: `'${USERS_SHEET_TITLE}'!A1`, values: [USERS_HEADERS] });
  }
  if (data.length === 0) return;

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data,
      }),
    }
  );
}

export async function ensureStatsTabsExist(
  spreadsheetId: string,
  accessToken: string
): Promise<SpreadsheetMetadata> {
  const meta = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
  const missingTabs: string[] = [];
  if (!meta.sheetTitles.includes(GAMES_SHEET_TITLE)) missingTabs.push(GAMES_SHEET_TITLE);
  if (!meta.sheetTitles.includes(PLAYERS_SHEET_TITLE)) missingTabs.push(PLAYERS_SHEET_TITLE);
  if (!meta.sheetTitles.includes(USERS_SHEET_TITLE)) missingTabs.push(USERS_SHEET_TITLE);

  if (missingTabs.length > 0) {
    await sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((title) => ({
            addSheet: {
              properties: {
                title,
                rightToLeft: true,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          })),
        }),
      }
    );
    await writeHeadersToSheets(spreadsheetId, accessToken, missingTabs);
  }

  // Ensure existing 'שחקנים' tab has the expanded header columns (including playerId and classification)
  if (!missingTabs.includes(PLAYERS_SHEET_TITLE)) {
    await writeHeadersToSheets(spreadsheetId, accessToken, [PLAYERS_SHEET_TITLE]);
  }

  return fetchSpreadsheetMetadata(spreadsheetId, accessToken);
}

function toNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : fallback;
}

export function parseOptionalClassification(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : null;
  }
  const cleaned = String(val).trim().replace(',', '.').replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function matchRosterPlayerForGame(
  teamName: string,
  player: Pick<GamePlayerStat, 'playerId' | 'name' | 'jerseyNumber'>,
  rosterPlayers: Player[]
): Player | undefined {
  if (!rosterPlayers || rosterPlayers.length === 0) return undefined;
  const teamPool = rosterPlayers.filter((rp) => playerMatchesTeam(rp, teamName));
  const pool = teamPool.length > 0 ? teamPool : rosterPlayers;

  if (player.playerId) {
    const byId = pool.find((rp) => rp.id === player.playerId);
    if (byId) return byId;
  }

  const targetKey = normalizePlayerKey(player.name);
  if (targetKey) {
    const byName = pool.find((rp) => normalizePlayerKey(rp.name) === targetKey);
    if (byName) return byName;
  }

  const jersey = (player.jerseyNumber ?? '').trim();
  if (jersey && teamPool.length > 0) {
    const jerseyMatches = teamPool.filter((rp) => (rp.jerseyNumber ?? '').trim() === jersey);
    if (jerseyMatches.length === 1) return jerseyMatches[0];
  }

  return undefined;
}

export function enrichGamePlayersWithRoster(
  game: GameStatEntry,
  rosterPlayers: Player[] = []
): GameStatEntry {
  if (!game.players || game.players.length === 0) return game;
  let changed = false;
  const nextPlayers = game.players.map((p) => {
    const matched = matchRosterPlayerForGame(game.team, p, rosterPlayers);
    const resolvedPlayerId =
      (p.playerId && p.playerId.trim()) ||
      matched?.id ||
      (p.name.trim() ? makePlayerId(game.team, p.name) : undefined);
    const resolvedClassification =
      p.classification !== undefined && p.classification !== null
        ? p.classification
        : matched
          ? matched.score
          : null;
    if (
      resolvedPlayerId !== p.playerId ||
      resolvedClassification !== (p.classification ?? null)
    ) {
      changed = true;
      return {
        ...p,
        playerId: resolvedPlayerId,
        classification: resolvedClassification,
      };
    }
    return p;
  });
  return changed ? { ...game, players: nextPlayers } : game;
}

export function enrichGamesWithRoster(
  games: GameStatEntry[],
  rosterPlayers: Player[] = []
): GameStatEntry[] {
  return games.map((g) => enrichGamePlayersWithRoster(g, rosterPlayers));
}

function toBool(val: unknown): boolean {
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'כן' || s === 'v' || s === '✓';
}

export async function readGamesFromSpreadsheet(
  spreadsheetId: string,
  accessToken: string
): Promise<{ games: GameStatEntry[]; metadata: SpreadsheetMetadata }> {
  const metadata = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
  const hasGamesTab = metadata.sheetTitles.includes(GAMES_SHEET_TITLE);
  const hasPlayersTab = metadata.sheetTitles.includes(PLAYERS_SHEET_TITLE);

  if (!hasGamesTab) {
    return { games: [], metadata };
  }

  const ranges = [`'${GAMES_SHEET_TITLE}'!A1:AB500`];
  if (hasPlayersTab) {
    ranges.push(`'${PLAYERS_SHEET_TITLE}'!A1:O5000`);
  }

  const params = new URLSearchParams();
  ranges.forEach((r) => params.append('ranges', r));

  const res = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${params.toString()}`,
    accessToken,
    { method: 'GET' }
  )) as {
    valueRanges?: Array<{ values?: string[][] }>;
  };

  const gameRows = res.valueRanges?.[0]?.values ?? [];
  const playerRows = hasPlayersTab ? res.valueRanges?.[1]?.values ?? [] : [];

  const headerRow = (playerRows[0] ?? []).map((h) => String(h ?? '').trim());
  const findColIdx = (candidates: string[], fallback: number): number => {
    const idx = headerRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
    return idx >= 0 ? idx : fallback;
  };
  const playerIdCol = findColIdx(['מזהה שחקן', 'מזהה', 'ID', 'id'], 13);
  const classificationCol = findColIdx(['ניקוד/קלסיפיקציה', 'קלסיפיקציה', 'ניקוד'], 14);

  const playersByGameId = new Map<string, GamePlayerStat[]>();
  for (let i = 1; i < playerRows.length; i += 1) {
    const r = playerRows[i];
    if (!r || r.length === 0) continue;
    const gameId = String(r[0] ?? '').trim();
    const rowTeam = String(r[1] ?? '').trim();
    const name = String(r[5] ?? '').trim();
    if (!gameId || !name) continue;
    const fouls = Math.min(5, toNum(r[10], 0));
    const rawPlayerId = String(r[playerIdCol] ?? '').trim();
    const classification = parseOptionalClassification(r[classificationCol]);
    const list = playersByGameId.get(gameId) ?? [];
    list.push({
      id: `gs-${gameId}-${i}`,
      playerId: rawPlayerId || makePlayerId(rowTeam || gameId, name),
      jerseyNumber: String(r[4] ?? '').trim(),
      name,
      classification,
      twoPointers: toNum(r[6], 0),
      threePointers: toNum(r[7], 0),
      freeThrows: toNum(r[8], 0),
      points: toNum(r[9], 0),
      fouls,
      disqualified: toBool(r[11]) || fouls >= 5,
      uncertain: toBool(r[12]),
    });
    playersByGameId.set(gameId, list);
  }

  const games: GameStatEntry[] = [];
  for (let i = 1; i < gameRows.length; i += 1) {
    const r = gameRows[i];
    if (!r || r.length === 0) continue;
    const id = String(r[0] ?? '').trim();
    const team = String(r[1] ?? '').trim();
    const opponent = String(r[4] ?? '').trim();
    if (!id || !team || !opponent) continue;

    const quarters: GameQuarterScore[] = [
      { quarter: 1, label: 'ר1', ours: toNum(r[8], 0), opponent: toNum(r[9], 0) },
      { quarter: 2, label: 'ר2', ours: toNum(r[10], 0), opponent: toNum(r[11], 0) },
      { quarter: 3, label: 'ר3', ours: toNum(r[12], 0), opponent: toNum(r[13], 0) },
      { quarter: 4, label: 'ר4', ours: toNum(r[14], 0), opponent: toNum(r[15], 0) },
    ];

    const homeRaw = String(r[5] ?? '').trim();
    const isHome = homeRaw === 'בית' || toBool(homeRaw);

    games.push({
      id,
      team,
      round: Math.max(1, toNum(r[2], 1)),
      dateStr: String(r[3] ?? '').trim() || '—',
      opponent,
      isHome,
      ourScore: toNum(r[6], 0),
      opponentScore: toNum(r[7], 0),
      quarters,
      oursStats: {
        twoPointers: toNum(r[16], 0),
        threePointers: toNum(r[17], 0),
        freeThrows: toNum(r[18], 0),
        teamFouls: toNum(r[19], 0),
        timeouts: toNum(r[20], 0),
      },
      opponentStats: {
        twoPointers: toNum(r[21], 0),
        threePointers: toNum(r[22], 0),
        freeThrows: toNum(r[23], 0),
        teamFouls: toNum(r[24], 0),
        timeouts: toNum(r[25], 0),
      },
      players: playersByGameId.get(id) ?? [],
      createdAt: String(r[26] ?? '').trim() || new Date().toISOString(),
      updatedAt: String(r[27] ?? '').trim() || new Date().toISOString(),
    });
  }

  return { games, metadata };
}

export async function writeAllGamesToSpreadsheet(
  spreadsheetId: string,
  accessToken: string,
  games: GameStatEntry[],
  rosterPlayers: Player[] = []
): Promise<void> {
  await ensureStatsTabsExist(spreadsheetId, accessToken);

  const enriched = enrichGamesWithRoster(games, rosterPlayers);
  const sorted = [...enriched].sort(
    (a, b) => a.team.localeCompare(b.team, 'he') || a.round - b.round
  );

  const gameRows: Array<Array<string | number>> = [GAMES_HEADERS];
  const playerRows: Array<Array<string | number>> = [PLAYERS_HEADERS];

  for (const g of sorted) {
    const q1 = g.quarters.find((q) => q.quarter === 1);
    const q2 = g.quarters.find((q) => q.quarter === 2);
    const q3 = g.quarters.find((q) => q.quarter === 3);
    const q4 = g.quarters.find((q) => q.quarter === 4);

    gameRows.push([
      g.id,
      g.team,
      g.round,
      g.dateStr,
      g.opponent,
      g.isHome ? 'בית' : 'חוץ',
      g.ourScore,
      g.opponentScore,
      q1?.ours ?? 0,
      q1?.opponent ?? 0,
      q2?.ours ?? 0,
      q2?.opponent ?? 0,
      q3?.ours ?? 0,
      q3?.opponent ?? 0,
      q4?.ours ?? 0,
      q4?.opponent ?? 0,
      g.oursStats.twoPointers,
      g.oursStats.threePointers,
      g.oursStats.freeThrows,
      g.oursStats.teamFouls,
      g.oursStats.timeouts,
      g.opponentStats.twoPointers,
      g.opponentStats.threePointers,
      g.opponentStats.freeThrows,
      g.opponentStats.teamFouls,
      g.opponentStats.timeouts,
      g.createdAt,
      g.updatedAt,
    ]);

    for (const p of g.players) {
      playerRows.push([
        g.id,
        g.team,
        g.round,
        g.opponent,
        p.jerseyNumber,
        p.name,
        p.twoPointers,
        p.threePointers,
        p.freeThrows,
        p.points,
        p.fouls,
        p.disqualified ? 'כן' : 'לא',
        p.uncertain ? 'כן' : 'לא',
        p.playerId || makePlayerId(g.team, p.name),
        p.classification !== null && p.classification !== undefined ? p.classification : '',
      ]);
    }
  }

  // Clear existing rows first so deleted games/players never leave stale rows behind
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: [`'${GAMES_SHEET_TITLE}'!A1:AB`, `'${PLAYERS_SHEET_TITLE}'!A1:O`],
      }),
    }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'${GAMES_SHEET_TITLE}'!A1`, values: gameRows },
          { range: `'${PLAYERS_SHEET_TITLE}'!A1`, values: playerRows },
        ],
      }),
    }
  );
}

export async function readUsersFromSpreadsheet(
  spreadsheetId: string,
  accessToken: string
): Promise<{ users: SheetUserEntry[]; metadata: SpreadsheetMetadata }> {
  const metadata = await fetchSpreadsheetMetadata(spreadsheetId, accessToken);
  if (!metadata.sheetTitles.includes(USERS_SHEET_TITLE)) {
    return { users: [], metadata };
  }

  const range = `'${USERS_SHEET_TITLE}'!A1:H500`;
  const res = (await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`,
    accessToken,
    { method: 'GET' }
  )) as { values?: string[][] };

  const rows = res.values ?? [];
  const users: SheetUserEntry[] = [];
  const adminEmail = INITIAL_ADMIN_EMAIL.toLowerCase();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || r.length === 0) continue;
    const email = String(r[0] ?? '').trim().toLowerCase();
    if (!email || email === adminEmail) continue; // Skip empty rows and built-in admin ("מלבד האדמין")

    const name = String(r[1] ?? '').trim();
    const role = hebrewToRole(String(r[2] ?? ''));
    const status = hebrewToStatus(String(r[3] ?? ''));
    const rawTeams = String(r[4] ?? '').trim();
    const assignedTeams =
      rawTeams === '' || rawTeams === 'כל הקבוצות' || rawTeams === 'הכל' || rawTeams.toLowerCase() === 'all'
        ? []
        : rawTeams
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20);
    const note = String(r[5] ?? '').trim();
    const createdAt = String(r[6] ?? '').trim() || new Date().toISOString();
    const updatedAt = String(r[7] ?? '').trim() || new Date().toISOString();

    users.push({
      email,
      name,
      role,
      status,
      assignedTeams: role === 'admin' ? [] : assignedTeams,
      note: note || undefined,
      createdAt,
      updatedAt,
    });
  }

  return { users, metadata };
}

export async function writeAllUsersToSpreadsheet(
  spreadsheetId: string,
  accessToken: string,
  users: SheetUserEntry[]
): Promise<void> {
  await ensureStatsTabsExist(spreadsheetId, accessToken);

  // Admin is built-in and not stored in the sheet ("מלבד האדמין")
  const adminEmail = INITIAL_ADMIN_EMAIL.toLowerCase();
  const filtered = users.filter((u) => u.email.trim().toLowerCase() !== adminEmail);

  const rows: Array<Array<string | number>> = [USERS_HEADERS];
  for (const u of filtered) {
    const teamsStr =
      u.role === 'admin' || u.assignedTeams.length === 0 ? 'כל הקבוצות' : u.assignedTeams.join(', ');
    rows.push([
      u.email.trim().toLowerCase(),
      u.name || '',
      roleToHebrew(u.role),
      statusToHebrew(u.status),
      teamsStr,
      u.note || '',
      u.createdAt || new Date().toISOString(),
      u.updatedAt || new Date().toISOString(),
    ]);
  }

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${USERS_SHEET_TITLE}'!A1:H`)}:clear`,
    accessToken,
    { method: 'POST', body: '{}' }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${USERS_SHEET_TITLE}'!A1`)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `'${USERS_SHEET_TITLE}'!A1`,
        values: rows,
      }),
    }
  );
}
