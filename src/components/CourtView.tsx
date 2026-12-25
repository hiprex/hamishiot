import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Trash2,
  X,
} from 'lucide-react';
import { ActiveRuleConfig, Player, SavedLineup } from '../types/basketball';
import {
  computeSwapPreview,
  evaluateLineup,
  formatLineupShareText,
  getEffectiveScore,
  getLeagueLabel,
  isPlayerUnclassified,
} from '../utils/lineupEngine';
import { formatPts } from '../utils/normalize';

const SLOT_POSITIONS = [
  { id: 0, label: 'רכז', x: '50%', y: '78%' },
  { id: 1, label: 'קלע', x: '18%', y: '56%' },
  { id: 2, label: 'סמול', x: '82%', y: '56%' },
  { id: 3, label: 'פאוור', x: '28%', y: '27%' },
  { id: 4, label: 'סנטר', x: '72%', y: '27%' },
];

interface CourtViewProps {
  selectedTeam: string;
  presentPlayers: Player[];
  courtPlayerIds: (string | null)[];
  activeRules: ActiveRuleConfig;
  savedLineups: SavedLineup[];
  onSetCourtSlot: (slotIndex: number, playerId: string | null) => void;
  onLoadLineupIds: (playerIds: string[]) => void;
  onClearCourt: () => void;
  onSaveCurrentLineup: () => void;
  onDeleteSavedLineup: (id: string) => void;
}

