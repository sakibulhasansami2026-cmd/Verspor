import { Disc3, Home, Library, Search, Settings } from 'lucide-react';
import type { AppSection } from '../core/types';

interface TopBarProps {
  activeSection: AppSection;
  accentColor: string;
  accentInkColor: string;
  onNavigate: (section: AppSection) => void;
}

const PRIMARY_TABS: { id: AppSection; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function TopBar({ activeSection, accentColor, accentInkColor, onNavigate }: TopBarProps) {
  return (
    <>
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-13 md:h-16 border-b border-slate-200/70 dark:border-white/[0.1] bg-white/70 dark:bg-[#0b0d14]/65 backdrop-blur-2xl backdrop-saturate-150 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06)]">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-4 md:px-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display text-lg md:text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400"
          >
            Vesper
          </button>

          {/* Zone 2: 4 clean single-line navigation links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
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

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('playing')}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs md:text-sm font-semibold whitespace-nowrap shrink-0 shadow-md transition-opacity duration-150 hover:opacity-90 active:scale-[0.98]"
            >
              <Disc3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Now Playing</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile 4-Tab Bottom Navigation Bar (56px fixed) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-slate-200/70 dark:border-white/[0.12] bg-white/75 dark:bg-[#0b0d14]/75 backdrop-blur-2xl backdrop-saturate-150 md:hidden"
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
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                active ? '' : 'text-slate-500 dark:text-zinc-400'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
