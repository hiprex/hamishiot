import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import { LogligCupBracket, LogligCupMatch } from '../types/basketball';

interface CupBracketSectionProps {
  bracket: LogligCupBracket;
  teamId: number;
  teamName: string;
  onSelectOpponent?: (team: { teamId: number; teamName: string }) => void;
}

interface ResolvedTeamSlot {
  teamId: number | null;
  name: string;
  score: number | null;
  isWinner: boolean;
  isPlaceholder: boolean;
  isOurTeam: boolean;
}

interface BracketNode {
  key: string;
  round: 'prelim' | 'qf' | 'sf' | 'final';
  roundLabel: string;
  dateLabel: string;
  venue: string;
  isFinished: boolean;
  home: ResolvedTeamSlot;
  guest: ResolvedTeamSlot;
  left: number;
  top: number;
  sourceMatch: LogligCupMatch | null;
  feedsIntoKey?: string;
}

const CARD_W = 180;
const CARD_HEADER_H = 24;
const ROW_H = 36;
const CARD_MID_Y = CARD_HEADER_H + ROW_H; // 60px from card top
const COL_GAP = 34;
const ROUND_STEP = CARD_W + COL_GAP; // 214px
const TROPHY_W = 88;
const TROPHY_GAP = 30;
const CANVAS_H = 510;

const QF_TOPS = [38, 158, 278, 398];
const SF_TOPS = [98, 338];
const FINAL_TOP = 218;

