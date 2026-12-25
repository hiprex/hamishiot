import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  GamePlayerStat,
  GameQuarterScore,
  GameStatEntry,
  GameTeamBreakdown,
  ParsedScoresheetDraft,
  Player,
} from '../types/basketball';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import { enrichGamePlayersWithRoster, parseOptionalClassification } from '../utils/googleSheetsStats';
import { makePlayerId } from '../utils/normalize';

interface ScoresheetScannerModalProps {
  selectedTeam: string;
  teamPlayers: Player[];
  nextRoundSuggestion: number;
  initialGame?: GameStatEntry | null;
  prefillDraft?: Partial<ParsedScoresheetDraft> | null;
  onClose: () => void;
  onSaveGame: (game: GameStatEntry) => Promise<void>;
}

function emptyBreakdown(): GameTeamBreakdown {
  return {
    twoPointers: 0,
    threePointers: 0,
    freeThrows: 0,
    teamFouls: 0,
    timeouts: 0,
  };
}

function emptyQuarters(): GameQuarterScore[] {
  return [1, 2, 3, 4].map((q) => ({
    quarter: q,
    label: `ר${q}`,
    ours: 0,
    opponent: 0,
  }));
}

function buildInitialDraft(
  nextRoundSuggestion: number,
  initialGame?: GameStatEntry | null,
  prefillDraft?: Partial<ParsedScoresheetDraft> | null
): ParsedScoresheetDraft {
  if (initialGame) {
    return {
      logligGameId: initialGame.logligGameId ?? null,
      round: initialGame.round,
      dateStr: initialGame.dateStr,
      opponent: initialGame.opponent,
      isHome: initialGame.isHome,
      ourScore: initialGame.ourScore,
      opponentScore: initialGame.opponentScore,
      quarters:
        initialGame.quarters.length >= 4 ? initialGame.quarters.map((q) => ({ ...q })) : emptyQuarters(),
      oursStats: { ...initialGame.oursStats },
      opponentStats: { ...initialGame.opponentStats },
      players: initialGame.players.map((p) => ({ ...p })),
      confidenceNotes: '',
    };
  }

  return {
    logligGameId: prefillDraft?.logligGameId ?? null,
    round: prefillDraft?.round ?? nextRoundSuggestion,
    dateStr: prefillDraft?.dateStr ?? '',
    opponent: prefillDraft?.opponent ?? '',
    isHome: prefillDraft?.isHome ?? true,
    ourScore: prefillDraft?.ourScore ?? 0,
    opponentScore: prefillDraft?.opponentScore ?? 0,
    quarters:
      prefillDraft?.quarters && prefillDraft.quarters.length > 0
        ? prefillDraft.quarters.map((q) => ({ ...q }))
        : emptyQuarters(),
    oursStats: emptyBreakdown(),
    opponentStats: emptyBreakdown(),
    players: [],
    confidenceNotes: '',
  };
}

