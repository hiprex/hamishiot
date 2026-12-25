import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ConnectionSettings,
  DataSourceKind,
  ImportReport,
  KNOWN_RULE_KEYS,
  LEAGUE_OPTIONS,
  LeagueId,
  Player,
  RULE_LABELS_HE,
  RulesPayload,
} from '../types/basketball';
import { getLeagueLabel } from '../utils/lineupEngine';
import {
  buildCsvExport,
  buildJsonExport,
  downloadTextFile,
  getPlayerTeams,
  normalizeAppsScriptPayload,
  parseCsvToPayload,
  playerMatchesTeam,
} from '../utils/normalize';

interface SettingsViewProps {
  connection: ConnectionSettings;
  onUpdateConnection: (next: ConnectionSettings) => void;
  onClearConnection: () => void;
  onLiveSync: () => Promise<void>;
  isSyncing: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;
  dataSourceKind: DataSourceKind;
  dataSourceLabel: string;
  importReport: ImportReport | null;
  onApplyImportedData: (
    players: Player[],
    selectedTeam: string,
    rules: RulesPayload,
    generatedAt: string,
    report: ImportReport
  ) => void;
  onLoadDemoData: () => void;
  selectedTeam: string;
  activeLeague: LeagueId;
  allPlayers: Player[];
  rules: RulesPayload;
  onUpdateRules: (next: RulesPayload) => void;
  onResetRules: () => void;
}

