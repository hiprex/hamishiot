import { DEFAULT_RULES } from '../data/demoData';
import {
  AppsScriptPayload,
  ImportReport,
  Player,
  RulesPayload,
  UNTAGGED_TEAM_BUCKET,
} from '../types/basketball';

const LEGACY_CALC_FIELD = 'ניקוד לחישוב';

export function normalizeTextKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[׳'`"]/g, '')
    .replace(/\s+/g, ' ');
}

export function normalizeTeamKey(team: string): string {
  return normalizeTextKey(team);
}

export function normalizePlayerKey(name: string): string {
  return normalizeTextKey(name);
}

export function makePlayerId(team: string, name: string): string {
  const safeTeam = normalizeTeamKey(team).replace(/\s+/g, '-') || 'untagged';
  const safeName = normalizePlayerKey(name).replace(/\s+/g, '-') || 'player';
  return `p-${safeTeam}-${safeName}`;
}

export function roundPts(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatPts(value: number): string {
  const rounded = roundPts(value);
  return Number.isInteger(rounded) ? `${rounded}.0` : `${rounded}`;
}

export function parseNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(',', '.').replace(/[^\d.-]/g, '');
    if (cleaned === '') return fallback;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function parseBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (
      [
        'true',
        '1',
        'yes',
        'y',
        'v',
        '✓',
        'כן',
        'בריא',
        'נוכח',
        'נוכחת',
        'פעיל',
        'ללא סיווג',
      ].includes(normalized)
    ) {
      return true;
    }
    if (['false', '0', 'no', 'n', 'x', 'לא', 'חסר', 'חסרה', ''].includes(normalized)) {
      return false;
    }
  }
  return fallback;
}

function recordHasLegacyField(obj: Record<string, unknown>): boolean {
  return Object.keys(obj).some((k) => k.trim() === LEGACY_CALC_FIELD);
}

/**
 * Returns unique trimmed non-empty team tags for a player (excluding UNTAGGED_TEAM_BUCKET),
 * combining `teamsList` and `team` so multi-team players match every team they are tagged in.
 */
export function getPlayerTeams(player: Pick<Player, 'team' | 'teamsList'>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const add = (raw?: string) => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || trimmed === UNTAGGED_TEAM_BUCKET || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };

  if (Array.isArray(player.teamsList)) {
    player.teamsList.forEach(add);
  }
  add(player.team);
  return result;
}

/**
 * Checks whether a player belongs to `activeTeam` via `teamsList` or primary `team`.
 * Untagged players match only the explicit `UNTAGGED_TEAM_BUCKET` bucket.
 */
export function playerMatchesTeam(
  player: Pick<Player, 'team' | 'teamsList'>,
  activeTeam: string
): boolean {
  const target = activeTeam.trim();
  if (!target) return false;
  if (target === UNTAGGED_TEAM_BUCKET) {
    return getPlayerTeams(player).length === 0;
  }
  if (player.teamsList?.some((t) => String(t ?? '').trim() === target)) {
    return true;
  }
  return player.team.trim() === target;
}

/**
 * Extracts explicit team tags from a raw player row (`teamsList` array OR splitting
 * `team` / `קבוצה` on `,`, `/`, or `|`). Never assigns empty/untagged rows to a fallback team.
 */
function extractTeamTags(clean: Record<string, unknown>): string[] {
  const normalizeTagList = (values: unknown[]): string[] =>
    Array.from(
      new Set(
        values
          .map((t) => String(t ?? '').trim())
          .filter((t) => t && t !== UNTAGGED_TEAM_BUCKET)
      )
    );

  if (Array.isArray(clean.teamsList)) {
    const fromArray = normalizeTagList(clean.teamsList);
    if (fromArray.length > 0) return fromArray;
  }

  const teamRaw =
    clean.team ??
    clean['קבוצה'] ??
    clean['שם קבוצה'] ??
    '';

  if (Array.isArray(teamRaw)) {
    const fromArr = normalizeTagList(teamRaw);
    if (fromArr.length > 0) return fromArr;
  }

  const str = String(teamRaw ?? '').trim();
  if (!str) return [];

  const split = normalizeTagList(str.split(/[,/|]/));
  return split;
}

/**
 * Strips any legacy 'ניקוד לחישוב' field completely and builds a normalized Player entry
 * when the row has at least one explicit team tag. Rows with no team assignment are skipped
 * so untagged players are never imported from external data sources.
 */
