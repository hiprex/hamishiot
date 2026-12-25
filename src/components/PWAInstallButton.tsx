import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from './usePWAInstall';
import { useBodyScrollLock } from '../utils/bodyScrollLock';

interface PWAInstallButtonProps {
  variant?: 'header' | 'inline';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInAppBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useBodyScrollLock(showGuide);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  const buttonClass =
    variant === 'inline'
      ? 'min-h-[40px] px-4 py-2 rounded-lg border border-white/40 bg-white/35 backdrop-blur-md text-[#14181F] text-xs sm:text-sm font-medium hover:bg-white/60 shadow-[0_1px_4px_rgba(0,0,0,0.08)] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap'
      : isInstallable
      ? 'min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#14181F] text-white text-xs font-medium hover:bg-[#232933] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0'
      : 'min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border border-[#E4E1DA] bg-white text-[#14181F] text-xs font-medium hover:bg-[#FAF9F7] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="התקן אפליקציה"
        className={buttonClass}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        {variant === 'inline' ? (
          <span>הוסף קיצור דרך לנייד / מחשב</span>
        ) : (
          <>
            <span className="hidden sm:inline">התקן אפליקציה</span>
            <span className="sm:hidden">התקן</span>
          </>
        )}
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#14181F]/55 md:backdrop-blur-xs overscroll-contain p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-white border border-[#E4E1DA] p-6 shadow-xl space-y-4 text-right max-h-[90dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#14181F] shrink-0" />
                  <h2 id="pwa-install-guide-title" className="text-base font-bold text-[#14181F]">
                    התקנת קיצור דרך למסך הבית
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="סגור"
                  className="w-8 h-8 -mt-1 -me-1 flex items-center justify-center rounded-lg text-[#5B6472] hover:text-[#14181F] hover:bg-[#FAF9F7]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isInAppBrowser && (
                <div className="rounded-lg bg-[#FAF9F7] border border-[#E4E1DA] border-s-[3px] border-s-[#D94E1F] px-3.5 py-2.5 text-xs text-[#14181F] leading-relaxed">
                  נפתחת בתוך אפליקציה אחרת (כמו WhatsApp או Gmail). לחץ קודם על תפריט השלוש נקודות ובחר{' '}
                  <strong>פתח בדפדפן</strong> ({isIOS ? 'Safari' : 'Chrome'}).
                </div>
              )}

              {isIOS ? (
                <ol className="space-y-2.5 text-sm text-[#232933] leading-relaxed list-decimal list-inside">
                  <li>
                    פתח את האתר ב-<strong>Safari</strong> ולחץ על כפתור{' '}
                    <strong>שיתוף</strong>{' '}
                    <Share className="w-3.5 h-3.5 inline-block align-text-bottom text-[#5B6472] mx-0.5" />.
                  </li>
                  <li>
                    גלול מטה ובחר <strong>הוספה למסך הבית</strong> (Add to Home Screen).
                  </li>
                  <li>
                    לחץ <strong>הוספה</strong> ליצירת אייקון <strong>חמישיות</strong>.
                  </li>
                </ol>
              ) : isAndroid ? (
                <ol className="space-y-2.5 text-sm text-[#232933] leading-relaxed list-decimal list-inside">
                  <li>
                    פתח את האתר ב-<strong>Chrome</strong> ולחץ על תפריט{' '}
                    <MoreVertical className="w-3.5 h-3.5 inline-block align-text-bottom text-[#5B6472]" />{' '}
                    (שלוש נקודות בפינה).
                  </li>
                  <li>
                    בחר <strong>הוספה למסך הבית</strong> או <strong>התקנת אפליקציה</strong>.
                  </li>
                  <li>
                    אשר בלחיצה על <strong>התקן</strong> ליצירת האייקון.
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-sm text-[#232933] leading-relaxed list-decimal list-inside">
                  <li>
                    ב-<strong>Chrome</strong> או <strong>Edge</strong>, לחץ על סמל ההתקנה בשורת הכתובת או פתח את תפריט הדפדפן (⋮).
                  </li>
                  <li>
                    בחר <strong>התקן את חמישיות</strong> (או <strong>העברה, שמירה ושיתוף → התקן</strong>).
                  </li>
                  <li>
                    אשר ליצירת אייקון בשולחן העבודה.
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[44px] rounded-lg bg-[#14181F] text-white text-sm font-medium hover:bg-[#232933] transition-colors"
              >
                הבנתי
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
