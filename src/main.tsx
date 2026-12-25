import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const rootEl = document.getElementById('root')!;
const root = createRoot(rootEl);

let hasMountedApp = false;
let isReloading = false;

function mountApp() {
  if (hasMountedApp || isReloading) return;
  hasMountedApp = true;
  root.render(<App />);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve(null);
      });
  });
}

const VERSION_RELOAD_GUARD_KEY = 'bhl_reloaded_for_version';

async function checkServerVersionMismatch(): Promise<string | null> {
  try {
    const res = await fetch(`/api/version?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown };
    const serverVersion = typeof data.version === 'string' ? data.version.trim() : '';
    if (!serverVersion || serverVersion === __APP_VERSION__) return null;
    return serverVersion;
  } catch {
    return null;
  }
}

async function forceReloadToLatestVersion(targetVersion: string): Promise<boolean> {
  try {
    if (window.sessionStorage.getItem(VERSION_RELOAD_GUARD_KEY) === targetVersion) {
      return false;
    }
    window.sessionStorage.setItem(VERSION_RELOAD_GUARD_KEY, targetVersion);
  } catch {
    // Proceed even if sessionStorage is unavailable
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          await reg.update().catch(() => undefined);
        })
      );
    }
  } catch {
    // Best effort
  }

  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('v', targetVersion);
  window.location.replace(nextUrl.toString());
  return true;
}

const shouldCheckUpdateBeforeMount =
  !import.meta.env.DEV &&
  typeof navigator !== 'undefined' &&
  navigator.onLine;

if (shouldCheckUpdateBeforeMount) {
  root.render(
    <div className="min-h-screen flex items-center justify-center bg-[#F6F5F2] px-4">
      <div className="text-sm font-medium text-[#5B6472]">בודק עדכונים...</div>
    </div>
  );

  // Absolute safety cap so startup never stalls on slow/flaky networks
  const overallTimer = window.setTimeout(() => {
    mountApp();
  }, 4500);

  const hasSwController =
    'serviceWorker' in navigator && Boolean(navigator.serviceWorker.controller);

  const runServerVersionCheck = async () => {
    const mismatchVersion = await withTimeout(checkServerVersionMismatch(), 1800);
    if (mismatchVersion && !hasMountedApp && !isReloading) {
      isReloading = true;
      window.clearTimeout(overallTimer);
      const didReload = await forceReloadToLatestVersion(mismatchVersion);
      if (!didReload) {
        isReloading = false;
        mountApp();
      }
      return true;
    }
    return false;
  };

  if (hasSwController) {
    registerSW({
      immediate: true,
      onNeedReload() {
        if (!hasMountedApp && !isReloading) {
          isReloading = true;
          window.clearTimeout(overallTimer);
          window.location.reload();
        }
      },
      async onRegisteredSW(_swUrl, registration) {
        const reloadingForVersion = await runServerVersionCheck();
        if (reloadingForVersion || isReloading) return;

        if (!registration) {
          window.clearTimeout(overallTimer);
          mountApp();
          return;
        }

        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          return;
        }

        await withTimeout(registration.update(), 1500);

        if (isReloading) return;

        const pendingWorker =
          registration.installing ?? (registration.waiting as ServiceWorker | null);
        if (pendingWorker) {
          if (pendingWorker.state === 'installed') {
            pendingWorker.postMessage({ type: 'SKIP_WAITING' });
          }
          pendingWorker.addEventListener('statechange', () => {
            if (pendingWorker.state === 'redundant') {
              window.clearTimeout(overallTimer);
              mountApp();
            }
          });
          return;
        }

        window.clearTimeout(overallTimer);
        mountApp();
      },
      async onRegisterError() {
        const reloadingForVersion = await runServerVersionCheck();
        if (reloadingForVersion || isReloading) return;
        window.clearTimeout(overallTimer);
        mountApp();
      },
    });
  } else {
    void (async () => {
      const reloadingForVersion = await runServerVersionCheck();
      if (reloadingForVersion || isReloading) return;
      window.clearTimeout(overallTimer);
      mountApp();
      registerSW({
        immediate: true,
        onNeedReload() {
          // Avoid unexpected mid-session reloads after the app is already mounted
        },
      });
    })();
  }
} else {
  mountApp();
  registerSW({
    immediate: true,
    onNeedReload() {
      // Avoid unexpected mid-session reloads after the app is already mounted
    },
  });
}