export function CourtView({
  selectedTeam,
  presentPlayers,
  courtPlayerIds,
  activeRules,
  savedLineups,
  onSetCourtSlot,
  onLoadLineupIds,
  onClearCourt,
  onSaveCurrentLineup,
  onDeleteSavedLineup,
}: CourtViewProps) {
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const playerMap = useMemo(() => {
    const map = new Map<string, Player>();
    presentPlayers.forEach((p) => map.set(p.id, p));
    return map;
  }, [presentPlayers]);

  const courtPlayers = useMemo(
    () => courtPlayerIds.map((id) => (id ? playerMap.get(id) ?? null : null)),
    [courtPlayerIds, playerMap]
  );

  const activePlayers = useMemo(
    () => courtPlayers.filter((p): p is Player => p !== null),
    [courtPlayers]
  );

  const activeIdsSet = useMemo(
    () => new Set(activePlayers.map((p) => p.id)),
    [activePlayers]
  );

  const benchPlayers = useMemo(
    () =>
      presentPlayers
        .filter((p) => !activeIdsSet.has(p.id))
        .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, 'he')),
    [presentPlayers, activeIdsSet]
  );

  const evaluation = useMemo(
    () => evaluateLineup(activePlayers, activeRules),
    [activePlayers, activeRules]
  );

  const teamSavedLineups = useMemo(
    () => savedLineups.filter((s) => s.team === selectedTeam),
    [savedLineups, selectedTeam]
  );

  const handleBenchClick = (benchPlayer: Player) => {
    if (selectedSlot !== null) {
      onSetCourtSlot(selectedSlot, benchPlayer.id);
      setSelectedSlot(null);
      return;
    }
    const firstEmpty = courtPlayers.findIndex((p) => p === null);
    if (firstEmpty !== -1) {
      onSetCourtSlot(firstEmpty, benchPlayer.id);
    }
  };

  const handleCopy = async () => {
    if (activePlayers.length === 0) return;
    const text = formatLineupShareText(selectedTeam, activePlayers, evaluation, activeRules);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const progressPct = Math.min(100, Math.round((evaluation.netTotal / Math.max(activeRules.maxPoints, 0.5)) * 100));

  return (
    <div data-tour="court-board" className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#14181F]">
            לוח מגרש וחילופים
          </h1>
          <div className="text-sm text-[#5B6472] flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-[#232933]">{selectedTeam}</span>
            <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
            <span>{getLeagueLabel(activeRules.league)}</span>
            <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
            <span className="font-mono tabular-nums">
              תקרה {formatPts(activeRules.maxPoints)} נק׳
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            disabled={activePlayers.length === 0}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 text-[#15803D]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'הועתק' : 'העתק חמישייה'}</span>
          </button>
          <button
            type="button"
            onClick={onSaveCurrentLineup}
            disabled={!evaluation.hasFivePlayers}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Bookmark className="w-4 h-4" />
            <span>שמור</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClearCourt();
              setSelectedSlot(null);
            }}
            disabled={activePlayers.length === 0}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E1DA] bg-white text-sm font-medium text-[#232933] hover:bg-[#FAF9F7] shadow-[0_1px_2px_rgba(20,24,31,0.04)] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <span>נקה מגרש</span>
          </button>
        </div>
      </div>

      {/* Live Legality Status Banner (sleek RTL-accented card) */}
      <div
        className={`rounded-xl bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] shadow-[0_1px_2px_rgba(20,24,31,0.04)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          evaluation.isLegal
            ? 'border-s-[#15803D]'
            : evaluation.hasFivePlayers
            ? 'border-s-[#B91C1C]'
            : 'border-s-[#14181F]'
        }`}
      >
        <div className="flex items-start gap-3">
          {evaluation.isLegal ? (
            <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
          ) : evaluation.hasFivePlayers ? (
            <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" />
          ) : (
            <ArrowLeftRight className="w-5 h-5 text-[#5B6472] shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <div
              className={`text-base font-bold ${
                evaluation.hasFivePlayers && !evaluation.isLegal
                  ? 'text-[#B91C1C]'
                  : 'text-[#14181F]'
              }`}
            >
              {evaluation.isLegal
                ? 'חמישייה חוקית'
                : evaluation.hasFivePlayers
                ? 'חריגה מחוקי הניקוד / הסיווג'
                : `נבחרו ${activePlayers.length} מתוך 5 שחקנים`}
            </div>
            <div className="text-xs text-[#5B6472]">
              {evaluation.isLegal
                ? `מרווח של ${formatPts(evaluation.headroom)} נק׳ מתחת לתקרה.`
                : evaluation.reasons.join(' · ')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-6 flex-wrap">
          <div>
            <div className="text-xs text-[#5B6472]">נטו / תקרה</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#14181F]">
              {formatPts(evaluation.netTotal)} / {formatPts(activeRules.maxPoints)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#5B6472]">מקורי{activeRules.maxRawPoints !== null ? ' / תקרה' : ''}</div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                evaluation.isOverRawPoints ? 'text-[#B91C1C]' : 'text-[#232933]'
              }`}
            >
              {formatPts(evaluation.rawTotal)}
              {activeRules.maxRawPoints !== null ? ` / ${formatPts(activeRules.maxRawPoints)}` : ''}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#5B6472]">הנחות</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#5B6472]">
              {evaluation.discountTotal > 0 ? `(${formatPts(evaluation.discountTotal)})` : '0.0'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#5B6472]">ללא סיווג</div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                evaluation.isOverUnclassified ? 'text-[#B91C1C]' : 'text-[#14181F]'
              }`}
            >
              {evaluation.unclassifiedCount} / {activeRules.maxUnclassified}
            </div>
          </div>
        </div>
      </div>

      {/* Linear Gauge */}
      <div className="h-2 bg-[#ECEAE4] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            evaluation.isOverPoints
              ? 'bg-[#B91C1C]'
              : evaluation.isLegal
              ? 'bg-[#15803D]'
              : 'bg-[#14181F]'
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Main Split: Court Board & Bench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Half Court SVG Board */}
        <div className="lg:col-span-7 bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
          <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-sm">לוח מגרש</span>
            <div className="flex items-center gap-3 text-white/80">
              <span>
                {selectedSlot !== null
                  ? `נבחרה עמדת ${SLOT_POSITIONS[selectedSlot].label}`
                  : 'לחץ על עמדה להחלפה'}
              </span>
              {selectedSlot !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedSlot(null)}
                  className="text-white font-semibold underline underline-offset-4 hover:text-white/90"
                >
                  בטל
                </button>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="relative w-full aspect-[10/8] rounded-xl overflow-hidden border border-[#E4E1DA] bg-[#F3ECE2]">
              {/* Crisp SVG Basketball Half-Court */}
              <svg
                viewBox="0 0 500 400"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                {/* Subtle hardwood plank lines */}
                <g stroke="#E5DBD0" strokeWidth="1">
                  {Array.from({ length: 16 }).map((_, i) => (
                    <line key={i} x1="0" y1={(i + 1) * 25} x2="500" y2={(i + 1) * 25} />
                  ))}
                </g>
                {/* Court boundary */}
                <rect x="16" y="16" width="468" height="368" fill="none" stroke="#8C939E" strokeWidth="2.5" />
                {/* Three point arc */}
                <path
                  d="M 52 16 L 52 135 A 202 202 0 0 0 448 135 L 448 16"
                  fill="none"
                  stroke="#5B6472"
                  strokeWidth="2.5"
                />
                {/* Paint / Key */}
                <rect
                  x="175"
                  y="16"
                  width="150"
                  height="168"
                  fill="#E8DDD0"
                  stroke="#5B6472"
                  strokeWidth="2.5"
                />
                {/* Free throw circle */}
                <circle cx="250" cy="184" r="56" fill="none" stroke="#5B6472" strokeWidth="2.2" />
                {/* Restricted arc */}
                <path d="M 216 58 A 34 34 0 0 0 284 58" fill="none" stroke="#5B6472" strokeWidth="2" />
                {/* Backboard & Rim */}
                <line x1="224" y1="44" x2="276" y2="44" stroke="#14181F" strokeWidth="3.5" />
                <circle cx="250" cy="54" r="9" fill="none" stroke="#D94E1F" strokeWidth="3" />
                {/* Half court arc at bottom */}
                <path d="M 194 384 A 56 56 0 0 1 306 384" fill="none" stroke="#8C939E" strokeWidth="2.2" />
              </svg>

              {/* Interactive 5 Slots */}
              {SLOT_POSITIONS.map((slot) => {
                const player = courtPlayers[slot.id];
                const isSelected = selectedSlot === slot.id;

                return (
                  <div
                    key={slot.id}
                    style={{ left: slot.x, top: slot.y }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-[114px] sm:w-[138px]"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSlot(isSelected ? null : slot.id)}
                      className={`w-full rounded-lg p-2 sm:p-2.5 text-center transition-all border shadow-[0_1px_3px_rgba(20,24,31,0.1)] min-h-[60px] flex flex-col items-center justify-center gap-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/50 ${
                        isSelected
                          ? 'bg-[#14181F] border-[#D94E1F] text-white scale-[1.03]'
                          : player
                          ? 'bg-white border-[#E4E1DA] text-[#14181F] hover:border-[#232933]'
                          : 'bg-white/80 border-dashed border-[#5B6472]/60 text-[#5B6472] hover:bg-white hover:border-[#14181F]'
                      }`}
                    >
                      {player ? (
                        <>
                          <div className="text-xs sm:text-sm font-bold max-w-full leading-tight flex items-center justify-center gap-1 min-w-0">
                            {player.jerseyNumber && (
                              <span
                                className={`inline-flex items-center px-1 py-0.5 rounded border font-mono tabular-nums text-[10px] font-semibold leading-none shrink-0 ${
                                  isSelected
                                    ? 'border-white/30 bg-white/10 text-white'
                                    : 'border-[#232933]/35 bg-[#FAF9F7] text-[#14181F]'
                                }`}
                              >
                                #{player.jerseyNumber}
                              </span>
                            )}
                            <span className="truncate">{player.name}</span>
                          </div>
                          <div
                            className={`text-[11px] font-mono tabular-nums leading-tight ${
                              isSelected
                                ? 'text-white/80'
                                : isPlayerUnclassified(player)
                                ? 'text-[#B91C1C] font-bold'
                                : 'text-[#5B6472]'
                            }`}
                          >
                            {formatPts(getEffectiveScore(player))}
                            {isPlayerUnclassified(player) ? ' · ל״ס' : ''}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-xs font-semibold">{slot.label}</span>
                          <span className={`text-[11px] ${isSelected ? 'text-white/75' : 'text-[#5B6472]'}`}>
                            פנוי
                          </span>
                        </>
                      )}
                    </button>
                    {player && isSelected && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetCourtSlot(slot.id, null);
                          setSelectedSlot(null);
                        }}
                        aria-label={`הורד את ${player.name} לספסל`}
                        className="absolute -top-2.5 -start-2.5 w-7 h-7 rounded-full bg-[#14181F] border border-white text-white flex items-center justify-center shadow-sm hover:bg-[#B91C1C] transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bench & Smart Swap Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
            <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">ספסל זמין ({benchPlayers.length})</h2>
              <span className="text-[11px] text-white/75">
                {selectedSlot !== null ? 'תצוגה מקדימה לחילוף' : 'לחץ להכנסה למגרש'}
              </span>
            </div>

            {benchPlayers.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5B6472]">
                כל השחקנים הנוכחים נמצאים כבר על המגרש.
              </div>
            ) : (
              <div className="max-h-[380px] overflow-y-auto">
                {benchPlayers.map((benchPlayer) => {
                  const eff = getEffectiveScore(benchPlayer);
                  const unc = isPlayerUnclassified(benchPlayer);

                  const swapIdx =
                    selectedSlot !== null && courtPlayerIds[selectedSlot] && activePlayers.length === 5
                      ? activePlayers.findIndex((ap) => ap.id === courtPlayerIds[selectedSlot])
                      : -1;
                  const safeSwap =
                    swapIdx >= 0
                      ? computeSwapPreview(activePlayers, swapIdx, benchPlayer, activeRules)
                      : null;

                  const canTap = selectedSlot !== null || courtPlayers.some((p) => p === null);

                  return (
                    <button
                      key={benchPlayer.id}
                      type="button"
                      disabled={!canTap}
                      onClick={() => handleBenchClick(benchPlayer)}
                      className="w-full px-3.5 py-2.5 min-h-[56px] flex items-center justify-between gap-3 text-start border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] hover:bg-[#F3F1EC] transition-colors disabled:opacity-50 disabled:cursor-default"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#14181F] flex items-center gap-1.5 min-w-0">
                          {benchPlayer.jerseyNumber && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#232933]/35 bg-white text-[#14181F] font-mono tabular-nums text-[11px] font-semibold leading-none shrink-0">
                              #{benchPlayer.jerseyNumber}
                            </span>
                          )}
                          <span className="truncate">{benchPlayer.name}</span>
                        </div>
                        <div className="text-xs text-[#5B6472] font-mono tabular-nums mt-0.5">
                          <span className="font-semibold text-[#14181F]">נטו {formatPts(eff)}</span>
                          {benchPlayer.discount > 0 && (
                            <span className="text-[#5B6472]">
                              {' '}({formatPts(benchPlayer.score)}−{formatPts(benchPlayer.discount)})
                            </span>
                          )}
                          {unc && (
                            <span className="text-[#B91C1C] font-bold"> · ללא סיווג</span>
                          )}
                        </div>
                      </div>

                      {safeSwap ? (
                        <div className="text-end shrink-0">
                          <div
                            className={`text-xs font-bold ${
                              safeSwap.isLegalAfterSwap ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {safeSwap.isLegalAfterSwap ? 'חוקי' : 'חריגה'}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-[#5B6472]">
                            {formatPts(safeSwap.newNetTotal)} ({safeSwap.deltaNet > 0 ? '+' : ''}
                            {formatPts(safeSwap.deltaNet)})
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs font-semibold text-[#14181F] shrink-0">
                          {canTap ? (selectedSlot !== null ? 'הכנס' : '+ הכנס') : ''}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Lineups */}
          {teamSavedLineups.length > 0 && (
            <div className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden">
              <div className="bg-[#232933] text-white px-4 py-2.5">
                <h2 className="text-sm font-bold">
                  חמישיות שמורות ({teamSavedLineups.length})
                </h2>
              </div>
              <div>
                {teamSavedLineups.map((saved) => (
                  <div
                    key={saved.id}
                    className="px-3.5 py-2.5 border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onLoadLineupIds(saved.playerIds)}
                      className="text-start flex-1 min-w-0"
                    >
                      <div className="text-xs font-semibold text-[#14181F] truncate">
                        {saved.playerNames.join(', ')}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#5B6472] mt-0.5">
                        נטו {formatPts(saved.netTotal)} · מקורי {formatPts(saved.rawTotal)} · ל״ס {saved.unclassifiedCount}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedLineup(saved.id)}
                      aria-label="מחק חמישייה שמורה"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#5B6472] hover:bg-[#ECEAE4] hover:text-[#B91C1C] shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
