import { useMemo, useState } from 'react';
import { Check, Lock, UserCheck, UserMinus } from 'lucide-react';
import { ActiveRuleConfig, LeagueId, Player } from '../types/basketball';
import { isPlayerUnclassified } from '../utils/lineupEngine';
import { formatPts } from '../utils/normalize';
import { LeagueRulesCard } from './LeagueRulesCard';

type RosterFilter = 'all' | 'present';

interface RosterViewProps {
  teams: string[];
  selectedTeam: string;
  onSelectTeam: (team: string) => void;
  onCopyPlayersFromTeam: (sourceTeam: string) => void;
  activeLeague: LeagueId;
  activeRules: ActiveRuleConfig;
  teamPlayers: Player[];
  allPlayerCountsByTeam: Record<string, number>;
  singleTeamFromLiveEndpoint: boolean;
  lockedIds: Set<string>;
  excludedIds: Set<string>;
  onTogglePresent: (playerId: string) => void;
  onSetAllPresent: (present: boolean) => void;
  onToggleLock: (playerId: string) => void;
  onGoToGenerator: () => void;
}

function parseJerseyRank(jerseyNumber?: string): number {
  const trimmed = (jerseyNumber ?? '').trim();
  if (!trimmed) return Number.POSITIVE_INFINITY;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function comparePlayersByJersey(a: Player, b: Player): number {
  const rankA = parseJerseyRank(a.jerseyNumber);
  const rankB = parseJerseyRank(b.jerseyNumber);
  if (rankA !== rankB) return rankA - rankB;

  const strA = (a.jerseyNumber ?? '').trim();
  const strB = (b.jerseyNumber ?? '').trim();
  if (strA !== strB) {
    return strA.localeCompare(strB, 'he', { numeric: true });
  }

  return a.name.localeCompare(b.name, 'he') || a.id.localeCompare(b.id);
}

export function RosterView({
  teams,
  selectedTeam,
  onSelectTeam,
  onCopyPlayersFromTeam,
  activeLeague,
  activeRules,
  teamPlayers,
  allPlayerCountsByTeam,
  singleTeamFromLiveEndpoint,
  lockedIds,
  excludedIds,
  onTogglePresent,
  onSetAllPresent,
  onToggleLock,
  onGoToGenerator,
}: RosterViewProps) {
  const [filter, setFilter] = useState<RosterFilter>('all');

  const presentCount = useMemo(
    () => teamPlayers.filter((p) => p.present).length,
    [teamPlayers]
  );

  const filteredPlayers = useMemo(() => {
    return teamPlayers
      .filter((p) => (filter === 'present' ? p.present : true))
      .sort(comparePlayersByJersey);
  }, [teamPlayers, filter]);

  const filterOptions: Array<{ id: RosterFilter; label: string; count: number }> = [
    { id: 'all', label: 'הכול', count: teamPlayers.length },
    { id: 'present', label: 'נוכחים', count: presentCount },
  ];

  return (
    <div className="space-y-6">
      {/* Team Selection Bar (single row, no count badges) */}
      <section data-tour="roster-teams" className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-2 sm:p-3">
        <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2" role="group" aria-label="קבוצות">
          {teams.length === 0 ? (
            <span className="text-xs text-[#5B6472] py-2">
              לא נמצאו קבוצות עם תיוג פעיל בגיליון.
            </span>
          ) : (
            teams.map((t) => {
              const isActive = selectedTeam.trim() === t.trim();
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => onSelectTeam(t)}
                  aria-pressed={isActive}
                  className={`flex-1 sm:flex-none min-w-0 min-h-[40px] px-2 sm:px-4 py-2 rounded-lg border text-xs sm:text-sm font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/35 ${
                    isActive
                      ? 'bg-[#14181F] border-[#14181F] text-white'
                      : 'bg-white border-[#E4E1DA] text-[#232933] hover:bg-[#FAF9F7] hover:border-[#D5D1C8]'
                  }`}
                >
                  <span className="truncate">{t}</span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Toolbar: Filter Tabs & Quick Attendance Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#ECEAE4] rounded-lg w-fit">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                filter === opt.id
                  ? 'bg-white text-[#14181F] font-semibold shadow-[0_1px_2px_rgba(20,24,31,0.06)]'
                  : 'text-[#5B6472] hover:text-[#14181F]'
              }`}
            >
              <span>{opt.label}</span>
              <span className="font-mono tabular-nums text-[#5B6472]">{opt.count}</span>
            </button>
          ))}
        </div>

        <div data-tour="roster-actions" className="flex flex-nowrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto text-[11px] sm:text-xs">
          <button
            type="button"
            onClick={() => onSetAllPresent(true)}
            className="min-h-[34px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-[#232933] font-medium hover:bg-[#FAF9F7] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors whitespace-nowrap shrink min-w-0"
          >
            <UserCheck className="hidden min-[400px]:block w-3.5 h-3.5 text-[#14181F] shrink-0" />
            <span className="truncate">סמן כולם נוכחים</span>
          </button>
          <button
            type="button"
            onClick={() => onSetAllPresent(false)}
            className="min-h-[34px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-[#232933] font-medium hover:bg-[#FAF9F7] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors whitespace-nowrap shrink min-w-0"
          >
            <UserMinus className="hidden min-[400px]:block w-3.5 h-3.5 text-[#5B6472] shrink-0" />
            <span className="truncate">נקה נוכחות</span>
          </button>
          <button
            type="button"
            onClick={onGoToGenerator}
            className="min-h-[34px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-[#14181F] bg-[#14181F] text-white font-medium hover:bg-[#232933] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/40"
          >
            <span>צור חמישיות</span>
            <span className="font-mono tabular-nums text-[10px] sm:text-[11px] leading-none px-1.5 py-0.5 rounded bg-white/15 text-white">
              {presentCount}
            </span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {filteredPlayers.length === 0 ? (
        <div className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl p-10 text-center space-y-3">
          <p className="text-base font-bold text-[#14181F]">
            {teamPlayers.length === 0
              ? `אין עדיין שחקנים בקבוצה "${selectedTeam}"`
              : 'לא נמצאו שחקנים התואמים לסינון'}
          </p>
          <p className="text-sm text-[#5B6472] max-w-xl mx-auto">
            {teamPlayers.length === 0
              ? singleTeamFromLiveEndpoint
                ? 'כתובת ה-Google Apps Script מחזירה כרגע שחקנים רק עבור הקבוצה הפעילה בגיליון (לאומית א). ניתן להעתיק את הסגל לקבוצה זו לצורך חישוב לפי האילוצים שלה או לעדכן את הסקריפט כך שיחזיר את כל הקבוצות.'
                : 'בחר קבוצה אחרת או ייבא קובץ עם שיוך לקבוצות.'
              : 'אין כרגע שחקנים המסומנים כנוכחים. ניתן לעבור ללשונית הכול.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            {filter !== 'all' && (
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7]"
              >
                הצג הכול
              </button>
            )}
            {teamPlayers.length === 0 && (() => {
              const populatedTeam = teams.find(
                (t) => t !== selectedTeam && (allPlayerCountsByTeam[t] ?? 0) > 0
              );
              return populatedTeam ? (
                <button
                  type="button"
                  onClick={() => onCopyPlayersFromTeam(populatedTeam)}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] whitespace-nowrap"
                >
                  העתק את הסגל מ-{populatedTeam} ({allPlayerCountsByTeam[populatedTeam]})
                </button>
              ) : null;
            })()}
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div data-tour="roster-list" className="hidden md:block bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
            <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold tracking-tight">
                {`סגל ${selectedTeam}`}
              </h2>
              <span className="font-mono tabular-nums text-xs text-white/80">
                {presentCount} / {teamPlayers.length} נוכחים
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] text-xs font-semibold">
                    <th className="py-2.5 px-3 text-start w-28">נוכחות</th>
                    <th className="py-2.5 px-3 text-start">שחקן</th>
                    <th className="py-2.5 px-3 text-end w-24">ניקוד</th>
                    <th className="py-2.5 px-3 text-end w-24">הנחה</th>
                    <th className="py-2.5 px-3 text-start w-36">סיווג</th>
                    <th className="py-2.5 px-3 text-center w-20">נעילה</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlayers.map((player) => {
                    const unc = isPlayerUnclassified(player);
                    const isLocked = lockedIds.has(player.id);
                    const isExcluded = excludedIds.has(player.id);

                    return (
                      <tr
                        key={player.id}
                        className={`border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] transition-colors hover:bg-[#F3F1EC] ${
                          !player.present ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => onTogglePresent(player.id)}
                            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                              player.present
                                ? 'bg-[#14181F] text-white border border-[#14181F] hover:bg-[#232933]'
                                : 'bg-white text-[#5B6472] border border-[#E4E1DA] hover:bg-[#FAF9F7] hover:text-[#14181F]'
                            }`}
                          >
                            {player.present && <Check className="w-3.5 h-3.5" />}
                            <span>{player.present ? 'נוכח' : 'חסר'}</span>
                          </button>
                        </td>

                        <td className="py-2.5 px-3 font-medium text-[#14181F]">
                          <div className="flex items-center gap-2 min-w-0">
                            {player.jerseyNumber && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#232933]/35 bg-white text-[#14181F] font-mono tabular-nums text-[11px] font-semibold leading-none shrink-0">
                                #{player.jerseyNumber}
                              </span>
                            )}
                            <span className="truncate">{player.name}</span>
                            {(player.duplicateCount ?? 1) > 1 && (
                              <span className="text-[11px] font-medium text-[#5B6472] bg-[#F0EEE9] border border-[#E4E1DA] px-1.5 py-0.5 rounded leading-none shrink-0">
                                כפילות ×{player.duplicateCount}
                              </span>
                            )}
                            {isLocked && player.present && (
                              <span className="text-[11px] font-semibold text-[#D94E1F] shrink-0">
                                · נעול
                              </span>
                            )}
                            {isExcluded && player.present && (
                              <span className="text-[11px] font-normal text-[#5B6472] shrink-0">
                                · מוחרג
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono tabular-nums font-semibold text-[#14181F]">
                          {formatPts(player.score)}
                        </td>

                        <td className="py-2.5 px-3 text-end font-mono tabular-nums text-[#5B6472]">
                          {player.discount > 0 ? `(${formatPts(player.discount)})` : '—'}
                        </td>

                        <td className="py-2.5 px-3 text-xs">
                          {unc ? (
                            <span className="text-[#B91C1C] font-bold">
                              ללא סיווג{player.score >= 5 ? ' *' : ''}
                            </span>
                          ) : (
                            <span className="text-[#5B6472]">מסווג</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-center">
                            <button
                              type="button"
                              onClick={() => onToggleLock(player.id)}
                              disabled={!player.present}
                              title={isLocked ? 'שחרר נעילה' : 'נעל לחמישייה'}
                              aria-label={isLocked ? `שחרר נעילה עבור ${player.name}` : `נעל את ${player.name} לחמישייה`}
                              className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${
                                isLocked
                                  ? 'bg-[#FDF2EE] text-[#D94E1F] border border-[#D94E1F]/25'
                                  : 'text-[#5B6472] hover:bg-[#ECEAE4] hover:text-[#14181F]'
                              }`}
                            >
                              <Lock className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Touch-Friendly List */}
          <div data-tour="roster-list" className="md:hidden bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
            <div className="bg-[#232933] text-white px-4 py-2.5 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold tracking-tight truncate">
                {`סגל ${selectedTeam}`}
              </h2>
              <span className="font-mono tabular-nums text-xs text-white/80 shrink-0">
                {presentCount} / {teamPlayers.length}
              </span>
            </div>
            <div>
              {filteredPlayers.map((player) => {
                const unc = isPlayerUnclassified(player);
                const isLocked = lockedIds.has(player.id);

                return (
                  <div
                    key={player.id}
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] transition-colors ${
                      !player.present ? 'opacity-65' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onTogglePresent(player.id)}
                      className="flex items-center justify-between gap-2 flex-1 min-w-0 text-start py-0.5"
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className={`w-7 h-7 rounded-md shrink-0 flex items-center justify-center border transition-colors ${
                            player.present
                              ? 'bg-[#14181F] border-[#14181F] text-white'
                              : 'bg-white border-[#E4E1DA] text-[#5B6472]'
                          }`}
                        >
                          {player.present ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <span className="text-[10px] font-medium leading-none">חסר</span>
                          )}
                        </span>
                        <span className="font-semibold text-sm text-[#14181F] flex items-center gap-1.5 min-w-0 leading-tight">
                          {player.jerseyNumber && (
                            <span className="inline-flex items-center px-1 py-0.5 rounded border border-[#232933]/35 bg-white text-[#14181F] font-mono tabular-nums text-[10px] font-semibold leading-none shrink-0">
                              #{player.jerseyNumber}
                            </span>
                          )}
                          <span className="truncate">{player.name}</span>
                          {(player.duplicateCount ?? 1) > 1 && (
                            <span className="text-[11px] font-medium text-[#5B6472] shrink-0">
                              ×{player.duplicateCount}
                            </span>
                          )}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs leading-tight shrink-0 whitespace-nowrap">
                        <span className={unc ? 'font-bold text-[#B91C1C]' : 'font-bold text-[#14181F]'}>
                          {formatPts(player.score)}
                          {unc ? '*' : ''}
                        </span>
                        {player.discount > 0 && (
                          <span className="font-normal text-[#5B6472]">
                            ({formatPts(player.discount)})
                          </span>
                        )}
                      </span>
                    </button>

                    <div className="flex items-center shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleLock(player.id)}
                        disabled={!player.present}
                        aria-label={`נעל את ${player.name}`}
                        className={`w-7 h-7 flex items-center justify-center rounded-md transition-colors disabled:opacity-30 ${
                          isLocked
                            ? 'bg-[#FDF2EE] text-[#D94E1F] border border-[#D94E1F]/25'
                            : 'text-[#5B6472] hover:bg-[#ECEAE4]'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* League Rules & Constraints Panel (bottom of page) */}
      <LeagueRulesCard
        selectedTeam={selectedTeam}
        activeLeague={activeLeague}
        activeRules={activeRules}
      />
    </div>
  );
}
