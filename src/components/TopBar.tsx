import { memo, type CSSProperties } from 'react';
import { Disc3, Home, Library, Search, Settings } from 'lucide-react';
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

const LABELS: Record<AppLanguage, Record<'home' | 'library' | 'search' | 'settings' | 'playing', string>> = {
  system: {
    home: 'Home',
    library: 'Library',
    search: 'Search',
    settings: 'Settings',
    playing: 'Now Playing',
  },
  en: {
    home: 'Home',
    library: 'Library',
    search: 'Search',
    settings: 'Settings',
    playing: 'Now Playing',
  },
  bn: {
    home: 'হোম',
    library: 'লাইব্রেরি',
    search: 'খুঁজুন',
    settings: 'সেটিংস',
    playing: 'এখন চলছে',
  },
};

export const TopBar = memo(function TopBar({
  activeSection,
  appStyle,
  accentColor,
  accentInkColor,
  language,
  minimalUi = false,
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
  const isMatcha = appStyle === 'midnight-matcha';
  const isWalkman = appStyle === 'walkman-retro';
  const isGlassTheme = appStyle === 'mornye' || isMatcha;

  const headerClass = isMaterial
    ? 'border-[var(--mat-border)] bg-[var(--mat-card)]'
    : isWarmTube
    ? 'border-[var(--theme-border-strong)] bg-[var(--theme-surface)]'
    : isObsidian
    ? 'border-[var(--theme-border)] bg-[var(--theme-bg)]'
    : isNordic
    ? 'border-[var(--theme-border)] bg-[var(--theme-bg)]'
    : isWalkman
    ? 'border-b-2 border-[var(--theme-border)] bg-[var(--theme-surface)]'
    : isMatcha
    ? 'border-[var(--theme-border)] bg-[var(--theme-surface)] backdrop-blur-xl'
    : 'vesper-glass vesper-glass-floating vesper-glass-topbar';

  const playingBtnRounded = isObsidian || isWalkman ? 'rounded-lg' : isNordic ? 'rounded-xl' : 'rounded-full';

  return (
    <>
      {/* Desktop 3-Zone Top Navigation Bar */}
      <header className={`hidden md:block sticky top-0 z-30 h-[calc(4rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] border-b ${headerClass}`}>
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-8">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            <img
              src="/assets/aistudio/Verspor_Hi-Fi_67aded97.png"
              alt=""
              className={`h-7 w-7 object-cover shrink-0 ${isObsidian || isWalkman ? 'rounded-md' : 'rounded-lg'}`}
            />
            <span>Verspor</span>
          </button>

          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            {PRIMARY_TABS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  style={
                    active
                      ? isObsidian || isWalkman
                        ? {
                            color: accentColor,
                            backgroundColor: `${accentColor}1c`,
                            borderColor: `${accentColor}4d`,
                          }
                        : { color: accentColor }
                      : undefined
                  }
                  className={`relative px-2.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 ${
                    isObsidian || isWalkman ? 'rounded-md border border-transparent' : ''
                  } ${
                    active
                      ? ''
                      : 'text-slate-600 hover:text-slate-950 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                  {active && !isObsidian && !isWalkman && (
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: accentColor }}
                      className="absolute inset-x-0 -bottom-[15px] h-0.5"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('playing')}
              style={
                isMaterial
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : isGlassTheme
                  ? ({ '--vesper-btn-tint': accentColor, color: accentInkColor } as CSSProperties)
                  : { backgroundColor: accentColor, color: accentInkColor }
              }
              className={`inline-flex min-h-[40px] items-center gap-2 ${playingBtnRounded} px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] ${
                isMaterial || isObsidian || isNordic
                  ? 'border border-[var(--theme-border)]'
                  : isGlassTheme
                  ? 'vesper-liquid-btn-accent'
                  : minimalUi
                  ? ''
                  : 'shadow-md'
              }`}
            >
              <Disc3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.playing}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation tailored per AppStyle */}
      {isMaterial ? (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t border-[var(--mat-border)] bg-[var(--mat-card)] px-2 pb-[env(safe-area-inset-bottom,0px)] md:hidden"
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
      ) : isWarmTube ? (
        <nav
          aria-label="Mobile navigation"
          style={{ backgroundColor: 'var(--theme-surface)', borderColor: 'var(--theme-border-strong)' }}
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t px-2 pb-[env(safe-area-inset-bottom,0px)] md:hidden"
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
      ) : isObsidian ? (
        <nav
          aria-label="Mobile navigation"
          style={{ backgroundColor: 'var(--theme-bg)', borderColor: 'var(--theme-border)' }}
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(64px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1 border-t px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] md:hidden"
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
      ) : isNordic ? (
        <nav
          aria-label="Mobile navigation"
          style={{ backgroundColor: 'var(--theme-bg)', borderColor: 'var(--theme-border)' }}
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(64px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center border-t px-2 pb-[env(safe-area-inset-bottom,0px)] md:hidden"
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
      ) : isWalkman ? (
        <nav
          aria-label="Mobile navigation"
          style={{ backgroundColor: 'var(--theme-surface)', borderColor: 'var(--theme-border)' }}
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[calc(66px+env(safe-area-inset-bottom,0px))] grid-cols-4 items-center gap-1.5 border-t-2 px-2.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] md:hidden"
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
      ) : (
        <nav
          aria-label="Mobile navigation"
          className={`vesper-glass vesper-glass-floating fixed bottom-[calc(0.625rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-40 grid h-[60px] grid-cols-4 items-center gap-1 ${
            isMatcha ? 'rounded-[28px]' : 'rounded-full'
          } px-1.5 py-1 md:hidden`}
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
                    ? isMatcha
                      ? { color: accentColor, backgroundColor: `${accentColor}20` }
                      : { color: accentColor }
                    : undefined
                }
                className={`flex h-full min-h-[46px] flex-col items-center justify-center gap-0.5 ${
                  isMatcha ? 'rounded-[22px]' : 'rounded-full'
                } text-[11px] font-medium whitespace-nowrap transition-all ${
                  active
                    ? isMatcha
                      ? 'vesper-liquid-pill font-semibold'
                      : 'vesper-liquid-pill font-semibold'
                    : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
});
