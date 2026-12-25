import { LogligGame } from '../types/basketball';

export interface GoogleCalendarItem {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  accessRole: 'owner' | 'writer' | 'reader' | 'freeBusyReader' | string;
  backgroundColor?: string;
  timeZone?: string;
}

export interface CalendarEventDateTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface GoogleCalendarEventResource {
  id?: string;
  summary: string;
  location?: string;
  description?: string;
  start: CalendarEventDateTime;
  end: CalendarEventDateTime;
  extendedProperties?: {
    private?: Record<string, string>;
  };
  htmlLink?: string;
}

export interface PreparedGameEvent {
  gameKey: string;
  game: LogligGame;
  payload: GoogleCalendarEventResource;
}

export interface CalendarDiffItem {
  action: 'create' | 'update' | 'unchanged';
  gameKey: string;
  summary: string;
  dateLabel: string;
  existingEventId?: string;
  changes: string[];
  payload: GoogleCalendarEventResource;
}

export interface CalendarSyncPlan {
  calendarId: string;
  calendarName: string;
  toCreate: CalendarDiffItem[];
  toUpdate: CalendarDiffItem[];
  unchanged: CalendarDiffItem[];
  skippedNoDate: number;
}

export interface CalendarSyncResult {
  created: number;
  updated: number;
  failed: number;
  errors: string[];
}

export class CalendarAuthError extends Error {
  status: number;
  isInsufficientScope: boolean;

  constructor(message: string, status: number, isInsufficientScope = false) {
    super(message);
    this.name = 'CalendarAuthError';
    this.status = status;
    this.isInsufficientScope = isInsufficientScope;
  }
}

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const APP_MARKER_KEY = 'bhlApp';
const APP_MARKER_VALUE = 'hameshiyot';
const GAME_KEY_FIELD = 'bhlGameKey';
const STORAGE_MAPPING_KEY = 'bhl_google_calendar_team_mappings_v1';