function normTokens(value: string): string[] {
  return value
    .replace(/['"׳״\-–—.,()]/g, ' ')
    .replace(/\b(ביה|בית|הלוחם|לאומית|ב|א|ים|ת|ר|ג|ש)\b/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

function isCombinedPlaceholder(name: string): boolean {
  return name.includes('/') || name.includes('מנצחת');
}

function matchesPrelimPlaceholder(slotName: string, prelim: LogligCupMatch): boolean {
  if (!slotName.includes('/')) return false;
  const parts = slotName.split('/').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return false;
  const homeTokens = normTokens(prelim.homeTeamName);
  const guestTokens = normTokens(prelim.guestTeamName);
  const matchSide = (part: string, tokens: string[]) => {
    const pTokens = normTokens(part);
    if (pTokens.length === 0 || tokens.length === 0) return false;
    return pTokens.some((pt) => tokens.some((tt) => tt.includes(pt) || pt.includes(tt)));
  };
  return (
    (matchSide(parts[0], homeTokens) && matchSide(parts[1], guestTokens)) ||
    (matchSide(parts[0], guestTokens) && matchSide(parts[1], homeTokens))
  );
}

function formatShortDate(match: LogligCupMatch | null): string {
  if (!match) return 'מועד יפורסם';
  if (!match.dateStr && !match.timeStr) return 'מועד יפורסם';
  const shortDate = match.dateStr ? match.dateStr.replace(/\/\d{4}$/, '').replace(/\//g, '.') : '';
  const day = match.dayOfWeekHe ? match.dayOfWeekHe.replace(/^יום\s+/, '') : '';
  if (shortDate && match.timeStr) {
    return `${day ? `${day}, ` : ''}${shortDate} · ${match.timeStr}`;
  }
  return [day, shortDate, match.timeStr].filter(Boolean).join(' · ') || 'מועד יפורסם';
}

function getWinnerInfo(match: LogligCupMatch | null): { teamId: number | null; name: string } | null {
  if (!match || !match.isFinished || !match.winnerSide) return null;
  if (match.winnerSide === 'home') {
    return { teamId: match.homeTeamId, name: match.homeTeamName };
  }
  return { teamId: match.guestTeamId, name: match.guestTeamName };
}

function makeSlot(
  teamId: number | null,
  name: string,
  score: number | null,
  isWinner: boolean,
  isPlaceholder: boolean,
  activeTeamId: number
): ResolvedTeamSlot {
  return {
    teamId,
    name,
    score,
    isWinner,
    isPlaceholder,
    isOurTeam: !isPlaceholder && teamId !== null && teamId === activeTeamId,
  };
}

function makeNodeFromMatch(
  key: string,
  match: LogligCupMatch,
  left: number,
  top: number,
  activeTeamId: number,
  overrideHome?: ResolvedTeamSlot,
  overrideGuest?: ResolvedTeamSlot
): BracketNode {
  const home =
    overrideHome ??
    makeSlot(
      match.homeTeamId,
      match.homeTeamName || 'ייקבע בהמשך',
      match.homeScore,
      match.winnerSide === 'home',
      isCombinedPlaceholder(match.homeTeamName),
      activeTeamId
    );
  const guest =
    overrideGuest ??
    makeSlot(
      match.guestTeamId,
      match.guestTeamName || 'ייקבע בהמשך',
      match.guestScore,
      match.winnerSide === 'guest',
      isCombinedPlaceholder(match.guestTeamName),
      activeTeamId
    );
  return {
    key,
    round: match.round,
    roundLabel: match.roundLabel,
    dateLabel: formatShortDate(match),
    venue: match.venue,
    isFinished: match.isFinished,
    home,
    guest,
    left,
    top,
    sourceMatch: match,
  };
}

function makeTbdNode(
  key: string,
  round: 'prelim' | 'qf' | 'sf' | 'final',
  roundLabel: string,
  homeLabel: string,
  guestLabel: string,
  left: number,
  top: number,
  activeTeamId: number,
  homeResolved?: { teamId: number | null; name: string } | null,
  guestResolved?: { teamId: number | null; name: string } | null
): BracketNode {
  return {
    key,
    round,
    roundLabel,
    dateLabel: 'מועד יפורסם',
    venue: '',
    isFinished: false,
    home: homeResolved
      ? makeSlot(homeResolved.teamId, homeResolved.name, null, false, false, activeTeamId)
      : makeSlot(null, homeLabel, null, false, true, activeTeamId),
    guest: guestResolved
      ? makeSlot(guestResolved.teamId, guestResolved.name, null, false, false, activeTeamId)
      : makeSlot(null, guestLabel, null, false, true, activeTeamId),
    left,
    top,
    sourceMatch: null,
  };
}

export function CupBracketSection({
  bracket,
  teamId,
  teamName,
  onSelectOpponent,
}: CupBracketSectionProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const roundHeaderRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [activeRoundId, setActiveRoundId] = useState<string>('qf');

  const built = useMemo(() => {
    const prelims = bracket.matches.filter((m) => m.round === 'prelim');
    const qfs = bracket.matches.filter((m) => m.round === 'qf');
    const sfs = bracket.matches.filter((m) => m.round === 'sf');
    const finals = bracket.matches.filter((m) => m.round === 'final');

    const hasPrelim = prelims.length > 0;
    const finalLeft = TROPHY_W + TROPHY_GAP; // 118
    const sfLeft = finalLeft + ROUND_STEP; // 332
    const qfLeft = sfLeft + ROUND_STEP; // 546
    const prelimLeft = qfLeft + ROUND_STEP; // 760
    const canvasW = (hasPrelim ? prelimLeft : qfLeft) + CARD_W;

    // Pair each prelim with the QF match & slot it feeds into
    const prelimTargetMap = new Map<number, { qfIndex: number; side: 'home' | 'guest' }>();
    const usedQfIndexes = new Set<number>();

    prelims.forEach((p, pIdx) => {
      for (let qIdx = 0; qIdx < qfs.length; qIdx++) {
        const q = qfs[qIdx];
        if (matchesPrelimPlaceholder(q.homeTeamName, p)) {
          prelimTargetMap.set(pIdx, { qfIndex: qIdx, side: 'home' });
          usedQfIndexes.add(qIdx);
          return;
        }
        if (matchesPrelimPlaceholder(q.guestTeamName, p)) {
          prelimTargetMap.set(pIdx, { qfIndex: qIdx, side: 'guest' });
          usedQfIndexes.add(qIdx);
          return;
        }
      }
      // Fallback mapping to QF slots 2 and 3 (indices 1 and 2) if naming didn't include '/'
      const fallbackIdx = [1, 2, 0, 3].find((idx) => idx < qfs.length && !usedQfIndexes.has(idx));
      if (fallbackIdx !== undefined) {
        prelimTargetMap.set(pIdx, { qfIndex: fallbackIdx, side: 'guest' });
        usedQfIndexes.add(fallbackIdx);
      }
    });

    const nodes: BracketNode[] = [];
    const connectors: Array<{ id: string; d: string; highlight?: boolean }> = [];

    // Reorder QFs cleanly so each pair stays balanced vertically
    const qfNodes: BracketNode[] = [];
    for (let qIdx = 0; qIdx < 4; qIdx++) {
      const q = qfs[qIdx] ?? null;
      const top = QF_TOPS[qIdx];
      if (!q) {
        qfNodes.push(
          makeTbdNode(
            `qf-${qIdx}`,
            'qf',
            `רבע גמר ${qIdx + 1}`,
            'ייקבע בהמשך',
            'ייקבע בהמשך',
            qfLeft,
            top,
            teamId
          )
        );
        continue;
      }

      // Check if a prelim feeds this QF slot
      let homeOverride: ResolvedTeamSlot | undefined;
      let guestOverride: ResolvedTeamSlot | undefined;

      prelimTargetMap.forEach((target, pIdx) => {
        if (target.qfIndex !== qIdx) return;
        const p = prelims[pIdx];
        const winner = getWinnerInfo(p);
        const label = winner ? winner.name : `מנצחת ${p.roundLabel}`;
        const slot = makeSlot(
          winner ? winner.teamId : null,
          label,
          target.side === 'home' ? q.homeScore : q.guestScore,
          target.side === 'home' ? q.winnerSide === 'home' : q.winnerSide === 'guest',
          !winner,
          teamId
        );
        if (target.side === 'home') homeOverride = slot;
        else guestOverride = slot;
      });

      const node = makeNodeFromMatch(
        `qf-${qIdx}`,
        q,
        qfLeft,
        top,
        teamId,
        homeOverride,
        guestOverride
      );
      qfNodes.push(node);
    }
    nodes.push(...qfNodes);

    // Build prelim nodes aligned directly beside their destination QF card
    const prelimTopUsed = new Set<number>();
    prelims.forEach((p, pIdx) => {
      const target = prelimTargetMap.get(pIdx);
      let top = target ? QF_TOPS[target.qfIndex] : QF_TOPS[Math.min(pIdx + 1, 3)];
      if (prelimTopUsed.has(top)) {
        top = QF_TOPS.find((t) => !prelimTopUsed.has(t)) ?? top;
      }
      prelimTopUsed.add(top);

      const pNode = makeNodeFromMatch(`prelim-${pIdx}`, p, prelimLeft, top, teamId);
      nodes.push(pNode);

      if (target) {
        const destTop = QF_TOPS[target.qfIndex];
        const y1 = top + CARD_MID_Y;
        const y2 = destTop + CARD_MID_Y;
        const x1 = prelimLeft;
        const x2 = qfLeft + CARD_W;
        const midX = (x1 + x2) / 2;
        const isOurPath = pNode.home.isOurTeam || pNode.guest.isOurTeam;
        connectors.push({
          id: `conn-p-${pIdx}-qf-${target.qfIndex}`,
          d: `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`,
          highlight: isOurPath,
        });
      }
    });

    // Semifinals (2)
    const sfNodes: BracketNode[] = [];
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const top = SF_TOPS[sIdx];
      const sfMatch = sfs[sIdx] ?? null;
      const srcA = qfNodes[sIdx * 2];
      const srcB = qfNodes[sIdx * 2 + 1];
      const winA = getWinnerInfo(srcA?.sourceMatch ?? null);
      const winB = getWinnerInfo(srcB?.sourceMatch ?? null);

      const node = sfMatch
        ? makeNodeFromMatch(`sf-${sIdx}`, sfMatch, sfLeft, top, teamId)
        : makeTbdNode(
            `sf-${sIdx}`,
            'sf',
            `חצי גמר ${sIdx + 1}`,
            `מנצחת ${srcA?.roundLabel ?? `רבע גמר ${sIdx * 2 + 1}`}`,
            `מנצחת ${srcB?.roundLabel ?? `רבע גמר ${sIdx * 2 + 2}`}`,
            sfLeft,
            top,
            teamId,
            winA,
            winB
          );
      sfNodes.push(node);

      // Connectors from QF pair -> SF
      [srcA, srcB].forEach((src, localIdx) => {
        if (!src) return;
        const y1 = src.top + CARD_MID_Y;
        const y2 = top + CARD_MID_Y + (localIdx === 0 ? -18 : 18);
        const x1 = qfLeft;
        const x2 = sfLeft + CARD_W;
        const midX = (x1 + x2) / 2;
        const isOurPath = src.home.isOurTeam || src.guest.isOurTeam;
        connectors.push({
          id: `conn-qf-${sIdx * 2 + localIdx}-sf-${sIdx}`,
          d: `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`,
          highlight: isOurPath,
        });
      });
    }
    nodes.push(...sfNodes);

    // Final (1)
    const finalMatch = finals[0] ?? null;
    const sfWinA = getWinnerInfo(sfNodes[0]?.sourceMatch ?? null);
    const sfWinB = getWinnerInfo(sfNodes[1]?.sourceMatch ?? null);
    const finalNode = finalMatch
      ? makeNodeFromMatch('final-0', finalMatch, finalLeft, FINAL_TOP, teamId)
      : makeTbdNode(
          'final-0',
          'final',
          'גמר',
          'מנצחת חצי גמר 1',
          'מנצחת חצי גמר 2',
          finalLeft,
          FINAL_TOP,
          teamId,
          sfWinA,
          sfWinB
        );
    nodes.push(finalNode);

    sfNodes.forEach((src, localIdx) => {
      const y1 = src.top + CARD_MID_Y;
      const y2 = FINAL_TOP + CARD_MID_Y + (localIdx === 0 ? -18 : 18);
      const x1 = sfLeft;
      const x2 = finalLeft + CARD_W;
      const midX = (x1 + x2) / 2;
      const isOurPath = src.home.isOurTeam || src.guest.isOurTeam;
      connectors.push({
        id: `conn-sf-${localIdx}-final`,
        d: `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`,
        highlight: isOurPath,
      });
    });

    // Final -> Trophy connector
    const champion = getWinnerInfo(finalMatch);
    const trophyCenterY = FINAL_TOP + CARD_MID_Y;
    connectors.push({
      id: 'conn-final-trophy',
      d: `M ${finalLeft} ${trophyCenterY} H ${TROPHY_W - 6}`,
      highlight: true,
    });

    // Find our team's next upcoming cup game
    const nextOurCupMatch = bracket.matches
      .filter((m) => !m.isFinished && (m.homeTeamId === teamId || m.guestTeamId === teamId))
      .sort((a, b) => (a.isoTimestamp ?? Number.MAX_SAFE_INTEGER) - (b.isoTimestamp ?? Number.MAX_SAFE_INTEGER))[0] ?? null;

    const roundHeaders = [
      ...(hasPrelim ? [{ id: 'prelim', label: 'מוקדמות', left: prelimLeft }] : []),
      { id: 'qf', label: 'רבע גמר', left: qfLeft },
      { id: 'sf', label: 'חצי גמר', left: sfLeft },
      { id: 'final', label: 'גמר', left: finalLeft },
    ];

    return {
      canvasW,
      nodes,
      connectors,
      roundHeaders,
      champion,
      nextOurCupMatch,
      hasPrelim,
      trophyCenterY,
    };
  }, [bracket, teamId]);

  // Sync default active round whenever bracket changes
  useEffect(() => {
    const firstId = built.roundHeaders[0]?.id ?? 'qf';
    setActiveRoundId(firstId);
  }, [bracket.cupLeagueId, built.roundHeaders]);

  // Update active round highlight as the user swipes horizontally
  const handleScrollSync = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const viewCenterX = containerRect.left + containerRect.width / 2;

    let closestId = built.roundHeaders[0]?.id ?? 'qf';
    let closestDist = Number.POSITIVE_INFINITY;
    for (const rh of built.roundHeaders) {
      const el = roundHeaderRefs.current[rh.id];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const dist = Math.abs(centerX - viewCenterX);
      if (dist < closestDist) {
        closestDist = dist;
        closestId = rh.id;
      }
    }
    setActiveRoundId((prev) => (prev === closestId ? prev : closestId));
  }, [built.roundHeaders]);

  // RTL-safe horizontal scroll using screen-coordinate delta (works identically in Chrome, Safari, Firefox)
  const scrollToRound = useCallback((roundId: string) => {
    const container = scrollContainerRef.current;
    const target = roundHeaderRefs.current[roundId];
    if (!container || !target) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();

    let delta: number;
    if (roundId === 'final' && containerRect.width >= CARD_W + TROPHY_W + TROPHY_GAP) {
      // Shift cleanly to show both Final match and the trophy badge
      delta = targetRect.left - TROPHY_W - TROPHY_GAP - containerRect.left;
    } else if (roundId === built.roundHeaders[0]?.id) {
      // Align first round (rightmost in RTL) cleanly with the right edge
      delta = targetRect.right - (containerRect.right - 12);
    } else {
      // Center intermediate rounds inside the viewport
      delta =
        targetRect.left + targetRect.width / 2 - (containerRect.left + containerRect.width / 2);
    }

    container.scrollBy({ left: delta, behavior: 'smooth' });
    setActiveRoundId(roundId);
  }, [built.roundHeaders]);

  return (
    <section
      id="cup-bracket-section"
      aria-label={`עץ הגביע — ${bracket.cupName}`}
      className="bg-white border border-[#E4E1DA] shadow-[0_1px_2px_rgba(20,24,31,0.04)] rounded-xl overflow-hidden"
    >
      {/* Section Header */}
      <div className="bg-[#232933] text-white px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-[#D94E1F] shrink-0" />
          <h2 className="text-sm font-bold tracking-tight truncate">
            עץ הגביע — {bracket.cupName}
          </h2>
        </div>
      </div>

      <div className="p-3.5 sm:p-5 space-y-4">
        {/* Next Cup Game Highlight Bar */}
        {built.nextOurCupMatch && (
          <div className="rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#D94E1F] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-bold text-[#D94E1F]">
                המשחק הבא בגביע · {built.nextOurCupMatch.roundLabel}
              </div>
              <div className="text-xs sm:text-sm text-[#14181F] leading-snug">
                <span className="font-bold">{built.nextOurCupMatch.homeTeamName}</span>
                <span className="text-[#5B6472] mx-1.5">נגד</span>
                <span className="font-bold">{built.nextOurCupMatch.guestTeamName}</span>
                {(built.nextOurCupMatch.dateStr || built.nextOurCupMatch.timeStr) && (
                  <span className="text-[#5B6472] font-mono tabular-nums">
                    {' · '}
                    {built.nextOurCupMatch.dayOfWeekHe ? `${built.nextOurCupMatch.dayOfWeekHe}, ` : ''}
                    {built.nextOurCupMatch.dateStr}
                    {built.nextOurCupMatch.timeStr ? `, ${built.nextOurCupMatch.timeStr}` : ''}
                  </span>
                )}
              </div>
            </div>
            {built.nextOurCupMatch.venue && (
              <span className="text-xs text-[#5B6472] shrink-0">
                {built.nextOurCupMatch.venue}
              </span>
            )}
          </div>
        )}

        {/* Mobile/Tablet Round Jump Strip */}
        <div className="xl:hidden space-y-1.5">
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            role="group"
            aria-label="מעבר לשלב בגביע"
          >
            {built.roundHeaders.map((rh) => {
              const isActive = activeRoundId === rh.id;
              return (
                <button
                  key={rh.id}
                  type="button"
                  onClick={() => scrollToRound(rh.id)}
                  aria-pressed={isActive}
                  className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'border-[#14181F] bg-[#14181F] text-white'
                      : 'border-[#E4E1DA] bg-[#FAF9F7] hover:bg-[#ECEAE4] text-[#14181F]'
                  }`}
                >
                  {rh.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#5B6472]">
            החליקו הצידה כדי לעבור בין שלבי הגביע
          </p>
        </div>

        {/* Horizontal RTL-Flowing Bracket Tree */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScrollSync}
          role="region"
          aria-label="עץ הגביע"
          tabIndex={0}
          className="overflow-x-auto pb-2"
        >
          <div
            className="relative mx-auto"
            dir="ltr"
            style={{ width: `${built.canvasW}px`, height: `${CANVAS_H}px` }}
          >
            {/* SVG Connector Lines */}
            <svg
              className="absolute inset-0 pointer-events-none"
              width={built.canvasW}
              height={CANVAS_H}
              aria-hidden="true"
            >
              {built.connectors.map((c) => {
                const isTrophyLine = c.id === 'conn-final-trophy';
                return (
                  <path
                    key={c.id}
                    d={c.d}
                    fill="none"
                    stroke={isTrophyLine || c.highlight ? '#D94E1F' : '#2F3744'}
                    strokeWidth={isTrophyLine ? 2.5 : c.highlight ? 2.75 : 2.25}
                    strokeDasharray={isTrophyLine ? '5 4' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
            </svg>

            {/* Round Column Headers */}
            {built.roundHeaders.map((rh) => (
              <div
                key={rh.id}
                ref={(el) => {
                  roundHeaderRefs.current[rh.id] = el;
                }}
                dir="rtl"
                className="absolute text-center"
                style={{ left: `${rh.left}px`, width: `${CARD_W}px`, top: 0 }}
              >
                <span className="inline-block rounded-md px-2.5 py-0.5 text-xs font-bold bg-[#ECEAE4] text-[#232933]">
                  {rh.label}
                </span>
              </div>
            ))}

            {/* Match Cards */}
            {built.nodes.map((node) => {
              const renderSlot = (slot: ResolvedTeamSlot, isBottom: boolean) => {
                const clickable =
                  Boolean(onSelectOpponent) &&
                  !slot.isPlaceholder &&
                  !slot.isOurTeam &&
                  slot.teamId !== null;

                const content = (
                  <>
                    <span
                      className={`line-clamp-2 min-w-0 flex-1 text-[12px] leading-[1.18] ${
                        slot.isPlaceholder
                          ? 'text-[#5B6472] italic font-normal'
                          : slot.isOurTeam
                            ? 'text-[#14181F] font-bold'
                            : slot.isWinner
                              ? 'text-[#14181F] font-bold'
                              : node.isFinished
                                ? 'text-[#5B6472] font-medium'
                                : 'text-[#232933] font-semibold'
                      }`}
                    >
                      {slot.name}
                    </span>
                    {slot.score !== null && (
                      <span
                        className={`font-mono tabular-nums text-[12px] shrink-0 ${
                          slot.isWinner
                            ? 'font-bold text-[#15803D]'
                            : 'font-medium text-[#5B6472]'
                        }`}
                      >
                        {slot.score}
                      </span>
                    )}
                  </>
                );

                const baseClasses = `flex items-center justify-between gap-2 px-2.5 border-s-[3px] text-start w-full transition-colors ${
                  isBottom ? 'border-t border-t-[#ECEAE4]' : ''
                } ${
                  slot.isOurTeam
                    ? 'border-s-[#D94E1F] bg-[#FDF2EE]'
                    : slot.isWinner
                      ? 'border-s-[#15803D] bg-[#F0FDF4]/60'
                      : 'border-s-transparent bg-white'
                }`;

                if (clickable && slot.teamId !== null) {
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectOpponent?.({ teamId: slot.teamId!, teamName: slot.name })
                      }
                      title={`סטטיסטיקת ${slot.name}`}
                      className={`${baseClasses} hover:bg-[#FAF9F7] cursor-pointer`}
                      style={{ height: `${ROW_H}px` }}
                    >
                      {content}
                    </button>
                  );
                }

                return (
                  <div className={baseClasses} style={{ height: `${ROW_H}px` }}>
                    {content}
                  </div>
                );
              };

              return (
                <div
                  key={node.key}
                  dir="rtl"
                  className="absolute"
                  style={{ left: `${node.left}px`, top: `${node.top}px`, width: `${CARD_W}px` }}
                >
                  <div
                    role="group"
                    aria-label={node.roundLabel}
                    className={`rounded-lg border overflow-hidden shadow-[0_1px_2px_rgba(20,24,31,0.05)] ${
                      node.home.isOurTeam || node.guest.isOurTeam
                        ? 'border-[#D94E1F]/55'
                        : 'border-[#E4E1DA]'
                    }`}
                  >
                    <div
                      className="flex items-center justify-between gap-1.5 px-2.5 border-b border-[#E4E1DA] bg-[#FAF9F7] text-[11px] text-[#5B6472]"
                      style={{ height: `${CARD_HEADER_H}px` }}
                      title={node.venue || undefined}
                    >
                      <span className="font-semibold text-[#232933] shrink-0">
                        {node.roundLabel}
                      </span>
                      <span className="truncate font-mono tabular-nums">
                        {node.isFinished ? 'הסתיים' : node.dateLabel}
                      </span>
                    </div>
                    {renderSlot(node.home, false)}
                    {renderSlot(node.guest, true)}
                  </div>
                </div>
              );
            })}

            {/* Champion Trophy Badge on the Left */}
            <div
              dir="rtl"
              className="absolute flex flex-col items-center gap-2 text-center"
              style={{
                left: 0,
                width: `${TROPHY_W}px`,
                top: `${built.trophyCenterY - 32}px`,
              }}
            >
              <span className="grid w-16 h-16 place-items-center rounded-full border-2 border-[#D94E1F] bg-[#FDF2EE] text-[#D94E1F] shadow-[0_2px_8px_rgba(217,78,31,0.12)]">
                <Trophy className="w-7 h-7" aria-hidden="true" />
              </span>
              <span className="text-xs font-bold leading-tight text-[#14181F]">
                {built.champion ? built.champion.name : 'זוכת הגביע'}
              </span>
              {built.champion && (
                <span className="text-[11px] font-semibold text-[#D94E1F]">
                  מחזיקת הגביע
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Footer Note */}
        <p className="text-xs text-[#5B6472] leading-relaxed">
          {built.hasPrelim
            ? `מנצחות המוקדמות עולות אוטומטית לרבע הגמר. הקבוצה הפעילה (${teamName}) מסומנת בכתום.`
            : `מועדי השלבים הבאים מתעדכנים אוטומטית מ-Loglig. הקבוצה הפעילה (${teamName}) מסומנת בכתום.`}
        </p>
      </div>
    </section>
  );
}
