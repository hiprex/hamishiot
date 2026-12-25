import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Compass,
  HelpCircle,
  LayoutGrid,
  ListChecks,
  Lock,
  Users,
  X,
} from 'lucide-react';
import { NavTab } from '../types/basketball';
import { useBodyScrollLock } from '../utils/bodyScrollLock';

interface TourStep {
  id: string;
  tab: NavTab;
  selector: string;
  title: string;
  description: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleTourElement(selector: string): HTMLElement | null {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function buildTourSteps(showCourtTab: boolean, isDemo: boolean): TourStep[] {
  const steps: TourStep[] = [
    {
      id: 'roster-teams',
      tab: 'roster',
      selector: '[data-tour="roster-teams"]',
      title: 'בחירת קבוצה',
      description: isDemo
        ? 'כאן עוברים בין קבוצות ההדגמה. לכל קבוצה מוצגים הסגל, החמישיות, לוח המשחקים והסטטיסטיקה שלה.'
        : 'כאן עוברים בין הקבוצות הפעילות. לכל קבוצה מוצגים הסגל, החמישיות, לוח המשחקים והסטטיסטיקה שלה.',
    },
    {
      id: 'roster-actions',
      tab: 'roster',
      selector: '[data-tour="roster-actions"]',
      title: 'נוכחות מהירה ומעבר לחמישיות',
      description:
        'אפשר לסמן את כל השחקנים כנוכחים, לנקות נוכחות או ללחוץ ״צור חמישיות״ כדי לעבור מיד לחישוב ההרכבים.',
    },
    {
      id: 'roster-list',
      tab: 'roster',
      selector: '[data-tour="roster-list"]',
      title: 'ניהול סגל, ניקוד ונעילות',
      description:
        'לחץ על שחקן כדי לעדכן נוכחות, ועל סמל המנעול כדי לנעול עד 5 שחקנים שחייבים להופיע בכל חמישייה שתוצג.',
    },
    {
      id: 'generator-tables',
      tab: 'generator',
      selector: '[data-tour="generator-tables"]',
      title: 'מחולל חמישיות חוקיות',
      description:
        'כאן מחושבות בזמן אמת כל החמישיות החוקיות לפי השחקנים הנוכחים, ההנחות, תקרת הליגה והנעילות שלך.',
    },
  ];

  if (showCourtTab) {
    steps.push({
      id: 'court-board',
      tab: 'court',
      selector: '[data-tour="court-board"]',
      title: 'לוח מגרש וחילופים',
      description:
        'הצב חמישייה על המגרש, בדוק חוקיות מיידית של הניקוד ושמור הרכבים מועדפים לשימוש מהיר במהלך המשחק.',
    });
  }

  steps.push(
    {
      id: 'schedule-view',
      tab: 'schedule',
      selector: '[data-tour="schedule-view"]',
      title: 'לוח משחקים ותוצאות',
      description:
        'צפה במשחק הקרוב, סנן בין משחקים עתידיים לתוצאות עבר, עבור לתצוגת עץ הגביע (גביע), ופתח דוח משחק או סקאוטינג של היריבה.',
    },
    {
      id: 'schedule-calendar',
      tab: 'schedule',
      selector: '[data-tour="schedule-calendar"]',
      title: 'סנכרון ומנוי ליומן Google',
      description:
        'כאן אפשר לבחור בין ״קישור מנוי חי (.ics)״ שמתעדכן אוטומטית מ-Loglig כיומן חיצוני, לבין ״סנכרון ליומן Google קיים״ שמוסיף את לו״ז המשחקים הנוכחי ליומן לבחירתך (עדכון יזום). להרשמה בקליק למנוי חי מומלץ לבצע זאת ממחשב.',
    },
    {
      id: 'stats-standings',
      tab: 'stats',
      selector: '[data-tour="stats-standings"]',
      title: 'סטטיסטיקה וטבלת ליגה',
      description:
        'טבלת ליגה מתקפלת, נתונים אישיים וממוצעים עונתיים. לחיצה על קבוצה בטבלה פותחת פרופיל יריבה מפורט.',
    }
  );

  return steps;
}

export interface DemoGuidedTourProps {
  open: boolean;
  showCourtTab: boolean;
  activeTab: NavTab;
  onNavigateTab: (tab: NavTab) => void;
  onClose: () => void;
  isDemo?: boolean;
}

export function DemoGuidedTour({
  open,
  showCourtTab,
  activeTab,
  onNavigateTab,
  onClose,
  isDemo = true,
}: DemoGuidedTourProps) {
  const steps = useMemo(() => buildTourSteps(showCourtTab, isDemo), [showCourtTab, isDemo]);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const prevOpenRef = useRef(false);

  // Reset to step 0 each time the tour is opened manually
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setStepIndex(0);
      setTargetRect(null);
    }
    prevOpenRef.current = open;
  }, [open]);

  // Clamp step index if showCourtTab changes while open
  useEffect(() => {
    if (stepIndex >= steps.length) {
      setStepIndex(Math.max(0, steps.length - 1));
    }
  }, [stepIndex, steps.length]);

  const currentStep = steps[stepIndex] ?? steps[0];

  // Escape key closes the tour
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  // Navigate to the target tab when step changes
  useEffect(() => {
    if (!open || !currentStep) return;
    if (activeTab !== currentStep.tab) {
      onNavigateTab(currentStep.tab);
    }
  }, [open, currentStep, activeTab, onNavigateTab]);

  // Locate target element, scroll into view, and track its rect on scroll/resize
  useEffect(() => {
    if (!open || !currentStep) return;
    if (activeTab !== currentStep.tab) {
      setTargetRect(null);
      return;
    }

    let rafId = 0;
    let cancelled = false;

    const updateViewport = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    updateViewport();

    const measure = () => {
      if (cancelled) return;
      const el = findVisibleTourElement(currentStep.selector);
      if (!el) {
        setTargetRect(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      const pad = 6;
      const top = Math.max(4, rect.top - pad);
      const left = Math.max(4, rect.left - pad);
      const right = Math.min(window.innerWidth - 4, rect.right + pad);
      const bottom = Math.min(window.innerHeight - 4, rect.bottom + pad);
      // Cap spotlight height on very tall tables so the card remains easy to read
      const maxHeight = Math.max(120, window.innerHeight - 220);
      setTargetRect({
        top,
        left,
        width: Math.max(24, right - left),
        height: Math.max(24, Math.min(bottom - top, maxHeight)),
      });
    };

    const scheduleMeasure = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    const focusAndScroll = () => {
      if (cancelled) return;
      const el = findVisibleTourElement(currentStep.selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      measure();
    };

    const t1 = window.setTimeout(focusAndScroll, 140);
    const t2 = window.setTimeout(measure, 420);
    const t3 = window.setTimeout(measure, 750);

    window.addEventListener('resize', updateViewport);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);

    return () => {
      cancelled = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [open, currentStep, activeTab]);

  if (!open || !currentStep || typeof document === 'undefined') {
    return null;
  }

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);
  const isMobile = viewport.width < 640;

  let cardStyle: CSSProperties;
  if (!targetRect) {
    cardStyle = {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: isMobile ? 'calc(100vw - 24px)' : '380px',
    };
  } else if (isMobile) {
    // Keep tooltip anchored comfortably at bottom (or top if target is in lower half)
    const targetCenterY = targetRect.top + targetRect.height / 2;
    const placeTop = targetCenterY > viewport.height * 0.62;
    cardStyle = placeTop
      ? { position: 'fixed', top: '12px', left: '12px', right: '12px' }
      : { position: 'fixed', bottom: '12px', left: '12px', right: '12px' };
  } else {
    const cardWidth = 376;
    const estHeight = 204;
    const margin = 16;
    const targetCenterX = targetRect.left + targetRect.width / 2;
    const left = Math.max(
      margin,
      Math.min(viewport.width - cardWidth - margin, targetCenterX - cardWidth / 2)
    );
    const spaceBelow = viewport.height - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;

    let top: number;
    if (spaceBelow >= estHeight + 16) {
      top = targetRect.top + targetRect.height + 12;
    } else if (spaceAbove >= estHeight + 16) {
      top = Math.max(margin, targetRect.top - estHeight - 12);
    } else {
      top = Math.max(margin, viewport.height - estHeight - margin);
    }

    cardStyle = {
      position: 'fixed',
      top: `${top}px`,
      left: `${left}px`,
      width: `${cardWidth}px`,
    };
  }

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label={`סיור מודרך: ${currentStep.title}`}
    >
      {/* Dimmed backdrop — clicking closes the tour */}
      {targetRect ? (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-transparent"
          aria-hidden="true"
        />
      ) : (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-[#14181F]/55 backdrop-blur-[1px]"
          aria-hidden="true"
        />
      )}

      {/* Spotlight highlight box */}
      {targetRect && (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-xl border-2 border-[#D94E1F] transition-all duration-200 ease-out"
          style={{
            top: `${targetRect.top}px`,
            left: `${targetRect.left}px`,
            width: `${targetRect.width}px`,
            height: `${targetRect.height}px`,
            boxShadow: '0 0 0 9999px rgba(20, 24, 31, 0.54)',
          }}
        />
      )}

      {/* Tour Step Card */}
      <div
        style={cardStyle}
        className="z-[71] rounded-xl border border-[#E4E1DA] bg-white shadow-[0_14px_36px_rgba(20,24,31,0.22)] overflow-hidden"
      >
        {/* Slim progress bar */}
        <div className="h-1 bg-[#ECEAE4] w-full">
          <div
            className="h-full bg-[#D94E1F] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[#D94E1F]">
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span>סיור מודרך</span>
                <span aria-hidden="true" className="text-[#D5D1C8]">·</span>
                <span className="font-mono tabular-nums text-[#5B6472]">
                  {stepIndex + 1} / {steps.length}
                </span>
              </div>
              <h3 className="font-display text-base font-bold text-[#14181F] leading-snug">
                {currentStep.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="סגור סיור מודרך"
              className="w-8 h-8 -me-1 -mt-1 rounded-lg flex items-center justify-center text-[#5B6472] hover:bg-[#F3F1EC] hover:text-[#14181F] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-[#232933] leading-relaxed">
            {currentStep.description}
          </p>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#ECEAE4]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#5B6472] hover:bg-[#F3F1EC] hover:text-[#14181F] transition-colors whitespace-nowrap"
            >
              דלג
            </button>

            <div className="flex items-center gap-2">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#FAF9F7] text-xs font-semibold text-[#14181F] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>הקודם</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isLast) {
                    onClose();
                  } else {
                    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
                  }
                }}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#232933] text-xs font-semibold text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/45"
              >
                <span>{isLast ? 'סיום' : 'הבא'}</span>
                {!isLast && <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

export interface DemoHelpModalProps {
  open: boolean;
  showCourtTab: boolean;
  onStartTour: () => void;
  onClose: () => void;
  isDemo?: boolean;
}

export function DemoHelpModal({
  open,
  showCourtTab,
  onStartTour,
  onClose,
  isDemo = true,
}: DemoHelpModalProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const tabsGuide: Array<{ icon: typeof Users; title: string; detail: string }> = [
    {
      icon: CalendarDays,
      title: 'לוח משחקים',
      detail: 'צפייה במשחק הקרוב ובתוצאות עבר, מעבר לעץ הגביע, פתיחת דוח משחק והשוואת נתונים מול היריבה.',
    },
    {
      icon: BarChart3,
      title: 'סטטיסטיקה',
      detail: 'טבלת ליגה מתקפלת, ממוצעי שחקנים וניתוח ביצועים עונתיים לפי קבוצה.',
    },
    {
      icon: Users,
      title: 'סגל ונוכחות',
      detail: 'בחירת קבוצה, סימון שחקנים נוכחים או חסרים ונעילת עד 5 שחקנים לחמישייה.',
    },
    {
      icon: ListChecks,
      title: 'מחולל חמישיות',
      detail: 'רשימה מלאה של כל החמישיות החוקיות האפשריות לפי תקרת הניקוד, ההנחות והנעילות.',
    },
    ...(showCourtTab
      ? [
          {
            icon: LayoutGrid,
            title: 'לוח מגרש',
            detail: 'הצבת חמישייה על המגרש, בדיקת חוקיות בזמן אמת ושמירת הרכבים מועדפים.',
          },
        ]
      : []),
  ];

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="עזרה ומדריך מהיר"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#14181F]/55 backdrop-blur-[1px]"
        aria-hidden="true"
      />

      {/* Modal Sheet */}
      <div className="relative z-10 w-full sm:max-w-2xl max-h-[90dvh] sm:rounded-xl rounded-t-2xl border border-[#E4E1DA] bg-white shadow-[0_18px_48px_rgba(20,24,31,0.28)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-[#232933] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <HelpCircle className="w-5 h-5 text-[#D94E1F] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
                {isDemo ? 'עזרה ומדריך מהיר — מצב הדגמה' : 'עזרה ומדריך מהיר'}
              </h2>
              <p className="text-xs text-white/75 truncate">
                {isDemo
                  ? 'כל הנתונים מדומים וזמינים להתנסות חופשית ללא שמירה בשרת'
                  : 'מדריך קצר לשימוש בסגל, חמישיות, לוח משחקים וסטטיסטיקה'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגור עזרה"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white/80 hover:bg-white/10 hover:text-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-[#FAF9F7] p-4 sm:p-5 space-y-5 text-sm text-[#232933]">
          {/* Section 1: Tabs */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold text-[#5B6472] tracking-wide">
              סקירת הלשוניות הפעילות
            </h3>
            <div className="bg-white border border-[#E4E1DA] rounded-xl divide-y divide-[#ECEAE4]">
              {tabsGuide.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="px-3.5 py-2.5 flex items-start gap-3">
                    <div className="w-7 h-7 rounded-md bg-[#F3F1EC] text-[#14181F] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[#14181F]">{item.title}</div>
                      <p className="text-xs text-[#5B6472] leading-relaxed mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 2: Scoring Rules */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold text-[#5B6472] tracking-wide">
              איך מחושבות חמישיות חוקיות
            </h3>
            <div className="bg-white border border-[#E4E1DA] rounded-xl p-3.5 sm:p-4 space-y-2 text-xs sm:text-sm leading-relaxed">
              <p>
                <span className="font-semibold text-[#14181F]">ניקוד נטו לחמישייה:</span>{' '}
                סכום הניקוד המקורי של 5 השחקנים פחות סכום ההנחות הרשומות להם (למשל גיל או ותק).
              </p>
              <p>
                <span className="font-semibold text-[#14181F]">תקרת ליגה:</span>{' '}
                לכל קבוצה וליגה מוגדרת תקרת ניקוד מרבית. פירוט הכללים של הקבוצה הפעילה מופיע בתחתית לשונית הסגל.
              </p>
              <p>
                <span className="font-semibold text-[#14181F]">נעילת שחקנים:</span>{' '}
                נעילה של שחקן נוכח מסננת את המחולל כך שיציג רק חמישיות הכוללות אותו (עד 5 נעולים).
              </p>
            </div>
          </section>

          {/* Section 3: Symbols */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold text-[#5B6472] tracking-wide">
              מקרא סימונים
            </h3>
            <div className="bg-white border border-[#E4E1DA] rounded-xl divide-y divide-[#ECEAE4] text-xs sm:text-sm">
              <div className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-8 text-center font-mono tabular-nums font-bold text-[#B91C1C] shrink-0">
                  *
                </span>
                <span>שחקן ללא סיווג (בדרך כלל ניקוד 5 ומעלה) — כפוף למגבלת כמות בחמישייה.</span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-8 text-center font-mono tabular-nums text-[#5B6472] shrink-0">
                  (1.5)
                </span>
                <span>הנחה מותרת המופחתת מסכום הניקוד של החמישייה.</span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-8 text-center font-mono tabular-nums font-semibold text-[#14181F] shrink-0">
                  #12
                </span>
                <span>מספר גופייה של השחקן בסגל ובסטטיסטיקה.</span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center gap-3">
                <span className="w-8 flex justify-center shrink-0">
                  <Lock className="w-4 h-4 text-[#D94E1F]" />
                </span>
                <span>שחקן נעול שחייב להופיע בכל חמישייה במחולל.</span>
              </div>
            </div>
          </section>

          {/* Section 4: FAQ */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold text-[#5B6472] tracking-wide">
              שאלות נפוצות
            </h3>
            <div className="bg-white border border-[#E4E1DA] rounded-xl divide-y divide-[#ECEAE4] text-xs sm:text-sm">
              {isDemo ? (
                <>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">
                      האם שינויים במצב הדגמה נשמרים בשרת?
                    </div>
                    <p className="text-[#5B6472] leading-relaxed">
                      לא. כל סימוני הנוכחות, הנעילות והחמישיות נשמרים מקומית בלבד בדפדפן ומתאפסים בהתנתקות או ברענון.
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">איך מחליפים קבוצה?</div>
                    <p className="text-[#5B6472] leading-relaxed">
                      באמצעות שורת הקבוצות בחלק העליון של כל לשונית (״הפועל כוכבי הצפון״ או ״עצמה דרום תל אביב״).
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">איך מתנתקים ממצב ההדגמה?</div>
                    <p className="text-[#5B6472] leading-relaxed">
                      באמצעות כפתור ״התנתקות״ בפס העליון של מצב ההדגמה או בתחתית העמוד.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">איך מחליפים קבוצה?</div>
                    <p className="text-[#5B6472] leading-relaxed">
                      באמצעות שורת הקבוצות בחלק העליון של כל לשונית. הבחירה נשמרת עבורך גם לביקור הבא.
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">האם סימוני נוכחות ונעילות נשמרים?</div>
                    <p className="text-[#5B6472] leading-relaxed">
                      כן, סימוני הנוכחות, הנעילות והחמישיות השמורות נשמרים מקומית במכשיר זה לנוחותך בזמן המשחק.
                    </p>
                  </div>
                  <div className="px-3.5 py-2.5 space-y-0.5">
                    <div className="font-semibold text-[#14181F]">איך מתנתקים מהמערכת?</div>
                    <p className="text-[#5B6472] leading-relaxed">
                      באמצעות כפתור ״התנתקות״ בתחתית העמוד.
                    </p>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="bg-white border-t border-[#E4E1DA] px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onStartTour();
            }}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#14181F] hover:bg-[#232933] text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D94E1F]/45"
          >
            <Compass className="w-4 h-4 text-[#D94E1F]" />
            <span>הפעל סיור מודרך</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-[#E4E1DA] bg-white hover:bg-[#F3F1EC] text-xs sm:text-sm font-semibold text-[#14181F] transition-colors whitespace-nowrap"
          >
            סגור
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