export function loadSavedCalendarMappings(): Record<string, { calendarId: string; summary: string }> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_MAPPING_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, { calendarId: string; summary: string }> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        v &&
        typeof v === 'object' &&
        'calendarId' in v &&
        typeof (v as { calendarId?: unknown }).calendarId === 'string' &&
        'summary' in v &&
        typeof (v as { summary?: unknown }).summary === 'string'
      ) {
        result[k] = {
          calendarId: (v as { calendarId: string }).calendarId,
          summary: (v as { summary: string }).summary,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveCalendarMapping(teamKey: string, calendarId: string, summary: string): void {
  if (typeof window === 'undefined' || !teamKey || !calendarId) return;
  try {
    const current = loadSavedCalendarMappings();
    current[teamKey] = { calendarId, summary };
    window.localStorage.setItem(STORAGE_MAPPING_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota errors
  }
}

function getTodayDateKeyJerusalem(): string {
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

function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const m = (dateStr || '').trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildGameKey(game: LogligGame): string {
  if (game.gameId && game.gameId > 0) {
    return `bhl-game-${game.gameId}`;
  }
  const safeHome = (game.homeTeamName || '').trim().replace(/\s+/g, '_').slice(0, 24);
  const safeGuest = (game.guestTeamName || '').trim().replace(/\s+/g, '_').slice(0, 24);
  const parts = parseDateParts(game.dateStr);
  const datePart = parts ? `${parts.year}${pad2(parts.month)}${pad2(parts.day)}` : game.dateStr.trim();
  return `bhl-${datePart}-${safeHome}-${safeGuest}`;
}

export function isGameUpcoming(game: LogligGame): boolean {
  if (game.isFinished) return false;
  const parts = parseDateParts(game.dateStr);
  if (!parts) return true;
  const gameKey = `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  return gameKey >= getTodayDateKeyJerusalem();
}

export function buildCalendarEventForGame(
  game: LogligGame,
  leagueLabel?: string
): PreparedGameEvent | null {
  const parts = parseDateParts(game.dateStr);
  if (!parts) return null;

  const { year, month, day } = parts;
  const dateIso = `${year}-${pad2(month)}-${pad2(day)}`;
  const tm = (game.timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);

  let start: CalendarEventDateTime;
  let end: CalendarEventDateTime;

  if (tm) {
    const startHour = Number(tm[1]);
    const startMin = Number(tm[2]);
    const endDate = new Date(year, month - 1, day, startHour, startMin + 90);
    start = {
      dateTime: `${dateIso}T${pad2(startHour)}:${pad2(startMin)}:00`,
      timeZone: 'Asia/Jerusalem',
    };
    end = {
      dateTime: `${endDate.getFullYear()}-${pad2(endDate.getMonth() + 1)}-${pad2(endDate.getDate())}T${pad2(endDate.getHours())}:${pad2(endDate.getMinutes())}:00`,
      timeZone: 'Asia/Jerusalem',
    };
  } else {
    const next = new Date(year, month - 1, day + 1);
    const nextIso = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-${pad2(next.getDate())}`;
    start = { date: dateIso };
    end = { date: nextIso };
  }

  const leaguePrefix = leagueLabel ? `${leagueLabel} — ` : '';
  const prefix = game.isCup ? '🏆 [גביע] ' : '';
  const side = game.isHome ? 'משחק בית' : 'משחק חוץ';
  const scoreText =
    game.isFinished && game.homeScore !== null && game.guestScore !== null
      ? ` (${game.homeScore} - ${game.guestScore})`
      : '';
  const summary = `${leaguePrefix}${prefix}${side}: ${game.homeTeamName} נגד ${game.guestTeamName}${scoreText}`;
  const location = [game.venue, game.address].filter(Boolean).join(', ');

  const descLines: string[] = [
    `${side} — ${game.isCup ? game.competitionName || 'גביע המדינה' : game.stage}`,
    `קבוצה מארחת: ${game.homeTeamName}`,
    `קבוצה אורחת: ${game.guestTeamName}`,
    game.timeStr ? `שעת משחק: ${game.timeStr}` : 'שעת משחק: טרם נקבעה שעה סופית',
  ];
  if (location) {
    descLines.push(`אולם: ${location}`);
  }
  if (game.wazeQuery) {
    descLines.push(
      `ניווט Waze: https://waze.com/ul?q=${encodeURIComponent(game.wazeQuery)}&navigate=yes`
    );
  }
  if (game.isFinished && game.homeScore !== null && game.guestScore !== null) {
    descLines.push(`תוצאה סופית: ${game.homeScore} - ${game.guestScore}`);
  }
  descLines.push('סונכרן מאפליקציית חמישיות');

  const gameKey = buildGameKey(game);
  const payload: GoogleCalendarEventResource = {
    summary,
    description: descLines.join('\n'),
    start,
    end,
    extendedProperties: {
      private: {
        [APP_MARKER_KEY]: APP_MARKER_VALUE,
        [GAME_KEY_FIELD]: gameKey,
      },
    },
  };
  if (location) {
    payload.location = location;
  }

  return { gameKey, game, payload };
}

function normalizeStartKey(dt?: CalendarEventDateTime): string {
  if (!dt) return '';
  if (dt.date) return `date:${dt.date}`;
  if (!dt.dateTime) return '';
  // If no offset is attached (local wall clock in Asia/Jerusalem), return YYYY-MM-DDTHH:mm
  const raw = dt.dateTime.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  if (!hasOffset) {
    return `dt:${raw.slice(0, 16)}`;
  }
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return `dt:${raw.slice(0, 16)}`;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(ms));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return `dt:${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  } catch {
    return `dt:${raw.slice(0, 16)}`;
  }
}

async function calendarFetch(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(`${CALENDAR_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new CalendarAuthError(
      'פג תוקף ההתחברות ל-Google. יש להתחבר מחדש כדי לגשת ליומנים.',
      401,
      false
    );
  }
  if (res.status === 403) {
    const bodyText = await res.text().catch(() => '');
    const insufficient =
      bodyText.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
      bodyText.includes('insufficientPermissions') ||
      bodyText.includes('insufficient authentication scopes');
    if (insufficient) {
      throw new CalendarAuthError(
        'חסרה הרשאת גישה ל-Google Calendar בחיבור הנוכחי. לחץ ״התחבר מחדש ואשר הרשאת יומן״.',
        403,
        true
      );
    }
    throw new Error('אין הרשאה לערוך את היומן הנבחר או שגיאת גישה מול Google Calendar.');
  }

  return res;
}

export async function listWritableGoogleCalendars(
  accessToken: string
): Promise<GoogleCalendarItem[]> {
  const items: GoogleCalendarItem[] = [];
  let pageToken = '';

  do {
    const qs = new URLSearchParams({
      minAccessRole: 'writer',
      showHidden: 'false',
      maxResults: '250',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const res = await calendarFetch(accessToken, `/users/me/calendarList?${qs.toString()}`);
    if (!res.ok) {
      throw new Error(`לא ניתן לטעון את רשימת היומנים מ-Google (${res.status}).`);
    }
    const data = (await res.json()) as {
      items?: GoogleCalendarItem[];
      nextPageToken?: string;
    };
    if (Array.isArray(data.items)) {
      for (const cal of data.items) {
        if (cal.id && (cal.accessRole === 'owner' || cal.accessRole === 'writer')) {
          items.push(cal);
        }
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return items.sort((a, b) => {
    if (a.primary && !b.primary) return -1;
    if (!a.primary && b.primary) return 1;
    return (a.summary || '').localeCompare(b.summary || '', 'he');
  });
}

async function listExistingAppEvents(
  accessToken: string,
  calendarId: string
): Promise<Map<string, GoogleCalendarEventResource>> {
  const byGameKey = new Map<string, GoogleCalendarEventResource>();
  let pageToken = '';

  do {
    const qs = new URLSearchParams({
      privateExtendedProperty: `${APP_MARKER_KEY}=${APP_MARKER_VALUE}`,
      singleEvents: 'false',
      showDeleted: 'false',
      maxResults: '250',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const res = await calendarFetch(
      accessToken,
      `/calendars/${encodeURIComponent(calendarId)}/events?${qs.toString()}`
    );
    if (!res.ok) {
      throw new Error(`לא ניתן לקרוא אירועים קיימים מהיומן (${res.status}).`);
    }
    const data = (await res.json()) as {
      items?: GoogleCalendarEventResource[];
      nextPageToken?: string;
    };
    if (Array.isArray(data.items)) {
      for (const ev of data.items) {
        const key = ev.extendedProperties?.private?.[GAME_KEY_FIELD];
        if (key && ev.id) {
          byGameKey.set(key, ev);
        }
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return byGameKey;
}

export async function buildCalendarSyncPlan(
  accessToken: string,
  calendarId: string,
  calendarName: string,
  games: LogligGame[],
  scope: 'upcoming' | 'all',
  leagueLabel?: string
): Promise<CalendarSyncPlan> {
  const filteredGames = scope === 'upcoming' ? games.filter(isGameUpcoming) : games;
  const existingByKey = await listExistingAppEvents(accessToken, calendarId);

  const toCreate: CalendarDiffItem[] = [];
  const toUpdate: CalendarDiffItem[] = [];
  const unchanged: CalendarDiffItem[] = [];
  let skippedNoDate = 0;

  for (const game of filteredGames) {
    const prepared = buildCalendarEventForGame(game, leagueLabel);
    if (!prepared) {
      skippedNoDate += 1;
      continue;
    }

    const dateLabel = [
      game.dayOfWeekHe ? `${game.dayOfWeekHe}` : '',
      game.dateStr,
      game.timeStr ? `· ${game.timeStr}` : '(ללא שעה)',
    ]
      .filter(Boolean)
      .join(' ');

    const existing = existingByKey.get(prepared.gameKey);
    if (!existing || !existing.id) {
      toCreate.push({
        action: 'create',
        gameKey: prepared.gameKey,
        summary: prepared.payload.summary,
        dateLabel,
        changes: ['אירוע חדש'],
        payload: prepared.payload,
      });
      continue;
    }

    const changes: string[] = [];
    if ((existing.summary || '').trim() !== prepared.payload.summary.trim()) {
      changes.push('כותרת / תוצאה');
    }
    if (
      normalizeStartKey(existing.start) !== normalizeStartKey(prepared.payload.start) ||
      normalizeStartKey(existing.end) !== normalizeStartKey(prepared.payload.end)
    ) {
      changes.push('תאריך / שעה');
    }
    if ((existing.location || '').trim() !== (prepared.payload.location || '').trim()) {
      changes.push('אולם / כתובת');
    }
    if ((existing.description || '').trim() !== (prepared.payload.description || '').trim()) {
      changes.push('פרטים / קישור Waze');
    }

    if (changes.length > 0) {
      toUpdate.push({
        action: 'update',
        gameKey: prepared.gameKey,
        summary: prepared.payload.summary,
        dateLabel,
        existingEventId: existing.id,
        changes,
        payload: prepared.payload,
      });
    } else {
      unchanged.push({
        action: 'unchanged',
        gameKey: prepared.gameKey,
        summary: prepared.payload.summary,
        dateLabel,
        existingEventId: existing.id,
        changes: [],
        payload: prepared.payload,
      });
    }
  }

  return {
    calendarId,
    calendarName,
    toCreate,
    toUpdate,
    unchanged,
    skippedNoDate,
  };
}

export async function executeCalendarSyncPlan(
  accessToken: string,
  plan: CalendarSyncPlan,
  onProgress?: (done: number, total: number) => void
): Promise<CalendarSyncResult> {
  const operations = [...plan.toCreate, ...plan.toUpdate];
  const total = operations.length;
  let done = 0;
  let created = 0;
  let updated = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const item of operations) {
    try {
      if (item.action === 'create') {
        const res = await calendarFetch(
          accessToken,
          `/calendars/${encodeURIComponent(plan.calendarId)}/events`,
          {
            method: 'POST',
            body: JSON.stringify(item.payload),
          }
        );
        if (!res.ok) {
          throw new Error(`שגיאה ${res.status} ביצירת "${item.summary}"`);
        }
        created += 1;
      } else if (item.action === 'update' && item.existingEventId) {
        const res = await calendarFetch(
          accessToken,
          `/calendars/${encodeURIComponent(plan.calendarId)}/events/${encodeURIComponent(item.existingEventId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(item.payload),
          }
        );
        if (!res.ok) {
          throw new Error(`שגיאה ${res.status} בעדכון "${item.summary}"`);
        }
        updated += 1;
      }
    } catch (err) {
      if (err instanceof CalendarAuthError) {
        throw err;
      }
      failed += 1;
      errors.push(err instanceof Error ? err.message : `שגיאה בסנכרון "${item.summary}"`);
    } finally {
      done += 1;
      onProgress?.(done, total);
    }
  }

  return { created, updated, failed, errors };
}
