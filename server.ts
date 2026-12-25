import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Data directory confined to workspace root
const DATA_DIR = path.resolve(process.cwd(), '.data');
const AUTH_FILE = path.resolve(DATA_DIR, 'app-auth.json');
const SETTINGS_AUTH_FILE = path.resolve(DATA_DIR, 'settings-auth.json');
const STATS_FILE = path.resolve(DATA_DIR, 'stats-games.json');
const STATS_SHEET_CONFIG_FILE = path.resolve(DATA_DIR, 'stats-sheet-config.json');
const SHEET_USERS_FILE = path.resolve(DATA_DIR, 'sheet-users.json');
const LOCAL_USERS_FILE = path.resolve(DATA_DIR, 'local-users.json');
const UI_SETTINGS_FILE = path.resolve(DATA_DIR, 'ui-settings.json');
const DEFAULT_STATS_SPREADSHEET_ID = '1MxQFw4Lsa81fMh2ixfcTJ17dh_gOV9pTFrE_C8MjhtE';
const DEFAULT_STATS_SPREADSHEET_TITLE = 'סטטיסטיקת משחקים — כדורסל בית הלוחם ירושלים';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SESSION_COOKIE_NAME = 'bhl_session';
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 10;

interface StoredCredential {
  salt: string;
  hash: string;
  updatedAt: string;
}

type UserRole = 'admin' | 'coach' | 'viewer';

interface SessionUser {
  email: string;
  username?: string;
  name: string;
  picture: string;
  role: UserRole;
  assignedTeams: string[];
  authSource?: 'google' | 'local' | 'env' | 'setup' | 'demo';
  isDemo?: boolean;
}

interface SessionEntry {
  expiresAt: number;
  user: SessionUser;
}

const INITIAL_ADMIN_EMAIL = 'hiprex@gmail.com';

const sessions = new Map<string, SessionEntry>();
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

const FIREBASE_CONFIG_FILE = path.resolve(process.cwd(), 'firebase-applet-config.json');