export function normalizePlayerRecordToList(
  raw: Record<string, unknown>
): { players: Player[]; sawLegacyField: boolean; untagged?: boolean } {
  const sawLegacyField = recordHasLegacyField(raw);

  // Build shallow copy explicitly omitting legacy field
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const trimmedKey = k.trim();
    if (trimmedKey === LEGACY_CALC_FIELD) continue;
    clean[trimmedKey] = v;
  }

  // Name: support `name` OR `שם פרטי` + `שם משפחה`
  const directNameRaw =
    clean.name ??
    clean.playerName ??
    clean['שם'] ??
    clean['שם מלא'] ??
    clean['שם שחקן'] ??
    clean['שחקן'];

  let name = directNameRaw !== undefined && directNameRaw !== null ? String(directNameRaw).trim() : '';
  if (!name) {
    const firstName = String(clean['שם פרטי'] ?? clean.firstName ?? '').trim();
    const lastName = String(clean['שם משפחה'] ?? clean.lastName ?? '').trim();
    name = [firstName, lastName].filter(Boolean).join(' ').trim();
  }
  if (!name) return { players: [], sawLegacyField };

  // Score: `score` / `ניקוד` (ignore legacy 'ניקוד לחישוב')
  const scoreRaw =
    clean.score ??
    clean.originalScore ??
    clean.points ??
    clean['ניקוד'] ??
    clean['ניקוד מקורי'] ??
    clean['נקודות'] ??
    0;
  const score = Math.max(0, roundPts(parseNumber(scoreRaw, 0)));

  // Discount: `discount` / `הנחה` (default 0)
  const discountRaw =
    clean.discount ??
    clean['הנחה'] ??
    clean['הנחת ניקוד'] ??
    clean['נקודות הנחה'] ??
    0;
  const discount = Math.max(0, roundPts(parseNumber(discountRaw, 0)));

  // Unclassified: `isUnclassified` OR `בריא?` truthy OR `score >= 5`
  const unclassifiedRaw =
    clean.isUnclassified ??
    clean.unclassified ??
    clean.healthFlag ??
    clean['ללא סיווג'] ??
    clean['סיווג רפואי'] ??
    clean['בדיקה רפואית'];
  const healthyRaw = clean['בריא?'] ?? clean['בריא'] ?? clean.isHealthy ?? clean.healthy;

  const isUnclassified =
    parseBoolean(unclassifiedRaw, false) || parseBoolean(healthyRaw, false) || score >= 5;

  // Attendance: default `true` if missing in master responses
  const hasPresentField =
    'present' in clean ||
    'isPresent' in clean ||
    'attending' in clean ||
    'נוכח' in clean ||
    'נוכחות' in clean;
  const presentRaw =
    clean.present ??
    clean.isPresent ??
    clean.attending ??
    clean['נוכח'] ??
    clean['נוכחות'];
  const present = hasPresentField ? parseBoolean(presentRaw, true) : true;

  const jerseyRaw =
    clean.jerseyNumber ??
    clean.jersey ??
    clean['מספר גופיה סופי'] ??
    clean['מספר גופייה סופי'] ??
    clean['מספר גופייה'] ??
    clean['מספר גופיה'] ??
    '';
  const jerseyNumber =
    jerseyRaw !== undefined && jerseyRaw !== null ? String(jerseyRaw).trim() : '';

  const tags = extractTeamTags(clean);
  if (tags.length === 0) {
    return { players: [], sawLegacyField, untagged: true };
  }

  const primaryTeam = tags[0];

  const player: Player = {
    id:
      typeof clean.id === 'string' && clean.id.trim()
        ? clean.id.trim()
        : makePlayerId(primaryTeam, name),
    team: primaryTeam,
    teamsList: tags,
    name,
    ...(jerseyNumber ? { jerseyNumber } : {}),
    score,
    discount,
    isUnclassified,
    present,
    duplicateCount: 1,
  };

  return { players: [player], sawLegacyField };
}

/**
 * Deduplicate players within the same exact team (trimmed) by normalized name.
 * Keeps the latest row while preserving earlier non-zero score/discount if latest is missing,
 * and merges `teamsList` tags so multi-team membership is never lost.
 */
