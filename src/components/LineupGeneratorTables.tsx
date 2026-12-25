import React, { useMemo } from 'react';
import { Lock } from 'lucide-react';

export interface LineupTablePlayer {
  id?: string;
  team?: string;
  teamsList?: string[];
  name: string;
  jerseyNumber?: string;
  score: number;           // ניקוד מקורי (ללא שימוש ב-'ניקוד לחישוב')
  discount: number;        // הנחה (>= 0)
  isUnclassified: boolean; // לא מנוקד / בריא? / score >= 5
  present: boolean;
}

export interface LeagueRules {
  baseMaxPoints: number;          // למשל 19.5
  maxPointsRegular: number;       // למשל 22
  maxUnclassifiedOnCourt: number; // למשל 3
  maxLineupsToShow: number | null;
}

interface Props {
  players: LineupTablePlayer[];
  rules: LeagueRules;
  teamName?: string;
  lockedIds?: Set<string>;
}

interface SlotCell {
  label: string;
  scoreText: string;
  discountText: string | null;
  hasStar: boolean;
  sortKey: number;
}

interface LineupRow {
  signature: string;
  totalScore: number;
  totalDiscounts: number;
  unclassifiedCount: number;
  slots: SlotCell[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function formatScoreSlot(p: LineupTablePlayer): SlotCell {
  const score = round1(p.score);
  const discount = round1(Math.max(0, p.discount || 0));
  const hasStar = Boolean(p.isUnclassified || p.score >= 5);
  const discountText = discount > 0 ? `(${discount})` : null;
  const discountPart = discountText ? ` ${discountText}` : '';
  const starPart = hasStar ? '*' : '';

  return {
    label: `${score}${discountPart}${starPart}`,
    scoreText: String(score),
    discountText,
    hasStar,
    sortKey: score + discount * 0.01 + (hasStar ? 0.001 : 0),
  };
}

function generateLegalLineups(
  presentPlayers: LineupTablePlayer[],
  rules: LeagueRules,
  lockedIds?: Set<string>
): LineupRow[] {
  if (presentPlayers.length < 5) return [];

  const locked: LineupTablePlayer[] = [];
  const pool: LineupTablePlayer[] = [];

  for (const p of presentPlayers) {
    if (p.id && lockedIds?.has(p.id)) {
      locked.push(p);
    } else {
      pool.push(p);
    }
  }

  if (locked.length > 5) return [];
  const remainingNeeded = 5 - locked.length;
  if (pool.length < remainingNeeded) return [];

  const bySignature = new Map<string, LineupRow>();
  const current: LineupTablePlayer[] = [...locked];
  const EPS = 0.0001;

  const initialScore = locked.reduce((acc, p) => acc + p.score, 0);
  const initialUnc = locked.reduce(
    (acc, p) => acc + (p.isUnclassified || p.score >= 5 ? 1 : 0),
    0
  );

  function dfs(startIdx: number, curScore: number, curUnc: number) {
    if (curUnc > rules.maxUnclassifiedOnCourt) return;
    if (curScore > rules.maxPointsRegular + EPS) return;

    if (current.length === 5) {
      const totalScore = round1(curScore);
      const totalDiscounts = round1(
        current.reduce((acc, p) => acc + Math.max(0, p.discount || 0), 0)
      );
      const allowedCap = Math.min(
        rules.maxPointsRegular,
        round1(rules.baseMaxPoints + totalDiscounts)
      );

      if (totalScore > allowedCap) return;

      // סידור עולה כמו בגיליון (למשל 1 (1) / 1 לפני 4.5 (1))
      const slots = current
        .map(formatScoreSlot)
        .sort((a, b) => a.sortKey - b.sortKey || a.label.localeCompare(b.label, 'he'));

      const signature = `${totalScore}|${totalDiscounts}|${curUnc}|${slots.map((s) => s.label).join(';')}`;

      if (!bySignature.has(signature)) {
        bySignature.set(signature, {
          signature,
          totalScore,
          totalDiscounts,
          unclassifiedCount: curUnc,
          slots,
        });
      }
      return;
    }

    const needed = 5 - current.length;
    for (let i = startIdx; i <= pool.length - needed; i++) {
      const p = pool[i];
      const nextUnc = curUnc + (p.isUnclassified || p.score >= 5 ? 1 : 0);
      current.push(p);
      dfs(i + 1, curScore + p.score, nextUnc);
      current.pop();
    }
  }

  dfs(0, initialScore, initialUnc);

  const results = Array.from(bySignature.values()).sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.totalDiscounts !== a.totalDiscounts) return b.totalDiscounts - a.totalDiscounts;
    if (a.unclassifiedCount !== b.unclassifiedCount) return a.unclassifiedCount - b.unclassifiedCount;
    return a.signature.localeCompare(b.signature, 'he');
  });

  if (rules.maxLineupsToShow && rules.maxLineupsToShow > 0) {
    return results.slice(0, rules.maxLineupsToShow);
  }
  return results;
}

