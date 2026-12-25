import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  LogOut,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { GameStatEntry, LogligGameResult, Player } from '../types/basketball';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import {
  clearGoogleAccessToken,
  getGoogleConfigError,
  googleSignIn,
  googleSignOut,
  GoogleUser,
  initGoogleAuth,
} from '../utils/googleSheetsAuth';
import {
  createDedicatedStatsSpreadsheet,
  DEFAULT_STATS_SPREADSHEET_ID,
  DEFAULT_STATS_SPREADSHEET_TITLE,
  DEFAULT_STATS_SPREADSHEET_URL,
  enrichGamePlayersWithRoster,
  enrichGamesWithRoster,
  ensureStatsTabsExist,
  fetchSpreadsheetMetadata,
  GAMES_SHEET_TITLE,
  isValidSpreadsheetId,
  parseSpreadsheetInput,
  PLAYERS_SHEET_TITLE,
  readGamesFromSpreadsheet,
  SheetConfig,
  SheetsAuthError,
  USERS_SHEET_TITLE,
  writeAllGamesToSpreadsheet,
} from '../utils/googleSheetsStats';
import {
  applyLogligOverridesToGames,
  fetchAllLogligResults,
  loadLogligResultsCache,
  saveLogligResultsCache,
} from '../utils/logligSync';
import {
  loadLocalGamesCache,
  mergeGamesById,
  saveLocalGamesCache,
} from '../utils/statsMatching';
import { DEMO_LOGLIG_RESULTS, DEMO_STATS_GAMES } from '../data/demoFullDataset';

const LOCAL_SHEET_CONFIG_KEY = 'hamishiot_stats_sheet_config_v1';

export const DEFAULT_STATS_SHEET_CONFIG: SheetConfig = {
  spreadsheetId: DEFAULT_STATS_SPREADSHEET_ID,
  spreadsheetTitle: DEFAULT_STATS_SPREADSHEET_TITLE,
  spreadsheetUrl: DEFAULT_STATS_SPREADSHEET_URL,
};

export type PendingSheetMutation =
  | {
      kind: 'save-game';
      game: GameStatEntry;
      nextGames: GameStatEntry[];
      isEdit: boolean;
    }
  | {
      kind: 'delete-game';
      game: GameStatEntry;
      nextGames: GameStatEntry[];
    }
  | {
      kind: 'sync-local';
      gamesToWrite: GameStatEntry[];
    }
  | {
      kind: 'init-existing-tabs';
      spreadsheetId: string;
      spreadsheetTitle: string;
      spreadsheetUrl: string;
      missingTabs: string[];
    }
  | {
      kind: 'connect-to-sync';
      actionLabel: string;
      followUp:
        | {
            kind: 'save-game';
            game: GameStatEntry;
            nextGames: GameStatEntry[];
            isEdit: boolean;
          }
        | {
            kind: 'sync-local';
            gamesToWrite: GameStatEntry[];
          };
    };

function buildAuthHeaders(authToken: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

function loadLocalSheetConfig(): SheetConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_SHEET_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SheetConfig>;
    const id = typeof parsed?.spreadsheetId === 'string' ? parsed.spreadsheetId.trim() : '';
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
    if (raw) {
      localStorage.removeItem(LOCAL_SHEET_CONFIG_KEY);
    }
    return null;
  } catch {
    return null;
  }
}

