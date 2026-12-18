import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-[4px] border border-[#23533E]/25 bg-[#E8F0EA] font-mono-tabular font-bold text-[#23533E] hover:bg-[#DCE9DF] dark:border-[#529A77]/35 dark:bg-[#23533E]/30 dark:text-[#9FD6B9] dark:hover:bg-[#23533E]/45 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'w-full px-3.5 py-2 text-xs min-h-[40px]'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-[4px] border border-[#191B1A]/20 bg-white font-mono-tabular font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs min-h-[36px]' : 'w-full px-3.5 py-2 text-xs min-h-[40px]'
          }`}
        >
          <Share className="h-3.5 w-3.5 shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#191B1A]/50 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-[6px] border border-[#191B1A]/15 bg-white p-6 shadow-xl dark:border-white/15 dark:bg-[#1B1E1C]">
              <div className="flex items-start justify-between gap-4">
                <h3
                  id="ios-install-title"
                  className="font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]"
                >
                  Install PennyPost on iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-[4px] p-1.5 text-[#191B1A]/55 hover:bg-[#FAF8F5] dark:text-[#F2EFE9]/60 dark:hover:bg-[#242826]"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-base text-[#191B1A]/75 dark:text-[#F2EFE9]/75">
                <li>
                  1. Tap the <strong className="text-[#191B1A] dark:text-white">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  2. Scroll down and select <strong className="text-[#191B1A] dark:text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  3. Tap <strong className="text-[#191B1A] dark:text-white">Add</strong> to launch PennyPost offline like a native app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[40px] rounded-[4px] bg-[#23533E] py-2 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] dark:bg-[#2E6B50] transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
