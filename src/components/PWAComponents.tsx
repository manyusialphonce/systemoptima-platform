import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { BrandMark } from './ui/BrandMark';
import { Button } from './ui/Primitives';
import { usePWAInstall } from '../lib/usePWA';

const INSTALL_DISMISS_KEY = 'systemoptima_install_prompt_dismissed_at';
const DISMISS_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function wasRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(INSTALL_DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function OfflineIndicator({ isOnline }: { isOnline: boolean }) {
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border border-amber-300/70 dark:border-amber-500/35 bg-amber-50/95 dark:bg-[#1a1508]/95 text-amber-950 dark:text-amber-100 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
      <div className="min-w-0 text-xs leading-relaxed">
        <p className="font-semibold">You are currently offline</p>
        <p className="text-amber-800 dark:text-amber-200/85 mt-0.5">
          Cached interface navigation remains available, while repository imports, live assessments,
          and API workflows require an internet connection.
        </p>
      </div>
    </div>
  );
}

export function SWUpdateBanner({
  updateAvailable,
  onReload,
  onDismiss,
}: {
  updateAvailable: boolean;
  onReload: () => void;
  onDismiss: () => void;
}) {
  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-500/30 bg-white/95 dark:bg-[#0d1628]/95 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <RefreshCw className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            Update ready
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
            Reload to apply the latest SYSTEMOPTIMA build.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Button size="sm" onClick={onReload}>
          Reload
        </Button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notification"
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function AutoInstallBanner() {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(wasRecentlyDismissed);

  useEffect(() => {
    if (isInstalled) {
      setDismissed(true);
    }
  }, [isInstalled]);

  if (isInstalled || dismissed) return null;
  if (!canPromptInstall && !isIOS) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const handleInstall = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted' || outcome === 'dismissed') {
      handleDismiss();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-start gap-3 px-4 py-3.5 rounded-xl border so-border bg-white/95 dark:bg-[#0d1628]/95 shadow-xl backdrop-blur-md"
    >
      <BrandMark size="sm" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-950 dark:text-white tracking-tight">
          Install SYSTEMOPTIMA
        </p>
        {canPromptInstall ? (
          <>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              Add to your device for standalone full-screen access and instant launch.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <Button size="sm" onClick={handleInstall}>
                <Download className="w-3.5 h-3.5" />
                Install App
              </Button>
              <Button size="sm" variant="ghost" onClick={handleDismiss}>
                Not now
              </Button>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed flex items-start gap-1.5">
            <Share className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <span>Tap Safari&apos;s Share button and choose &ldquo;Add to Home Screen&rdquo;.</span>
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss install notification"
        className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function GlobalStatusStack({
  isOnline,
  updateAvailable,
  onReloadUpdate,
  onDismissUpdate,
}: {
  isOnline: boolean;
  updateAvailable: boolean;
  onReloadUpdate: () => void;
  onDismissUpdate: () => void;
}) {
  return (
    <div className="pointer-events-none fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:w-full sm:max-w-sm z-50 flex flex-col gap-2.5 no-print">
      <OfflineIndicator isOnline={isOnline} />
      <SWUpdateBanner
        updateAvailable={updateAvailable}
        onReload={onReloadUpdate}
        onDismiss={onDismissUpdate}
      />
      <AutoInstallBanner />
    </div>
  );
}