function readFirebaseOAuthClientId(): string {
  try {
    if (!fs.existsSync(FIREBASE_CONFIG_FILE)) return '';
    const raw = fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { oAuthClientId?: unknown };
    const candidate =
      typeof parsed?.oAuthClientId === 'string'
        ? parsed.oAuthClientId.trim().replace(/^["']|["']$/g, '').trim()
        : '';
    return isValidGoogleOAuthClientId(candidate) ? candidate : '';
  } catch {
    return '';
  }
}

function getRawGoogleOAuthClientId(): string {
  const raw = (process.env.GOOGLE_OAUTH_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  return raw.replace(/^["']|["']$/g, '').trim();
}

function isValidGoogleOAuthClientId(clientId: string): boolean {
  return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/i.test(clientId.trim());
}

function getValidGoogleOAuthClientIds(): Set<string> {
  const ids = new Set<string>();
  const envId = getRawGoogleOAuthClientId();
  if (isValidGoogleOAuthClientId(envId)) {
    ids.add(envId);
  }
  const firebaseClientId = readFirebaseOAuthClientId();
  if (firebaseClientId) {
    ids.add(firebaseClientId);
  }
  return ids;
}

function getGoogleOAuthClientId(): string {
  const envId = getRawGoogleOAuthClientId();
  if (isValidGoogleOAuthClientId(envId)) return envId;
  return readFirebaseOAuthClientId();
}

function getGoogleOAuthConfigError(): string | null {
  if (getGoogleOAuthClientId()) return null;
  const raw = getRawGoogleOAuthClientId();
  if (!raw) return null;
  if (isValidGoogleOAuthClientId(raw)) return null;
  if (raw.includes('@')) {
    return 'המשתנה GOOGLE_OAUTH_CLIENT_ID מכיל כתובת אימייל במקום מזהה לקוח OAuth. יש להזין מזהה OAuth 2.0 Web Client ID (מסתיים ב-.apps.googleusercontent.com), ואת כתובת האימייל להזין במשתנה ALLOWED_ADMIN_EMAILS.';
  }
  return 'המשתנה GOOGLE_OAUTH_CLIENT_ID אינו בפורמט תקין של Google OAuth Web Client ID (אמור להסתיים ב-.apps.googleusercontent.com).';
}

function hashEmail(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

function isBootstrapAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  const envAdmins = (process.env.ALLOWED_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const adminSet = new Set<string>([INITIAL_ADMIN_EMAIL, ...envAdmins]);
  return adminSet.has(normalized);
}

interface StoredSheetUser {
  email: string;
  name: string;
  picture?: string;
  role: UserRole;
  status: 'approved' | 'pending' | 'rejected';
  assignedTeams: string[];
  note?: string;
  createdAt: string;
  updatedAt: string;
}

function readStoredSheetUsers(): StoredSheetUser[] {
  try {
    ensureStoragePathSafe(SHEET_USERS_FILE);
    if (!fs.existsSync(SHEET_USERS_FILE)) return [];
    const raw = fs.readFileSync(SHEET_USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredSheetUser[]) : [];
  } catch {
    return [];
  }
}

function writeStoredSheetUsers(users: StoredSheetUser[]): void {
  ensureStoragePathSafe(SHEET_USERS_FILE);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmpFile = path.resolve(DATA_DIR, `.users.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp users path');
  }
  // Admin is built-in and not stored in the sheet ("מלבד האדמין")
  const sanitized = users.filter((u) => u.email.trim().toLowerCase() !== INITIAL_ADMIN_EMAIL);
  fs.writeFileSync(tmpFile, JSON.stringify(sanitized, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, SHEET_USERS_FILE);
}

function upsertPendingSheetUser(identity: {
  email: string;
  name?: string;
  picture?: string;
}): StoredSheetUser {
  const users = readStoredSheetUsers();
  const email = identity.email.trim().toLowerCase();
  const existingIdx = users.findIndex((u) => u.email.trim().toLowerCase() === email);
  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const existing = users[existingIdx];
    const updated: StoredSheetUser = {
      ...existing,
      name: identity.name || existing.name,
      picture: identity.picture || existing.picture,
      updatedAt: now,
    };
    users[existingIdx] = updated;
    writeStoredSheetUsers(users);
    return updated;
  }

  const created: StoredSheetUser = {
    email,
    name: identity.name || '',
    picture: identity.picture || '',
    role: 'viewer',
    status: 'pending',
    assignedTeams: [],
    createdAt: now,
    updatedAt: now,
  };
  users.push(created);
  writeStoredSheetUsers(users);
  return created;
}

function userCanAccessTeam(user: SessionUser, teamName: string): boolean {
  if (user.role === 'admin') return true;
  if (!user.assignedTeams || user.assignedTeams.length === 0) return true;
  const target = teamName.trim();
  return user.assignedTeams.some((t) => t.trim() === target);
}

interface VerifiedGoogleIdentity {
  email: string;
  name: string;
  picture: string;
}

async function verifyGoogleAccessToken(accessToken: string): Promise<VerifiedGoogleIdentity> {
  const validClientIds = getValidGoogleOAuthClientIds();
  if (validClientIds.size === 0) {
    throw new Error('Google OAuth client ID is not configured on the server.');
  }
  const tokenInfoUrl = `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`;
  const infoRes = await fetch(tokenInfoUrl, { method: 'GET' });
  if (!infoRes.ok) {
    throw new Error('Invalid or expired Google access token');
  }
  const info = (await infoRes.json()) as {
    aud?: unknown;
    azp?: unknown;
    expires_in?: unknown;
  };
  const aud = typeof info.aud === 'string' ? info.aud.trim() : '';
  const azp = typeof info.azp === 'string' ? info.azp.trim() : '';
  if (!validClientIds.has(aud) && !validClientIds.has(azp)) {
    throw new Error('Google token client mismatch');
  }
  const expiresIn = Number(info.expires_in);
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error('Expired Google token');
  }

  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!profileRes.ok) {
    throw new Error('Failed to fetch Google user profile');
  }
  const profile = (await profileRes.json()) as {
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
    picture?: unknown;
  };

  if (profile.email_verified !== true || typeof profile.email !== 'string' || !profile.email.trim()) {
    throw new Error('Email not verified');
  }

  const rawPicture = typeof profile.picture === 'string' ? profile.picture.trim() : '';
  const safePicture = rawPicture.startsWith('https://') ? rawPicture : '';

  return {
    email: profile.email.trim().toLowerCase(),
    name: typeof profile.name === 'string' ? profile.name.trim().slice(0, 120) : '',
    picture: safePicture,
  };
}

function ensureStoragePathSafe(filePath: string): void {
  if (!filePath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid auth storage path');
  }
}

function getEnvPassword(): string {
  return (process.env.ADMIN_ACCESS_PASSWORD || process.env.APP_ACCESS_PASSWORD || '').trim();
}

function getSettingsEnvPassword(): string {
  return (process.env.SETTINGS_ACCESS_PASSWORD || '').trim();
}

function getDemoEnvPassword(): string {
  return (process.env.DEMO_ACCESS_PASSWORD || '').trim();
}

function isDemoSession(user: SessionUser | null | undefined): boolean {
  return Boolean(user && (user.isDemo || user.authSource === 'demo'));
}

function readStoredCredentialFrom(filePath: string): StoredCredential | null {
  try {
    ensureStoragePathSafe(filePath);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredential>;
    if (
      typeof parsed.salt === 'string' &&
      parsed.salt.length > 0 &&
      typeof parsed.hash === 'string' &&
      parsed.hash.length > 0
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredCredentialTo(filePath: string, password: string): void {
  ensureStoragePathSafe(filePath);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  const payload: StoredCredential = {
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };
  const tmpFile = path.resolve(DATA_DIR, `.auth.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp auth path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, filePath);
}

function verifyAgainstEnv(candidate: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function verifyAgainstStored(candidate: string, stored: StoredCredential): boolean {
  try {
    const derived = crypto.scryptSync(candidate, stored.salt, 64);
    const expected = Buffer.from(stored.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function getAuthState(): { configured: boolean; source: 'env' | 'setup' | 'none' } {
  if (getEnvPassword().length > 0) {
    return { configured: true, source: 'env' };
  }
  if (readStoredCredentialFrom(AUTH_FILE) !== null) {
    return { configured: true, source: 'setup' };
  }
  return { configured: false, source: 'none' };
}

function verifyPassword(candidate: string): boolean {
  const envPass = getEnvPassword();
  if (envPass.length > 0) {
    return verifyAgainstEnv(candidate, envPass);
  }
  const stored = readStoredCredentialFrom(AUTH_FILE);
  if (!stored) return false;
  return verifyAgainstStored(candidate, stored);
}

function getSettingsAuthState(): { configured: boolean; source: 'env' | 'setup' | 'none' } {
  if (getSettingsEnvPassword().length > 0) {
    return { configured: true, source: 'env' };
  }
  if (readStoredCredentialFrom(SETTINGS_AUTH_FILE) !== null) {
    return { configured: true, source: 'setup' };
  }
  return { configured: false, source: 'none' };
}

function verifySettingsPassword(candidate: string): boolean {
  const envPass = getSettingsEnvPassword();
  if (envPass.length > 0) {
    return verifyAgainstEnv(candidate, envPass);
  }
  const stored = readStoredCredentialFrom(SETTINGS_AUTH_FILE);
  if (!stored) return false;
  return verifyAgainstStored(candidate, stored);
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) {
      sessions.delete(token);
    }
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function extractCookieToken(req: Request): string {
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader !== 'string' || !cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  return typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly`;
  const attrs = isHttpsRequest(req)
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
  res.append('Set-Cookie', attrs);
}

function clearSessionCookie(req: Request, res: Response): void {
  const base = `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly`;
  const attrs = isHttpsRequest(req)
    ? `${base}; Secure; SameSite=None; Partitioned`
    : `${base}; SameSite=Lax`;
  res.append('Set-Cookie', attrs);
}

function isSameOriginMutation(req: Request): boolean {
  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && expectedHost) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  return req.get('x-requested-with') === 'XMLHttpRequest';
}

function getValidSessionUser(token: string): SessionUser | null {
  if (!token) return null;
  pruneExpiredSessions();
  const entry = sessions.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return entry.user;
}

function isTokenValid(token: string): boolean {
  return getValidSessionUser(token) !== null;
}

function issueSession(user: SessionUser): { token: string; expiresAt: number } {
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, { expiresAt, user });
  return { token, expiresAt };
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry) return false;
  if (entry.resetAt <= now) {
    failedAttempts.delete(ip);
    return false;
  }
  return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    failedAttempts.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearFailedAttempts(ip: string): void {
  failedAttempts.delete(ip);
}

function isValidNewPassword(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.trim().length >= 4 &&
    val.length >= 4 &&
    val.length <= 128
  );
}

function parsePositiveIntParam(val: unknown, fallback?: number): number | null {
  if (val === undefined || val === null || val === '') {
    return fallback ?? null;
  }
  const str = String(val).trim();
  if (!/^\d{1,10}$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? String.fromCharCode(n) : '';
    });
}

function stripHtmlText(html: string | undefined): string {
  if (!html) return '';
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const HEBREW_DAYS = ['יום א׳', 'יום ב׳', 'יום ג׳', 'יום ד׳', 'יום ה׳', 'יום ו׳', 'שבת'];

function parseLogligDateTime(raw: string): {
  dateStr: string;
  timeStr: string;
  isoTimestamp: number | null;
  dayOfWeekHe: string;
} {
  const cleaned = stripHtmlText(raw);
  const match = cleaned.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{2}))?/);
  if (!match) {
    return { dateStr: cleaned, timeStr: '', isoTimestamp: null, dayOfWeekHe: '' };
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const timePart = match[4] || '';
  const [hourStr, minStr] = timePart ? timePart.split(':') : ['0', '0'];
  const dateStr = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  const utcCheck = new Date(Date.UTC(year, month - 1, day, Number(hourStr), Number(minStr)));
  const isoTimestamp = Number.isNaN(utcCheck.getTime()) ? null : utcCheck.getTime();
  const dayOfWeekHe = isoTimestamp !== null ? HEBREW_DAYS[utcCheck.getUTCDay()] ?? '' : '';
  return { dateStr, timeStr: timePart, isoTimestamp, dayOfWeekHe };
}

interface ParsedLogligStandingRow {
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

function parseLogligStandingsTable(html: string): ParsedLogligStandingRow[] {
  const rowMatches = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
  const rows: ParsedLogligStandingRow[] = [];
  const seenTeamIds = new Set<number>();

  for (const rowHtml of rowMatches) {
    const teamMatch = rowHtml.match(/TeamSchedulesLink\/(\d+)[^>]*>([\s\S]*?)<\/a>/i);
    if (!teamMatch) continue;
    const teamId = Number(teamMatch[1]);
    if (!Number.isFinite(teamId) || teamId <= 0 || seenTeamIds.has(teamId)) continue;

    const cells = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
    if (cells.length < 9) continue;

    seenTeamIds.add(teamId);
    rows.push({
      rank: Number(stripHtmlText(cells[0])) || rows.length + 1,
      teamId,
      teamName: stripHtmlText(teamMatch[2]),
      games: Number(stripHtmlText(cells[2])) || 0,
      wins: Number(stripHtmlText(cells[3])) || 0,
      losses: Number(stripHtmlText(cells[4])) || 0,
      technicalLosses: Number(stripHtmlText(cells[5])) || 0,
      basketRatio: stripHtmlText(cells[6]),
      diff: Number(stripHtmlText(cells[7])) || 0,
      points: Number(stripHtmlText(cells[8])) || 0,
    });
  }

  return rows;
}

function parseLogligStanding(html: string, targetTeamId: number) {
  return parseLogligStandingsTable(html).find((r) => r.teamId === targetTeamId) ?? null;
}

function formatCupStageLabel(rawStage: string): string {
  const cleaned = rawStage
    .replace(/Quarter\s*finals?/i, 'רבע גמר')
    .replace(/Semi\s*finals?/i, 'חצי גמר')
    .replace(/Finals?/i, 'גמר')
    .replace(/\s*\(\d+\s*-\s*\d+\)\s*/g, ' ')
    .replace(/^שלב\s+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || rawStage;
}

function extractLogligAllCompetitions(
  html: string
): Array<{ leagueId: number; name: string; isCup: boolean; isSelected: boolean }> {
  const selectMatch = html.match(/<select[^>]*id="leagueId"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const competitions: Array<{
    leagueId: number;
    name: string;
    isCup: boolean;
    isSelected: boolean;
  }> = [];
  const seen = new Set<number>();
  const optionRegex = /<option([^>]*)value="(\d+)"([^>]*)>([\s\S]*?)<\/option>/gi;
  let match: RegExpExecArray | null;

  while ((match = optionRegex.exec(selectMatch[1])) !== null) {
    const attrs = `${match[1]} ${match[3]}`;
    const compId = Number(match[2]);
    const label = stripHtmlText(match[4]);
    if (!Number.isFinite(compId) || compId <= 0 || seen.has(compId)) continue;
    seen.add(compId);
    const isCup = label.includes('גביע') || /\bcup\b/i.test(label);
    const isSelected = /\bselected\b/i.test(attrs);
    competitions.push({ leagueId: compId, name: label, isCup, isSelected });
  }
  return competitions;
}

function extractLogligCupCompetitions(
  html: string,
  primaryLeagueId: number
): Array<{ leagueId: number; name: string }> {
  return extractLogligAllCompetitions(html)
    .filter((c) => c.leagueId !== primaryLeagueId && c.isCup)
    .map((c) => ({ leagueId: c.leagueId, name: c.name }));
}

function parseLogligSchedules(
  html: string,
  targetTeamId: number,
  options?: {
    leagueId?: number;
    isCup?: boolean;
    competitionName?: string;
  }
) {
  const titleMatch = html.match(/<h3[^>]*>[\s\S]*?<img[^>]*>([\s\S]*?)<\/h3>/i);
  const rawTitle = titleMatch ? stripHtmlText(titleMatch[1]) : '';
  const teamTitle = rawTitle.replace(/\s*-\s*לוח משחקים ותוצאות\s*$/u, '').trim();

  // Extract stage headings alongside res-table blocks
  const blockRegex = /<h4[^>]*>([\s\S]*?)<\/h4>[\s\S]*?<table[^>]*class="[^"]*res-table[^"]*"[^>]*>([\s\S]*?)<\/table>/gi;
  const blocks: Array<{ stage: string; tableHtml: string }> = [];
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRegex.exec(html)) !== null) {
    const rawStage = stripHtmlText(blockMatch[1]) || 'שלב 1';
    blocks.push({
      stage: options?.isCup ? formatCupStageLabel(rawStage) : rawStage,
      tableHtml: blockMatch[2],
    });
  }

  if (blocks.length === 0) {
    const fallbackTable = html.match(/<table[^>]*class="[^"]*res-table[^"]*"[^>]*>([\s\S]*?)<\/table>/i);
    if (fallbackTable) {
      blocks.push({
        stage: options?.isCup ? 'גביע' : 'לוח משחקים',
        tableHtml: fallbackTable[1],
      });
    }
  }

  const games: Array<{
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
  }> = [];

  for (const block of blocks) {
    const rowMatches = block.tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
    for (const rowHtml of rowMatches) {
      const cells = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
      if (cells.length < 10) continue;

      const statusCell = cells[0] ?? '';
      const venueCell = cells[1] ?? '';
      const dateCell = cells[2] ?? '';
      const homeCell = cells[4] ?? '';
      const homeScoreCell = cells[5] ?? '';
      const guestScoreCell = cells[6] ?? '';
      const guestCell = cells[7] ?? '';
      const actionCell = cells[9] ?? '';

      const status = stripHtmlText(statusCell) || 'מתוכנן';
      const isFinished = status.includes('נגמר') || status.includes('הסתיים');

      const venueBtnMatch = venueCell.match(/<a[^>]*AuditoriumSchedules[^>]*>([\s\S]*?)<\/a>/i);
      const wazeMatch = venueCell.match(/<a[^>]*href="[^"]*Directions\?to=([^"&]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const venue = venueBtnMatch ? stripHtmlText(venueBtnMatch[1]) : stripHtmlText(venueCell);
      let wazeQuery = '';
      if (wazeMatch && wazeMatch[1]) {
        try {
          wazeQuery = decodeURIComponent(wazeMatch[1]);
        } catch {
          wazeQuery = wazeMatch[1];
        }
      }
      const address = wazeMatch ? stripHtmlText(wazeMatch[2]) : '';

      const { dateStr, timeStr, isoTimestamp, dayOfWeekHe } = parseLogligDateTime(dateCell);

      const homeLink = homeCell.match(/TeamSchedulesLink\/(\d+)[^>]*>([\s\S]*?)<\/a>/i);
      const guestLink = guestCell.match(/TeamSchedulesLink\/(\d+)[^>]*>([\s\S]*?)<\/a>/i);

      const homeTeamId = homeLink ? Number(homeLink[1]) : null;
      const homeTeamName = homeLink ? stripHtmlText(homeLink[2]) : stripHtmlText(homeCell);
      const guestTeamId = guestLink ? Number(guestLink[1]) : null;
      const guestTeamName = guestLink ? stripHtmlText(guestLink[2]) : stripHtmlText(guestCell);

      const homeScoreText = stripHtmlText(homeScoreCell);
      const guestScoreText = stripHtmlText(guestScoreCell);
      const homeScoreValid = /^\d+$/.test(homeScoreText);
      const guestScoreValid = /^\d+$/.test(guestScoreText);
      const rawHomeScore = homeScoreValid ? Number(homeScoreText) : NaN;
      const rawGuestScore = guestScoreValid ? Number(guestScoreText) : NaN;
      const hasScore =
        isFinished && Number.isFinite(rawHomeScore) && Number.isFinite(rawGuestScore);
      const homeScore = hasScore ? rawHomeScore : null;
      const guestScore = hasScore ? rawGuestScore : null;

      const isHome = homeTeamId === targetTeamId;
      let teamResult: 'W' | 'L' | 'D' | null = null;
      if (homeScore !== null && guestScore !== null) {
        const myScore = isHome ? homeScore : guestScore;
        const oppScore = isHome ? guestScore : homeScore;
        teamResult = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
      }

      const gameLinkMatch = actionCell.match(/GameSet\/(\d+)/i);
      const gameId = gameLinkMatch ? Number(gameLinkMatch[1]) : null;
      const gameLeagueMatch = actionCell.match(/GameSet\/\d+[^"]*leagueId=(\d+)/i);
      const gameLeagueId = gameLeagueMatch
        ? Number(gameLeagueMatch[1])
        : options?.leagueId;

      games.push({
        gameId,
        ...(gameLeagueId ? { leagueId: gameLeagueId } : {}),
        ...(options?.isCup ? { isCup: true } : {}),
        ...(options?.competitionName ? { competitionName: options.competitionName } : {}),
        stage: block.stage,
        status,
        isFinished,
        dateStr,
        timeStr,
        isoTimestamp,
        dayOfWeekHe,
        venue,
        address,
        wazeQuery: wazeQuery || address || venue,
        homeTeamId,
        homeTeamName,
        guestTeamId,
        guestTeamName,
        homeScore,
        guestScore,
        isHome,
        teamResult,
      });
    }
  }

  return { teamTitle, games };
}

type CupBracketRound = 'prelim' | 'qf' | 'sf' | 'final';

interface ParsedCupBracketMatch {
  gameId: number | null;
  round: CupBracketRound;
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

function parseLogligCupBracket(
  html: string,
  cupLeagueId: number,
  cupName: string,
  sourceUrl: string
) {
  const blockRegex = /<h4[^>]*>([\s\S]*?)<\/h4>[\s\S]*?<table[^>]*class="[^"]*res-table[^"]*"[^>]*>([\s\S]*?)<\/table>/gi;
  const rawBlocks: Array<{
    heading: string;
    rows: Array<{
      gameId: number | null;
      groupLabel: string;
      formatLabel: string;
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
    }>;
  }> = [];

  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRegex.exec(html)) !== null) {
    const heading = stripHtmlText(blockMatch[1]);
    const tableHtml = blockMatch[2];
    const rowMatches = tableHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
    const parsedRows = [];

    for (const rowHtml of rowMatches) {
      const cells = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
      if (cells.length < 11) continue;

      const status = stripHtmlText(cells[0]) || 'מתוכנן';
      const isFinished = status.includes('נגמר') || status.includes('הסתיים');

      const venueBtnMatch = cells[1].match(/<a[^>]*AuditoriumSchedules[^>]*>([\s\S]*?)<\/a>/i);
      const venue = venueBtnMatch ? stripHtmlText(venueBtnMatch[1]) : stripHtmlText(cells[1]);
      const groupLabel = stripHtmlText(cells[2]);
      const formatLabel = stripHtmlText(cells[4]);
      const { dateStr, timeStr, isoTimestamp, dayOfWeekHe } = parseLogligDateTime(cells[5]);

      const homeLink = cells[7].match(/TeamSchedulesLink\/(\d+)[^>]*>([\s\S]*?)<\/a>/i);
      const guestLink = cells[10].match(/TeamSchedulesLink\/(\d+)[^>]*>([\s\S]*?)<\/a>/i);
      const homeTeamId = homeLink ? Number(homeLink[1]) : null;
      const homeTeamName = homeLink ? stripHtmlText(homeLink[2]) : stripHtmlText(cells[7]);
      const guestTeamId = guestLink ? Number(guestLink[1]) : null;
      const guestTeamName = guestLink ? stripHtmlText(guestLink[2]) : stripHtmlText(cells[10]);

      const hsText = stripHtmlText(cells[8]);
      const gsText = stripHtmlText(cells[9]);
      const hsValid = /^\d+$/.test(hsText);
      const gsValid = /^\d+$/.test(gsText);
      const rawHs = hsValid ? Number(hsText) : NaN;
      const rawGs = gsValid ? Number(gsText) : NaN;
      const hasScore = isFinished && Number.isFinite(rawHs) && Number.isFinite(rawGs);
      const homeScore = hasScore ? rawHs : null;
      const guestScore = hasScore ? rawGs : null;
      let winnerSide: 'home' | 'guest' | null = null;
      if (homeScore !== null && guestScore !== null && homeScore !== guestScore) {
        winnerSide = homeScore > guestScore ? 'home' : 'guest';
      }

      const actionCell = cells[12] ?? '';
      const gameLinkMatch = actionCell.match(/GameSet\/(\d+)/i);
      const gameId = gameLinkMatch ? Number(gameLinkMatch[1]) : null;

      if (!homeTeamName && !guestTeamName) continue;

      parsedRows.push({
        gameId,
        groupLabel,
        formatLabel,
        status,
        isFinished,
        dateStr,
        timeStr,
        isoTimestamp,
        dayOfWeekHe,
        venue,
        homeTeamId,
        homeTeamName,
        guestTeamId,
        guestTeamName,
        homeScore,
        guestScore,
        winnerSide,
      });
    }

    if (parsedRows.length > 0) {
      rawBlocks.push({ heading, rows: parsedRows });
    }
  }

  const hasEightTeamBracket = rawBlocks.some((b) =>
    b.heading.includes('רבע') || b.rows.some((r) => r.formatLabel.includes('8'))
  );

  const roundCounts: Record<CupBracketRound, number> = {
    prelim: 0,
    qf: 0,
    sf: 0,
    final: 0,
  };
  const roundLabelPrefix: Record<CupBracketRound, string> = {
    prelim: 'מוקדמות',
    qf: 'רבע גמר',
    sf: 'חצי גמר',
    final: 'גמר',
  };

  const seenGameIds = new Set<number>();
  const matches: ParsedCupBracketMatch[] = [];

  for (const block of rawBlocks) {
    for (const row of block.rows) {
      if (row.gameId && seenGameIds.has(row.gameId)) continue;
      if (row.gameId) seenGameIds.add(row.gameId);

      let round: CupBracketRound = 'qf';
      if (
        row.groupLabel.includes('מוקדמות') ||
        (hasEightTeamBracket && row.formatLabel.includes('4') && !block.heading.includes('רבע'))
      ) {
        round = 'prelim';
      } else if (block.heading.includes('רבע') || row.formatLabel.includes('8')) {
        round = 'qf';
      } else if (block.heading.includes('חצי')) {
        round = 'sf';
      } else if (block.heading.includes('גמר')) {
        round = 'final';
      }

      roundCounts[round] += 1;
      const idx = roundCounts[round];
      const roundLabel =
        round === 'final' ? 'גמר' : `${roundLabelPrefix[round]} ${idx}`;

      matches.push({
        gameId: row.gameId,
        round,
        roundLabel,
        status: row.status,
        isFinished: row.isFinished,
        dateStr: row.dateStr,
        timeStr: row.timeStr,
        isoTimestamp: row.isoTimestamp,
        dayOfWeekHe: row.dayOfWeekHe,
        venue: row.venue,
        homeTeamId: row.homeTeamId,
        homeTeamName: row.homeTeamName,
        guestTeamId: row.guestTeamId,
        guestTeamName: row.guestTeamName,
        homeScore: row.homeScore,
        guestScore: row.guestScore,
        winnerSide: row.winnerSide,
      });
    }
  }

  return {
    cupLeagueId,
    cupName,
    sourceUrl,
    matches,
  };
}

function parseLogligBoxScoreTable(tableHtml: string) {
  const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const bodyHtml = tbodyMatch ? tbodyMatch[1] : tableHtml;
  const rows = bodyHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
  const players: Array<{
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
  }> = [];

  for (const rowHtml of rows) {
    const cells = rowHtml.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
    if (cells.length < 24) continue;
    const name = stripHtmlText(cells[0]);
    if (!name || name === 'סה"כ' || name === 'Total') continue;

    const fgm = Number(stripHtmlText(cells[2])) || 0;
    const fga = Number(stripHtmlText(cells[3])) || 0;
    const tpm = Number(stripHtmlText(cells[5])) || 0;
    const tpa = Number(stripHtmlText(cells[6])) || 0;
    const ftm = Number(stripHtmlText(cells[8])) || 0;
    const fta = Number(stripHtmlText(cells[9])) || 0;

    players.push({
      name,
      min: stripHtmlText(cells[1]) || '—',
      fg: `${fgm}/${fga}`,
      threePt: `${tpm}/${tpa}`,
      ft: `${ftm}/${fta}`,
      reb: Number(stripHtmlText(cells[13])) || 0,
      ast: Number(stripHtmlText(cells[14])) || 0,
      stl: Number(stripHtmlText(cells[15])) || 0,
      pf: Number(stripHtmlText(cells[21])) || 0,
      pts: Number(stripHtmlText(cells[22])) || 0,
      eff: Number(stripHtmlText(cells[23])) || 0,
    });
  }

  return players;
}

function parseLogligGameDetail(html: string, gameId: number) {
  const statusMatch = html.match(/class="label[^"]*status[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const status = statusMatch ? stripHtmlText(statusMatch[1]) : '';

  const dateMatch = html.match(/id="GameDate"[^>]*>([\s\S]*?)<\/span>/i);
  const dateStr = dateMatch ? stripHtmlText(dateMatch[1]) : '';

  const venueMatch = html.match(/id="GameAuditorium"[^>]*>([\s\S]*?)<\/span>/i);
  const venue = venueMatch ? stripHtmlText(venueMatch[1]) : '';

  const teamNames = Array.from(
    html.matchAll(/class="[^"]*text-team-name[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)
  ).map((m) => stripHtmlText(m[1]));

  const scoreMatches = Array.from(
    html.matchAll(/<span class="score">\s*<b>([\s\S]*?)<\/b>\s*<\/span>/gi)
  ).map((m) => stripHtmlText(m[1]));
  const homeRawScore = scoreMatches[0] ?? '';
  const guestRawScore = scoreMatches[2] ?? '';
  const homeScoreVal = /^\d+$/.test(homeRawScore) ? Number(homeRawScore) : NaN;
  const guestScoreVal = /^\d+$/.test(guestRawScore) ? Number(guestRawScore) : NaN;

  const tables = html.match(/<table[^>]*>[\s\S]*?<\/table>/gi) || [];
  const quarterTable = tables.find((t) => /quarter-scores/i.test(t));
  const quarters: Array<{ quarter: string; home: number; guest: number }> = [];
  if (quarterTable) {
    const qRows = quarterTable.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
    for (const qRow of qRows) {
      const cells = qRow.match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
      if (cells.length >= 4) {
        const qLabel = stripHtmlText(cells[0]);
        const hRaw = stripHtmlText(cells[1]);
        const gRaw = stripHtmlText(cells[cells.length - 1]);
        if (/^\d+$/.test(hRaw) && /^\d+$/.test(gRaw)) {
          quarters.push({
            quarter: qLabel,
            home: Number(hRaw),
            guest: Number(gRaw),
          });
        }
      }
    }
  }

  const boxTables = tables.filter((t) => !/quarter-scores/i.test(t));
  const homePlayers = boxTables[0] ? parseLogligBoxScoreTable(boxTables[0]) : [];
  const guestPlayers = boxTables[1] ? parseLogligBoxScoreTable(boxTables[1]) : [];

  return {
    gameId,
    status,
    dateStr,
    venue,
    homeTeamName: teamNames[0] || '',
    guestTeamName: teamNames[1] || '',
    homeScore: Number.isFinite(homeScoreVal) ? homeScoreVal : null,
    guestScore: Number.isFinite(guestScoreVal) ? guestScoreVal : null,
    quarters,
    homePlayers,
    guestPlayers,
  };
}

function normalizeLogligQuartersForTeam(
  rawQuarters: Array<{ quarter: string; home: number; guest: number }>,
  isHome: boolean
): Array<{ quarter: number; label: string; ours: number; opponent: number }> {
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

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const safeLimit = Math.max(1, Math.min(limit, items.length));
  let cursor = 0;
  const runners = Array.from({ length: safeLimit }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

function readStoredGames(): Array<Record<string, unknown>> {
  try {
    ensureStoragePathSafe(STATS_FILE);
    if (!fs.existsSync(STATS_FILE)) return [];
    const raw = fs.readFileSync(STATS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  } catch {
    return [];
  }
}

function writeStoredGames(games: Array<Record<string, unknown>>): void {
  ensureStoragePathSafe(STATS_FILE);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmpFile = path.resolve(DATA_DIR, `.stats.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp stats path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(games, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, STATS_FILE);
}

interface StoredSheetConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
}

function isValidSpreadsheetId(id: string): boolean {
  return /^[a-zA-Z0-9-_]{15,}$/.test(id.trim());
}

function readStoredSheetConfig(): StoredSheetConfig | null {
  try {
    ensureStoragePathSafe(STATS_SHEET_CONFIG_FILE);
    if (fs.existsSync(STATS_SHEET_CONFIG_FILE)) {
      const raw = fs.readFileSync(STATS_SHEET_CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredSheetConfig>;
      const id = typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId.trim() : '';
      if (id && isValidSpreadsheetId(id)) {
        return {
          spreadsheetId: id,
          spreadsheetTitle:
            typeof parsed.spreadsheetTitle === 'string' && parsed.spreadsheetTitle.trim()
              ? parsed.spreadsheetTitle.trim()
              : 'סטטיסטיקת משחקים',
          spreadsheetUrl:
            typeof parsed.spreadsheetUrl === 'string' && parsed.spreadsheetUrl.trim()
              ? parsed.spreadsheetUrl.trim()
              : `https://docs.google.com/spreadsheets/d/${id}/edit`,
        };
      }
      if (id && !isValidSpreadsheetId(id)) {
        console.warn('[stats-sheet-config] Ignoring invalid stored spreadsheetId in file');
      }
    }
  } catch {
    // Fallback to env var if configured
  }
  const envId = (process.env.STATS_SPREADSHEET_ID || '').trim();
  if (envId) {
    if (isValidSpreadsheetId(envId)) {
      return {
        spreadsheetId: envId,
        spreadsheetTitle: 'סטטיסטיקת משחקים',
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${envId}/edit`,
      };
    }
    console.warn('[stats-sheet-config] Ignoring invalid STATS_SPREADSHEET_ID env value');
  }
  return {
    spreadsheetId: DEFAULT_STATS_SPREADSHEET_ID,
    spreadsheetTitle: DEFAULT_STATS_SPREADSHEET_TITLE,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${DEFAULT_STATS_SPREADSHEET_ID}/edit`,
  };
}

function hasInvalidEnvSpreadsheetId(): boolean {
  const envId = (process.env.STATS_SPREADSHEET_ID || '').trim();
  return Boolean(envId && !isValidSpreadsheetId(envId));
}

function writeStoredSheetConfig(config: StoredSheetConfig | null): void {
  ensureStoragePathSafe(STATS_SHEET_CONFIG_FILE);
  if (!config) {
    if (fs.existsSync(STATS_SHEET_CONFIG_FILE)) {
      fs.unlinkSync(STATS_SHEET_CONFIG_FILE);
    }
    return;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmpFile = path.resolve(DATA_DIR, `.sheetcfg.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp sheet config path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, STATS_SHEET_CONFIG_FILE);
}

interface StoredUiSettings {
  showCourtTab: boolean;
}

const DEFAULT_UI_SETTINGS: StoredUiSettings = {
  showCourtTab: false,
};

function readEnvShowCourtTab(): boolean | null {
  const raw = (process.env.SHOW_COURT_TAB || '').trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return null;
}

function readStoredUiSettings(): StoredUiSettings {
  const envOverride = readEnvShowCourtTab();
  try {
    ensureStoragePathSafe(UI_SETTINGS_FILE);
    if (fs.existsSync(UI_SETTINGS_FILE)) {
      const raw = fs.readFileSync(UI_SETTINGS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredUiSettings>;
      return {
        showCourtTab:
          typeof parsed.showCourtTab === 'boolean'
            ? parsed.showCourtTab
            : envOverride ?? DEFAULT_UI_SETTINGS.showCourtTab,
      };
    }
  } catch {
    // Fall back to env override / default UI settings
  }
  return {
    showCourtTab: envOverride ?? DEFAULT_UI_SETTINGS.showCourtTab,
  };
}

function writeStoredUiSettings(settings: StoredUiSettings): void {
  ensureStoragePathSafe(UI_SETTINGS_FILE);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmpFile = path.resolve(DATA_DIR, `.uisettings.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp UI settings path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, UI_SETTINGS_FILE);
}

const LOCAL_USER_ROLES: UserRole[] = ['admin', 'coach', 'viewer'];

function getDefaultDisplayNameForRole(role: UserRole): string {
  if (role === 'admin') return 'מנהל המערכת';
  if (role === 'coach') return 'מאמן';
  return 'צופה';
}

interface StoredLocalUser {
  role: UserRole;
  name: string;
  assignedTeams: string[];
  salt: string;
  hash: string;
  createdAt: string;
  updatedAt: string;
}

function normalizeLocalRole(role: unknown): UserRole | null {
  const r = String(role ?? '').trim().toLowerCase();
  if (r === 'admin' || r === 'coach' || r === 'viewer') return r;
  return null;
}

function hashLocalPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyLocalPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function readStoredLocalUsers(): StoredLocalUser[] {
  try {
    ensureStoragePathSafe(LOCAL_USERS_FILE);
    if (!fs.existsSync(LOCAL_USERS_FILE)) return [];
    const raw = fs.readFileSync(LOCAL_USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const byRole = new Map<UserRole, StoredLocalUser>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<StoredLocalUser>;
      const role = normalizeLocalRole(rec.role);
      const hasSecretOverride = role ? getEnvRoleCredential(role) !== null : false;
      if (!role || (!hasSecretOverride && (!rec.salt || !rec.hash))) continue;
      byRole.set(role, {
        role,
        name: String(rec.name ?? '').trim().slice(0, 120) || getDefaultDisplayNameForRole(role),
        assignedTeams:
          role === 'admin' || !Array.isArray(rec.assignedTeams)
            ? []
            : rec.assignedTeams.map((t) => String(t ?? '').trim()).filter(Boolean).slice(0, 20),
        salt: String(rec.salt ?? ''),
        hash: String(rec.hash ?? ''),
        createdAt: String(rec.createdAt ?? '').trim() || new Date().toISOString(),
        updatedAt: String(rec.updatedAt ?? '').trim() || new Date().toISOString(),
      });
    }
    return LOCAL_USER_ROLES.map((r) => byRole.get(r)).filter(
      (u): u is StoredLocalUser => Boolean(u)
    );
  } catch {
    return [];
  }
}

function writeStoredLocalUsers(users: StoredLocalUser[]): void {
  ensureStoragePathSafe(LOCAL_USERS_FILE);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmpFile = path.resolve(DATA_DIR, `.localusers.${process.pid}.${Date.now()}.tmp`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp local users path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(users, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, LOCAL_USERS_FILE);
}

interface EnvRoleCredential {
  role: UserRole;
  secretVarName: string;
  password: string;
  assignedTeams: string[] | null;
}

function parseEnvTeamsList(raw: string | undefined): string[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function getEnvRoleCredential(role: UserRole): EnvRoleCredential | null {
  if (role === 'admin') {
    const adminPass = (process.env.ADMIN_ACCESS_PASSWORD || '').trim();
    const appPass = (process.env.APP_ACCESS_PASSWORD || '').trim();
    const password = adminPass || appPass;
    if (!password) return null;
    return {
      role: 'admin',
      secretVarName: adminPass ? 'ADMIN_ACCESS_PASSWORD' : 'APP_ACCESS_PASSWORD',
      password,
      assignedTeams: [],
    };
  }
  if (role === 'coach') {
    const password = (process.env.COACH_ACCESS_PASSWORD || '').trim();
    if (!password) return null;
    return {
      role: 'coach',
      secretVarName: 'COACH_ACCESS_PASSWORD',
      password,
      assignedTeams: parseEnvTeamsList(process.env.COACH_ACCESS_TEAMS),
    };
  }
  const password = (process.env.VIEWER_ACCESS_PASSWORD || '').trim();
  if (!password) return null;
  return {
    role: 'viewer',
    secretVarName: 'VIEWER_ACCESS_PASSWORD',
    password,
    assignedTeams: parseEnvTeamsList(process.env.VIEWER_ACCESS_TEAMS),
  };
}

function getExpectedSecretVarNameForRole(role: UserRole): string {
  if (role === 'admin') return 'ADMIN_ACCESS_PASSWORD';
  if (role === 'coach') return 'COACH_ACCESS_PASSWORD';
  return 'VIEWER_ACCESS_PASSWORD';
}

function hasAnyEnvRoleCredential(): boolean {
  return LOCAL_USER_ROLES.some((role) => getEnvRoleCredential(role) !== null);
}

function buildLocalRoleSlotsForClient(users: StoredLocalUser[]) {
  const byRole = new Map(users.map((u) => [u.role, u]));
  return LOCAL_USER_ROLES.map((role) => {
    const existing = byRole.get(role);
    const envCred = getEnvRoleCredential(role);
    const hasLocal = Boolean(existing?.salt && existing?.hash);
    const source: 'secret' | 'local' | 'none' = envCred
      ? 'secret'
      : hasLocal
        ? 'local'
        : 'none';
    const assignedTeams =
      role === 'admin'
        ? []
        : envCred?.assignedTeams !== null && envCred?.assignedTeams !== undefined
          ? envCred.assignedTeams
          : existing?.assignedTeams ?? [];

    return {
      role,
      name: existing?.name || getDefaultDisplayNameForRole(role),
      hasPassword: Boolean(envCred || hasLocal),
      source,
      secretVarName: envCred?.secretVarName ?? getExpectedSecretVarNameForRole(role),
      assignedTeams,
      createdAt: existing?.createdAt ?? null,
      updatedAt: existing?.updatedAt ?? null,
    };
  });
}

function clampNonNegInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const smallJson = express.json({ limit: '16kb' });
  const statsJson = express.json({ limit: '12mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/stats')) {
      return statsJson(req, res, next);
    }
    return smallJson(req, res, next);
  });

  // Basic hardening headers (omit X-Frame-Options because app renders inside AI Studio iframe)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Never allow caching of auth, live proxy, or stats API responses
  app.use(['/api/auth', '/api/settings-auth', '/api/loglig', '/api/stats', '/api/ui-settings', '/api/local-users'], (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  function requireAppSession(
    req: Request,
    res: Response,
    isMutation: boolean,
    requiredRole?: UserRole
  ): SessionUser | null {
    const bearer = extractBearerToken(req);
    const cookieToken = extractCookieToken(req);
    if (isMutation && !bearer && cookieToken && !isSameOriginMutation(req)) {
      res.status(403).json({
        ok: false,
        error: 'בקשה נדחתה (אימות מקור נכשל).',
      });
      return null;
    }
    const token = bearer || cookieToken;
    const user = getValidSessionUser(token);
    if (!user) {
      res.status(401).json({
        ok: false,
        error: 'נדרשת התחברות פעילה לאפליקציה.',
      });
      return null;
    }
    if (requiredRole === 'admin' && user.role !== 'admin') {
      res.status(403).json({
        ok: false,
        error: 'אין לך הרשאת מנהל לביצוע פעולה זו.',
      });
      return null;
    }
    return user;
  }

  function requireNonDemoSession(
    req: Request,
    res: Response,
    isMutation: boolean,
    requiredRole?: UserRole
  ): SessionUser | null {
    const user = requireAppSession(req, res, isMutation, requiredRole);
    if (!user) return null;
    if (isDemoSession(user)) {
      res.status(403).json({
        ok: false,
        error: 'פעולה זו אינה זמינה במצב הדגמה.',
      });
      return null;
    }
    return user;
  }

  app.get('/api/auth/status', (req: Request, res: Response) => {
    const token = extractBearerToken(req) || extractCookieToken(req);
    const user = getValidSessionUser(token);
    const authState = getAuthState();
    const localUsersConfigured =
      readStoredLocalUsers().length > 0 || hasAnyEnvRoleCredential();
    const demoConfigured = getDemoEnvPassword().length > 0;
    const googleClientId = getGoogleOAuthClientId();
    const googleConfigError = getGoogleOAuthConfigError();
    res.json({
      authMode: googleClientId ? 'hybrid' : 'password',
      configured: authState.configured || localUsersConfigured || demoConfigured,
      localUsersConfigured,
      demoConfigured,
      source: authState.source,
      googleEnabled: Boolean(googleClientId),
      googleClientId: googleClientId || undefined,
      googleConfigError: googleConfigError || undefined,
      authenticated: Boolean(user),
      user: user ?? undefined,
    });
  });

  app.post('/api/auth/google', async (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({
        ok: false,
        error: 'בקשה נדחתה (אימות מקור נכשל).',
      });
      return;
    }

    if (!getGoogleOAuthClientId()) {
      res.status(503).json({
        ok: false,
        error: 'התחברות Google OAuth אינה מוגדרת בשרת. השתמש בכניסה באמצעות סיסמה.',
      });
      return;
    }

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        ok: false,
        error: 'בוצעו יותר מדי ניסיונות כניסה. נסה שוב בעוד מספר דקות.',
      });
      return;
    }

    const accessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    if (!accessToken || accessToken.length > 8192) {
      recordFailedAttempt(ip);
      res.status(400).json({
        ok: false,
        error: 'לא התקבל אסימון התחברות תקין מ-Google.',
      });
      return;
    }

    try {
      const identity = await verifyGoogleAccessToken(accessToken);
      if (identity.email.trim().toLowerCase() !== INITIAL_ADMIN_EMAIL.toLowerCase()) {
        recordFailedAttempt(ip);
        res.status(403).json({
          ok: false,
          status: 'rejected',
          email: identity.email,
          error: 'התחברות עם Google מוגדרת למנהל המערכת בלבד. יש להתחבר באמצעות סיסמה.',
        });
        return;
      }

      const role: UserRole = 'admin';
      const assignedTeams: string[] = [];

      clearFailedAttempts(ip);
      const user: SessionUser = {
        email: identity.email,
        name: identity.name,
        picture: identity.picture,
        role,
        assignedTeams,
        authSource: 'google',
      };
      const { token, expiresAt } = issueSession(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        source: 'google',
        token,
        expiresAt,
        user,
      });
    } catch (err) {
      console.warn('[auth/google] sign-in verification error:', err instanceof Error ? err.message : err);
      recordFailedAttempt(ip);
      res.status(401).json({
        ok: false,
        error: 'אימות חשבון Google נכשל. נסה להתחבר מחדש.',
      });
    }
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'בקשה נדחתה (אימות מקור נכשל).' });
      return;
    }
    const authState = getAuthState();
    if (authState.configured) {
      res.status(403).json({ ok: false, error: 'סיסמת הגישה כבר הוגדרה במערכת.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!isValidNewPassword(password)) {
      res.status(400).json({ ok: false, error: 'הסיסמה חייבת להכיל 4 עד 128 תווים.' });
      return;
    }
    writeStoredCredentialTo(AUTH_FILE, password);
    const user: SessionUser = {
      email: INITIAL_ADMIN_EMAIL,
      name: 'מנהל המערכת',
      picture: '',
      role: 'admin',
      assignedTeams: [],
      authSource: 'setup',
    };
    const { token, expiresAt } = issueSession(user);
    setSessionCookie(req, res, token);
    res.json({
      ok: true,
      source: 'setup',
      token,
      expiresAt,
      user,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'בקשה נדחתה (אימות מקור נכשל).' });
      return;
    }
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        ok: false,
        error: 'בוצעו יותר מדי ניסיונות כניסה. נסה שוב בעוד מספר דקות.',
      });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || password.length > 128) {
      res.status(400).json({ ok: false, error: 'יש להזין סיסמה.' });
      return;
    }

    const localUsers = readStoredLocalUsers();

    // Check Secret-backed role passwords first (persistent across publishes & restarts)
    let matchedSecretRole: EnvRoleCredential | null = null;
    for (const role of LOCAL_USER_ROLES) {
      const envCred = getEnvRoleCredential(role);
      if (envCred && verifyAgainstEnv(password, envCred.password) && !matchedSecretRole) {
        matchedSecretRole = envCred;
      }
    }

    if (matchedSecretRole) {
      clearFailedAttempts(ip);
      const storedProfile = localUsers.find((u) => u.role === matchedSecretRole!.role);
      const assignedTeams =
        matchedSecretRole.role === 'admin'
          ? []
          : matchedSecretRole.assignedTeams !== null
            ? matchedSecretRole.assignedTeams
            : storedProfile?.assignedTeams ?? [];
      const user: SessionUser = {
        email: matchedSecretRole.role === 'admin' ? INITIAL_ADMIN_EMAIL : '',
        name: storedProfile?.name || getDefaultDisplayNameForRole(matchedSecretRole.role),
        picture: '',
        role: matchedSecretRole.role,
        assignedTeams,
        authSource: 'env',
      };
      const { token, expiresAt } = issueSession(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        source: 'env',
        token,
        expiresAt,
        user,
      });
      return;
    }

    // Check local file-backed role passwords (only for roles without an active Secret override)
    let matchedUser: StoredLocalUser | null = null;
    for (const candidate of localUsers) {
      if (getEnvRoleCredential(candidate.role)) continue;
      if (verifyLocalPassword(password, candidate.salt, candidate.hash) && !matchedUser) {
        matchedUser = candidate;
      }
    }

    if (matchedUser) {
      clearFailedAttempts(ip);
      const user: SessionUser = {
        email: matchedUser.role === 'admin' ? INITIAL_ADMIN_EMAIL : '',
        name: matchedUser.name || getDefaultDisplayNameForRole(matchedUser.role),
        picture: '',
        role: matchedUser.role,
        assignedTeams: matchedUser.role === 'admin' ? [] : matchedUser.assignedTeams,
        authSource: 'local',
      };
      const { token, expiresAt } = issueSession(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        source: 'local',
        token,
        expiresAt,
        user,
      });
      return;
    }

    // Backward-compatible fallback for legacy admin password
    const authState = getAuthState();
    if (authState.configured && verifyPassword(password)) {
      clearFailedAttempts(ip);
      const source = authState.source === 'env' ? 'env' : 'setup';
      const adminProfile = localUsers.find((u) => u.role === 'admin');
      const user: SessionUser = {
        email: INITIAL_ADMIN_EMAIL,
        name: adminProfile?.name || 'מנהל המערכת',
        picture: '',
        role: 'admin',
        assignedTeams: [],
        authSource: source,
      };
      const { token, expiresAt } = issueSession(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        source,
        token,
        expiresAt,
        user,
      });
      return;
    }

    // Check Secret-backed Demo Mode password (server-isolated synthetic session)
    const demoEnvPass = getDemoEnvPassword();
    if (demoEnvPass.length > 0 && verifyAgainstEnv(password, demoEnvPass)) {
      clearFailedAttempts(ip);
      const user: SessionUser = {
        email: '',
        name: 'משתמש הדגמה',
        picture: '',
        role: 'coach',
        assignedTeams: [],
        authSource: 'demo',
        isDemo: true,
      };
      const { token, expiresAt } = issueSession(user);
      setSessionCookie(req, res, token);
      res.json({
        ok: true,
        source: 'demo',
        token,
        expiresAt,
        user,
      });
      return;
    }

    recordFailedAttempt(ip);
    res.status(401).json({ ok: false, error: 'הסיסמה שגויה. נסה שוב.' });
  });

  app.post('/api/auth/change-password', (req: Request, res: Response) => {
    const user = requireNonDemoSession(req, res, true, 'admin');
    if (!user) return;
    const authState = getAuthState();
    if (authState.source === 'env') {
      res.status(403).json({
        ok: false,
        error: 'הסיסמה מנוהלת דרך משתנה הסביבה APP_ACCESS_PASSWORD ואינה ניתנת לשינוי מכאן.',
      });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (authState.configured && (!currentPassword || !verifyPassword(currentPassword))) {
      res.status(401).json({ ok: false, error: 'הסיסמה הנוכחית שגויה.' });
      return;
    }
    if (!isValidNewPassword(newPassword)) {
      res.status(400).json({ ok: false, error: 'הסיסמה החדשה חייבת להכיל 4 עד 128 תווים.' });
      return;
    }
    writeStoredCredentialTo(AUTH_FILE, newPassword);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const bearer = extractBearerToken(req);
    const cookieToken = extractCookieToken(req);
    if (!bearer && cookieToken && !isSameOriginMutation(req)) {
      res.status(403).json({ ok: false, error: 'Forbidden' });
      return;
    }
    const token = bearer || cookieToken;
    if (token) {
      sessions.delete(token);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Management (ניהול) tab access is now tied to the verified Google admin role
  app.get('/api/settings-auth/status', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, false);
    if (!user) return;
    res.json({
      configured: true,
      source: 'google',
      unlocked: user.role === 'admin',
    });
  });

  // Local file-backed 3-role password profiles management (Admin only)
  app.get('/api/local-users', (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, false, 'admin')) return;
    res.json({
      ok: true,
      users: buildLocalRoleSlotsForClient(readStoredLocalUsers()),
      demoConfigured: getDemoEnvPassword().length > 0,
    });
  });

  app.post('/api/local-users', (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, true, 'admin')) return;
    const body = req.body as Record<string, unknown> | undefined;
    const role = normalizeLocalRole(body?.role);
    if (!role) {
      res.status(400).json({ ok: false, error: 'סוג המשתמש אינו תקין.' });
      return;
    }
    const name = String(body?.name ?? '').trim().slice(0, 120) || getDefaultDisplayNameForRole(role);
    const assignedTeams =
      role === 'admin' || !Array.isArray(body?.assignedTeams)
        ? []
        : body.assignedTeams
            .map((t) => String(t ?? '').trim())
            .filter(Boolean)
            .slice(0, 20);
    const password = typeof body?.password === 'string' ? body.password : '';

    const existing = readStoredLocalUsers();
    const current = existing.find((u) => u.role === role);
    const envCred = getEnvRoleCredential(role);
    const now = new Date().toISOString();

    if (envCred && password) {
      res.status(400).json({
        ok: false,
        error: `סיסמת תפקיד זה מנוהלת דרך Secret (${envCred.secretVarName}) ואינה ניתנת לשינוי מכאן.`,
      });
      return;
    }

    if (!current && !envCred && !password) {
      res.status(400).json({ ok: false, error: 'יש להגדיר סיסמה עבור רמת הרשאה זו.' });
      return;
    }

    if (password) {
      if (!isValidNewPassword(password)) {
        res.status(400).json({ ok: false, error: 'הסיסמה חייבת להכיל 4 עד 128 תווים.' });
        return;
      }
      const conflictsOtherEnvRole = LOCAL_USER_ROLES.some((otherRole) => {
        if (otherRole === role) return false;
        const otherEnv = getEnvRoleCredential(otherRole);
        return Boolean(otherEnv && verifyAgainstEnv(password, otherEnv.password));
      });
      const conflictsOtherRole = existing.some(
        (other) =>
          other.role !== role &&
          !getEnvRoleCredential(other.role) &&
          verifyLocalPassword(password, other.salt, other.hash)
      );
      const authState = getAuthState();
      const conflictsLegacyAdmin =
        role !== 'admin' && authState.configured && verifyPassword(password);
      const demoPass = getDemoEnvPassword();
      const conflictsDemoSecret =
        demoPass.length > 0 && verifyAgainstEnv(password, demoPass);
      if (conflictsOtherEnvRole || conflictsOtherRole || conflictsLegacyAdmin || conflictsDemoSecret) {
        res.status(400).json({
          ok: false,
          error: 'סיסמה זו כבר משויכת לרמת הרשאה אחרת או למצב הדגמה. יש לבחור סיסמה ייחודית לכל סוג משתמש.',
        });
        return;
      }
    }

    const cred = password
      ? hashLocalPassword(password)
      : current
        ? { salt: current.salt, hash: current.hash }
        : { salt: '', hash: '' };
    const updatedEntry: StoredLocalUser = {
      role,
      name,
      assignedTeams,
      salt: cred.salt,
      hash: cred.hash,
      createdAt: current?.createdAt || now,
      updatedAt: now,
    };

    const next = LOCAL_USER_ROLES.map((r) =>
      r === role ? updatedEntry : existing.find((u) => u.role === r)
    ).filter((u): u is StoredLocalUser => Boolean(u));

    try {
      writeStoredLocalUsers(next);
      res.json({ ok: true, users: buildLocalRoleSlotsForClient(next) });
    } catch {
      res.status(500).json({ ok: false, error: 'לא ניתן לשמור את הגדרות המשתמשים.' });
    }
  });

  app.delete('/api/local-users/:role', (req: Request, res: Response) => {
    if (!requireAppSession(req, res, true, 'admin')) return;
    const role = normalizeLocalRole(req.params.role);
    if (!role) {
      res.status(400).json({ ok: false, error: 'סוג המשתמש אינו תקין.' });
      return;
    }
    const envCred = getEnvRoleCredential(role);
    if (envCred) {
      res.status(400).json({
        ok: false,
        error: `הסיסמה מוגדרת דרך Secret (${envCred.secretVarName}) — יש להסיר אותה מהגדרות ה-Secrets של הפרויקט.`,
      });
      return;
    }
    const existing = readStoredLocalUsers();
    const next = existing.filter((u) => u.role !== role);
    if (next.length === existing.length) {
      res.status(404).json({ ok: false, error: 'לא מוגדרת סיסמה לסוג משתמש זה.' });
      return;
    }
    try {
      writeStoredLocalUsers(next);
      res.json({ ok: true, users: buildLocalRoleSlotsForClient(next) });
    } catch {
      res.status(500).json({ ok: false, error: 'לא ניתן לעדכן את הגדרות המשתמשים.' });
    }
  });

  // Sheet-backed user management routes (Admin only)
  app.get('/api/sheet-users', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, false, 'admin');
    if (!user) return;
    res.json({ ok: true, users: readStoredSheetUsers() });
  });

  app.post('/api/sheet-users/sync', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, true, 'admin');
    if (!user) return;
    const body = req.body as { users?: unknown };
    if (!Array.isArray(body?.users)) {
      res.status(400).json({ ok: false, error: 'רשימת משתמשים לא תקינה.' });
      return;
    }
    const cleanUsers: StoredSheetUser[] = [];
    for (const item of body.users) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const email = String(rec.email ?? '').trim().toLowerCase();
      if (!email || email === INITIAL_ADMIN_EMAIL) continue; // Admin is built-in ("מלבד האדמין")
      const rawRole = String(rec.role ?? 'viewer').trim().toLowerCase();
      const role: UserRole =
        rawRole === 'admin' || rawRole === 'coach' || rawRole === 'viewer' ? rawRole : 'viewer';
      const rawStatus = String(rec.status ?? 'pending').trim().toLowerCase();
      const status: 'approved' | 'pending' | 'rejected' =
        rawStatus === 'approved' || rawStatus === 'pending' || rawStatus === 'rejected'
          ? rawStatus
          : 'pending';
      const assignedTeams = Array.isArray(rec.assignedTeams)
        ? rec.assignedTeams
            .map((t) => String(t ?? '').trim())
            .filter(Boolean)
            .slice(0, 20)
        : [];
      cleanUsers.push({
        email,
        name: String(rec.name ?? '').trim().slice(0, 120),
        picture:
          typeof rec.picture === 'string' && rec.picture.startsWith('https://')
            ? rec.picture.slice(0, 500)
            : '',
        role,
        status,
        assignedTeams: role === 'admin' ? [] : assignedTeams,
        note: typeof rec.note === 'string' ? rec.note.slice(0, 240) : undefined,
        createdAt:
          typeof rec.createdAt === 'string' && rec.createdAt
            ? rec.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof rec.updatedAt === 'string' && rec.updatedAt
            ? rec.updatedAt
            : new Date().toISOString(),
      });
    }
    writeStoredSheetUsers(cleanUsers);
    res.json({ ok: true, users: cleanUsers });
  });

  app.post('/api/settings-auth/setup', (_req: Request, res: Response) => {
    res.status(403).json({
      ok: false,
      error: 'הגישה למסך ניהול מנוהלת באמצעות הרשאת מנהל בחשבון Google.',
    });
  });

  app.post('/api/settings-auth/unlock', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, true, 'admin');
    if (!user) return;
    res.json({
      ok: true,
      source: 'google',
    });
  });

  app.post('/api/settings-auth/change-password', (_req: Request, res: Response) => {
    res.status(403).json({
      ok: false,
      error: 'הגישה למסך ניהול מנוהלת באמצעות הרשאת מנהל בחשבון Google.',
    });
  });

  interface TeamScheduleMapping {
    slug: string;
    appTeamName: string;
    teamId: number;
    leagueId: number;
    seasonId: number;
    unionId: number;
    leagueLabel: string;
    teamTitle: string;
  }

  const PUBLIC_TEAM_CALENDARS: TeamScheduleMapping[] = [
    {
      slug: 'leumit-a',
      appTeamName: 'לאומית א',
      teamId: 676,
      leagueId: 15752,
      seasonId: 1795,
      unionId: 31,
      leagueLabel: 'ליגה לאומית א׳',
      teamTitle: 'בית הלוחם ירושלים — לאומית א׳',
    },
    {
      slug: 'leumit-b-vet',
      appTeamName: 'לאומית ב ותיקים',
      teamId: 684,
      leagueId: 15753,
      seasonId: 1795,
      unionId: 31,
      leagueLabel: 'ליגה לאומית ב׳',
      teamTitle: 'בית הלוחם ירושלים — לאומית ב׳ ותיקים',
    },
    {
      slug: 'leumit-b-young',
      appTeamName: 'לאומית ב צעירים',
      teamId: 39471,
      leagueId: 15753,
      seasonId: 1795,
      unionId: 31,
      leagueLabel: 'ליגה לאומית ב׳',
      teamTitle: 'שומר החומות — לאומית ב׳ צעירים',
    },
  ];

  function resolveTeamCalendarMapping(key?: string | null): TeamScheduleMapping | null {
    if (!key) return PUBLIC_TEAM_CALENDARS[0];
    const raw = key.trim().toLowerCase().replace(/\.ics$/i, '');

    const asNum = Number(raw);
    if (!Number.isNaN(asNum) && asNum > 0) {
      const byId = PUBLIC_TEAM_CALENDARS.find((t) => t.teamId === asNum);
      if (byId) return byId;
    }

    const bySlug = PUBLIC_TEAM_CALENDARS.find((t) => t.slug === raw);
    if (bySlug) return bySlug;

    const norm = raw.replace(/['"׳״\-–—]/g, ' ').replace(/\s+/g, ' ');
    const byName = PUBLIC_TEAM_CALENDARS.find((t) => {
      const tNorm = t.appTeamName.replace(/['"׳״\-–—]/g, ' ').replace(/\s+/g, ' ').toLowerCase();
      return tNorm === norm || tNorm.includes(norm) || norm.includes(tNorm);
    });
    if (byName) return byName;

    if (norm.includes('ותיק') || norm.includes('vet')) return PUBLIC_TEAM_CALENDARS[1];
    if (norm.includes('צעיר') || norm.includes('שומר') || norm.includes('young')) return PUBLIC_TEAM_CALENDARS[2];
    if (norm.includes('לאומית א') || norm === 'a' || norm === '1') return PUBLIC_TEAM_CALENDARS[0];

    return null;
  }

  const schedulePayloadCache = new Map<
    string,
    {
      expiresAt: number;
      data: {
        teamTitle: string;
        games: ReturnType<typeof parseLogligSchedules>['games'];
        standing: ParsedLogligStandingRow | null;
        standings: ParsedLogligStandingRow[];
        cupBracket: ReturnType<typeof parseLogligCupBracket> | null;
        sourceUrl: string;
        leagueTableUrl: string;
      };
    }
  >();
  const SCHEDULE_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

  async function fetchTeamScheduleData(
    teamId: number,
    leagueId: number,
    seasonId: number = 1795,
    unionId: number = 31
  ) {
    const cacheKey = `${teamId}:${leagueId}:${seasonId}:${unionId}`;
    const cached = schedulePayloadCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const sourceUrl = `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${teamId}?leagueId=${leagueId}&seasonId=${seasonId}`;
    const leagueTableUrl = `https://loglig.com:2053/LeagueTable/Index?id=${leagueId}&seasonId=${seasonId}&union=${unionId}`;

    const [scheduleResp, tableResp] = await Promise.all([
      fetch(sourceUrl, { signal: AbortSignal.timeout(10000) }),
      fetch(leagueTableUrl, { signal: AbortSignal.timeout(10000) }).catch(() => null),
    ]);

    if (!scheduleResp.ok) {
      throw new Error(`Loglig returned HTTP ${scheduleResp.status}`);
    }

    const scheduleHtml = await scheduleResp.text();
    const { teamTitle, games: leagueGames } = parseLogligSchedules(scheduleHtml, teamId, {
      leagueId,
      isCup: false,
    });

    const cupCompetitions = extractLogligCupCompetitions(scheduleHtml, leagueId);
    const primaryCup = cupCompetitions[0] ?? null;
    const [cupResults, cupBracket] = await Promise.all([
      cupCompetitions.length > 0
        ? Promise.all(
            cupCompetitions.map(async (cup) => {
              const cupUrl = `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${teamId}?leagueId=${cup.leagueId}&seasonId=${seasonId}`;
              try {
                const cupResp = await fetch(cupUrl, { signal: AbortSignal.timeout(10000) });
                if (!cupResp.ok) return [];
                const cupHtml = await cupResp.text();
                return parseLogligSchedules(cupHtml, teamId, {
                  leagueId: cup.leagueId,
                  isCup: true,
                  competitionName: cup.name,
                }).games;
              } catch {
                return [];
              }
            })
          )
        : Promise.resolve([]),
      primaryCup
        ? (async () => {
            const bracketUrl = `https://loglig.com:2053/LeagueTable/Schedules/${primaryCup.leagueId}?seasonId=${seasonId}`;
            try {
              const bracketResp = await fetch(bracketUrl, { signal: AbortSignal.timeout(10000) });
              if (!bracketResp.ok) return null;
              const bracketHtml = await bracketResp.text();
              const parsed = parseLogligCupBracket(
                bracketHtml,
                primaryCup.leagueId,
                primaryCup.name,
                bracketUrl
              );
              return parsed.matches.length > 0 ? parsed : null;
            } catch {
              return null;
            }
          })()
        : Promise.resolve(null),
    ]);

    const seenGameIds = new Set<number>();
    const games = [...leagueGames, ...cupResults.flat()].filter((g) => {
      if (!g.gameId) return true;
      if (seenGameIds.has(g.gameId)) return false;
      seenGameIds.add(g.gameId);
      return true;
    });

    let standing: ParsedLogligStandingRow | null = null;
    let standings: ParsedLogligStandingRow[] = [];
    if (tableResp && tableResp.ok) {
      const tableHtml = await tableResp.text();
      standings = parseLogligStandingsTable(tableHtml);
      standing = standings.find((r) => r.teamId === teamId) ?? null;
    }

    const result = {
      teamTitle,
      games,
      standing,
      standings,
      cupBracket,
      sourceUrl,
      leagueTableUrl,
    };

    schedulePayloadCache.set(cacheKey, {
      expiresAt: Date.now() + SCHEDULE_CACHE_TTL_MS,
      data: result,
    });

    return result;
  }

  function formatIcalTimestamp(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  }

  function escapeIcalText(str: string): string {
    return (str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n')
      .trim();
  }

  function parseGameIcalDateTime(
    dateStr: string,
    timeStr?: string
  ): { dtStart: string; dtEnd: string } | null {
    const m = (dateStr || '').trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
    if (!m) return null;

    const day = m[1].padStart(2, '0');
    const month = m[2].padStart(2, '0');
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    const yearStr = String(year);

    const tm = (timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (tm) {
      const startHour = Number(tm[1]);
      const startMin = Number(tm[2]);
      const startH = String(startHour).padStart(2, '0');
      const startM = String(startMin).padStart(2, '0');

      const endDate = new Date(year, Number(month) - 1, Number(day), startHour, startMin + 90);
      const endYear = endDate.getFullYear();
      const endMo = String(endDate.getMonth() + 1).padStart(2, '0');
      const endD = String(endDate.getDate()).padStart(2, '0');
      const endH = String(endDate.getHours()).padStart(2, '0');
      const endM = String(endDate.getMinutes()).padStart(2, '0');

      return {
        dtStart: `DTSTART;TZID=Asia/Jerusalem:${yearStr}${month}${day}T${startH}${startM}00`,
        dtEnd: `DTEND;TZID=Asia/Jerusalem:${endYear}${endMo}${endD}T${endH}${endM}00`,
      };
    }

    const nextDate = new Date(year, Number(month) - 1, Number(day) + 1);
    const nextY = String(nextDate.getFullYear());
    const nextM = String(nextDate.getMonth() + 1).padStart(2, '0');
    const nextD = String(nextDate.getDate()).padStart(2, '0');

    return {
      dtStart: `DTSTART;VALUE=DATE:${yearStr}${month}${day}`,
      dtEnd: `DTEND;VALUE=DATE:${nextY}${nextM}${nextD}`,
    };
  }

  function foldIcalLine(line: string): string {
    const maxOctets = 75;
    if (Buffer.byteLength(line, 'utf8') <= maxOctets) return line;
    const chunks: string[] = [];
    let current = '';
    let currentBytes = 0;
    let limit = maxOctets;

    const chars = Array.from(line);
    for (let i = 0; i < chars.length; i += 1) {
      let token = chars[i];
      // Keep backslash escape sequences (\n, \,, \;, \\) atomic so folds never split them
      if (token === '\\' && i + 1 < chars.length) {
        token += chars[i + 1];
        i += 1;
      }
      const tokenBytes = Buffer.byteLength(token, 'utf8');
      if (currentBytes + tokenBytes > limit && current.length > 0) {
        chunks.push(current);
        current = token;
        currentBytes = tokenBytes;
        limit = maxOctets - 1; // subsequent folded lines begin with a single space octet
      } else {
        current += token;
        currentBytes += tokenBytes;
      }
    }
    if (current.length > 0) {
      chunks.push(current);
    }
    return chunks.join('\r\n ');
  }

  function buildIcalendarFeed(
    teamSlug: string,
    leagueLabel: string,
    calendarName: string,
    calendarDescription: string,
    games: ReturnType<typeof parseLogligSchedules>['games']
  ): string {
    const now = new Date();
    const dtStamp = formatIcalTimestamp(now);

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hameshiyot//Basketball Schedule Feed//HE',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcalText(calendarName)}`,
      `X-WR-CALDESC:${escapeIcalText(calendarDescription)}`,
      'X-WR-TIMEZONE:Asia/Jerusalem',
      'REFRESH-INTERVAL;VALUE=DURATION:PT3H',
      'X-PUBLISHED-TTL:PT3H',
      'BEGIN:VTIMEZONE',
      'TZID:Asia/Jerusalem',
      'X-LIC-LOCATION:Asia/Jerusalem',
      'BEGIN:DAYLIGHT',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0300',
      'TZNAME:IDT',
      'DTSTART:19700327T020000',
      'RRULE:FREQ=YEARLY;BYDAY=-1FR;BYMONTH=3',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'TZOFFSETFROM:+0300',
      'TZOFFSETTO:+0200',
      'TZNAME:IST',
      'DTSTART:19701025T020000',
      'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10',
      'END:STANDARD',
      'END:VTIMEZONE',
    ];

    for (const game of games) {
      const dt = parseGameIcalDateTime(game.dateStr, game.timeStr);
      if (!dt) continue;

      const gameIdPart = game.gameId
        ? String(game.gameId)
        : crypto
            .createHash('sha1')
            .update(`${game.dateStr}-${game.homeTeamName}-${game.guestTeamName}`)
            .digest('hex')
            .slice(0, 16);
      const safeSlug = (teamSlug || 'team').replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'team';
      const uid = `bhl-${safeSlug}-game-${gameIdPart}@hameshiyot.local`;

      const prefix = game.isCup ? '🏆 [גביע] ' : '';
      const side = game.isHome ? 'משחק בית' : 'משחק חוץ';
      const scoreText =
        game.isFinished && game.homeScore !== null && game.guestScore !== null
          ? ` (${game.homeScore} - ${game.guestScore})`
          : '';
      const leaguePrefix = leagueLabel ? `${leagueLabel} — ` : '';
      const summary = `${leaguePrefix}${prefix}${side}: ${game.homeTeamName} נגד ${game.guestTeamName}${scoreText}`;

      const location = [game.venue, game.address].filter(Boolean).join(', ');

      const descLines: string[] = [
        `${game.isHome ? 'משחק בית' : 'משחק חוץ'} — ${game.isCup ? game.competitionName || 'גביע המדינה' : game.stage}`,
        `קבוצה מארחת: ${game.homeTeamName}`,
        `קבוצה אורחת: ${game.guestTeamName}`,
      ];
      if (game.timeStr) {
        descLines.push(`שעת משחק: ${game.timeStr}`);
      } else {
        descLines.push('שעת משחק: טרם נקבעה שעה סופית');
      }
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
      descLines.push('לוח משחקים חי מאפליקציית חמישיות');

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${uid}`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(dt.dtStart);
      lines.push(dt.dtEnd);
      lines.push(`SUMMARY:${escapeIcalText(summary)}`);
      if (location) {
        lines.push(`LOCATION:${escapeIcalText(location)}`);
      }
      lines.push(`DESCRIPTION:${escapeIcalText(descLines.join('\n'))}`);
      if (game.wazeQuery) {
        lines.push(`URL:https://waze.com/ul?q=${encodeURIComponent(game.wazeQuery)}&navigate=yes`);
      }
      lines.push('STATUS:CONFIRMED');
      lines.push(`CATEGORIES:${game.isCup ? 'כדורסל,גביע' : 'כדורסל,ליגה'}`);
      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.map(foldIcalLine).join('\r\n') + '\r\n';
  }

  // Public app build version endpoint (used before showing the login screen to ensure the latest version is loaded)
  app.get('/api/version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const versionFile = path.resolve(process.cwd(), 'dist', 'version.json');
      if (fs.existsSync(versionFile)) {
        const raw = fs.readFileSync(versionFile, 'utf8');
        const parsed = JSON.parse(raw) as { version?: unknown };
        if (typeof parsed.version === 'string' && parsed.version.trim()) {
          res.json({ ok: true, version: parsed.version.trim() });
          return;
        }
      }
    } catch {
      // Ignore read errors and return unknown version so clients do not falsely reload
    }
    res.json({ ok: true, version: null });
  });

  // Explicit robots.txt so calendar crawlers (Google Calendar) do not receive SPA HTML
  app.get('/robots.txt', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send('User-agent: *\nAllow: /api/calendar/\nAllow: /\n');
  });

  // Public calendar feed metadata list
  app.get('/api/calendar/feeds', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      teams: PUBLIC_TEAM_CALENDARS.map((t) => ({
        slug: t.slug,
        appTeamName: t.appTeamName,
        teamId: t.teamId,
        leagueId: t.leagueId,
        leagueLabel: t.leagueLabel,
        teamTitle: t.teamTitle,
        feedPath: `/api/calendar/feed/${t.slug}.ics`,
      })),
    });
  });

  // Public calendar feed RFC 5545 endpoint (accessible by Google Calendar, Apple Calendar, Outlook)
  app.get(
    ['/api/calendar/feed/:teamKey.ics', '/api/calendar/feed/:teamKey', '/api/calendar/feed'],
    async (req: Request, res: Response) => {
      const paramKey =
        typeof req.params.teamKey === 'string' && req.params.teamKey.trim()
          ? req.params.teamKey
          : typeof req.query.team === 'string'
          ? req.query.team
          : typeof req.query.teamId === 'string'
          ? req.query.teamId
          : typeof req.query.teamName === 'string'
          ? req.query.teamName
          : null;

      const mapping = resolveTeamCalendarMapping(paramKey) ?? PUBLIC_TEAM_CALENDARS[0];

      try {
        const schedule = await fetchTeamScheduleData(
          mapping.teamId,
          mapping.leagueId,
          mapping.seasonId,
          mapping.unionId
        );

        const calendarName = `חמישיות — ${mapping.teamTitle}`;
        const calendarDesc = `לוח משחקים מעודכן מ-Loglig עבור ${mapping.teamTitle}`;
        const icsContent = buildIcalendarFeed(
          mapping.slug,
          mapping.leagueLabel,
          calendarName,
          calendarDesc,
          schedule.games
        );

        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', `inline; filename="${mapping.slug}.ics"`);
        res.setHeader('Cache-Control', 'public, max-age=1800, stale-while-revalidate=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(icsContent);
      } catch (err) {
        console.error('Failed to generate calendar feed for team:', mapping.slug, err);
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.status(502).send('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Hameshiyot//HE\r\nEND:VCALENDAR\r\n');
      }
    }
  );

  // Loglig public schedule & game box-score proxy routes (uses cached fetchTeamScheduleData)
  app.get('/api/loglig/schedule', async (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, false)) return;

    const teamId = parsePositiveIntParam(req.query.teamId);
    const leagueId = parsePositiveIntParam(req.query.leagueId);
    const seasonId = parsePositiveIntParam(req.query.seasonId, 1795);
    const unionId = parsePositiveIntParam(req.query.unionId, 31);

    if (!teamId || !leagueId || !seasonId || !unionId) {
      res.status(400).json({
        ok: false,
        error: 'פרמטרים חסרים או לא תקינים (teamId, leagueId).',
      });
      return;
    }

    try {
      const data = await fetchTeamScheduleData(teamId, leagueId, seasonId, unionId);
      res.json({
        ok: true,
        teamId,
        leagueId,
        seasonId,
        teamTitle: data.teamTitle,
        standing: data.standing,
        standings: data.standings,
        games: data.games,
        cupBracket: data.cupBracket,
        sourceUrl: data.sourceUrl,
        leagueTableUrl: data.leagueTableUrl,
        fetchedAt: new Date().toISOString(),
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'לא ניתן להתחבר כרגע ל-Loglig. נסה שוב בעוד מספר שניות.',
      });
    }
  });

  const teamStatsCache = new Map<
    string,
    { expiresAt: number; payload: Record<string, unknown> }
  >();
  const TEAM_STATS_CACHE_TTL_MS = 5 * 60 * 1000;

  app.get('/api/loglig/team-stats', async (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, false)) return;

    const teamId = parsePositiveIntParam(req.query.teamId);
    const requestedLeagueId = parsePositiveIntParam(req.query.leagueId);
    const seasonId = parsePositiveIntParam(req.query.seasonId, 1795);
    const unionId = parsePositiveIntParam(req.query.unionId, 31);

    if (!teamId || !seasonId || !unionId) {
      res.status(400).json({
        ok: false,
        error: 'מזהה קבוצה חסר או לא תקין.',
      });
      return;
    }

    const cacheKey = `${teamId}:${requestedLeagueId ?? 0}:${seasonId}:${unionId}`;
    const cached = teamStatsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    try {
      const initialUrl = requestedLeagueId
        ? `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${teamId}?leagueId=${requestedLeagueId}&seasonId=${seasonId}`
        : `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${teamId}?seasonId=${seasonId}`;

      const initialResp = await fetch(initialUrl, { signal: AbortSignal.timeout(10000) });
      if (!initialResp.ok) {
        res.status(502).json({
          ok: false,
          error: `Loglig החזיר שגיאה (${initialResp.status}).`,
        });
        return;
      }

      const initialHtml = await initialResp.text();
      const allCompetitions = extractLogligAllCompetitions(initialHtml);
      const primaryComp =
        allCompetitions.find((c) => !c.isCup) ??
        allCompetitions.find((c) => c.leagueId === requestedLeagueId) ??
        allCompetitions.find((c) => c.isSelected) ??
        allCompetitions[0] ??
        null;

      const primaryLeagueId = primaryComp?.leagueId ?? requestedLeagueId ?? 0;
      const primaryLeagueName = primaryComp?.name ?? '';

      const requestedComp = allCompetitions.find((c) => c.leagueId === requestedLeagueId) ?? null;
      const initialParsed = parseLogligSchedules(initialHtml, teamId, {
        leagueId: requestedLeagueId ?? (primaryLeagueId || undefined),
        isCup: requestedComp ? requestedComp.isCup : false,
        competitionName: requestedComp?.name || primaryLeagueName || undefined,
      });

      const otherCompetitions = allCompetitions
        .filter((c) => c.leagueId !== requestedLeagueId)
        .slice(0, 4);

      const leagueTableUrl =
        primaryLeagueId > 0
          ? `https://loglig.com:2053/LeagueTable/Index?id=${primaryLeagueId}&seasonId=${seasonId}&union=${unionId}`
          : null;

      const [otherScheduleGames, tableResp] = await Promise.all([
        Promise.all(
          otherCompetitions.map(async (comp) => {
            const compUrl = `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${teamId}?leagueId=${comp.leagueId}&seasonId=${seasonId}`;
            try {
              const compResp = await fetch(compUrl, { signal: AbortSignal.timeout(10000) });
              if (!compResp.ok) {
                return {
                  comp,
                  teamTitle: '',
                  games: [] as ReturnType<typeof parseLogligSchedules>['games'],
                };
              }
              const compHtml = await compResp.text();
              const parsed = parseLogligSchedules(compHtml, teamId, {
                leagueId: comp.leagueId,
                isCup: comp.isCup,
                competitionName: comp.name,
              });
              return { comp, teamTitle: parsed.teamTitle, games: parsed.games };
            } catch {
              return {
                comp,
                teamTitle: '',
                games: [] as ReturnType<typeof parseLogligSchedules>['games'],
              };
            }
          })
        ),
        leagueTableUrl
          ? fetch(leagueTableUrl, { signal: AbortSignal.timeout(10000) }).catch(() => null)
          : Promise.resolve(null),
      ]);

      let standing = null;
      if (tableResp && tableResp.ok) {
        const tableHtml = await tableResp.text();
        standing = parseLogligStanding(tableHtml, teamId);
      }

      const rawCombinedGames = [
        ...initialParsed.games,
        ...otherScheduleGames.flatMap((entry) => entry.games),
      ];

      const seenGameIds = new Set<number>();
      const dedupedGames = rawCombinedGames.filter((g) => {
        if (!g.gameId) return true;
        if (seenGameIds.has(g.gameId)) return false;
        seenGameIds.add(g.gameId);
        return true;
      });

      const finishedJobs = dedupedGames
        .filter(
          (g) =>
            g.gameId &&
            g.homeTeamId &&
            g.guestTeamId &&
            (g.isFinished || (g.homeScore !== null && g.guestScore !== null))
        )
        .slice(0, 25);

      const detailByGameId = new Map<number, ReturnType<typeof parseLogligGameDetail> | null>();
      await runWithConcurrency(finishedJobs, 6, async (g) => {
        if (!g.gameId || !g.homeTeamId || !g.guestTeamId) return;
        const gLeagueId = g.leagueId ?? primaryLeagueId;
        if (!gLeagueId) return;
        const gameUrl = `https://loglig.com:2053/LeagueTable/GameSet/${g.gameId}?leagueId=${gLeagueId}&homeTeamId=${g.homeTeamId}&guestTeamId=${g.guestTeamId}&seasonId=${seasonId}&isModal=True`;
        try {
          const resp = await fetch(gameUrl, { signal: AbortSignal.timeout(10000) });
          if (!resp.ok) {
            detailByGameId.set(g.gameId, null);
            return;
          }
          const html = await resp.text();
          detailByGameId.set(g.gameId, parseLogligGameDetail(html, g.gameId));
        } catch {
          detailByGameId.set(g.gameId, null);
        }
      });

      const rosterSet = new Set<string>();
      const games = dedupedGames
        .map((g) => {
          const detail = g.gameId ? detailByGameId.get(g.gameId) ?? null : null;
          const isHome = g.homeTeamId === teamId || g.isHome;
          const homeScore = detail?.homeScore ?? g.homeScore;
          const guestScore = detail?.guestScore ?? g.guestScore;
          const hasScore = homeScore !== null && guestScore !== null;
          const ourScore = hasScore ? (isHome ? homeScore : guestScore) : null;
          const opponentScore = hasScore ? (isHome ? guestScore : homeScore) : null;

          let teamResult: 'W' | 'L' | 'D' | null = g.teamResult;
          if (ourScore !== null && opponentScore !== null) {
            teamResult = ourScore > opponentScore ? 'W' : ourScore < opponentScore ? 'L' : 'D';
          }

          const quarters =
            detail?.quarters && detail.quarters.length > 0
              ? normalizeLogligQuartersForTeam(detail.quarters, isHome)
              : [];

          const teamPlayers = detail
            ? isHome
              ? detail.homePlayers
              : detail.guestPlayers
            : [];

          for (const p of teamPlayers) {
            const cleanName = p.name.trim();
            if (cleanName) rosterSet.add(cleanName);
          }

          const opponentTeamId = isHome ? g.guestTeamId : g.homeTeamId;
          const opponent = isHome
            ? g.guestTeamName || detail?.guestTeamName || ''
            : g.homeTeamName || detail?.homeTeamName || '';

          return {
            gameId: g.gameId,
            leagueId: g.leagueId ?? primaryLeagueId,
            isCup: Boolean(g.isCup),
            competitionName: g.competitionName || primaryLeagueName || '',
            stage: g.stage,
            status: detail?.status || g.status,
            isFinished:
              g.isFinished ||
              (detail?.status || '').includes('נגמר') ||
              (detail?.status || '').includes('הסתיים'),
            dateStr: g.dateStr || detail?.dateStr || '',
            timeStr: g.timeStr,
            isoTimestamp: g.isoTimestamp,
            dayOfWeekHe: g.dayOfWeekHe,
            venue: g.venue || detail?.venue || '',
            homeTeamId: g.homeTeamId,
            homeTeamName: g.homeTeamName || detail?.homeTeamName || '',
            guestTeamId: g.guestTeamId,
            guestTeamName: g.guestTeamName || detail?.guestTeamName || '',
            opponentTeamId,
            opponent,
            isHome,
            ourScore,
            opponentScore,
            teamResult,
            quarters,
            teamPlayers,
          };
        })
        .sort((a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0));

      const altTitle = otherScheduleGames.find((o) => o.teamTitle)?.teamTitle ?? '';
      const teamName = standing?.teamName || initialParsed.teamTitle || altTitle || '';

      const payload = {
        ok: true,
        teamId,
        leagueId: primaryLeagueId,
        seasonId,
        teamName,
        leagueName: primaryLeagueName,
        standing,
        games,
        rosterNames: Array.from(rosterSet),
        fetchedAt: new Date().toISOString(),
      };

      if (teamStatsCache.size >= 60) {
        const oldestKey = teamStatsCache.keys().next().value;
        if (oldestKey) teamStatsCache.delete(oldestKey);
      }
      teamStatsCache.set(cacheKey, {
        expiresAt: Date.now() + TEAM_STATS_CACHE_TTL_MS,
        payload,
      });

      res.json(payload);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'לא ניתן לטעון כרגע את סטטיסטיקת הקבוצה מ-Loglig.',
      });
    }
  });

  app.get('/api/loglig/game/:gameId', async (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, false)) return;

    const gameId = parsePositiveIntParam(req.params.gameId);
    const leagueId = parsePositiveIntParam(req.query.leagueId);
    const homeTeamId = parsePositiveIntParam(req.query.homeTeamId);
    const guestTeamId = parsePositiveIntParam(req.query.guestTeamId);
    const seasonId = parsePositiveIntParam(req.query.seasonId, 1795);

    if (!gameId || !leagueId || !homeTeamId || !guestTeamId || !seasonId) {
      res.status(400).json({
        ok: false,
        error: 'פרמטרי משחק חסרים או לא תקינים.',
      });
      return;
    }

    const sourceUrl = `https://loglig.com:2053/LeagueTable/GameSet/${gameId}?leagueId=${leagueId}&homeTeamId=${homeTeamId}&guestTeamId=${guestTeamId}&seasonId=${seasonId}&isModal=True`;

    try {
      const resp = await fetch(sourceUrl, { signal: AbortSignal.timeout(10000) });
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          error: `Loglig החזיר שגיאה (${resp.status}).`,
        });
        return;
      }
      const html = await resp.text();
      const parsed = parseLogligGameDetail(html, gameId);
      res.json({
        ok: true,
        ...parsed,
        sourceUrl,
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'לא ניתן לטעון את פרטי המשחק מ-Loglig.',
      });
    }
  });

  app.post('/api/loglig/results', async (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, false)) return;

    const rawTeams = req.body?.teams;
    if (!Array.isArray(rawTeams) || rawTeams.length === 0 || rawTeams.length > 10) {
      res.status(400).json({
        ok: false,
        error: 'רשימת קבוצות לבדיקת תוצאות מול Loglig אינה תקינה.',
      });
      return;
    }

    const validatedTeams: Array<{ teamId: number; leagueId: number; seasonId: number }> = [];
    for (const item of rawTeams) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const teamId = parsePositiveIntParam(rec.teamId);
      const leagueId = parsePositiveIntParam(rec.leagueId);
      const seasonId = parsePositiveIntParam(rec.seasonId, 1795);
      if (teamId && leagueId && seasonId) {
        validatedTeams.push({ teamId, leagueId, seasonId });
      }
    }

    if (validatedTeams.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'לא סופקו מזהי קבוצות תקינים.',
      });
      return;
    }

    let partialErrors = 0;
    const detailCache = new Map<
      string,
      ReturnType<typeof parseLogligGameDetail> | null
    >();

    try {
      // 1. Fetch schedules for all requested teams in parallel
      const teamSchedules = await Promise.all(
        validatedTeams.map(async (t) => {
          const scheduleUrl = `https://loglig.com:2053/LeagueTable/TeamSchedulesLink/${t.teamId}?leagueId=${t.leagueId}&seasonId=${t.seasonId}`;
          try {
            const resp = await fetch(scheduleUrl, { signal: AbortSignal.timeout(10000) });
            if (!resp.ok) {
              partialErrors += 1;
              return { mapping: t, games: [] as ReturnType<typeof parseLogligSchedules>['games'] };
            }
            const html = await resp.text();
            const { games } = parseLogligSchedules(html, t.teamId);
            return { mapping: t, games };
          } catch {
            partialErrors += 1;
            return { mapping: t, games: [] as ReturnType<typeof parseLogligSchedules>['games'] };
          }
        })
      );

      // 2. Collect unique finished (or scored) games that need GameSet quarter details
      const uniqueJobs: Array<{
        cacheKey: string;
        gameId: number;
        leagueId: number;
        homeTeamId: number;
        guestTeamId: number;
        seasonId: number;
      }> = [];
      const seenKeys = new Set<string>();

      for (const { mapping, games } of teamSchedules) {
        for (const g of games) {
          if (!g.gameId || !g.homeTeamId || !g.guestTeamId) continue;
          if (!g.isFinished && (g.homeScore === null || g.guestScore === null)) continue;
          const cacheKey = `${g.gameId}:${mapping.leagueId}:${g.homeTeamId}:${g.guestTeamId}:${mapping.seasonId}`;
          if (seenKeys.has(cacheKey)) continue;
          seenKeys.add(cacheKey);
          uniqueJobs.push({
            cacheKey,
            gameId: g.gameId,
            leagueId: mapping.leagueId,
            homeTeamId: g.homeTeamId,
            guestTeamId: g.guestTeamId,
            seasonId: mapping.seasonId,
          });
        }
      }

      // 3. Fetch game details with bounded concurrency
      await runWithConcurrency(uniqueJobs, 6, async (job) => {
        const gameUrl = `https://loglig.com:2053/LeagueTable/GameSet/${job.gameId}?leagueId=${job.leagueId}&homeTeamId=${job.homeTeamId}&guestTeamId=${job.guestTeamId}&seasonId=${job.seasonId}&isModal=True`;
        try {
          const resp = await fetch(gameUrl, { signal: AbortSignal.timeout(10000) });
          if (!resp.ok) {
            partialErrors += 1;
            detailCache.set(job.cacheKey, null);
            return;
          }
          const html = await resp.text();
          detailCache.set(job.cacheKey, parseLogligGameDetail(html, job.gameId));
        } catch {
          partialErrors += 1;
          detailCache.set(job.cacheKey, null);
        }
      });

      // 4. Build per-team normalized results containing score + quarters
      const results: Array<{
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
        quarters: Array<{ quarter: number; label: string; ours: number; opponent: number }>;
      }> = [];

      for (const { mapping, games } of teamSchedules) {
        const chronological = [...games].sort(
          (a, b) => (a.isoTimestamp ?? 0) - (b.isoTimestamp ?? 0)
        );
        chronological.forEach((g, idx) => {
          if (!g.gameId || !g.homeTeamId || !g.guestTeamId) return;
          const cacheKey = `${g.gameId}:${mapping.leagueId}:${g.homeTeamId}:${g.guestTeamId}:${mapping.seasonId}`;
          const detail = detailCache.get(cacheKey);

          const homeScore = detail?.homeScore ?? g.homeScore;
          const guestScore = detail?.guestScore ?? g.guestScore;
          if (homeScore === null || guestScore === null) return;

          const isHome = g.homeTeamId === mapping.teamId;
          const quarters =
            detail?.quarters && detail.quarters.length > 0
              ? normalizeLogligQuartersForTeam(detail.quarters, isHome)
              : [];
          const stageDigits = g.stage.match(/\d+/);
          const roundHint = stageDigits ? Number(stageDigits[0]) : idx + 1;
          const opponent = isHome
            ? g.guestTeamName || detail?.guestTeamName || ''
            : g.homeTeamName || detail?.homeTeamName || '';

          results.push({
            teamId: mapping.teamId,
            leagueId: mapping.leagueId,
            seasonId: mapping.seasonId,
            gameId: g.gameId,
            status: detail?.status || g.status,
            isFinished:
              g.isFinished ||
              (detail?.status || '').includes('נגמר') ||
              (detail?.status || '').includes('הסתיים'),
            dateStr: g.dateStr || detail?.dateStr || '',
            isHome,
            homeTeamName: g.homeTeamName || detail?.homeTeamName || '',
            guestTeamName: g.guestTeamName || detail?.guestTeamName || '',
            opponent,
            homeScore,
            guestScore,
            ourScore: isHome ? homeScore : guestScore,
            opponentScore: isHome ? guestScore : homeScore,
            roundHint,
            quarters,
          });
        });
      }

      res.json({
        ok: true,
        results,
        partialErrors,
        fetchedAt: new Date().toISOString(),
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'לא ניתן לבדוק כרגע את תוצאות המשחקים מול Loglig.',
      });
    }
  });

  // Stats routes
  app.get('/api/stats/sheet-config', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, false);
    if (!user) return;
    if (isDemoSession(user)) {
      res.json({ ok: true, config: null });
      return;
    }
    const config = readStoredSheetConfig();
    const warning =
      !config && hasInvalidEnvSpreadsheetId()
        ? 'המשתנה STATS_SPREADSHEET_ID בהגדרות השרת מכיל ערך שאינו מזהה Google Sheets תקין. ניתן לחבר או ליצור מסמך חדש כאן.'
        : undefined;
    res.json({ ok: true, config, warning });
  });

  app.post('/api/stats/sheet-config', (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, true, 'admin')) return;
    const body = req.body as Record<string, unknown> | undefined;
    const config = body?.config as Record<string, unknown> | null | undefined;
    if (config === null) {
      writeStoredSheetConfig(null);
      res.json({ ok: true, config: null });
      return;
    }
    const spreadsheetId = String(config?.spreadsheetId ?? '').trim();
    if (!spreadsheetId || !isValidSpreadsheetId(spreadsheetId)) {
      res.status(400).json({ ok: false, error: 'מזהה גיליון Google Sheets אינו תקין.' });
      return;
    }
    const nextConfig: StoredSheetConfig = {
      spreadsheetId,
      spreadsheetTitle: String(config?.spreadsheetTitle ?? '').trim() || 'סטטיסטיקת משחקים',
      spreadsheetUrl:
        String(config?.spreadsheetUrl ?? '').trim() ||
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    };
    writeStoredSheetConfig(nextConfig);
    res.json({ ok: true, config: nextConfig });
  });

  // UI display settings (readable by all signed-in users, writable by admins only)
  app.get('/api/ui-settings', (req: Request, res: Response) => {
    if (!requireAppSession(req, res, false)) return;
    res.json({ ok: true, settings: readStoredUiSettings() });
  });

  app.post('/api/ui-settings', (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, true, 'admin')) return;
    const body = req.body as Record<string, unknown> | undefined;
    if (typeof body?.showCourtTab !== 'boolean') {
      res.status(400).json({ ok: false, error: 'ערך התצוגה עבור לשונית מגרש אינו תקין.' });
      return;
    }
    const nextSettings: StoredUiSettings = {
      showCourtTab: body.showCourtTab,
    };
    try {
      writeStoredUiSettings(nextSettings);
      res.json({ ok: true, settings: nextSettings });
    } catch {
      res.status(500).json({ ok: false, error: 'לא ניתן לשמור את הגדרות התצוגה.' });
    }
  });

  app.get('/api/stats/games', (req: Request, res: Response) => {
    const user = requireAppSession(req, res, false);
    if (!user) return;
    if (isDemoSession(user)) {
      res.json({ ok: true, games: [] });
      return;
    }
    const teamFilter = typeof req.query.team === 'string' ? req.query.team.trim() : '';
    const allGames = readStoredGames().filter((g) =>
      userCanAccessTeam(user, String(g.team ?? ''))
    );
    const games = teamFilter
      ? allGames.filter((g) => String(g.team ?? '').trim() === teamFilter)
      : allGames;
    res.json({ ok: true, games });
  });

  // Admin-only bulk sync of games loaded from Google Sheets so username/password users always see current stats
  app.post('/api/stats/games/sync', (req: Request, res: Response) => {
    if (!requireNonDemoSession(req, res, true, 'admin')) return;
    const body = req.body as { games?: unknown } | undefined;
    if (!Array.isArray(body?.games)) {
      res.status(400).json({ ok: false, error: 'רשימת משחקים לא תקינה.' });
      return;
    }
    const byId = new Map<string, Record<string, unknown>>();
    for (const g of readStoredGames()) {
      const id = String(g.id ?? '').trim();
      if (id) byId.set(id, g);
    }
    const now = new Date().toISOString();
    const incomingSlice = body.games.slice(0, 500);
    for (const raw of incomingSlice) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const g = raw as Record<string, unknown>;
      const id = String(g.id ?? '').trim();
      const team = String(g.team ?? '').trim();
      const opponent = String(g.opponent ?? '').trim();
      if (!id || !team || !opponent) continue;
      const existing = byId.get(id);
      const inTime = Date.parse(String(g.updatedAt ?? g.createdAt ?? '')) || 0;
      const exTime = existing
        ? Date.parse(String(existing.updatedAt ?? existing.createdAt ?? '')) || 0
        : -1;
      if (!existing || inTime >= exTime) {
        byId.set(id, {
          ...g,
          id,
          team,
          opponent,
          round: Math.max(1, clampNonNegInt(g.round, 1)),
          dateStr: String(g.dateStr ?? '').trim(),
          isHome: Boolean(g.isHome),
          ourScore: clampNonNegInt(g.ourScore, 0),
          opponentScore: clampNonNegInt(g.opponentScore, 0),
          createdAt: typeof g.createdAt === 'string' && g.createdAt ? g.createdAt : now,
          updatedAt: typeof g.updatedAt === 'string' && g.updatedAt ? g.updatedAt : now,
        });
      }
    }
    const merged = Array.from(byId.values());
    try {
      writeStoredGames(merged);
      res.json({ ok: true, games: merged });
    } catch {
      res.status(500).json({ ok: false, error: 'לא ניתן לסנכרן את המשחקים לשרת.' });
    }
  });

  app.post('/api/stats/games', (req: Request, res: Response) => {
    const user = requireNonDemoSession(req, res, true);
    if (!user) return;
    if (user.role === 'viewer') {
      res.status(403).json({ ok: false, error: 'למשתמש צופה אין הרשאת שמירה או עריכה.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const incomingGame = body?.game as Record<string, unknown> | undefined;
    if (!incomingGame || typeof incomingGame !== 'object' || Array.isArray(incomingGame)) {
      res.status(400).json({ ok: false, error: 'נתוני משחק לא תקינים.' });
      return;
    }

    const team = String(incomingGame.team ?? '').trim();
    const opponent = String(incomingGame.opponent ?? '').trim();
    if (!team || !opponent) {
      res.status(400).json({ ok: false, error: 'יש להזין שם קבוצה ושם יריבה.' });
      return;
    }

    if (!userCanAccessTeam(user, team)) {
      res.status(403).json({ ok: false, error: 'אין לך הרשאה לקבוצה זו.' });
      return;
    }

    const id =
      typeof incomingGame.id === 'string' && incomingGame.id.trim()
        ? incomingGame.id.trim()
        : `g-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const existing = readStoredGames();
    const idx = existing.findIndex((g) => String(g.id ?? '') === id);

    // Strictly enforce: ONLY admin can edit an existing game.
    if (idx >= 0 && user.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'רק מנהל מערכת מורשה לערוך משחק קיים.' });
      return;
    }

    const now = new Date().toISOString();

    const sanitizedGame: Record<string, unknown> = {
      ...incomingGame,
      id,
      team,
      opponent,
      round: Math.max(1, clampNonNegInt(incomingGame.round, 1)),
      dateStr: String(incomingGame.dateStr ?? '').trim(),
      isHome: Boolean(incomingGame.isHome),
      ourScore: clampNonNegInt(incomingGame.ourScore, 0),
      opponentScore: clampNonNegInt(incomingGame.opponentScore, 0),
      updatedAt: now,
      createdAt:
        typeof incomingGame.createdAt === 'string' && incomingGame.createdAt
          ? incomingGame.createdAt
          : now,
    };

    if (idx >= 0) {
      existing[idx] = sanitizedGame;
    } else {
      existing.push(sanitizedGame);
    }
    writeStoredGames(existing);
    res.json({ ok: true, game: sanitizedGame });
  });

  app.delete('/api/stats/games/:id', (req: Request, res: Response) => {
    const user = requireNonDemoSession(req, res, true, 'admin');
    if (!user) return;
    const id = String(req.params.id ?? '').trim();
    if (!id) {
      res.status(400).json({ ok: false, error: 'מזהה משחק חסר.' });
      return;
    }
    const existing = readStoredGames();
    const next = existing.filter((g) => String(g.id ?? '') !== id);
    if (next.length === existing.length) {
      res.status(404).json({ ok: false, error: 'המשחק לא נמצא.' });
      return;
    }
    writeStoredGames(next);
    res.json({ ok: true });
  });

  // Fallback for unknown API routes
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'Not found' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws-when-hmr-off',
          enforce: 'post',
          transform(code, id) {
            if (
              id.endsWith('/vite/dist/client/client.mjs') ||
              id.includes('/@vite/client')
            ) {
              return {
                code: code
                  .replace(
                    'else throw new SendBeforeConnectError("send was called before connect");',
                    'else return;'
                  )
                  .replace(
                    'else throw new SendBeforeConnectError("invoke was called before connect");',
                    'else return;'
                  )
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR/WS disabled in preview environment */'
                  ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      if (indexHtml.startsWith(distDir + path.sep) && fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('App build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