function saveLocalSheetConfig(config: SheetConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(LOCAL_SHEET_CONFIG_KEY);
    } else {
      localStorage.setItem(LOCAL_SHEET_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

interface UseStatsGoogleSheetsOptions {
  authToken: string;
  userRole?: 'admin' | 'coach' | 'viewer';
  isDemo?: boolean;
  rosterPlayers?: Player[];
  onSessionExpired: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export function useStatsGoogleSheets({
  authToken,
  userRole = 'viewer',
  isDemo = false,
  rosterPlayers = [],
  onSessionExpired,
  onNotify,
}: UseStatsGoogleSheetsOptions) {
  const [rawGames, setRawGames] = useState<GameStatEntry[]>(() =>
    isDemo ? DEMO_STATS_GAMES : loadLocalGamesCache()
  );
  const [logligResults, setLogligResults] = useState<LogligGameResult[]>(() =>
    isDemo ? DEMO_LOGLIG_RESULTS : loadLogligResultsCache()
  );
  const [isCheckingLoglig, setIsCheckingLoglig] = useState(false);
  const [logligCheckedAt, setLogligCheckedAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(!isDemo);
  const [statsLoaded, setStatsLoaded] = useState(isDemo);
  const [loadError, setLoadError] = useState<string | null>(null);

  const allGames = useMemo(
    () => enrichGamesWithRoster(applyLogligOverridesToGames(rawGames, logligResults), rosterPlayers),
    [rawGames, logligResults, rosterPlayers]
  );

  const rawGamesRef = useRef<GameStatEntry[]>(rawGames);
  const allGamesRef = useRef<GameStatEntry[]>(allGames);
  const logligResultsRef = useRef<LogligGameResult[]>(logligResults);
  useEffect(() => {
    rawGamesRef.current = rawGames;
  }, [rawGames]);
  useEffect(() => {
    allGamesRef.current = allGames;
  }, [allGames]);
  useEffect(() => {
    logligResultsRef.current = logligResults;
  }, [logligResults]);

  // Google Sheets integration state (access token is kept strictly in React state / memory)
  const [googleUser, setGoogleUser] = useState<GoogleUser | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [isCheckingGoogleAuth, setIsCheckingGoogleAuth] = useState(!isDemo);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig | null>(() =>
    isDemo ? null : loadLocalSheetConfig() ?? DEFAULT_STATS_SHEET_CONFIG
  );
  const [isSheetBusy, setIsSheetBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [lastSheetSyncAt, setLastSheetSyncAt] = useState<string | null>(null);
  const [existingSheetInput, setExistingSheetInput] = useState('');
  const [showLinkExisting, setShowLinkExisting] = useState(false);
  const [pendingMutation, setPendingMutation] = useState<PendingSheetMutation | null>(null);

  const initialAutoReadDoneRef = useRef<string | null>(null);

  const handleSheetsError = useCallback(
    (err: unknown, fallbackMessage: string) => {
      if (err instanceof SheetsAuthError && err.status === 401) {
        clearGoogleAccessToken();
        setGoogleAccessToken(null);
        setGoogleUser(null);
        setSheetError('פג תוקף ההתחברות ל-Google. יש להתחבר מחדש כדי להמשיך בסנכרון.');
        onNotify('error', 'פג תוקף ההתחברות ל-Google. התחבר מחדש.');
        return;
      }
      let msg = err instanceof Error ? err.message : fallbackMessage;
      if (err instanceof SheetsAuthError && err.status === 404) {
        if (
          !err.spreadsheetId &&
          sheetConfig?.spreadsheetId &&
          !msg.includes(sheetConfig.spreadsheetId)
        ) {
          msg = `${msg} [מזהה: ${sheetConfig.spreadsheetId}]`;
        }
        if (googleUser?.email && !msg.includes(googleUser.email)) {
          msg = `${msg} (מחובר כעת: ${googleUser.email})`;
        }
      }
      setSheetError(msg || fallbackMessage);
      onNotify('error', msg || fallbackMessage);
    },
    [googleUser?.email, onNotify, sheetConfig?.spreadsheetId]
  );

  const persistSheetConfig = useCallback(
    async (config: SheetConfig | null) => {
      if (config && !isValidSpreadsheetId(config.spreadsheetId)) {
        setSheetError('מזהה מסמך Google Sheets אינו תקין ולכן לא נשמר.');
        setSheetConfig(null);
        saveLocalSheetConfig(null);
        return;
      }
      setSheetConfig(config);
      saveLocalSheetConfig(config);
      try {
        const res = await fetch('/api/stats/sheet-config', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            ...buildAuthHeaders(authToken),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ config }),
        });
        if (res.status === 401) {
          onSessionExpired();
        }
      } catch {
        // Non-fatal: localStorage still retains non-secret Sheet reference
      }
    },
    [authToken, onSessionExpired]
  );

  const fetchSheetConfigFromServer = useCallback(async () => {
    if (isDemo) return;
    try {
      const res = await fetch('/api/stats/sheet-config', {
        method: 'GET',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: SheetConfig | null;
        warning?: string;
      };
      if (res.ok && data.ok) {
        if (data.config && isValidSpreadsheetId(data.config.spreadsheetId)) {
          setSheetConfig(data.config);
          saveLocalSheetConfig(data.config);
        } else {
          const localCfg = loadLocalSheetConfig() ?? DEFAULT_STATS_SHEET_CONFIG;
          setSheetConfig(localCfg);
          if (data.warning) {
            setSheetError(data.warning);
          }
        }
      }
    } catch {
      // Fallback to localStorage config already initialized
    }
  }, [authToken, isDemo, onSessionExpired]);

  const fetchGames = useCallback(async () => {
    if (isDemo) {
      setIsLoading(false);
      setStatsLoaded(true);
      setLoadError(null);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/stats/games', {
        method: 'GET',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        games?: GameStatEntry[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'לא ניתן לטעון את נתוני הסטטיסטיקה.');
      }
      const serverGames = Array.isArray(data.games) ? data.games : [];
      const cached = loadLocalGamesCache();
      const merged = mergeGamesById(serverGames, cached);
      rawGamesRef.current = merged;
      setRawGames(merged);
      if (merged.length > 0) {
        saveLocalGamesCache(merged);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'שגיאה בטעינת הסטטיסטיקה.');
    } finally {
      setIsLoading(false);
      setStatsLoaded(true);
    }
  }, [authToken, isDemo, onSessionExpired]);

  const refreshLogligResults = useCallback(async () => {
    if (isDemo) return;
    setIsCheckingLoglig(true);
    try {
      const data = await fetchAllLogligResults(authToken);
      if (Array.isArray(data.results)) {
        // Keep previous entries only if this was a partial failure and returned fewer items for a team
        setLogligResults((prev) => {
          if (!data.partialErrors || data.partialErrors === 0) {
            saveLogligResultsCache(data.results);
            logligResultsRef.current = data.results;
            return data.results;
          }
          const byKey = new Map<string, LogligGameResult>();
          for (const r of prev) {
            byKey.set(`${r.teamId}:${r.gameId}`, r);
          }
          for (const r of data.results) {
            byKey.set(`${r.teamId}:${r.gameId}`, r);
          }
          const merged = Array.from(byKey.values());
          saveLogligResultsCache(merged);
          logligResultsRef.current = merged;
          return merged;
        });
        setLogligCheckedAt(data.fetchedAt || new Date().toISOString());
      }
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        (err as { status?: number }).status === 401
      ) {
        onSessionExpired();
      }
      // On network failure, keep existing cached Loglig results or fall back to scanned forms
    } finally {
      setIsCheckingLoglig(false);
    }
  }, [authToken, isDemo, onSessionExpired]);

  useEffect(() => {
    if (isDemo) return;
    void fetchGames();
    void fetchSheetConfigFromServer();
    void refreshLogligResults();
  }, [fetchGames, fetchSheetConfigFromServer, isDemo, refreshLogligResults]);

  useEffect(() => {
    if (isDemo) {
      setIsCheckingGoogleAuth(false);
      return;
    }
    const unsubscribe = initGoogleAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setGoogleAccessToken(accessToken);
        setIsCheckingGoogleAuth(false);
        setSheetError(null);
      },
      () => {
        setGoogleUser(null);
        setGoogleAccessToken(null);
        setIsCheckingGoogleAuth(false);
      }
    );
    return unsubscribe;
  }, [isDemo]);

  const loadFromGoogleSheet = useCallback(
    async (config: SheetConfig, token: string, silent = false) => {
      setIsSheetBusy(true);
      setSheetError(null);
      try {
        const { games: sheetGames, metadata } = await readGamesFromSpreadsheet(
          config.spreadsheetId,
          token
        );
        if (
          metadata.title !== config.spreadsheetTitle ||
          metadata.spreadsheetUrl !== config.spreadsheetUrl
        ) {
          void persistSheetConfig({
            spreadsheetId: metadata.spreadsheetId,
            spreadsheetTitle: metadata.title,
            spreadsheetUrl: metadata.spreadsheetUrl,
          });
        }
        const hasGamesTab = metadata.sheetTitles.includes(GAMES_SHEET_TITLE);
        const hadNoGamesBefore = rawGamesRef.current.length === 0;
        if (sheetGames.length > 0) {
          const merged = mergeGamesById(sheetGames, loadLocalGamesCache());
          rawGamesRef.current = merged;
          setRawGames(merged);
          saveLocalGamesCache(merged);

          if (userRole === 'admin') {
            try {
              const syncRes = await fetch('/api/stats/games/sync', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                  ...buildAuthHeaders(authToken),
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ games: sheetGames }),
              });
              if (syncRes.status === 401) {
                onSessionExpired();
                return;
              }
              if (syncRes.ok) {
                const syncData = (await syncRes.json().catch(() => ({}))) as {
                  ok?: boolean;
                  games?: GameStatEntry[];
                };
                if (syncData.ok && Array.isArray(syncData.games) && syncData.games.length > 0) {
                  rawGamesRef.current = syncData.games;
                  setRawGames(syncData.games);
                  saveLocalGamesCache(syncData.games);
                }
              }
            } catch {
              // Non-fatal: games remain loaded from Google Sheets in memory and local cache
            }
          }
        }
        setLastSheetSyncAt(
          new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
        );
        if (!hasGamesTab) {
          const msg = `במסמך "${metadata.title}" לא נמצאה הלשונית ״${GAMES_SHEET_TITLE}״.`;
          setSheetError(msg);
          if (!silent) {
            onNotify('info', msg);
          }
        } else if (!silent || (hadNoGamesBefore && sheetGames.length > 0)) {
          onNotify(
            'success',
            sheetGames.length > 0
              ? `נטענו ${sheetGames.length} משחקים ממסמך Google Sheets.`
              : 'החיבור למסמך Google Sheets תקין (אין עדיין משחקים בגיליון).'
          );
        }
      } catch (err) {
        handleSheetsError(err, 'לא ניתן לקרוא נתונים ממסמך Google Sheets.');
      } finally {
        setIsSheetBusy(false);
      }
    },
    [authToken, handleSheetsError, onNotify, onSessionExpired, persistSheetConfig, userRole]
  );

  useEffect(() => {
    if (!googleAccessToken || !sheetConfig) {
      initialAutoReadDoneRef.current = null;
      return;
    }
    if (!isValidSpreadsheetId(sheetConfig.spreadsheetId)) {
      initialAutoReadDoneRef.current = null;
      setSheetConfig(DEFAULT_STATS_SHEET_CONFIG);
      saveLocalSheetConfig(null);
      setSheetError('מזהה מסמך Google Sheets השמור לא היה תקין ואופס למסמך ברירת המחדל.');
      return;
    }
    const key = `${sheetConfig.spreadsheetId}:${googleAccessToken.slice(0, 10)}`;
    if (initialAutoReadDoneRef.current === key) return;
    initialAutoReadDoneRef.current = key;
    void loadFromGoogleSheet(sheetConfig, googleAccessToken, true);
  }, [googleAccessToken, loadFromGoogleSheet, sheetConfig]);

  const handleGoogleSignIn = async () => {
    setIsSigningInGoogle(true);
    setSheetError(null);
    try {
      const result = await googleSignIn();
      if (result) {
        if (pendingMutation?.kind === 'connect-to-sync' && sheetConfig) {
          if (pendingMutation.followUp.kind === 'sync-local') {
            // Skip auto-read so a deleted game is not merged back before the user confirms syncing
            initialAutoReadDoneRef.current = `${sheetConfig.spreadsheetId}:${result.accessToken.slice(0, 10)}`;
          }
          setPendingMutation(pendingMutation.followUp);
        }
        setGoogleUser(result.user);
        setGoogleAccessToken(result.accessToken);
        onNotify('success', `מחובר אל Google Sheets בתור ${result.user.email || 'משתמש Google'}.`);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const msg =
        rawMsg.includes('popup') || rawMsg.includes('cancelled')
          ? 'ההתחברות בוטלה או נחסמה על ידי הדפדפן. יש לאפשר חלונות קופצים ולנסות שוב.'
          : rawMsg || 'לא ניתן להתחבר ל-Google כרגע.';
      setSheetError(msg);
      onNotify('error', msg);
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await googleSignOut();
      setGoogleUser(null);
      setGoogleAccessToken(null);
      setSheetError(null);
      onNotify('info', 'החיבור לחשבון Google נסגר.');
    } catch {
      clearGoogleAccessToken();
      setGoogleUser(null);
      setGoogleAccessToken(null);
    }
  };

  const handleCreateDedicatedSheet = async () => {
    if (!googleAccessToken) return;
    setIsSheetBusy(true);
    setSheetError(null);
    try {
      const created = await createDedicatedStatsSpreadsheet(googleAccessToken);
      initialAutoReadDoneRef.current = `${created.spreadsheetId}:${googleAccessToken.slice(0, 10)}`;
      await persistSheetConfig(created);
      setShowLinkExisting(false);
      setLastSheetSyncAt(
        new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
      );
      onNotify('success', `נוצר מסמך Google Sheets ייעודי חדש: "${created.spreadsheetTitle}".`);
      if (pendingMutation?.kind === 'connect-to-sync') {
        setPendingMutation(pendingMutation.followUp);
      } else if (allGamesRef.current.length > 0) {
        setPendingMutation({ kind: 'sync-local', gamesToWrite: allGamesRef.current });
      }
    } catch (err) {
      handleSheetsError(err, 'לא ניתן ליצור מסמך Google Sheets חדש.');
    } finally {
      setIsSheetBusy(false);
    }
  };

  const handleLinkExistingSheet = async () => {
    if (!googleAccessToken) return;
    const parsed = parseSpreadsheetInput(existingSheetInput);
    if ('error' in parsed) {
      setSheetError(parsed.error);
      return;
    }
    const spreadsheetId = parsed.id;
    setIsSheetBusy(true);
    setSheetError(null);
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId, googleAccessToken);
      const missingTabs: string[] = [];
      if (!meta.sheetTitles.includes(GAMES_SHEET_TITLE)) missingTabs.push(GAMES_SHEET_TITLE);
      if (!meta.sheetTitles.includes(PLAYERS_SHEET_TITLE)) missingTabs.push(PLAYERS_SHEET_TITLE);
      if (!meta.sheetTitles.includes(USERS_SHEET_TITLE)) missingTabs.push(USERS_SHEET_TITLE);

      if (missingTabs.length > 0) {
        setPendingMutation({
          kind: 'init-existing-tabs',
          spreadsheetId: meta.spreadsheetId,
          spreadsheetTitle: meta.title,
          spreadsheetUrl: meta.spreadsheetUrl,
          missingTabs,
        });
        return;
      }

      const nextCfg: SheetConfig = {
        spreadsheetId: meta.spreadsheetId,
        spreadsheetTitle: meta.title,
        spreadsheetUrl: meta.spreadsheetUrl,
      };
      const wasConnectPrompt = pendingMutation?.kind === 'connect-to-sync';
      await persistSheetConfig(nextCfg);
      setExistingSheetInput('');
      setShowLinkExisting(false);
      await loadFromGoogleSheet(nextCfg, googleAccessToken, false);
      if (wasConnectPrompt && allGamesRef.current.length > 0) {
        setPendingMutation({ kind: 'sync-local', gamesToWrite: allGamesRef.current });
      }
    } catch (err) {
      handleSheetsError(
        err,
        'לא ניתן לגשת למסמך שצוין. ודא שלחשבון Google שלך יש הרשאה למסמך.'
      );
    } finally {
      setIsSheetBusy(false);
    }
  };

  const persistGameLocallyAndServer = async (
    game: GameStatEntry
  ): Promise<GameStatEntry | null> => {
    const res = await fetch('/api/stats/games', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        ...buildAuthHeaders(authToken),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ game }),
    });
    if (res.status === 401) {
      onSessionExpired();
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      game?: GameStatEntry;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.game) {
      throw new Error(data.error || 'לא ניתן לשמור את המשחק.');
    }
    const saved = data.game;
    const prevRaw = rawGamesRef.current;
    const exists = prevRaw.some((g) => g.id === saved.id);
    const nextRaw = exists
      ? prevRaw.map((g) => (g.id === saved.id ? saved : g))
      : [...prevRaw, saved];
    rawGamesRef.current = nextRaw;
    setRawGames(nextRaw);
    saveLocalGamesCache(nextRaw);
    return saved;
  };

  const handleSaveGame = async (game: GameStatEntry) => {
    const enrichedGame = enrichGamePlayersWithRoster(game, rosterPlayers);
    if (isDemo) {
      const prevRaw = rawGamesRef.current;
      const exists = prevRaw.some((g) => g.id === enrichedGame.id);
      const nextRaw = exists
        ? prevRaw.map((g) => (g.id === enrichedGame.id ? enrichedGame : g))
        : [...prevRaw, enrichedGame];
      rawGamesRef.current = nextRaw;
      setRawGames(nextRaw);
      onNotify('info', 'השינוי נשמר זמנית בהפעלת ההדגמה בלבד (ללא שמירה בשרת).');
      return;
    }
    const isEdit = rawGamesRef.current.some((g) => g.id === enrichedGame.id);
    const saved = await persistGameLocallyAndServer(enrichedGame);
    if (!saved) return;

    const nextEffective = enrichGamesWithRoster(
      applyLogligOverridesToGames(rawGamesRef.current, logligResultsRef.current),
      rosterPlayers
    );
    const savedEffective = nextEffective.find((g) => g.id === saved.id) ?? saved;

    onNotify('success', `סטטיסטיקת מחזור ${savedEffective.round} מול ${savedEffective.opponent} נשמרה באפליקציה.`);

    if (googleAccessToken && sheetConfig) {
      setPendingMutation({
        kind: 'save-game',
        game: savedEffective,
        nextGames: nextEffective,
        isEdit,
      });
    } else {
      setPendingMutation({
        kind: 'connect-to-sync',
        actionLabel: `מחזור ${savedEffective.round} מול ${savedEffective.opponent} (${savedEffective.ourScore}–${savedEffective.opponentScore})`,
        followUp: {
          kind: 'save-game',
          game: savedEffective,
          nextGames: nextEffective,
          isEdit,
        },
      });
    }
  };

  const handleDeleteGameWithoutConfirm = useCallback(
    async (game: GameStatEntry) => {
      if (isDemo) {
        const nextRaw = rawGamesRef.current.filter((g) => g.id !== game.id);
        rawGamesRef.current = nextRaw;
        setRawGames(nextRaw);
        onNotify('info', 'המשחק הוסר זמנית בהפעלת ההדגמה בלבד.');
        return;
      }
      const res = await fetch(`/api/stats/games/${encodeURIComponent(game.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: buildAuthHeaders(authToken),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok && res.status !== 404) {
        throw new Error('לא ניתן למחוק את המשחק.');
      }
      const nextRaw = rawGamesRef.current.filter((g) => g.id !== game.id);
      rawGamesRef.current = nextRaw;
      setRawGames(nextRaw);
      saveLocalGamesCache(nextRaw);
      const nextEffective = applyLogligOverridesToGames(nextRaw, logligResultsRef.current);
      onNotify('info', `טופס המשחק של מחזור ${game.round} מול ${game.opponent} הוסר.`);
      if (googleAccessToken && sheetConfig) {
        setPendingMutation({ kind: 'sync-local', gamesToWrite: nextEffective });
      } else {
        setPendingMutation({
          kind: 'connect-to-sync',
          actionLabel: `מחיקת מחזור ${game.round} מול ${game.opponent}`,
          followUp: { kind: 'sync-local', gamesToWrite: nextEffective },
        });
      }
    },
    [authToken, googleAccessToken, isDemo, onNotify, onSessionExpired, sheetConfig]
  );

  const handleConfirmPendingMutation = async () => {
    if (!pendingMutation) return;
    const mutation = pendingMutation;
    setIsSheetBusy(true);
    setSheetError(null);

    try {
      if (mutation.kind === 'init-existing-tabs') {
        if (!googleAccessToken) {
          throw new SheetsAuthError('נדרשת התחברות ל-Google.', 401);
        }
        const meta = await ensureStatsTabsExist(mutation.spreadsheetId, googleAccessToken);
        const nextCfg: SheetConfig = {
          spreadsheetId: meta.spreadsheetId,
          spreadsheetTitle: meta.title,
          spreadsheetUrl: meta.spreadsheetUrl,
        };
        await persistSheetConfig(nextCfg);
        setExistingSheetInput('');
        setShowLinkExisting(false);
        setPendingMutation(null);
        await loadFromGoogleSheet(nextCfg, googleAccessToken, false);
        return;
      }

      if (mutation.kind === 'sync-local') {
        if (!googleAccessToken || !sheetConfig) {
          throw new SheetsAuthError('נדרש חיבור פעיל למסמך Google Sheets.', 401);
        }
        await writeAllGamesToSpreadsheet(
          sheetConfig.spreadsheetId,
          googleAccessToken,
          mutation.gamesToWrite,
          rosterPlayers
        );
        setLastSheetSyncAt(
          new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
        );
        setPendingMutation(null);
        onNotify(
          'success',
          `סונכרנו ${mutation.gamesToWrite.length} משחקים למסמך Google Sheets בהצלחה.`
        );
        return;
      }

      if (mutation.kind === 'save-game') {
        if (!googleAccessToken || !sheetConfig) {
          throw new SheetsAuthError('נדרש חיבור פעיל למסמך Google Sheets.', 401);
        }
        await writeAllGamesToSpreadsheet(
          sheetConfig.spreadsheetId,
          googleAccessToken,
          mutation.nextGames,
          rosterPlayers
        );
        setLastSheetSyncAt(
          new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
        );
        setPendingMutation(null);
        onNotify(
          'success',
          `סטטיסטיקת מחזור ${mutation.game.round} מול ${mutation.game.opponent} סונכרנה גם ל-Google Sheets.`
        );
        return;
      }

      if (mutation.kind === 'delete-game') {
        const { game, nextGames } = mutation;
        const res = await fetch(`/api/stats/games/${encodeURIComponent(game.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: buildAuthHeaders(authToken),
        });
        if (res.status === 401) {
          setPendingMutation(null);
          onSessionExpired();
          return;
        }
        if (!res.ok && res.status !== 404) {
          throw new Error('לא ניתן למחוק את המשחק.');
        }

        if (googleAccessToken && sheetConfig) {
          await writeAllGamesToSpreadsheet(
            sheetConfig.spreadsheetId,
            googleAccessToken,
            nextGames,
            rosterPlayers
          );
          setLastSheetSyncAt(
            new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })
          );
        }

        const nextRaw = rawGamesRef.current.filter((g) => g.id !== game.id);
        rawGamesRef.current = nextRaw;
        setRawGames(nextRaw);
        saveLocalGamesCache(nextRaw);
        setPendingMutation(null);
        onNotify(
          'info',
          googleAccessToken && sheetConfig
            ? `מחזור ${game.round} הוסר מהסטטיסטיקה וממסמך Google Sheets.`
            : `מחזור ${game.round} הוסר מהסטטיסטיקה.`
        );
      }
    } catch (err) {
      setPendingMutation(null);
      handleSheetsError(err, 'אירעה שגיאה בעדכון מסמך Google Sheets.');
    } finally {
      setIsSheetBusy(false);
    }
  };

  return {
    allGames,
    logligResults,
    isCheckingLoglig,
    logligCheckedAt,
    refreshLogligResults,
    isLoading,
    statsLoaded,
    loadError,
    fetchGames,
    handleSaveGame,
    handleDeleteGameWithoutConfirm,
    googleUser,
    googleAccessToken,
    isCheckingGoogleAuth,
    isSigningInGoogle,
    sheetConfig,
    isSheetBusy,
    sheetError,
    setSheetError,
    lastSheetSyncAt,
    existingSheetInput,
    setExistingSheetInput,
    showLinkExisting,
    setShowLinkExisting,
    pendingMutation,
    setPendingMutation,
    loadFromGoogleSheet,
    persistSheetConfig,
    handleGoogleSignIn,
    handleGoogleSignOut,
    handleCreateDedicatedSheet,
    handleLinkExistingSheet,
    handleConfirmPendingMutation,
  };
}

