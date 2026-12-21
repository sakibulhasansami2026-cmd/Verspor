import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Home, Library, Search, Settings } from 'lucide-react';
import type { AppLanguage, AppSection, AppStyle } from '../core/types';

interface TopBarProps {
  activeSection: AppSection;
  appStyle: AppStyle;
  accentColor: string;
  accentInkColor: string;
  language: AppLanguage;
  minimalUi?: boolean;
  onNavigate: (section: AppSection) => void;
}

const LABELS: Record<AppLanguage, Record<'home' | 'library' | 'search' | 'settings', string>> = {
  system: {
    home: 'Home',
    library: 'Library',
    search: 'Search',
    settings: 'Settings',
  },
  en: {
    home: 'Home',
    library: 'Library',
    search: 'Search',
    settings: 'Settings',
  },
  bn: {
    home: 'হোম',
    library: 'লাইব্রেরি',
    search: 'খুঁজুন',
    settings: 'সেটিংস',
  },
};

export const TopBar = memo(function TopBar({
  activeSection,
  appStyle,
  accentColor,
  language,
  onNavigate,
}: TopBarProps) {
  const t = LABELS[language] ?? LABELS.en;
  const PRIMARY_TABS: { id: AppSection; label: string; icon: typeof Home }[] = [
    { id: 'home', label: t.home, icon: Home },
    { id: 'library', label: t.library, icon: Library },
    { id: 'search', label: t.search, icon: Search },
    { id: 'settings', label: t.settings, icon: Settings },
  ];

  const isMaterial = appStyle === 'material';
  const isWarmTube = appStyle === 'warm-tube';
  const isObsidian = appStyle === 'obsidian-studio';
  const isNordic = appStyle === 'nordic-paper';
  const isWalkman = appStyle === 'walkman-retro';

  const navRef = useRef<HTMLElement | null>(null);
  const thumbWrapRef = useRef<HTMLDivElement | null>(null);

  const activeIndexRaw = PRIMARY_TABS.findIndex((item) => item.id === activeSection);
  const activeIndex = activeIndexRaw >= 0 ? activeIndexRaw : 0;

  const pointerSessionRef = useRef<{
    pointerId: number;
    startX: number;
    rectLeft: number;
    rectWidth: number;
    dragging: boolean;
  } | null>(null);
  const springRef = useRef<{
    pos: number;
    vel: number;
    target: number;
    rafId: number;
    lastTs: number;
  }>({
    pos: activeIndex,
    vel: 0,
    target: activeIndex,
    rafId: 0,
    lastTs: 0,
  });
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [dragHighlightIndex, setDragHighlightIndex] = useState<number | null>(null);

  const applyThumbTransform = useCallback((pos: number, vel: number, dragging: boolean) => {
    const el = thumbWrapRef.current;
    if (!el) return;
    const speedNorm = Math.min(1, Math.abs(vel) / 14);
    const scaleX = 1 + (dragging ? 0.055 : 0) + speedNorm * 0.14;
    const scaleY = 1 + (dragging ? 0.035 : 0) - speedNorm * 0.045;
    el.style.transform = `translate3d(${(pos * 100).toFixed(3)}%, 0, 0) scaleX(${scaleX.toFixed(4)}) scaleY(${scaleY.toFixed(4)})`;
  }, []);

  const stopSpringLoop = useCallback(() => {
    if (springRef.current.rafId) {
      window.cancelAnimationFrame(springRef.current.rafId);
      springRef.current.rafId = 0;
    }
    springRef.current.lastTs = 0;
  }, []);

  const startSpringLoop = useCallback(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      stopSpringLoop();
      springRef.current.pos = springRef.current.target;
      springRef.current.vel = 0;
      applyThumbTransform(springRef.current.target, 0, Boolean(pointerSessionRef.current?.dragging));
      return;
    }

    if (springRef.current.rafId) return;

    const tick = (now: number) => {
      const s = springRef.current;
      const dt = s.lastTs > 0 ? Math.min(0.033, Math.max(0.004, (now - s.lastTs) / 1000)) : 0.016;
      s.lastTs = now;

      const dragging = Boolean(pointerSessionRef.current?.dragging);
      const stiffness = dragging ? 420 : 320;
      const damping = dragging ? 30 : 24;
      const accel = stiffness * (s.target - s.pos) - damping * s.vel;
      s.vel += accel * dt;
      s.pos += s.vel * dt;

      if (!dragging && Math.abs(s.target - s.pos) < 0.0015 && Math.abs(s.vel) < 0.005) {
        s.pos = s.target;
        s.vel = 0;
        s.rafId = 0;
        s.lastTs = 0;
        applyThumbTransform(s.pos, 0, false);
        return;
      }

      applyThumbTransform(s.pos, s.vel, dragging);
      s.rafId = window.requestAnimationFrame(tick);
    };

    springRef.current.rafId = window.requestAnimationFrame(tick);
  }, [applyThumbTransform, stopSpringLoop]);

  useEffect(() => {
    if (!pointerSessionRef.current?.dragging) {
      springRef.current.target = activeIndex;
      startSpringLoop();
    }
  }, [activeIndex, startSpringLoop]);

  useEffect(() => {
    applyThumbTransform(springRef.current.pos, 0, false);
    return () => {
      stopSpringLoop();
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, [applyThumbTransform, stopSpringLoop]);

  const highlightedIndex = dragHighlightIndex ?? activeIndex;

  const computeSlotFromClientX = useCallback(
    (clientX: number, rectLeft: number, rectWidth: number) => {
      const innerPad = 4; // matches p-1
      const innerWidth = Math.max(1, rectWidth - innerPad * 2);
      const slotWidth = innerWidth / PRIMARY_TABS.length;
      const raw = (clientX - (rectLeft + innerPad)) / slotWidth - 0.5;
      return Math.max(0, Math.min(PRIMARY_TABS.length - 1, raw));
    },
    [PRIMARY_TABS.length]
  );

  const handleGlassPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = navRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    pointerSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      rectLeft: rect.left,
      rectWidth: rect.width,
      dragging: false,
    };
  }, []);

  const handleGlassPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const session = pointerSessionRef.current;
      if (!session || session.pointerId !== e.pointerId) return;

      const dx = e.clientX - session.startX;
      if (!session.dragging) {
        if (Math.abs(dx) < 5) return;
        session.dragging = true;
        suppressClickRef.current = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if browser/WebView disallows capture on synthetic pointer
        }
      }

      const nextSlot = computeSlotFromClientX(e.clientX, session.rectLeft, session.rectWidth);
      springRef.current.target = nextSlot;
      startSpringLoop();
      const nearest = Math.max(0, Math.min(PRIMARY_TABS.length - 1, Math.round(nextSlot)));
      setDragHighlightIndex((prev) => (prev === nearest ? prev : nearest));
    },
    [PRIMARY_TABS.length, computeSlotFromClientX, startSpringLoop]
  );

  const finishGlassDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, commitSelection: boolean) => {
      const session = pointerSessionRef.current;
      if (!session || session.pointerId !== e.pointerId) return;

      const wasDragging = session.dragging;
      const finalSlot = wasDragging
        ? computeSlotFromClientX(e.clientX, session.rectLeft, session.rectWidth)
        : activeIndex;

      pointerSessionRef.current = null;
      setIsDragging(false);
      setDragHighlightIndex(null);

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      if (wasDragging) {
        if (suppressTimerRef.current !== null) {
          window.clearTimeout(suppressTimerRef.current);
        }
        suppressTimerRef.current = window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 90);

        const targetIdx = Math.max(0, Math.min(PRIMARY_TABS.length - 1, Math.round(finalSlot)));
        springRef.current.target = targetIdx;
        startSpringLoop();

        if (commitSelection) {
          const targetTab = PRIMARY_TABS[targetIdx];
          if (targetTab && targetTab.id !== activeSection) {
            onNavigate(targetTab.id);
          }
        }
      }
    },
    [PRIMARY_TABS, activeIndex, activeSection, computeSlotFromClientX, onNavigate, startSpringLoop]
  );

  if (isMaterial) {
    return (
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t border-[var(--mat-border)] bg-[var(--mat-card)] px-2 pb-[env(safe-area-inset-bottom,0px)]"
      >
        {PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className="flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap"
            >
              <span
                style={
                  active
                    ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                    : undefined
                }
                className={`flex h-8 w-16 items-center justify-center rounded-full transition-colors ${
                  active ? '' : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
              </span>
              <span
                style={active ? { color: accentColor } : undefined}
                className={active ? 'font-semibold' : 'text-slate-600 dark:text-zinc-400'}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }

  if (isWarmTube) {
    return (
      <nav
        aria-label="Primary navigation"
        style={{ backgroundColor: 'var(--theme-surface)', borderColor: 'var(--theme-border-strong)' }}
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t px-2 pb-[env(safe-area-inset-bottom,0px)]"
      >
        {PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              style={active ? { color: accentColor } : undefined}
              className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                active ? 'font-semibold' : 'text-slate-500 dark:text-amber-100/60'
              }`}
            >
              <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
              <span>{item.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-[calc(0.25rem+env(safe-area-inset-bottom,0px))] h-1 w-7 rounded-full"
                  style={{
                    backgroundColor: accentColor,
                    boxShadow: `0 0 10px ${accentColor}`,
                  }}
                />
              )}
            </button>
          );
        })}
      </nav>
    );
  }

  if (isObsidian) {
    return (
      <nav
        aria-label="Primary navigation"
        style={{ backgroundColor: 'var(--theme-bg)', borderColor: 'var(--theme-border)' }}
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(64px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1 border-t px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))]"
      >
        {PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              style={
                active
                  ? {
                      color: accentColor,
                      borderColor: `${accentColor}66`,
                      backgroundColor: `${accentColor}16`,
                    }
                  : undefined
              }
              className={`flex h-full flex-col items-center justify-center gap-0.5 rounded-lg border text-[11px] font-mono whitespace-nowrap transition-colors ${
                active
                  ? 'font-semibold'
                  : 'border-transparent text-slate-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  if (isNordic) {
    return (
      <nav
        aria-label="Primary navigation"
        style={{ backgroundColor: 'var(--theme-bg)', borderColor: 'var(--theme-border)' }}
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(64px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t px-2 pb-[env(safe-area-inset-bottom,0px)]"
      >
        {PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              style={active ? { color: accentColor } : undefined}
              className={`relative flex h-full flex-col items-center justify-center gap-1 text-[11px] whitespace-nowrap ${
                active ? 'font-semibold' : 'font-medium text-slate-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
              <span>{item.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-[2px] w-10"
                  style={{ backgroundColor: accentColor }}
                />
              )}
            </button>
          );
        })}
      </nav>
    );
  }

  if (isWalkman) {
    return (
      <nav
        aria-label="Primary navigation"
        style={{ backgroundColor: 'var(--theme-surface)', borderColor: 'var(--theme-border)' }}
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(66px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1.5 border-t-2 px-2.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))]"
      >
        {PRIMARY_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              style={
                active
                  ? {
                      color: accentColor,
                      backgroundColor: 'var(--theme-surface-alt)',
                      borderColor: accentColor,
                    }
                  : { borderColor: 'var(--theme-border)' }
              }
              className={`relative flex h-full flex-col items-center justify-center gap-0.5 rounded-md border text-[10px] font-mono uppercase tracking-wider whitespace-nowrap ${
                active ? 'font-bold' : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3.5"
      style={{ paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' }}
    >
      <nav
        ref={navRef}
        aria-label="Primary navigation"
        onPointerDown={handleGlassPointerDown}
        onPointerMove={handleGlassPointerMove}
        onPointerUp={(e) => finishGlassDrag(e, true)}
        onPointerCancel={(e) => finishGlassDrag(e, false)}
        style={{ touchAction: 'pan-y' }}
        className="pointer-events-auto vesper-glass vesper-glass-floating vesper-glass-dock relative grid h-[62px] w-full max-w-[440px] grid-cols-4 items-center rounded-full p-[5px] select-none"
      >
        {/* Interactive draggable / rAF spring-sliding recessed dark glass pill behind the active tab */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-[5px] z-0"
        >
          <div
            ref={thumbWrapRef}
            className="h-full w-1/4 will-change-transform"
            style={{
              transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
              transformOrigin: 'center center',
            }}
          >
            <div
              data-dragging={isDragging ? 'true' : 'false'}
              className="vesper-nav-sliding-thumb h-full w-full rounded-full"
            />
          </div>
        </div>

        {PRIMARY_TABS.map((item, index) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          const highlighted = highlightedIndex === index;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (suppressClickRef.current) return;
                onNavigate(item.id);
              }}
              aria-current={active ? 'page' : undefined}
              style={highlighted ? { color: `var(--lg-accent, ${accentColor})` } : undefined}
              className={`relative z-10 flex h-full min-h-[44px] flex-col items-center justify-center gap-[3px] rounded-full text-[10px] tracking-[-0.01em] whitespace-nowrap transition-colors duration-200 ${
                isDragging ? '' : 'active:scale-95'
              } ${
                highlighted
                  ? 'font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
                  : 'font-medium text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:text-white'
              }`}
            >
              <Icon
                className={`h-[20px] w-[20px] ${highlighted ? 'stroke-[2.2]' : 'stroke-[1.95]'}`}
                aria-hidden="true"
              />
              <span className="leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
});
