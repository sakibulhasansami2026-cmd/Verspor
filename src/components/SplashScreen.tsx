import { useEffect, useRef, useState } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const fadeDelayMs = prefersReduced ? 180 : 1050;
    const unmountDelayMs = prefersReduced ? 320 : 1480;

    const fadeTimer = window.setTimeout(() => setExiting(true), fadeDelayMs);
    const doneTimer = window.setTimeout(() => onCompleteRef.current(), unmountDelayMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  return (
    <div
      data-testid="verspor-splash"
      aria-hidden="true"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#06070C] transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle layered obsidian aurora backdrop */}
      <div
        className="vesper-splash-aura pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle 340px at 50% 44%, rgba(124, 58, 237, 0.20), rgba(79, 70, 229, 0.08) 45%, transparent 72%), radial-gradient(circle 480px at 50% 58%, rgba(217, 70, 239, 0.07), transparent 70%)',
        }}
      />

      {/* Seamless floating monogram + optical wordmark (matches native Android splash 1:1) */}
      <div className="relative flex flex-col items-center px-6 select-none">
        <div className="vesper-splash-mark relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
          <svg
            viewBox="0 0 108 108"
            className="h-full w-full overflow-visible drop-shadow-[0_14px_38px_rgba(124,58,237,0.42)]"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="vsWingGrad" x1="56" y1="54" x2="82" y2="40" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="52%" stopColor="#7C3AED" />
                <stop offset="100%" stopColor="#E879F9" />
              </linearGradient>
              <linearGradient id="vsRibbonGrad" x1="28" y1="29" x2="64" y2="66" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="58%" stopColor="#EFE9FF" />
                <stop offset="100%" stopColor="#C4B5FD" />
              </linearGradient>
            </defs>
            {/* Right electric-violet folded play wing */}
            <path
              d="M56.5 34.8 C56.5 29.8 61.8 26.8 66.1 29.3 L81.8 38.4 C86.0 40.9 86.0 47.0 81.8 49.5 L64.2 59.8 C60.6 61.9 56.5 59.4 56.5 55.3 Z"
              fill="url(#vsWingGrad)"
            />
            {/* Left crisp metallic white-to-lavender V ribbon */}
            <path
              d="M25.2 31.6 C24.2 30.2 25.2 28.2 27.0 28.2 L35.2 28.2 C37.6 28.2 39.8 29.4 41.1 31.5 L53.4 57.6 C54.6 60.1 57.8 60.7 59.9 59.0 L68.3 51.6 C65.1 57.4 59.5 64.5 54.1 69.2 C51.0 71.8 46.3 71.0 44.3 67.6 Z"
              fill="url(#vsRibbonGrad)"
            />
            {/* Subtle junction fold depth */}
            <path
              d="M56.5 55.3 C56.5 57.9 57.9 59.9 60.1 60.4 C58.0 59.7 55.1 58.2 53.9 56.4 L56.5 48.6 Z"
              fill="rgba(29, 11, 75, 0.28)"
            />
          </svg>
        </div>

        <div className="vesper-splash-word mt-2 flex flex-col items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-[24px] font-semibold leading-none tracking-[-0.03em] text-white/95">
              Verspor
            </span>
            <span className="rounded-full border border-violet-400/40 bg-violet-500/12 px-2.5 py-[3px] text-[9.5px] font-semibold leading-none tracking-[0.16em] text-violet-200 uppercase">
              Hi-Fi
            </span>
          </div>
          <div className="relative h-[2px] w-20 overflow-hidden rounded-full bg-white/[0.08]">
            <div className="vesper-splash-sweep absolute inset-y-0 left-0 w-10 rounded-full bg-gradient-to-r from-transparent via-violet-400 to-fuchsia-400" />
          </div>
        </div>
      </div>
    </div>
  );
}
