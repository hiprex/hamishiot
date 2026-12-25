import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Player } from '../types/basketball';
import { formatPts, roundPts } from '../utils/normalize';
import { useBodyScrollLock } from '../utils/bodyScrollLock';

interface PlayerModalProps {
  open: boolean;
  editingPlayer: Player | null;
  defaultTeam: string;
  teams: string[];
  onClose: () => void;
  onSave: (player: Player, isNew: boolean) => void;
}

export function PlayerModal({
  open,
  editingPlayer,
  defaultTeam,
  teams,
  onClose,
  onSave,
}: PlayerModalProps) {
  const [name, setName] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [team, setTeam] = useState(defaultTeam);
  const [score, setScore] = useState('3.0');
  const [discount, setDiscount] = useState('0');
  const [healthFlag, setHealthFlag] = useState(false);
  const [present, setPresent] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingPlayer) {
      setName(editingPlayer.name);
      setJerseyNumber(editingPlayer.jerseyNumber ?? '');
      setTeam(editingPlayer.team);
      setScore(String(editingPlayer.score));
      setDiscount(String(editingPlayer.discount));
      // If score >= 5, unclassified is forced true; keep checkbox reflecting current flag
      setHealthFlag(editingPlayer.isUnclassified);
      setPresent(editingPlayer.present);
    } else {
      setName('');
      setJerseyNumber('');
      setTeam(defaultTeam || teams[0] || '');
      setScore('3.0');
      setDiscount('0');
      setHealthFlag(false);
      setPresent(true);
    }
    setError('');
  }, [open, editingPlayer, defaultTeam, teams]);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const parsedScore = Math.max(0, roundPts(Number(score) || 0));
  const parsedDiscount = Math.max(0, roundPts(Number(discount) || 0));
  const effectiveScore = Math.max(0, roundPts(parsedScore - parsedDiscount));
  const forcedUnclassified = parsedScore >= 5;
  const finalUnclassified = healthFlag || forcedUnclassified;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedTeam = team.trim() || defaultTeam || 'קבוצה ראשית';
    if (!trimmedName) {
      setError('יש להזין שם שחקן.');
      return;
    }
    if (Number.isNaN(Number(score)) || parsedScore < 0 || parsedScore > 10) {
      setError('ניקוד מקורי חייב להיות מספר תקין בין 0 ל-10.');
      return;
    }
    if (Number.isNaN(Number(discount)) || parsedDiscount < 0) {
      setError('הנחה חייבת להיות 0 או מספר חיובי.');
      return;
    }

    const trimmedJersey = jerseyNumber.trim();
    const player: Player = {
      id: editingPlayer ? editingPlayer.id : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      team: trimmedTeam,
      ...(editingPlayer?.teamsList ? { teamsList: editingPlayer.teamsList } : {}),
      ...(trimmedJersey ? { jerseyNumber: trimmedJersey } : {}),
      score: parsedScore,
      discount: parsedDiscount,
      isUnclassified: finalUnclassified,
      present,
      ...(editingPlayer?.duplicateCount ? { duplicateCount: editingPlayer.duplicateCount } : {}),
    };

    onSave(player, !editingPlayer);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 md:backdrop-blur-xs overscroll-contain p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 id="player-modal-title" className="text-lg font-bold text-slate-900">
            {editingPlayer ? 'עריכת פרטי שחקן' : 'הוספת שחקן חדש'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -me-2 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="סגור"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto overscroll-contain">
          {error && (
            <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-sm font-medium text-slate-700">שם השחקן</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="לדוגמה: עמית לוי"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
                autoFocus
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">מספר גופיה</span>
              <input
                type="text"
                inputMode="numeric"
                value={jerseyNumber}
                onChange={(e) => setJerseyNumber(e.target.value)}
                placeholder="לדוגמה: 15"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700">קבוצה</span>
            <input
              type="text"
              list="team-options-list"
              value={team}
              onChange={(e) => setTeam(e.target.value)}
              placeholder="שם קבוצה"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
            />
            <datalist id="team-options-list">
              {teams.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">ניקוד מקורי</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="10"
                value={score}
                onChange={(e) => setScore(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700">הנחת ניקוד</span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="10"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-orange-600"
              />
            </label>
          </div>

          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80 text-sm">
            <span className="text-slate-600">ניקוד נטו לחישוב חמישיות</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatPts(parsedScore)} − {formatPts(parsedDiscount)} = {formatPts(effectiveScore)}
            </span>
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50 transition-colors min-h-[48px]">
              <input
                type="checkbox"
                checked={present}
                onChange={(e) => setPresent(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-slate-900 rounded"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">נוכח למשחק הנוכחי</div>
                <div className="text-xs text-slate-500">ייכלל במחולל החמישיות ובספסל המגרש</div>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50 transition-colors min-h-[48px]">
              <input
                type="checkbox"
                checked={finalUnclassified}
                disabled={forcedUnclassified}
                onChange={(e) => setHealthFlag(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-orange-700 rounded disabled:opacity-60"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">שחקן ללא סיווג</div>
                <div className="text-xs text-slate-500">
                  {forcedUnclassified
                    ? 'מסומן אוטומטית מכיוון שהניקוד המקורי הוא 5.0 ומעלה'
                    : 'סמן אם קיים דגל רפואי או שטרם הושלם סיווג'}
                </div>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              ביטול
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {editingPlayer ? 'שמור שינויים' : 'הוסף שחקן'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
