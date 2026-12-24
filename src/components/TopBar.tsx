import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Home, Library, Search, Settings } from 'lucide-react';
import type { AppLanguage, AppSection, AppStyle } from '../core/types';
import { GlassNavIcon } from './glass/GlassNavIcons';

interface TopBarProps {
  activeSection: AppSection;
  appStyle: AppStyle;
  accentColor: string;
  accentInkColor: string;
  language: AppLanguage;
  minimalUi?: boolean;
  dockCollapsed?: boolean;
  gestureTabOffset?: number | null;
  onExpandCollapsedDock?: () => void;
  onCollapsedSearchClick?: () => void;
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
  dockCollapsed = false,
  gestureTabOffset = null,
  onExpandCollapsedDock,
  onCollapsedSearchClick,
  onNavigate,
}: TopBarProps) {
  const t = LABELS[language] ?? LABELS.en;
  const PRIMARY_TABS: { id: Extract<AppSection, 'home' | 'library' | 'search' | 'settings'>; label: string; icon: typeof Home }[] = [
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
  const [isMorphing, setIsMorphing] = useState(false);
  const prevCollapsedRef = useRef(dockCollapsed);
  const morphTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCollapsedRef.current === dockCollapsed) return;
    prevCollapsedRef.current = dockCollapsed;
    setIsMorphing(true);
    if (morphTimerRef.current !== null) {
      window.clearTimeout(morphTimerRef.current);
    }
    morphTimerRef.current = window.setTimeout(() => {
      morphTimerRef.current = null;
      setIsMorphing(false);
    }, 340);
  }, [dockCollapsed]);

  useEffect(() => {
    return () => {
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current);
      }
    };
  }, []);

  const applyThumbTransform = useCallback((pos: number, vel: number, dragging: boolean) => {
    const el = thumbWrapRef.current;
    if (!el) return;
    const speedNorm = Math.min(1, Math.abs(vel) / 14);
    const scaleX = 1 + (dragging ? 0.095 : 0) + speedNorm * 0.14;
    const scaleY = 1 + (dragging ? 0.12 : 0) - speedNorm * 0.04;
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

  const isPageGestureActive =
    typeof gestureTabOffset === 'number' && Math.abs(gestureTabOffset) > 0.015;

  useEffect(() => {
    if (pointerSessionRef.current?.dragging) return;
    if (isPageGestureActive && typeof gestureTabOffset === 'number') {
      const targetSlot = Math.max(
        0,
        Math.min(PRIMARY_TABS.length - 1, activeIndex + gestureTabOffset)
      );
      springRef.current.target = targetSlot;
      startSpringLoop();
      return;
    }
    springRef.current.target = activeIndex;
    startSpringLoop();
  }, [activeIndex, gestureTabOffset, isPageGestureActive, PRIMARY_TABS.length, startSpringLoop]);

  useEffect(() => {
    applyThumbTransform(springRef.current.pos, 0, false);
    return () => {
      stopSpringLoop();
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, [applyThumbTransform, stopSpringLoop]);

  const pageGestureHighlightIndex =
    isPageGestureActive && typeof gestureTabOffset === 'number'
      ? Math.max(0, Math.min(PRIMARY_TABS.length - 1, Math.round(activeIndex + gestureTabOffset)))
      : null;
  const highlightedIndex = dragHighlightIndex ?? pageGestureHighlightIndex ?? activeIndex;
  const dropletActive = isDragging || isPageGestureActive;

  const computeSlotFromClientX = useCallback(
    (clientX: number, rectLeft: number, rectWidth: number) => {
      const innerPad = 4; // matches p-[4px]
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
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(70px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t border-[var(--mat-border)] bg-[var(--mat-card)] px-2 pb-[env(safe-area-inset-bottom,0px)]"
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
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(70px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t px-2 pb-[env(safe-area-inset-bottom,0px)]"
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
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1 border-t px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))]"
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
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1.5 border-t-2 px-2.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))]"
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

  const collapsedLeftSection: Extract<AppSection, 'home' | 'library' | 'search' | 'settings'> =
    activeSection === 'library'
      ? 'library'
      : activeSection === 'settings' ||
        activeSection === 'equalizer' ||
        activeSection === 'dac'
      ? 'settings'
      : 'home';
  const collapsedLeftLabel =
    PRIMARY_TABS.find((tab) => tab.id === collapsedLeftSection)?.label ?? t.home;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4"
      style={{ paddingBottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' }}
    >
      <div
        data-dock-morphing={isMorphing ? 'true' : 'false'}
        className="relative flex w-full max-w-[440px] items-center justify-center"
      >
        {/* Expanded 4-tab Liquid Glass Pill */}
        <nav
          ref={navRef}
          aria-label="Primary navigation"
          aria-hidden={dockCollapsed ? true : undefined}
          data-dock-hidden={dockCollapsed ? 'true' : 'false'}
          onPointerDown={handleGlassPointerDown}
          onPointerMove={handleGlassPointerMove}
          onPointerUp={(e) => finishGlassDrag(e, true)}
          onPointerCancel={(e) => finishGlassDrag(e, false)}
          style={{ touchAction: 'pan-y' }}
          className={`vesper-glass vesper-glass-floating vesper-glass-dock vesper-dock-expand-bar relative grid h-[62px] w-full grid-cols-4 items-center rounded-full p-[4px] select-none ${
            dockCollapsed
              ? 'invisible pointer-events-none opacity-0 scale-x-[0.88] scale-y-[0.88] translate-y-[3px]'
              : 'visible pointer-events-auto opacity-100 scale-100 translate-y-0'
          }`}
        >
          {/* Interactive draggable / rAF spring-sliding pill:
              At rest: recessed smoky pill behind the active icon (z-0).
              While dragging: rises OVER the icons/labels (z-20) as a crystal-clear
              Liquid Glass magnifying droplet that bends & refracts them! */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-[4px] ${dropletActive ? 'z-20' : 'z-0'}`}
          >
            <div
              ref={thumbWrapRef}
              data-dragging={dropletActive ? 'true' : 'false'}
              className="vesper-nav-sliding-thumb h-full w-1/4 rounded-full will-change-transform"
              style={{
                transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
                transformOrigin: 'center center',
              }}
            />
          </div>

          {PRIMARY_TABS.map((item, index) => {
            const active = activeSection === item.id;
            const highlighted = highlightedIndex === index;
            return (
              <button
                key={item.id}
                type="button"
                tabIndex={dockCollapsed ? -1 : 0}
                onClick={() => {
                  if (suppressClickRef.current) return;
                  onNavigate(item.id);
                }}
                aria-current={active ? 'page' : undefined}
                style={highlighted ? { color: `var(--lg-accent, ${accentColor})` } : undefined}
                className={`relative z-10 flex h-full min-h-[48px] flex-col items-center justify-center gap-[3px] rounded-full text-[10.5px] tracking-[-0.01em] whitespace-nowrap transition-[color,transform] duration-150 ${
                  dropletActive
                    ? highlighted
                      ? 'scale-[1.09] -translate-y-[0.5px]'
                      : 'scale-[0.98] opacity-90'
                    : 'active:scale-95'
                } ${
                  highlighted
                    ? 'font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
                    : 'font-medium text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:text-white'
                }`}
              >
                <GlassNavIcon
                  section={item.id}
                  active={highlighted}
                  className="h-[20px] w-[20px]"
                />
                <span className="leading-none">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrolled Collapsed State: Split-and-Coalesce Liquid Glass Circles */}
        <div
          aria-hidden={!dockCollapsed ? true : undefined}
          data-dock-hidden={!dockCollapsed ? 'true' : 'false'}
          className={`vesper-dock-orb-wrap pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between ${
            dockCollapsed ? 'visible' : 'invisible'
          }`}
        >
          <button
            type="button"
            tabIndex={dockCollapsed ? 0 : -1}
            aria-label={`Open navigation bar (${collapsedLeftLabel})`}
            data-dock-hidden={!dockCollapsed ? 'true' : 'false'}
            onClick={() => onExpandCollapsedDock?.()}
            style={
              activeSection !== 'search'
                ? { color: `var(--lg-accent, ${accentColor})` }
                : undefined
            }
            className={`vesper-glass vesper-glass-floating vesper-glass-dock vesper-glass-circle vesper-dock-orb flex h-[54px] w-[54px] items-center justify-center rounded-full active:scale-90 ${
              dockCollapsed
                ? 'pointer-events-auto opacity-100 translate-x-0 scale-100'
                : 'pointer-events-none opacity-0 translate-x-[26px] scale-[0.82]'
            } ${
              activeSection !== 'search'
                ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
                : 'text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
            }`}
          >
            <GlassNavIcon
              section={collapsedLeftSection}
              active={activeSection !== 'search'}
              className="h-[21px] w-[21px]"
            />
          </button>

          <button
            type="button"
            tabIndex={dockCollapsed ? 0 : -1}
            aria-label={t.search}
            data-dock-hidden={!dockCollapsed ? 'true' : 'false'}
            onClick={() => {
              if (onCollapsedSearchClick) {
                onCollapsedSearchClick();
              } else {
                onNavigate('search');
              }
            }}
            style={
              activeSection === 'search'
                ? { color: `var(--lg-accent, ${accentColor})` }
                : undefined
            }
            className={`vesper-glass vesper-glass-floating vesper-glass-dock vesper-glass-circle vesper-dock-orb flex h-[54px] w-[54px] items-center justify-center rounded-full active:scale-90 ${
              dockCollapsed
                ? 'pointer-events-auto opacity-100 translate-x-0 scale-100'
                : 'pointer-events-none opacity-0 -translate-x-[26px] scale-[0.82]'
            } ${
              activeSection === 'search'
                ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
                : 'text-white/95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
            }`}
          >
            <GlassNavIcon
              section="search"
              active={activeSection === 'search'}
              className="h-[21px] w-[21px]"
            />
          </button>
        </div>
      </div>
    </div>
  );
});
