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

    const fadeDelayMs = prefersReduced ? 180 : 900;
    const unmountDelayMs = prefersReduced ? 280 : 1220;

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
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#06070c] transition-opacity duration-300 ease-out ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle 420px at 50% 45%, rgba(124, 58, 237, 0.24), transparent 70%), radial-gradient(circle 340px at 50% 55%, rgba(59, 130, 246, 0.12), transparent 72%)',
        }}
      />

      <div className="vesper-splash-emblem relative flex flex-col items-center gap-4 px-6">
        <div className="relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-[28px] shadow-[0_24px_60px_-14px_rgba(124,58,237,0.48)] ring-1 ring-white/10 overflow-hidden bg-black">
          <img
            src="/assets/aistudio/Verspor_Hi-Fi_67aded97.png"
            alt="Verspor Hi-Fi"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="text-center space-y-0.5">
          <div className="font-display text-sm font-semibold tracking-wide text-zinc-200">
            Verspor Hi-Fi
          </div>
          <div className="text-[11px] font-medium tracking-wider text-zinc-500">
            S-71 Studio
          </div>
        </div>
      </div>
    </div>
  );
}