export const LineupGeneratorTables: React.FC<Props> = ({
  players,
  rules,
  teamName,
  lockedIds,
}) => {
  const presentPlayers = useMemo(
    () => players.filter((p) => p.present),
    [players]
  );

  const lockedPlayers = useMemo(
    () => presentPlayers.filter((p) => Boolean(p.id && lockedIds?.has(p.id))),
    [presentPlayers, lockedIds]
  );

  // טבלה 1: שחקנים נוכחים לפי ניקוד, חלוקה ל-'ללא הנחה' ו-'עם הנחה'
  const scoreGroups = useMemo(() => {
    const map = new Map<number, { withoutDiscount: LineupTablePlayer[]; withDiscount: LineupTablePlayer[] }>();

    for (const p of presentPlayers) {
      const scoreKey = round1(p.score);
      if (!map.has(scoreKey)) {
        map.set(scoreKey, { withoutDiscount: [], withDiscount: [] });
      }
      const bucket = map.get(scoreKey)!;
      if ((p.discount || 0) > 0) {
        bucket.withDiscount.push(p);
      } else {
        bucket.withoutDiscount.push(p);
      }
    }

    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([score, group]) => ({
        score,
        withoutDiscount: group.withoutDiscount.sort((a, b) => a.name.localeCompare(b.name, 'he')),
        withDiscount: group.withDiscount.sort((a, b) => a.name.localeCompare(b.name, 'he')),
      }));
  }, [presentPlayers]);

  // טבלה 2: חמישיות חוקיות (פרופיל ניקוד בלבד, ללא שמות) הכוללות את השחקנים הנעולים
  const lineups = useMemo(
    () => generateLegalLineups(presentPlayers, rules, lockedIds),
    [presentPlayers, rules, lockedIds]
  );

  return (
    <div dir="rtl" className="w-full space-y-6">
      {/* טבלה 1: שחקנים נוכחים לפי ניקוד */}
      <section className="w-full overflow-hidden rounded-xl border border-[#E4E1DA] bg-white shadow-[0_1px_2px_rgba(20,24,31,0.04)]">
        <div className="bg-[#232933] text-white flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3">
          <h2 className="text-sm sm:text-[15px] font-bold tracking-tight">
            טבלה 1: שחקנים נוכחים לפי ניקוד
          </h2>
          <div className="flex items-center gap-2 text-xs text-white/80">
            {teamName && (
              <>
                <span className="font-semibold text-white">{teamName}</span>
                <span aria-hidden="true" className="text-white/40">·</span>
              </>
            )}
            <span className="font-mono tabular-nums">{presentPlayers.length} נוכחים</span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full table-auto border-collapse text-right text-xs sm:text-sm">
            <colgroup>
              <col className="w-px" />
              <col className="w-[34%] sm:w-[40%]" />
              <col className="w-[66%] sm:w-[60%]" />
            </colgroup>
            <thead>
              <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[11px] sm:text-xs font-semibold text-[#14181F]">
                <th className="px-1.5 sm:px-3 py-2 sm:py-2.5 text-center whitespace-nowrap">ניקוד</th>
                <th className="px-2 sm:px-4 py-2 sm:py-2.5 whitespace-nowrap">ללא הנחה</th>
                <th className="px-2 sm:px-4 py-2 sm:py-2.5 whitespace-nowrap">עם הנחה</th>
              </tr>
            </thead>
            <tbody>
              {scoreGroups.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-sm text-[#5B6472]">
                    אין שחקנים מסומנים כנוכחים
                  </td>
                </tr>
              ) : (
                scoreGroups.map((g) => (
                  <tr
                    key={g.score}
                    className="align-top border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] transition-colors hover:bg-[#F3F1EC]"
                  >
                    <td className="px-1.5 sm:px-3 py-2 sm:py-2.5 text-left font-bold font-mono tabular-nums text-[#14181F] whitespace-nowrap">
                      {g.score}
                    </td>
                    <td className="px-2 sm:px-4 py-2 sm:py-2.5 leading-relaxed">
                      {g.withoutDiscount.length === 0 ? (
                        <span className="text-[#C7C2B8]">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
                          {g.withoutDiscount.map((p, idx) => {
                            const star = p.isUnclassified || p.score >= 5;
                            const isLocked = Boolean(p.id && lockedIds?.has(p.id));
                            return (
                              <span
                                key={`${p.id ?? p.name}-${idx}`}
                                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                                  star ? 'text-[#B91C1C] font-bold' : 'text-[#14181F]'
                                }`}
                              >
                                {isLocked && (
                                  <Lock
                                    className={`w-3 h-3 shrink-0 ${
                                      star ? 'text-[#B91C1C]' : 'text-[#D94E1F]'
                                    }`}
                                    aria-label="נעול לחמישייה"
                                  />
                                )}
                                {p.jerseyNumber && (
                                  <span
                                    className={`inline-flex items-center px-1 py-0.5 rounded border font-mono tabular-nums text-[10px] font-semibold leading-none shrink-0 ${
                                      star
                                        ? 'border-[#B91C1C]/40 bg-white text-[#B91C1C]'
                                        : 'border-[#232933]/30 bg-white text-[#232933]'
                                    }`}
                                  >
                                    #{p.jerseyNumber}
                                  </span>
                                )}
                                <span>
                                  {p.name}
                                  {star ? '*' : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-2 sm:px-4 py-2 sm:py-2.5 leading-relaxed">
                      {g.withDiscount.length === 0 ? (
                        <span className="text-[#C7C2B8]">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
                          {g.withDiscount.map((p, idx) => {
                            const star = p.isUnclassified || p.score >= 5;
                            const isLocked = Boolean(p.id && lockedIds?.has(p.id));
                            return (
                              <span
                                key={`${p.id ?? p.name}-${idx}`}
                                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                                  star ? 'text-[#B91C1C] font-bold' : 'text-[#14181F]'
                                }`}
                              >
                                {isLocked && (
                                  <Lock
                                    className={`w-3 h-3 shrink-0 ${
                                      star ? 'text-[#B91C1C]' : 'text-[#D94E1F]'
                                    }`}
                                    aria-label="נעול לחמישייה"
                                  />
                                )}
                                {p.jerseyNumber && (
                                  <span
                                    className={`inline-flex items-center px-1 py-0.5 rounded border font-mono tabular-nums text-[10px] font-semibold leading-none shrink-0 ${
                                      star
                                        ? 'border-[#B91C1C]/40 bg-white text-[#B91C1C]'
                                        : 'border-[#232933]/30 bg-white text-[#232933]'
                                    }`}
                                  >
                                    #{p.jerseyNumber}
                                  </span>
                                )}
                                <span>
                                  {p.name}{' '}
                                  <span
                                    className={`font-mono tabular-nums text-[12px] font-normal ${
                                      star ? 'text-[#B91C1C]/80' : 'text-[#5B6472]'
                                    }`}
                                  >
                                    ({round1(p.discount)})
                                  </span>
                                  {star ? '*' : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* טבלה 2: חמישיות חוקיות אפשריות */}
      <section data-tour="generator-tables" className="w-full overflow-hidden rounded-xl border border-[#E4E1DA] bg-white shadow-[0_1px_2px_rgba(20,24,31,0.04)]">
        <div className="bg-[#232933] text-white flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3">
          <div className="space-y-0.5">
            <h2 className="text-sm sm:text-[15px] font-bold tracking-tight">
              טבלה 2: חמישיות חוקיות אפשריות
            </h2>
            {lockedPlayers.length > 0 && (
              <p className="text-xs text-white/85 inline-flex items-center gap-1 flex-wrap">
                <Lock className="w-3 h-3 shrink-0 text-[#D94E1F]" />
                <span>
                  מסונן לפי {lockedPlayers.length} נעולים:{' '}
                  {lockedPlayers.map((p) => p.name).join(', ')}
                </span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-white/80">
            {teamName && (
              <>
                <span className="font-semibold text-white">{teamName}</span>
                <span aria-hidden="true" className="text-white/40">·</span>
              </>
            )}
            <span className="font-mono tabular-nums">{lineups.length} הרכבים</span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-center text-[11px] sm:text-sm">
            <colgroup>
              <col className="w-px" />
              <col className="w-px" />
              <col className="w-px" />
              <col className="sm:w-1/5" />
              <col className="sm:w-1/5" />
              <col className="sm:w-1/5" />
              <col className="sm:w-1/5" />
              <col className="sm:w-1/5" />
            </colgroup>
            <thead>
              <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[10px] sm:text-xs font-semibold text-[#14181F]">
                <th className="px-1 sm:px-2.5 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">
                  סך ניקוד
                </th>
                <th className="px-1 sm:px-2.5 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">
                  סך הנחות בחמישייה
                </th>
                <th className="px-1 sm:px-2.5 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap border-e-2 border-[#B8B3A8]">
                  לא מנוקדים
                </th>
                <th className="px-0.5 sm:px-3 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">שחקן 1</th>
                <th className="px-0.5 sm:px-3 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">שחקן 2</th>
                <th className="px-0.5 sm:px-3 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">שחקן 3</th>
                <th className="px-0.5 sm:px-3 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">שחקן 4</th>
                <th className="px-0.5 sm:px-3 py-2 sm:py-2.5 leading-tight sm:whitespace-nowrap">שחקן 5</th>
              </tr>
            </thead>
            <tbody>
              {lineups.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-[#5B6472]">
                    {lockedPlayers.length > 0
                      ? 'אין חמישיות חוקיות הכוללות את השחקנים הנעולים'
                      : 'אין חמישיות חוקיות עבור הנוכחים הנוכחיים'}
                  </td>
                </tr>
              ) : (
                lineups.map((row) => (
                  <tr
                    key={row.signature}
                    className="border-b border-[#ECEAE4] last:border-b-0 odd:bg-white even:bg-[#FAF9F7] transition-colors hover:bg-[#F3F1EC]"
                  >
                    <td className="px-1 sm:px-2.5 py-1.5 sm:py-2.5 font-bold text-xs sm:text-[15px] font-mono tabular-nums text-[#14181F] whitespace-nowrap">
                      {row.totalScore}
                    </td>
                    <td className="px-1 sm:px-2.5 py-1.5 sm:py-2.5 font-mono tabular-nums text-[#5B6472] whitespace-nowrap">
                      {row.totalDiscounts}
                    </td>
                    <td
                      className={`px-1 sm:px-2.5 py-1.5 sm:py-2.5 font-mono tabular-nums border-e-2 border-[#B8B3A8] whitespace-nowrap ${
                        row.unclassifiedCount > 0
                          ? 'text-[#B91C1C] font-bold'
                          : 'text-[#5B6472]'
                      }`}
                    >
                      {row.unclassifiedCount}
                    </td>
                    {row.slots.map((slot, i) => (
                      <td
                        key={i}
                        className={`px-0.5 sm:px-3 py-1.5 sm:py-2.5 text-[10.5px] sm:text-sm font-mono tabular-nums tracking-tight sm:tracking-normal whitespace-nowrap ${
                          slot.hasStar
                            ? 'text-[#B91C1C] font-bold'
                            : 'text-[#14181F]'
                        }`}
                      >
                        <span dir="ltr" className="inline-flex items-baseline justify-center">
                          <span>{slot.scoreText}</span>
                          {slot.discountText && (
                            <span
                              className={`ms-0.5 sm:ms-1 font-normal ${
                                slot.hasStar ? 'text-[#B91C1C]/75' : 'text-[#5B6472]'
                              }`}
                            >
                              {slot.discountText}
                            </span>
                          )}
                          {slot.hasStar && <span>*</span>}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
