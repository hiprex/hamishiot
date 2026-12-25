import { useEffect } from 'react';

let lockCount = 0;
let savedBodyOverflow = '';
let savedBodyOverscrollY = '';
let pageShowBound = false;

function ensurePageShowSafetyListener() {
  if (pageShowBound || typeof window === 'undefined') return;
  pageShowBound = true;
  window.addEventListener('pageshow', () => {
    if (lockCount <= 0 && typeof document !== 'undefined') {
      lockCount = 0;
      if (document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
      if (document.body.style.overscrollBehaviorY === 'contain') {
        document.body.style.overscrollBehaviorY = '';
      }
    }
  });
}

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  ensurePageShowSafetyListener();

  if (lockCount === 0) {
    const bodyStyle = document.body.style;
    savedBodyOverflow = bodyStyle.overflow === 'hidden' ? '' : bodyStyle.overflow;
    savedBodyOverscrollY =
      bodyStyle.overscrollBehaviorY === 'contain' ? '' : bodyStyle.overscrollBehaviorY;
    bodyStyle.overflow = 'hidden';
    bodyStyle.overscrollBehaviorY = 'contain';
  }

  lockCount += 1;
  let released = false;

  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0 && typeof document !== 'undefined') {
      document.body.style.overflow = savedBodyOverflow;
      document.body.style.overscrollBehaviorY = savedBodyOverscrollY;
    }
  };
}

/**
 * Locks page background scroll only while `locked` is true.
 * Reference-counted so stacked or rapidly re-rendering modals never overwrite
 * each other's saved overflow state and never leave `body` stuck unscrollable.
 */
export function useBodyScrollLock(locked = true): void {
  useEffect(() => {
    if (!locked) return;
    return acquireBodyScrollLock();
  }, [locked]);
}
