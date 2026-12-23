import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install SKYMODE app"
        className={
          variant === 'compact'
            ? 'sky-pressable min-h-[40px] px-2.5 inline-flex items-center gap-1.5 rounded-xl border border-[#6D4AFF]/45 dark:border-[#C8F560]/45 bg-[#6D4AFF]/10 dark:bg-[#C8F560]/12 text-xs font-semibold text-[#5B35F5] dark:text-[#C8F560] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]'
            : 'sky-pressable w-full min-h-[44px] px-4 rounded-xl border border-[#6D4AFF]/45 dark:border-[#C8F560]/40 bg-[#6D4AFF]/10 dark:bg-[#C8F560]/12 text-xs font-semibold text-[#5B35F5] dark:text-[#C8F560] hover:bg-[#6D4AFF]/15 dark:hover:bg-[#C8F560]/18 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]'
        }
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{variant === 'compact' ? 'Install' : 'Install SKYMODE App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install SKYMODE on iOS"
          className={
            variant === 'compact'
              ? 'sky-pressable min-h-[40px] px-2.5 inline-flex items-center gap-1.5 rounded-xl border border-slate-300/65 dark:border-white/14 bg-white/70 dark:bg-white/[0.06] text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]'
              : 'sky-pressable w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-white/12 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-[#6D4AFF]/50 dark:hover:border-[#B8A1FF]/50 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A1FF]'
          }
        >
          <Share className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 sky-modal-layer flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-3xl liquid-glass p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="ios-install-title"
                  className="font-display text-lg font-bold text-slate-900 dark:text-[#F5F3EF]"
                >
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation instructions"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                <li>
                  Tap the <strong className="text-slate-900 dark:text-white">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-slate-900 dark:text-white">Add to Home Screen</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#C8F560] text-white dark:text-[#080B13] text-xs font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