export type StatsGoogleSheetsController = ReturnType<typeof useStatsGoogleSheets>;

interface StatsGoogleSheetsCardProps {
  sheets: StatsGoogleSheetsController;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}

export function StatsGoogleSheetsCard({ sheets, onNotify }: StatsGoogleSheetsCardProps) {
  const {
    allGames,
    googleUser,
    googleAccessToken,
    isCheckingGoogleAuth,
    isSigningInGoogle,
    sheetConfig,
    isSheetBusy,
    sheetError,
    setSheetError,
    lastSheetSyncAt,
    existingSheetInput,
    setExistingSheetInput,
    showLinkExisting,
    setShowLinkExisting,
    setPendingMutation,
    loadFromGoogleSheet,
    persistSheetConfig,
    handleGoogleSignIn,
    handleGoogleSignOut,
    handleCreateDedicatedSheet,
    handleLinkExistingSheet,
  } = sheets;

  return (
    <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#15803D]/10 text-[#15803D] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-bold text-[#14181F] flex items-center gap-2">
              <span>מסמך Google Sheets ייעודי לסטטיסטיקה</span>
              {googleAccessToken && sheetConfig && (
                <span className="text-[11px] font-medium text-[#15803D] bg-[#15803D]/10 px-2 py-0.5 rounded-md">
                  מחובר
                </span>
              )}
            </h2>
            <p className="text-[11px] text-[#5B6472] leading-snug">
              {googleAccessToken && sheetConfig
                ? `נשמר במסמך נפרד וזמין מכל מכשיר ולאחר כל עדכון גרסה${lastSheetSyncAt ? ` · סונכרן ב-${lastSheetSyncAt}` : ''}.`
                : 'שמור את כל נתוני הסטטיסטיקה במסמך Google Sheets נפרד כדי שיישמרו בין מכשירים, משתמשים ועדכוני גרסה.'}
            </p>
          </div>
        </div>

        {googleUser && googleAccessToken && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#5B6472] truncate max-w-[190px]">
              {googleUser.email || googleUser.displayName}
            </span>
            <button
              type="button"
              onClick={() => void handleGoogleSignOut()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-[#232933] hover:bg-[#FAF9F7] text-xs font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>התנתק</span>
            </button>
          </div>
        )}
      </div>

      {sheetError && (
        <div
          role="alert"
          className="rounded-lg border border-[#B91C1C]/25 bg-[#B91C1C]/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#B91C1C]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="break-words">{sheetError}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {googleAccessToken && (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={isSigningInGoogle || isSheetBusy}
                className="px-2.5 py-1 rounded border border-[#B91C1C]/30 bg-white text-[#14181F] font-medium hover:bg-[#FAF9F7] whitespace-nowrap disabled:opacity-60"
              >
                החלף חשבון Google
              </button>
            )}
            {googleAccessToken && sheetConfig && (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() => void handleCreateDedicatedSheet()}
                className="px-2.5 py-1 rounded bg-[#14181F] text-white font-medium hover:bg-[#232933] whitespace-nowrap disabled:opacity-60"
              >
                צור מסמך חדש במקום
              </button>
            )}
            {sheetConfig && (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() => {
                  setSheetError(null);
                  void persistSheetConfig(null);
                }}
                className="px-2.5 py-1 rounded border border-[#B91C1C]/30 bg-white text-[#B91C1C] font-medium hover:bg-[#FEF2F2] whitespace-nowrap disabled:opacity-60"
              >
                נתק מסמך וצור/בחר מחדש
              </button>
            )}
          </div>
        </div>
      )}

      {!sheetError && !googleAccessToken && getGoogleConfigError() && (
        <div
          role="status"
          className="rounded-lg border border-[#D94E1F]/30 bg-[#FDF2EE] px-3 py-2 flex items-start gap-2 text-xs text-[#232933] leading-relaxed"
        >
          <AlertTriangle className="w-4 h-4 text-[#D94E1F] shrink-0 mt-0.5" />
          <span>{getGoogleConfigError()}</span>
        </div>
      )}

      {isCheckingGoogleAuth ? (
        <div className="text-xs text-[#5B6472]">בודק מצב חיבור Google Sheets...</div>
      ) : !googleAccessToken ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#ECEAE4]">
          <div className="text-xs text-[#5B6472] space-y-0.5">
            {sheetConfig ? (
              <>
                <div>
                  מסמך משויך:{' '}
                  <span className="font-semibold text-[#14181F]">
                    {sheetConfig.spreadsheetTitle}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[#5B6472]" dir="ltr">
                  ID: {sheetConfig.spreadsheetId}
                </div>
              </>
            ) : (
              <span>
                התחברות עם Google תאפשר ליצור מסמך Google Sheets ייעודי חדש או לקשר מסמך קיים ולסנכרן את הנתונים.
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={isSigningInGoogle}
            className="gsi-material-button inline-flex items-center justify-center rounded-full border border-[#747775] bg-white hover:bg-[#F8FAFD] active:bg-[#E8EEF7] px-4 py-2 text-sm font-medium text-[#1F1F1F] shadow-sm transition-colors disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4]/40"
          >
            <span className="gsi-material-button-state" />
            <span className="gsi-material-button-content-wrapper inline-flex items-center gap-2.5">
              <span className="gsi-material-button-icon w-4 h-4 shrink-0">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="w-4 h-4 block"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </span>
              <span className="gsi-material-button-contents">
                {isSigningInGoogle ? 'מתחבר...' : 'התחבר עם Google'}
              </span>
            </span>
          </button>
        </div>
      ) : sheetConfig ? (
        <div className="pt-2 border-t border-[#ECEAE4] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <a
              href={sheetConfig.spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#14181F] hover:text-[#D94E1F] transition-colors"
            >
              <span className="truncate max-w-[260px]">{sheetConfig.spreadsheetTitle}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(sheetConfig.spreadsheetId);
                onNotify('info', 'מזהה מסמך Google Sheets הועתק.');
              }}
              title="העתק מזהה מסמך (לשיתוף או הגדרת סביבה)"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FAF9F7] border border-[#E4E1DA] font-mono text-[11px] text-[#5B6472] hover:text-[#14181F]"
            >
              <Copy className="w-3 h-3" />
              <span>{sheetConfig.spreadsheetId.slice(0, 12)}...</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSheetBusy}
              onClick={() => void loadFromGoogleSheet(sheetConfig, googleAccessToken, false)}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSheetBusy ? 'animate-spin' : ''}`} />
              <span>רענן מהגיליון</span>
            </button>

            {allGames.length > 0 && (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() =>
                  setPendingMutation({ kind: 'sync-local', gamesToWrite: allGames })
                }
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>סנכרן לגיליון ({allGames.length})</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSheetBusy}
              onClick={() => void persistSheetConfig(null)}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#5B6472] hover:text-[#B91C1C] hover:border-[#B91C1C]/30 disabled:opacity-60"
            >
              <span>החלף מסמך</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-2 border-t border-[#ECEAE4] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSheetBusy}
              onClick={() => void handleCreateDedicatedSheet()}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#14181F] text-white text-xs sm:text-sm font-medium hover:bg-[#232933] disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isSheetBusy ? 'יוצר מסמך...' : 'צור מסמך Google Sheets ייעודי חדש'}</span>
            </button>

            <button
              type="button"
              disabled={isSheetBusy}
              onClick={() => setShowLinkExisting((v) => !v)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] disabled:opacity-60"
            >
              <Link2 className="w-4 h-4" />
              <span>חבר מסמך קיים</span>
            </button>
          </div>

          {showLinkExisting && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={existingSheetInput}
                onChange={(e) => setExistingSheetInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/... או מזהה המסמך"
                className="flex-1 min-w-[220px] h-9 px-3 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] text-xs font-mono text-[#14181F] focus:outline-none focus:border-[#14181F]"
              />
              <button
                type="button"
                disabled={isSheetBusy || !existingSheetInput.trim()}
                onClick={() => void handleLinkExistingSheet()}
                className="h-9 px-3.5 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] disabled:opacity-50"
              >
                קשר מסמך
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

interface PendingSheetMutationDialogProps {
  sheets: StatsGoogleSheetsController;
}

export function PendingSheetMutationDialog({ sheets }: PendingSheetMutationDialogProps) {
  const {
    pendingMutation,
    setPendingMutation,
    isSheetBusy,
    isSigningInGoogle,
    sheetConfig,
    sheetError,
    googleAccessToken,
    googleUser,
    existingSheetInput,
    setExistingSheetInput,
    handleGoogleSignIn,
    handleCreateDedicatedSheet,
    handleLinkExistingSheet,
    handleConfirmPendingMutation,
  } = sheets;

  useBodyScrollLock(Boolean(pendingMutation));

  useEffect(() => {
    if (!pendingMutation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!isSheetBusy && !isSigningInGoogle) {
          setPendingMutation(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [pendingMutation, isSheetBusy, isSigningInGoogle, setPendingMutation]);

  if (!pendingMutation || typeof document === 'undefined') return null;

  const isConnectPrompt = pendingMutation.kind === 'connect-to-sync';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheets-confirm-title"
      className="fixed inset-0 z-[70] bg-[#14181F]/65 md:backdrop-blur-[1px] overscroll-contain flex items-center justify-center p-4"
      onClick={() => {
        if (!isSheetBusy && !isSigningInGoogle) {
          setPendingMutation(null);
        }
      }}
    >
      <div
        className="bg-white border border-[#E4E1DA] rounded-xl shadow-xl max-w-md w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2">
          <h3 id="sheets-confirm-title" className="text-sm font-bold">
            {pendingMutation.kind === 'delete-game'
              ? 'אישור מחיקת משחק'
              : pendingMutation.kind === 'init-existing-tabs'
                ? 'הכנת מסמך Google Sheets'
                : pendingMutation.kind === 'connect-to-sync'
                  ? 'שמירה גם ב-Google Drive'
                  : 'אישור עדכון מסמך Google Sheets'}
          </h3>
          <button
            type="button"
            disabled={isSheetBusy || isSigningInGoogle}
            onClick={() => setPendingMutation(null)}
            aria-label="סגור"
            className="text-white/75 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs sm:text-sm text-[#232933] leading-relaxed">
          {pendingMutation.kind === 'connect-to-sync' && (
            <>
              <p>
                הנתונים של{' '}
                <span className="font-bold text-[#14181F]">{pendingMutation.actionLabel}</span>{' '}
                נשמרו באפליקציה.
              </p>

              {!googleAccessToken ? (
                <p className="text-xs text-[#5B6472]">
                  כדי לעדכן גם את מסמך Google Sheets בדרייב
                  {sheetConfig ? ` (״${sheetConfig.spreadsheetTitle}״)` : ''}, התחבר כעת לחשבון Google שלך.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#5B6472]">
                    מחובר אל <span className="font-medium text-[#14181F]">{googleUser?.email || 'Google'}</span>, אך עדיין לא מקושר מסמך Google Sheets ייעודי. ניתן ליצור מסמך חדש או להדביק קישור למסמך קיים:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={existingSheetInput}
                      onChange={(e) => setExistingSheetInput(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-[#E4E1DA] bg-[#FAF9F7] text-xs font-mono text-[#14181F] focus:outline-none focus:border-[#14181F]"
                    />
                    <button
                      type="button"
                      disabled={isSheetBusy || !existingSheetInput.trim()}
                      onClick={() => void handleLinkExistingSheet()}
                      className="h-9 px-3 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#14181F] hover:bg-[#FAF9F7] disabled:opacity-50"
                    >
                      קשר קיים
                    </button>
                  </div>
                </div>
              )}

              {sheetError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#B91C1C]/25 bg-[#B91C1C]/5 px-3 py-2 text-xs text-[#B91C1C] break-words"
                >
                  {sheetError}
                </div>
              )}
            </>
          )}

          {pendingMutation.kind === 'save-game' && sheetConfig && (
            <>
              <p>
                האם {pendingMutation.isEdit ? 'לעדכן' : 'להוסיף'} את נתוני{' '}
                <span className="font-bold text-[#14181F]">
                  מחזור {pendingMutation.game.round} מול {pendingMutation.game.opponent} (
                  {pendingMutation.game.ourScore}–{pendingMutation.game.opponentScore})
                </span>{' '}
                במסמך Google Sheets{' '}
                <span className="font-semibold">״{sheetConfig.spreadsheetTitle}״</span>?
              </p>
              <p className="text-xs text-[#5B6472]">
                הפעולה תעדכן את לשוניות ״{GAMES_SHEET_TITLE}״ ו-״{PLAYERS_SHEET_TITLE}״ במסמך ({pendingMutation.nextGames.length} משחקים בסך הכל).
              </p>
            </>
          )}

          {pendingMutation.kind === 'delete-game' && (
            <>
              <p>
                האם למחוק לצמיתות את{' '}
                <span className="font-bold text-[#B91C1C]">
                  מחזור {pendingMutation.game.round} מול {pendingMutation.game.opponent}
                </span>
                {googleAccessToken && sheetConfig
                  ? ` גם מהאפליקציה וגם ממסמך Google Sheets ״${sheetConfig.spreadsheetTitle}״`
                  : ' מהאפליקציה'}
                ?
              </p>
              <p className="text-xs text-[#5B6472]">לא ניתן לבטל פעולה זו לאחר האישור.</p>
            </>
          )}

          {pendingMutation.kind === 'sync-local' && sheetConfig && (
            <>
              <p>
                האם לכתוב ולעדכן{' '}
                <span className="font-bold text-[#14181F]">
                  {pendingMutation.gamesToWrite.length} משחקים
                </span>{' '}
                לתוך מסמך Google Sheets{' '}
                <span className="font-semibold">״{sheetConfig.spreadsheetTitle}״</span>?
              </p>
              <p className="text-xs text-[#5B6472]">
                רשימת המשחקים והשחקנים בלשוניות ״{GAMES_SHEET_TITLE}״ ו-״{PLAYERS_SHEET_TITLE}״ תעודכן בהתאם לנתונים באפליקציה.
              </p>
            </>
          )}

          {pendingMutation.kind === 'init-existing-tabs' && (
            <>
              <p>
                המסמך{' '}
                <span className="font-bold text-[#14181F]">
                  ״{pendingMutation.spreadsheetTitle}״
                </span>{' '}
                אינו כולל עדיין את הלשוניות הנדרשות ({pendingMutation.missingTabs.join(', ')}).
              </p>
              <p className="text-xs text-[#5B6472]">
                האם ליצור אוטומטית את הלשוניות וכותרות העמודות במסמך זה? שאר הגיליונות במסמך לא ישונו.
              </p>
            </>
          )}
        </div>

        <div className="px-4 py-3 bg-[#FAF9F7] border-t border-[#E4E1DA] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={isSheetBusy || isSigningInGoogle}
            onClick={() => setPendingMutation(null)}
            className="min-h-[38px] px-4 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#232933] hover:bg-[#F3F1EC] disabled:opacity-60"
          >
            {isConnectPrompt ? 'לא עכשיו' : 'ביטול'}
          </button>

          {pendingMutation.kind === 'connect-to-sync' ? (
            !googleAccessToken ? (
              <button
                type="button"
                disabled={isSigningInGoogle}
                onClick={() => void handleGoogleSignIn()}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#232933] text-xs sm:text-sm font-medium text-white disabled:opacity-60"
              >
                {isSigningInGoogle ? 'מתחבר...' : 'התחבר עם Google'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isSheetBusy}
                onClick={() => void handleCreateDedicatedSheet()}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#232933] text-xs sm:text-sm font-medium text-white disabled:opacity-60"
              >
                {isSheetBusy ? 'יוצר מסמך...' : 'צור מסמך ייעודי חדש'}
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={isSheetBusy}
              onClick={() => void handleConfirmPendingMutation()}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-medium text-white disabled:opacity-60 ${
                pendingMutation.kind === 'delete-game'
                  ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                  : 'bg-[#14181F] hover:bg-[#232933]'
              }`}
            >
              {isSheetBusy
                ? 'מעדכן...'
                : pendingMutation.kind === 'delete-game'
                  ? 'אשר ומחק'
                  : 'אשר ועדכן גיליון'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
