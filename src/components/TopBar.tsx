import { Disc3, Home, Library, Search, Settings } from 'lucide-react';
import type { AppLanguage, AppSection, AppStyle } from '../core/types';

interface TopBarProps {
  activeSection: AppSection;
  appStyle: AppStyle;
  accentColor: string;
  accentInkColor: string;
  language: AppLanguage;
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

export function TopBar({
  activeSection,
  appStyle,
  accentColor,
  accentInkColor,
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

  return (
    <>
      {/* Desktop 3-Zone Top Navigation Bar */}
      <header
        className={`hidden md:block sticky top-0 z-30 h-16 border-b ${
          isMaterial
            ? 'border-[var(--mat-border)] bg-[var(--mat-card)]'
            : 'border-slate-200/70 dark:border-white/[0.08] bg-white/75 dark:bg-black/70 backdrop-blur-2xl backdrop-saturate-150'
        }`}
      >
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-8">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2.5 font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            <img
              src="/assets/aistudio/Verspor_Hi-Fi_67aded97.png"
              alt=""
              className="h-7 w-7 rounded-lg object-cover shrink-0"
            />
            <span>Verspor</span>
          </button>

          <nav aria-label="Primary navigation" className="flex items-center gap-7">
            {PRIMARY_TABS.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  style={active ? { color: accentColor } : undefined}
                  className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 ${
                    active
                      ? ''
                      : 'text-slate-600 hover:text-slate-950 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: accentColor }}
                      className="absolute inset-x-0 -bottom-[17px] h-0.5"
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
                  : { backgroundColor: accentColor, color: accentInkColor }
              }
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] ${
                isMaterial ? 'border border-[var(--mat-border)]' : 'shadow-md'
              }`}
            >
              <Disc3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.playing}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation: Docked Material 3 NavigationBar vs Floating Mornye Liquid-Glass Capsule */}
      {isMaterial ? (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-[68px] grid-cols-4 items-center border-t border-[var(--mat-border)] bg-[var(--mat-card)] px-2 md:hidden"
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
      ) : (
        <nav
          aria-label="Mobile navigation"
          className="vesper-glass fixed bottom-2.5 left-3 right-3 z-40 grid h-[60px] grid-cols-4 items-center gap-1 rounded-full px-1.5 py-1 md:hidden"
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
                className={`flex h-full min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-all ${
                  active
                    ? 'bg-slate-900/[0.08] dark:bg-white/[0.12] shadow-sm'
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
}