export function deduplicatePlayers(rawPlayers: Player[]): {
  players: Player[];
  duplicatesMergedCount: number;
} {
  const byKey = new Map<string, Player>();
  const order: string[] = [];
  let duplicatesMergedCount = 0;

  for (const candidate of rawPlayers) {
    const candidateTeams = getPlayerTeams(candidate);
    const rawTeam = candidate.team.trim();
    const teamKey =
      rawTeam && rawTeam !== UNTAGGED_TEAM_BUCKET ? rawTeam : candidateTeams[0] || '';
    if (!teamKey || candidateTeams.length === 0) {
      continue;
    }
    const key = `${teamKey}::${normalizePlayerKey(candidate.name)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...candidate,
        team: teamKey,
        teamsList: candidateTeams,
        duplicateCount: 1,
      });
      order.push(key);
      continue;
    }

    duplicatesMergedCount += 1;
    const mergedScore = candidate.score > 0 ? candidate.score : existing.score;
    const mergedDiscount = candidate.discount > 0 ? candidate.discount : existing.discount;
    const mergedUnclassified = candidate.isUnclassified || mergedScore >= 5;
    const mergedTeams = Array.from(
      new Set([...getPlayerTeams(existing), ...candidateTeams])
    );

    const mergedJersey = (candidate.jerseyNumber || existing.jerseyNumber || '').trim();

    byKey.set(key, {
      ...existing,
      ...candidate,
      id: existing.id,
      team: teamKey,
      ...(mergedTeams.length > 0 ? { teamsList: mergedTeams } : { teamsList: undefined }),
      ...(mergedJersey ? { jerseyNumber: mergedJersey } : { jerseyNumber: undefined }),
      score: mergedScore,
      discount: mergedDiscount,
      isUnclassified: mergedUnclassified,
      duplicateCount: (existing.duplicateCount ?? 1) + 1,
    });
  }

  return {
    players: order.map((k) => byKey.get(k)!),
    duplicatesMergedCount,
  };
}

function buildCountByTeam(players: Player[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of players) {
    const teams = getPlayerTeams(p);
    if (teams.length === 0) {
      counts[UNTAGGED_TEAM_BUCKET] = (counts[UNTAGGED_TEAM_BUCKET] ?? 0) + 1;
      continue;
    }
    for (const team of teams) {
      counts[team] = (counts[team] ?? 0) + 1;
    }
  }
  return counts;
}

export function normalizeRules(rawRules: unknown): RulesPayload {
  const mergedParams: Record<string, number> = { ...DEFAULT_RULES.params };
  let maxLineupsToShow: number | null = DEFAULT_RULES.maxLineupsToShow;

  if (rawRules && typeof rawRules === 'object') {
    const rulesObj = rawRules as Record<string, unknown>;
    if ('maxLineupsToShow' in rulesObj) {
      const val = rulesObj.maxLineupsToShow;
      if (val === null || val === undefined || val === '') {
        maxLineupsToShow = null;
      } else {
        const parsed = Math.floor(parseNumber(val, 0));
        maxLineupsToShow = parsed > 0 ? parsed : null;
      }
    }

    if (rulesObj.params && typeof rulesObj.params === 'object') {
      for (const [k, v] of Object.entries(rulesObj.params as Record<string, unknown>)) {
        const trimmedKey = k.trim();
        if (!trimmedKey) continue;
        const parsed = parseNumber(v, NaN);
        if (Number.isFinite(parsed)) {
          mergedParams[trimmedKey] = roundPts(parsed);
        }
      }
    }
  }

  return { maxLineupsToShow, params: mergedParams };
}

export function normalizeAppsScriptPayload(
  raw: unknown,
  sourceLabel: string
): { payload: AppsScriptPayload; report: ImportReport } {
  if (!raw || (typeof raw !== 'object' && !Array.isArray(raw))) {
    throw new Error('מבנה הנתונים אינו תקין. נדרש אובייקט JSON או מערך שחקנים.');
  }

  let sourceSheet: string | undefined;
  let selectedTeam = '';
  let declaredTeams: string[] = [];
  let rawPlayers: unknown[] = [];
  let rawRules: unknown = undefined;
  let generatedAt: string | undefined;

  if (Array.isArray(raw)) {
    rawPlayers = raw;
  } else {
    const obj = raw as Record<string, unknown>;
    if ('ok' in obj && obj.ok === false) {
      throw new Error(
        typeof obj.error === 'string' && obj.error.trim()
          ? `שגיאה מ-Apps Script: ${obj.error}`
          : 'השרת החזיר ok: false ללא פירוט נוסף.'
      );
    }
    if (typeof obj.sourceSheet === 'string' && obj.sourceSheet.trim()) {
      sourceSheet = obj.sourceSheet.trim();
    }
    if (typeof obj.selectedTeam === 'string') {
      selectedTeam = obj.selectedTeam.trim();
    }
    if (Array.isArray(obj.teams)) {
      declaredTeams = obj.teams
        .map((t) => String(t ?? '').trim())
        .filter((t) => t && t !== UNTAGGED_TEAM_BUCKET);
    }
    if (Array.isArray(obj.players)) {
      rawPlayers = obj.players;
    } else if (Array.isArray(obj.data)) {
      rawPlayers = obj.data;
    } else {
      throw new Error('לא נמצא מערך players בתשובת ה-JSON.');
    }
    rawRules = obj.rules;
    if (typeof obj.generatedAt === 'string') {
      generatedAt = obj.generatedAt;
    }
  }

  const parsedPlayers: Player[] = [];
  let skippedCount = 0;
  let untaggedCount = 0;
  let ignoredLegacyField = false;

  rawPlayers.forEach((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      skippedCount += 1;
      return;
    }
    const { players: expanded, sawLegacyField, untagged } = normalizePlayerRecordToList(
      entry as Record<string, unknown>
    );
    if (sawLegacyField) ignoredLegacyField = true;
    if (expanded.length > 0) {
      parsedPlayers.push(...expanded);
    } else if (untagged) {
      untaggedCount += 1;
    } else {
      skippedCount += 1;
    }
  });

  if (parsedPlayers.length === 0 && declaredTeams.length === 0) {
    throw new Error(
      untaggedCount > 0
        ? 'לא נמצאו שחקנים משויכים לקבוצה בקובץ או בשרת.'
        : 'לא נמצאו שחקנים תקינים בקובץ או בשרת.'
    );
  }

  const { players, duplicatesMergedCount } = deduplicatePlayers(parsedPlayers);

  const taggedCount = players.length;
  const countByTeam = buildCountByTeam(players);

  // Deduplicate real (tagged) teams by exact trimmed string
  const teamsFound: string[] = [];
  const seenTeams = new Set<string>();
  for (const t of [...declaredTeams, ...players.flatMap((p) => getPlayerTeams(p))]) {
    const trimmed = t.trim();
    if (!trimmed || trimmed === UNTAGGED_TEAM_BUCKET) continue;
    if (seenTeams.has(trimmed)) continue;
    seenTeams.add(trimmed);
    teamsFound.push(trimmed);
  }

  const resolvedSelectedTeam =
    selectedTeam && teamsFound.includes(selectedTeam) ? selectedTeam : teamsFound[0] || '';

  let warning: string | undefined;
  if (players.length === 0) {
    warning = `השרת החזיר 0 שחקנים (players: [])${sourceSheet ? ` מגיליון "${sourceSheet}"` : ''}. בדוק את שמות העמודות או לוגיקת הסינון ב-Apps Script.`;
  } else if (teamsFound.length === 1 && taggedCount >= 10) {
    warning = `כל ${taggedCount} השחקנים המשויכים נמצאים תחת קבוצה אחת בלבד ("${teamsFound[0]}"). אם בגיליון ישנן כמה קבוצות, בדוק מיפוי עמודות הקבוצה ב-Apps Script.`;
  }

  return {
    payload: {
      ok: true,
      sourceSheet,
      selectedTeam: resolvedSelectedTeam,
      teams: teamsFound,
      players,
      rules: normalizeRules(rawRules),
      generatedAt: generatedAt || new Date().toISOString(),
    },
    report: {
      sourceLabel,
      sourceSheet,
      loadedCount: players.length,
      rawReceivedCount: rawPlayers.length,
      totalPlayersFromSheet: rawPlayers.length,
      taggedCount,
      untaggedCount,
      duplicatesMergedCount,
      skippedCount,
      ignoredLegacyField,
      teamsFound,
      countByTeam,
      serverSelectedTeam: selectedTeam || undefined,
      warning,
    },
  };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCsvToPayload(
  csvText: string,
  sourceLabel: string,
  currentRules: RulesPayload
): { payload: AppsScriptPayload; report: ImportReport } {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('קובץ ה-CSV ריק או שאינו מכיל שורת כותרות ושחקנים.');
  }

  const headerLine = lines[0];
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount >= semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const headers = parseCsvLine(headerLine, delimiter).map((h) => h.trim());
  const ignoredLegacyField = headers.some((h) => h === LEGACY_CALC_FIELD);

  const TEAM_COLUMN_NAMES = ['לאומית א', 'לאומית ב ותיקים', 'לאומית ב צעירים'];
  const presentTeamCols = headers.filter((h) => TEAM_COLUMN_NAMES.includes(h));

  const parsedPlayers: Player[] = [];
  let skippedCount = 0;
  let untaggedCount = 0;
  let totalRows = 0;

  for (let i = 1; i < lines.length; i += 1) {
    totalRows += 1;
    const cells = parseCsvLine(lines[i], delimiter);
    const rowObj: Record<string, unknown> = {};
    headers.forEach((header, colIdx) => {
      if (!header || header === LEGACY_CALC_FIELD) return;
      rowObj[header] = cells[colIdx] ?? '';
    });

    if (presentTeamCols.length > 0 && !rowObj.team && !rowObj['קבוצה']) {
      const checkedTeams = presentTeamCols.filter((col) => {
        const val = rowObj[col];
        return parseBoolean(val, false) || String(val ?? '').trim().toLowerCase() === 'x';
      });
      if (checkedTeams.length === 0) {
        const { untagged } = normalizePlayerRecordToList({ ...rowObj, team: '' });
        if (untagged) untaggedCount += 1;
        else skippedCount += 1;
      } else {
        const { players: expanded, untagged } = normalizePlayerRecordToList({
          ...rowObj,
          teamsList: checkedTeams,
        });
        if (expanded.length > 0) parsedPlayers.push(...expanded);
        else if (untagged) untaggedCount += 1;
        else skippedCount += 1;
      }
    } else {
      const { players: expanded, untagged } = normalizePlayerRecordToList(rowObj);
      if (expanded.length > 0) parsedPlayers.push(...expanded);
      else if (untagged) untaggedCount += 1;
      else skippedCount += 1;
    }
  }

  if (parsedPlayers.length === 0) {
    throw new Error(
      untaggedCount > 0
        ? 'לא נמצאו שחקנים משויכים לקבוצה בקובץ ה-CSV.'
        : 'לא נמצאו שורות שחקנים תקינות בקובץ ה-CSV.'
    );
  }

  const { players, duplicatesMergedCount } = deduplicatePlayers(parsedPlayers);
  const taggedCount = players.length;
  const countByTeam = buildCountByTeam(players);

  const teamsFound: string[] = [];
  const seenTeams = new Set<string>();
  for (const t of players.flatMap((p) => getPlayerTeams(p))) {
    const trimmed = t.trim();
    if (!trimmed || trimmed === UNTAGGED_TEAM_BUCKET || seenTeams.has(trimmed)) continue;
    seenTeams.add(trimmed);
    teamsFound.push(trimmed);
  }

  return {
    payload: {
      ok: true,
      selectedTeam: teamsFound[0] || '',
      teams: teamsFound,
      players,
      rules: currentRules,
      generatedAt: new Date().toISOString(),
    },
    report: {
      sourceLabel,
      loadedCount: players.length,
      rawReceivedCount: totalRows,
      totalPlayersFromSheet: totalRows,
      taggedCount,
      untaggedCount,
      duplicatesMergedCount,
      skippedCount,
      ignoredLegacyField,
      teamsFound,
      countByTeam,
    },
  };
}

export function buildJsonExport(
  selectedTeam: string,
  players: Player[],
  rules: RulesPayload
): string {
  const payload = {
    ok: true,
    selectedTeam,
    teams: Array.from(new Set(players.flatMap((p) => getPlayerTeams(p)))),
    players: players.map((p) => {
      const playerTeams = getPlayerTeams(p);
      return {
        team: playerTeams[0] ?? '',
        ...(playerTeams.length > 0 ? { teamsList: playerTeams } : {}),
        name: p.name,
        ...(p.jerseyNumber ? { jerseyNumber: p.jerseyNumber } : {}),
        score: p.score,
        discount: p.discount,
        isUnclassified: p.isUnclassified,
        present: p.present,
      };
    }),
    rules,
    generatedAt: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildCsvExport(players: Player[]): string {
  const escape = (val: string | number | boolean) => {
    const str = String(val);
    if (/[",\n;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = ['team', 'name', 'jerseyNumber', 'score', 'discount', 'isUnclassified', 'present'].join(',');
  const rows = players.map((p) =>
    [
      getPlayerTeams(p).join(' / '),
      p.name,
      p.jerseyNumber ?? '',
      p.score,
      p.discount,
      p.isUnclassified,
      p.present,
    ]
      .map(escape)
      .join(',')
  );
  return `\uFEFF${[header, ...rows].join('\n')}`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