export function SettingsView({
  connection,
  onUpdateConnection,
  onClearConnection,
  onLiveSync,
  isSyncing,
  syncError,
  lastSyncedAt,
  dataSourceKind,
  dataSourceLabel,
  importReport,
  onApplyImportedData,
  onLoadDemoData,
  selectedTeam,
  activeLeague,
  allPlayers,
  rules,
  onUpdateRules,
  onResetRules,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [newParamKey, setNewParamKey] = useState('');
  const [newParamVal, setNewParamVal] = useState('');
  const [showAllLeagues, setShowAllLeagues] = useState(false);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);

    try {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith('.json')) {
        const parsed = JSON.parse(text);
        const { payload, report } = normalizeAppsScriptPayload(parsed, file.name);
        onApplyImportedData(
          payload.players,
          payload.selectedTeam || '',
          payload.rules,
          payload.generatedAt || new Date().toISOString(),
          report
        );
      } else if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
        const { payload, report } = parseCsvToPayload(text, file.name, rules);
        onApplyImportedData(
          payload.players,
          payload.selectedTeam || '',
          payload.rules,
          payload.generatedAt || new Date().toISOString(),
          report
        );
      } else {
        throw new Error('פורמט קובץ לא נתמך. אנא העלה קובץ JSON או CSV.');
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'שגיאה בקריאת הקובץ.');
    }
  };

  const handleSyncSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onLiveSync();
  };

  const handleParamChange = (key: string, valueStr: string) => {
    const num = Number(valueStr);
    if (valueStr === '' || Number.isNaN(num)) return;
    onUpdateRules({
      ...rules,
      params: {
        ...rules.params,
        [key]: num,
      },
    });
  };

  const handleAddParam = (e: FormEvent) => {
    e.preventDefault();
    const key = newParamKey.trim();
    const val = Number(newParamVal);
    if (!key || Number.isNaN(val)) return;
    onUpdateRules({
      ...rules,
      params: {
        ...rules.params,
        [key]: val,
      },
    });
    setNewParamKey('');
    setNewParamVal('');
  };

  const handleDeleteCustomParam = (key: string) => {
    const nextParams = { ...rules.params };
    delete nextParams[key];
    onUpdateRules({ ...rules, params: nextParams });
  };

  const handleDownloadJson = () => {
    downloadTextFile(
      'basketball-roster.json',
      buildJsonExport(selectedTeam, allPlayers, rules),
      'application/json;charset=utf-8'
    );
  };

  const handleDownloadCsv = () => {
    downloadTextFile(
      'basketball-roster.csv',
      buildCsvExport(allPlayers),
      'text/csv;charset=utf-8'
    );
  };

  const handleDownloadTemplate = () => {
    const sample =
      '\uFEFFteam,name,score,discount,isUnclassified,present\n' +
      'הפועל דוגמה,איתי לוי,2.0,0,false,true\n' +
      'הפועל דוגמה,נועה כהן,3.0,1.0,false,true\n' +
      'הפועל דוגמה,דניאל רז,5.0,0,true,true';
    downloadTextFile('roster-template.csv', sample, 'text/csv;charset=utf-8');
  };

  const activeLeagueKeys =
    LEAGUE_OPTIONS.find((opt) => opt.id === activeLeague)?.ruleKeys ?? [];

  const visibleKnownKeys = showAllLeagues
    ? (KNOWN_RULE_KEYS as readonly string[])
    : activeLeagueKeys;

  const customParamKeys = showAllLeagues
    ? Object.keys(rules.params).filter((k) => !(KNOWN_RULE_KEYS as readonly string[]).includes(k))
    : [];

  const formattedSyncTime = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString('he-IL', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'טרם סונכרן';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#14181F]">
            ניהול
          </h1>
          <p className="text-sm text-[#5B6472]">
            סנכרון חי מ-Google Apps Script, ייבוא קבצים לבדיקה אופליין ועריכת פרמטרי החוקה.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onLiveSync()}
          disabled={isSyncing}
          className="min-h-[42px] px-5 py-2 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 w-fit focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/40"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'מסנכרן...' : 'סנכרון חי'}</span>
        </button>
      </div>

      {/* Active Source Summary Bar */}
      <div className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs text-[#5B6472]">מקור נתונים פעיל</div>
          <div className="text-base font-bold text-[#14181F]">
            {dataSourceKind === 'live'
              ? 'סנכרון חי מ-Google Sheets (team=all)'
              : dataSourceKind === 'file'
              ? `קובץ מיובא — ${dataSourceLabel}`
              : 'נתוני הדגמה מובנים'}
          </div>
          <div className="text-xs text-[#5B6472] flex items-center gap-2 flex-wrap">
            <span className="font-mono tabular-nums font-semibold text-[#14181F]">
              {allPlayers.length} שחקנים
            </span>
            <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
            <span>עדכון אחרון: {formattedSyncTime}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onLoadDemoData}
          className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap w-fit"
        >
          טען נתוני הדגמה
        </button>
      </div>

      {/* Debug / Verification Aid */}
      <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
        <div className="bg-[#232933] text-white px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">
              אימות נתונים וספירה לפי קבוצה (מול ״עותק של תגובות״)
            </h2>
            <p className="text-xs text-white/75">
              מאפשר לזהות מיידית פערי שמות קבוצות, שחקנים כפולים או סינון פעיל.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-white/80">
            {importReport?.sourceSheet && (
              <span className="whitespace-nowrap">
                sourceSheet:{' '}
                <span className="font-semibold text-white">{importReport.sourceSheet}</span>
              </span>
            )}
            {importReport?.serverSelectedTeam && (
              <span className="whitespace-nowrap">
                selectedTeam בשרת:{' '}
                <span className="font-semibold text-white">{importReport.serverSelectedTeam}</span>
              </span>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
        {importReport?.warning && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] text-xs text-[#14181F]">
            <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
            <span>{importReport.warning}</span>
          </div>
        )}

        {(() => {
          const counts = new Map<string, { total: number; present: number; dups: number }>();
          let totalDupsMerged = 0;
          let taggedLive = 0;
          let untaggedLive = 0;

          for (const p of allPlayers) {
            const pTeams = getPlayerTeams(p);
            const bucketTeams = pTeams.length > 0 ? pTeams : ['ללא שיוך'];
            if (pTeams.length === 0) untaggedLive += 1;
            else taggedLive += 1;

            const dupDelta = (p.duplicateCount ?? 1) > 1 ? (p.duplicateCount ?? 1) - 1 : 0;
            if (dupDelta > 0) totalDupsMerged += dupDelta;

            for (const teamName of bucketTeams) {
              const cur = counts.get(teamName) ?? { total: 0, present: 0, dups: 0 };
              cur.total += 1;
              if (p.present) cur.present += 1;
              if (dupDelta > 0) cur.dups += dupDelta;
              counts.set(teamName, cur);
            }
          }

          const activeFilteredCount = allPlayers.filter((p) =>
            playerMatchesTeam(p, selectedTeam)
          ).length;

          const totalFromSheet =
            importReport?.totalPlayersFromSheet ??
            importReport?.rawReceivedCount ??
            allPlayers.length + totalDupsMerged;
          const taggedDisplay = importReport?.taggedCount ?? taggedLive;
          const untaggedDisplay = importReport?.untaggedCount ?? untaggedLive;

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
                  <div className="text-[#5B6472]">סה״כ מהגיליון</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#14181F] mt-0.5">
                    {totalFromSheet}
                  </div>
                  <div className="text-[10px] font-mono text-[#5B6472]/75">totalPlayersFromSheet</div>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
                  <div className="text-[#5B6472]">משויכים לקבוצה</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#15803D] mt-0.5">
                    {taggedDisplay}
                  </div>
                  <div className="text-[10px] font-mono text-[#5B6472]/75">taggedCount</div>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
                  <div className="text-[#5B6472]">ללא שיוך</div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                      untaggedDisplay > 0 ? 'text-[#B91C1C]' : 'text-[#14181F]'
                    }`}
                  >
                    {untaggedDisplay}
                  </div>
                  <div className="text-[10px] font-mono text-[#5B6472]/75">untaggedCount</div>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
                  <div className="text-[#5B6472]">כפילויות שאוחדו</div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                      (importReport?.duplicatesMergedCount ?? totalDupsMerged) > 0
                        ? 'text-[#B91C1C]'
                        : 'text-[#14181F]'
                    }`}
                  >
                    {importReport?.duplicatesMergedCount ?? totalDupsMerged}
                  </div>
                  <div className="text-[10px] font-mono text-[#5B6472]/75">duplicatesMerged</div>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
                  <div className="text-[#5B6472]">מסוננים ({selectedTeam})</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#14181F] mt-0.5">
                    {activeFilteredCount}
                  </div>
                  <div className="text-[10px] font-mono text-[#5B6472]/75">activeFiltered</div>
                </div>
              </div>

              {counts.size > 0 && (
                <div className="overflow-x-auto border border-[#E4E1DA] rounded-xl">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#ECEAE4] text-[#14181F] border-b border-[#E4E1DA] font-semibold">
                        <th className="py-2.5 px-3 text-start">קבוצה</th>
                        <th className="py-2.5 px-3 text-end">שחקנים</th>
                        <th className="py-2.5 px-3 text-end">נוכחים</th>
                        <th className="py-2.5 px-3 text-end">כפילויות שאוחדו</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from(counts.entries()).map(([teamName, stat]) => (
                        <tr
                          key={teamName}
                          className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7]"
                        >
                          <td className="py-2.5 px-3 font-semibold text-[#14181F]">{teamName}</td>
                          <td className="py-2.5 px-3 text-end font-mono tabular-nums font-semibold text-[#14181F]">
                            {stat.total}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono tabular-nums text-[#15803D] font-semibold">
                            {stat.present}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono tabular-nums text-[#5B6472]">
                            {stat.dups}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Google Apps Script Sync */}
        <section className="lg:col-span-7 bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#14181F]">חיבור ל-Google Apps Script</h2>
            <p className="text-xs text-[#5B6472]">
              נקודת קצה מסוג GET המחזירה JSON בפורמט{' '}
              <code className="font-mono text-[#14181F]">{'{ ok, selectedTeam, players, rules, generatedAt }'}</code>.
              שדה ישן בשם ״ניקוד לחישוב״ מסונן אוטומטית ואינו משתתף בחישובים.
            </p>
          </div>

          <form onSubmit={handleSyncSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[#14181F]">כתובת Endpoint URL</span>
              <input
                type="url"
                dir="ltr"
                value={connection.endpointUrl}
                onChange={(e) => onUpdateConnection({ ...connection, endpointUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full h-11 px-3.5 rounded-lg border border-[#E4E1DA] bg-white text-sm font-mono text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-[#14181F]">
                טוקן גישה אופציונלי (פרמטר <code className="font-mono">token</code>)
              </span>
              <input
                type="password"
                dir="ltr"
                value={connection.token}
                onChange={(e) => onUpdateConnection({ ...connection, token: e.target.value })}
                placeholder="השאר ריק אם ה-Web App פתוח ללא טוקן"
                className="w-full h-11 px-3.5 rounded-lg border border-[#E4E1DA] bg-white text-sm font-mono text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
              />
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#5B6472] cursor-pointer">
              <input
                type="checkbox"
                checked={connection.rememberToken}
                onChange={(e) => onUpdateConnection({ ...connection, rememberToken: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-[#14181F] rounded"
              />
              <span>שמור את הטוקן ב-localStorage במכשיר זה לנוחות עבודה חוזרת</span>
            </label>

            {/* Shared Device Warning (sleek RTL-accented card) */}
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#D94E1F] text-xs text-[#232933]">
              <AlertTriangle className="w-4 h-4 text-[#D94E1F] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-[#14181F]">אזהרת אבטחה למכשיר משותף:</strong> כתובת החיבור (ואם בחרת לשמור — גם הטוקן)
                נשמרים בדפדפן המקומי (<code className="font-mono">localStorage</code>). במכשיר ציבורי או
                טאבלט קבוצתי משותף מומלץ לא לשמור טוקן, או ללחוץ על ״נקה פרטי חיבור״ בסיום המשחק.
              </p>
            </div>

            {syncError && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] text-sm font-medium text-[#B91C1C]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{syncError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={isSyncing || !connection.endpointUrl.trim()}
                className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'מסנכרן...' : 'סנכרון חי עכשיו'}</span>
              </button>
              <button
                type="button"
                onClick={onClearConnection}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4 text-[#5B6472]" />
                <span>נקה פרטי חיבור</span>
              </button>
            </div>
          </form>
        </section>

        {/* Offline JSON / CSV Import & Export */}
        <section className="lg:col-span-5 bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#14181F]">ייבוא וייצוא אופליין</h2>
            <p className="text-xs text-[#5B6472]">
              העלה קובץ JSON או CSV (בעברית או אנגלית) לבדיקה או עבודה ללא רשת.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.csv,.tsv,application/json,text/csv"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-8 px-4 rounded-xl border border-dashed border-[#C7C2B8] bg-[#FAF9F7] hover:bg-[#F3F1EC] hover:border-[#14181F] transition-colors flex flex-col items-center justify-center gap-2 text-center"
          >
            <Upload className="w-6 h-6 text-[#5B6472]" />
            <span className="text-sm font-semibold text-[#14181F]">בחר קובץ JSON או CSV</span>
            <span className="text-xs text-[#5B6472]">
              תומך ב-UTF-8 (עברית), מסנן אוטומטית עמודת ״ניקוד לחישוב״
            </span>
          </button>

          {uploadError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] text-xs font-bold text-[#B91C1C]">
              {uploadError}
            </div>
          )}

          {importReport && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#15803D] text-xs text-[#14181F] space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>נטענו {importReport.loadedCount} שחקנים בהצלחה ({importReport.sourceLabel})</span>
              </div>
              <div className="text-[#5B6472]">
                קבוצות: {importReport.teamsFound.join(', ')}
                {importReport.duplicatesMergedCount > 0
                  ? ` · אוחדו ${importReport.duplicatesMergedCount} כפילויות`
                  : ''}
                {importReport.skippedCount > 0 ? ` · דולגו ${importReport.skippedCount} שורות ריקות/לא תקינות` : ''}
              </div>
              {importReport.ignoredLegacyField && (
                <div className="text-[#232933] font-medium pt-0.5">
                  זוהה השדה הישן ״ניקוד לחישוב״ — התעלמנו ממנו והחישוב מבוסס על score ו-discount בלבד.
                </div>
              )}
            </div>
          )}

          <div className="border-t border-[#ECEAE4] pt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadJson}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ייצוא JSON</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ייצוא CSV</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] whitespace-nowrap"
            >
              <span>תבנית CSV לדוגמה</span>
            </button>
          </div>
        </section>
      </div>

      {/* Rules Parameters Editor */}
      <section className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#14181F]">
              {showAllLeagues
                ? 'כל פרמטרי חוקי הליגות (מתוך F3:H22 ותא J4)'
                : `אילוצי הקבוצה הפעילה — ${selectedTeam} (${getLeagueLabel(activeLeague)})`}
            </h2>
            <p className="text-xs text-[#5B6472]">
              ערכים אלה מתעדכנים אוטומטית בסנכרון חי, וניתנים להתאמה מקומית במידת הצורך.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllLeagues((v) => !v)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] whitespace-nowrap"
            >
              {showAllLeagues ? 'הצג רק אילוצי הקבוצה' : 'הצג גם ליגות אחרות'}
            </button>
            <button
              type="button"
              onClick={onResetRules}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#FAF9F7] w-fit whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>שחזר ברירות מחדל</span>
            </button>
          </div>
        </div>

        {/* Cell J4: maxLineupsToShow */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]">
          <div>
            <div className="text-sm font-semibold text-[#14181F]">
              מספר חמישיות מרבי להצגה (תא <code className="font-mono">J4</code>)
            </div>
            <div className="text-xs text-[#5B6472]">
              השאר ריק כדי להציג את כל החמישיות החוקיות ללא הגבלה.
            </div>
          </div>
          <input
            type="number"
            min="1"
            step="1"
            value={rules.maxLineupsToShow ?? ''}
            placeholder="ללא הגבלה"
            onChange={(e) => {
              const v = e.target.value.trim();
              if (v === '') {
                onUpdateRules({ ...rules, maxLineupsToShow: null });
              } else {
                const parsed = Math.floor(Number(v));
                if (Number.isFinite(parsed) && parsed > 0) {
                  onUpdateRules({ ...rules, maxLineupsToShow: parsed });
                }
              }
            }}
            className="w-full sm:w-36 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm font-mono tabular-nums text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
        </div>

        {/* Scoped Known Params */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleKnownKeys.map((key) => {
            const meta = RULE_LABELS_HE[key] ?? { label: key, description: '' };
            const isCount = key.includes('UNCLASSIFIED');
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-4 p-4 rounded-lg border border-[#E4E1DA] bg-white"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#14181F]">{meta.label}</div>
                  {meta.description && (
                    <div className="text-xs text-[#5B6472] mt-0.5">{meta.description}</div>
                  )}
                  <div className="text-[11px] font-mono text-[#5B6472]/70 mt-1 truncate">{key}</div>
                </div>
                <input
                  type="number"
                  step={isCount ? '1' : '0.5'}
                  min="0"
                  value={rules.params[key] ?? 0}
                  onChange={(e) => handleParamChange(key, e.target.value)}
                  className="w-24 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-sm font-mono tabular-nums font-semibold text-[#14181F] shrink-0 focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
                />
              </div>
            );
          })}
        </div>

        {/* Extra Custom Params */}
        {customParamKeys.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[#ECEAE4]">
            <div className="text-xs font-medium text-[#5B6472]">פרמטרים נוספים מהגיליון</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {customParamKeys.map((key) => {
                const meta = RULE_LABELS_HE[key];
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#14181F] truncate">
                        {meta ? meta.label : key}
                      </div>
                      {meta && (
                        <div className="text-[11px] font-mono text-[#5B6472]/70 truncate">{key}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="0.5"
                        value={rules.params[key]}
                        onChange={(e) => handleParamChange(key, e.target.value)}
                        className="w-20 h-9 px-2.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-mono tabular-nums text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomParam(key)}
                        aria-label={`מחק פרמטר ${key}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[#5B6472] hover:bg-[#ECEAE4] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Add Custom Parameter */}
        <form onSubmit={handleAddParam} className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#ECEAE4]">
          <input
            type="text"
            dir="ltr"
            value={newParamKey}
            onChange={(e) => setNewParamKey(e.target.value)}
            placeholder="PARAM_NAME"
            className="flex-1 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-xs font-mono text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <input
            type="number"
            step="0.5"
            value={newParamVal}
            onChange={(e) => setNewParamVal(e.target.value)}
            placeholder="ערך"
            className="w-full sm:w-28 h-10 px-3 rounded-lg border border-[#E4E1DA] bg-white text-xs font-mono tabular-nums text-[#14181F] focus:outline-none focus:ring-2 focus:ring-[#D94E1F]/20 focus:border-[#D94E1F]"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] whitespace-nowrap"
          >
            הוסף פרמטר
          </button>
        </form>
      </section>
    </div>
  );
}
