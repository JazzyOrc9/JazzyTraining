import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="התקן את האפליקציה למסך הבית"
        className="min-h-[40px] px-3 py-1.5 rounded-full bg-[#c8ff2e]/14 hover:bg-[#c8ff2e]/22 text-[#c8ff2e] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">התקן</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="הוסף למסך הבית באייפון"
          className="min-h-[40px] px-3 py-1.5 rounded-full bg-[#c8ff2e]/14 hover:bg-[#c8ff2e]/22 text-[#c8ff2e] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">התקן</span>
        </button>

        {showIOSGuide && (
          <div
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-[24px] bg-[#0e0f12] border border-white/[0.12] p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 id="ios-install-title" className="text-lg font-black text-white">
                  התקנה על מסך הבית באייפון
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="סגור הוראות התקנה"
                  className="min-h-[36px] min-w-[36px] rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-zinc-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-zinc-300 leading-relaxed list-decimal list-inside">
                <li>
                  לחץ על כפתור השיתוף{' '}
                  <Share className="w-3.5 h-3.5 inline text-[#c8ff2e] mx-0.5" aria-hidden="true" />{' '}
                  בסרגל של Safari.
                </li>
                <li>
                  גלול למטה ובחר <strong className="text-white">הוסף למסך הבית</strong> (Add to
                  Home Screen).
                </li>
                <li>
                  לחץ <strong className="text-white">הוסף</strong> כדי לפתוח את Jazzy Training
                  במסך מלא.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-sm font-extrabold cursor-pointer"
              >
                הבנתי
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