export function ScoresheetScannerModal({
  selectedTeam,
  teamPlayers,
  nextRoundSuggestion,
  initialGame,
  prefillDraft,
  onClose,
  onSaveGame,
}: ScoresheetScannerModalProps) {
  const [draft, setDraft] = useState<ParsedScoresheetDraft>(() =>
    buildInitialDraft(nextRoundSuggestion, initialGame, prefillDraft)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rosterPickName, setRosterPickName] = useState('');

  useBodyScrollLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!isSaving) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isSaving, onClose]);

  const updatePlayerRow = (index: number, patch: Partial<GamePlayerStat>) => {
    setDraft((prev) => {
      const nextPlayers = prev.players.map((row, idx) => {
        if (idx !== index) return row;
        const updated = { ...row, ...patch };
        if (
          'twoPointers' in patch ||
          'threePointers' in patch ||
          'freeThrows' in patch
        ) {
          updated.points =
            updated.twoPointers * 2 + updated.threePointers * 3 + updated.freeThrows;
        }
        if ('fouls' in patch) {
          updated.disqualified = updated.fouls >= 5;
        }
        return updated;
      });
      return { ...prev, players: nextPlayers };
    });
  };

  const handleAddPlayerRow = (fromRoster?: Player) => {
    setDraft((prev) => ({
      ...prev,
      players: [
        ...prev.players,
        {
          id: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          playerId: fromRoster?.id ?? '',
          jerseyNumber: fromRoster?.jerseyNumber ?? '',
          name: fromRoster?.name ?? '',
          classification: fromRoster ? fromRoster.score : null,
          twoPointers: 0,
          threePointers: 0,
          freeThrows: 0,
          points: 0,
          fouls: 0,
          disqualified: false,
          uncertain: false,
        },
      ],
    }));
  };

  const handleSaveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!draft.opponent.trim()) {
      setErrorMsg('יש להזין את שם הקבוצה היריבה.');
      return;
    }

    const cleanPlayers = draft.players
      .map((p) => {
        const cleanName = p.name.trim();
        return {
          ...p,
          playerId: p.playerId?.trim() || (cleanName ? makePlayerId(selectedTeam, cleanName) : ''),
          jerseyNumber: p.jerseyNumber.trim(),
          name: cleanName,
          classification:
            p.classification !== undefined && p.classification !== null
              ? p.classification
              : null,
        };
      })
      .filter((p) => p.name.length > 0);

    const now = new Date().toISOString();
    const rawEntry: GameStatEntry = {
      id: initialGame?.id || `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      logligGameId:
        draft.logligGameId ??
        initialGame?.logligGameId ??
        prefillDraft?.logligGameId ??
        null,
      team: selectedTeam,
      round: Math.max(1, draft.round ?? nextRoundSuggestion),
      dateStr: draft.dateStr.trim() || '—',
      opponent: draft.opponent.trim(),
      isHome: draft.isHome,
      ourScore: Math.max(0, draft.ourScore),
      opponentScore: Math.max(0, draft.opponentScore),
      quarters: draft.quarters,
      oursStats: draft.oursStats,
      opponentStats: draft.opponentStats,
      players: cleanPlayers,
      createdAt: initialGame?.createdAt || now,
      updatedAt: now,
    };
    const entry = enrichGamePlayersWithRoster(rawEntry, teamPlayers);

    setIsSaving(true);
    try {
      await onSaveGame(entry);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'שגיאה בשמירת המשחק.');
    } finally {
      setIsSaving(false);
    }
  };

  const availableRosterOptions = teamPlayers.filter(
    (tp) => !draft.players.some((dp) => dp.name.trim() === tp.name.trim())
  );

  const playerPointsSum = draft.players.reduce((sum, p) => sum + (p.points || 0), 0);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] bg-[#14181F]/60 md:backdrop-blur-[2px] overscroll-contain flex items-center justify-center p-2 sm:p-4"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scoresheet-modal-title"
        className="w-full max-w-5xl max-h-[94dvh] bg-white border border-[#E4E1DA] rounded-xl shadow-[0_20px_50px_rgba(20,24,31,0.2)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#232933] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="scoresheet-modal-title" className="text-base sm:text-lg font-bold truncate">
              {initialGame
                ? `עריכת משחק — מחזור ${initialGame.round}`
                : `הזנת נתוני משחק ידנית — ${selectedTeam}`}
            </h2>
            <p className="text-xs text-white/75 truncate">
              הזן את תוצאות הרבעים, הקליעות וסטטיסטיקת השחקנים לפני השמירה לדף הסטטיסטיקה
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="סגור חלון"
            className="w-9 h-9 rounded-lg text-white/80 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#B91C1C] text-xs sm:text-sm font-medium text-[#B91C1C]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form id="save-game-stats-form" onSubmit={handleSaveSubmit} className="space-y-5">
              {(initialGame?.scoreSource === 'loglig' ||
                (prefillDraft?.quarters?.length ?? 0) > 0) && (
                <div className="px-3.5 py-2 rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#14181F] text-xs text-[#5B6472]">
                  התוצאה הסופית ותוצאות הרבעים מתעדכנות אוטומטית מ-Loglig בכל טעינת האפליקציה.
                </div>
              )}

              {/* Game Header Metadata */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#5B6472]">מחזור</span>
                  <input
                    type="number"
                    min="1"
                    value={draft.round ?? nextRoundSuggestion}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        round: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#E4E1DA] text-sm font-mono tabular-nums text-[#14181F]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#5B6472]">תאריך</span>
                  <input
                    type="text"
                    value={draft.dateStr}
                    onChange={(e) => setDraft((prev) => ({ ...prev, dateStr: e.target.value }))}
                    placeholder="למשל 15.12"
                    className="w-full h-10 px-3 rounded-lg border border-[#E4E1DA] text-sm font-mono text-[#14181F]"
                  />
                </label>

                <label className="col-span-2 space-y-1">
                  <span className="block text-xs font-semibold text-[#5B6472]">יריבה</span>
                  <input
                    type="text"
                    required
                    value={draft.opponent}
                    onChange={(e) => setDraft((prev) => ({ ...prev, opponent: e.target.value }))}
                    placeholder="שם הקבוצה היריבה"
                    className="w-full h-10 px-3 rounded-lg border border-[#E4E1DA] text-sm text-[#14181F]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#5B6472]">מגרש</span>
                  <select
                    value={draft.isHome ? 'home' : 'away'}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, isHome: e.target.value === 'home' }))
                    }
                    className="w-full h-10 px-2.5 rounded-lg border border-[#E4E1DA] bg-white text-sm text-[#14181F]"
                  >
                    <option value="home">בית</option>
                    <option value="away">חוץ</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-[#5B6472]">שלנו</span>
                    <input
                      type="number"
                      min="0"
                      value={draft.ourScore}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          ourScore: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-10 px-2 rounded-lg border border-[#E4E1DA] text-sm font-mono tabular-nums font-bold text-[#14181F]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-xs font-semibold text-[#5B6472]">יריבה</span>
                    <input
                      type="number"
                      min="0"
                      value={draft.opponentScore}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          opponentScore: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-10 px-2 rounded-lg border border-[#E4E1DA] text-sm font-mono tabular-nums font-bold text-[#14181F]"
                    />
                  </label>
                </div>
              </div>

              {/* Quarters & Team Shooting */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Quarters */}
                <div className="border border-[#E4E1DA] rounded-xl overflow-hidden">
                  <div className="bg-[#FAF9F7] border-b border-[#E4E1DA] px-3.5 py-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-[#14181F]">ניקוד לפי רבעים</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          ourScore: prev.quarters.reduce((s, q) => s + q.ours, 0),
                          opponentScore: prev.quarters.reduce((s, q) => s + q.opponent, 0),
                        }))
                      }
                      className="text-[11px] font-medium text-[#D94E1F] hover:underline"
                    >
                      עדכן תוצאה סופית מהרבעים
                    </button>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#ECEAE4] text-[#5B6472]">
                        <th className="py-2 px-3 text-start font-semibold">רבע</th>
                        <th className="py-2 px-3 text-center font-semibold">שלנו</th>
                        <th className="py-2 px-3 text-center font-semibold">יריבה</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.quarters.map((q, idx) => (
                        <tr key={q.quarter} className="border-b border-[#ECEAE4] last:border-b-0">
                          <td className="py-1.5 px-3 font-semibold text-[#14181F]">{q.label}</td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={q.ours}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setDraft((prev) => ({
                                  ...prev,
                                  quarters: prev.quarters.map((item, i) =>
                                    i === idx ? { ...item, ours: val } : item
                                  ),
                                }));
                              }}
                              className="w-16 h-8 px-2 rounded border border-[#E4E1DA] text-center font-mono tabular-nums text-[#14181F]"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={q.opponent}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setDraft((prev) => ({
                                  ...prev,
                                  quarters: prev.quarters.map((item, i) =>
                                    i === idx ? { ...item, opponent: val } : item
                                  ),
                                }));
                              }}
                              className="w-16 h-8 px-2 rounded border border-[#E4E1DA] text-center font-mono tabular-nums text-[#14181F]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Team Breakdown */}
                <div className="border border-[#E4E1DA] rounded-xl overflow-hidden">
                  <div className="bg-[#FAF9F7] border-b border-[#E4E1DA] px-3.5 py-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-[#14181F]">קליעות ועבירות קבוצתיות</span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          oursStats: {
                            ...prev.oursStats,
                            twoPointers: prev.players.reduce((s, p) => s + p.twoPointers, 0),
                            threePointers: prev.players.reduce((s, p) => s + p.threePointers, 0),
                            freeThrows: prev.players.reduce((s, p) => s + p.freeThrows, 0),
                            teamFouls: prev.players.reduce((s, p) => s + p.fouls, 0),
                          },
                        }))
                      }
                      className="text-[11px] font-medium text-[#D94E1F] hover:underline"
                    >
                      חשב ״שלנו״ מהשחקנים
                    </button>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#ECEAE4] text-[#5B6472]">
                        <th className="py-2 px-3 text-start font-semibold">מדד</th>
                        <th className="py-2 px-3 text-center font-semibold">שלנו</th>
                        <th className="py-2 px-3 text-center font-semibold">יריבה</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          { key: 'twoPointers', label: 'סלי 2' },
                          { key: 'threePointers', label: 'שלשות' },
                          { key: 'freeThrows', label: 'עונשין' },
                          { key: 'teamFouls', label: 'עבירות קבוצה' },
                          { key: 'timeouts', label: 'פסקי זמן' },
                        ] as const
                      ).map((row) => (
                        <tr key={row.key} className="border-b border-[#ECEAE4] last:border-b-0">
                          <td className="py-1.5 px-3 font-medium text-[#14181F]">{row.label}</td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={draft.oursStats[row.key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setDraft((prev) => ({
                                  ...prev,
                                  oursStats: { ...prev.oursStats, [row.key]: val },
                                }));
                              }}
                              className="w-16 h-8 px-2 rounded border border-[#E4E1DA] text-center font-mono tabular-nums text-[#14181F]"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={draft.opponentStats[row.key]}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setDraft((prev) => ({
                                  ...prev,
                                  opponentStats: { ...prev.opponentStats, [row.key]: val },
                                }));
                              }}
                              className="w-16 h-8 px-2 rounded border border-[#E4E1DA] text-center font-mono tabular-nums text-[#14181F]"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Players Table */}
              <div className="border border-[#E4E1DA] rounded-xl overflow-hidden">
                <div className="bg-[#FAF9F7] border-b border-[#E4E1DA] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-bold text-[#14181F]">
                      סטטיסטיקת שחקנים ({draft.players.length})
                    </span>
                    <span className="text-[#5B6472] font-mono tabular-nums">
                      סה״כ נק׳ שחקנים: {playerPointsSum} / {draft.ourScore}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {availableRosterOptions.length > 0 && (
                      <div className="flex items-center gap-1">
                        <select
                          value={rosterPickName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRosterPickName('');
                            const found = availableRosterOptions.find((p) => p.id === val);
                            if (found) handleAddPlayerRow(found);
                          }}
                          className="h-8 px-2 rounded-lg border border-[#E4E1DA] bg-white text-xs text-[#232933]"
                        >
                          <option value="">+ הוסף שחקן מהסגל</option>
                          {availableRosterOptions.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.jerseyNumber ? `#${p.jerseyNumber} ` : ''}
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleAddPlayerRow()}
                      className="h-8 inline-flex items-center gap-1 px-2.5 rounded-lg border border-[#E4E1DA] bg-white text-xs font-medium text-[#232933] hover:bg-[#F3F1EC]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>שורה חדשה</span>
                    </button>
                  </div>
                </div>

                {draft.players.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5B6472]">
                    לא נוספו שחקנים למשחק זה עדיין. ניתן להוסיף שחקנים מהסגל או להוסיף שורה ידנית.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[680px]">
                      <thead>
                        <tr className="bg-[#ECEAE4] border-b border-[#E4E1DA] text-[#14181F] font-semibold">
                          <th className="py-2 px-2 text-center w-16">#</th>
                          <th className="py-2 px-2 text-start">שחקן</th>
                          <th className="py-2 px-2 text-center w-20">קלסיפיקציה</th>
                          <th className="py-2 px-2 text-center w-16">סלי 2</th>
                          <th className="py-2 px-2 text-center w-16">שלשות</th>
                          <th className="py-2 px-2 text-center w-16">עונשין</th>
                          <th className="py-2 px-2 text-center w-16">נק׳</th>
                          <th className="py-2 px-2 text-center w-16">עבירות</th>
                          <th className="py-2 px-2 text-center w-16">הורחק</th>
                          <th className="py-2 px-2 text-center w-20">לא ודאי</th>
                          <th className="py-2 px-2 text-center w-10"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {draft.players.map((row, idx) => (
                          <tr
                            key={row.id}
                            className={`border-b border-[#ECEAE4] last:border-b-0 ${
                              row.uncertain ? 'bg-[#FDF2EE]/55' : 'odd:bg-white even:bg-[#FAF9F7]'
                            }`}
                          >
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                value={row.jerseyNumber}
                                onChange={(e) =>
                                  updatePlayerRow(idx, { jerseyNumber: e.target.value })
                                }
                                placeholder="#"
                                className="w-full h-8 px-1.5 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) => updatePlayerRow(idx, { name: e.target.value })}
                                placeholder="שם השחקן"
                                className={`w-full h-8 px-2 rounded border border-[#E4E1DA] bg-white font-medium text-[#14181F] ${
                                  row.uncertain ? 'underline decoration-dashed decoration-[#D94E1F]' : ''
                                }`}
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                max="10"
                                step="0.5"
                                value={row.classification ?? ''}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    classification:
                                      e.target.value.trim() === ''
                                        ? null
                                        : parseOptionalClassification(e.target.value),
                                  })
                                }
                                placeholder="—"
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                value={row.twoPointers}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    twoPointers: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                value={row.threePointers}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    threePointers: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                value={row.freeThrows}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    freeThrows: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                value={row.points}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    points: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums font-bold text-[#14181F]"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min="0"
                                max="5"
                                value={row.fouls}
                                onChange={(e) =>
                                  updatePlayerRow(idx, {
                                    fouls: Math.min(5, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-8 px-1 rounded border border-[#E4E1DA] bg-white text-center font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.disqualified}
                                onChange={(e) =>
                                  updatePlayerRow(idx, { disqualified: e.target.checked })
                                }
                                className="w-4 h-4 accent-[#B91C1C]"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(row.uncertain)}
                                onChange={(e) =>
                                  updatePlayerRow(idx, { uncertain: e.target.checked })
                                }
                                className="w-4 h-4 accent-[#D94E1F]"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    players: prev.players.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label="מחק שחקן"
                                className="w-7 h-7 inline-flex items-center justify-center rounded text-[#5B6472] hover:text-[#B91C1C] hover:bg-[#FAF9F7]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </form>
        </div>

        {/* Footer */}
        <div className="border-t border-[#E4E1DA] bg-[#FAF9F7] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white text-xs sm:text-sm font-medium text-[#232933] hover:bg-[#F3F1EC] disabled:opacity-50"
          >
            ביטול
          </button>

          <button
            type="submit"
            form="save-game-stats-form"
            disabled={isSaving}
            className="min-h-[40px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#14181F] text-white text-xs sm:text-sm font-medium hover:bg-[#232933] disabled:opacity-60"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{isSaving ? 'שומר...' : 'שמור משחק לסטטיסטיקה'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
