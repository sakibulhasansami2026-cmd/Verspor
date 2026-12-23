import { useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Floating circular Liquid Glass back button + centered title matching iOS 26 / Mornye style.
 */
export function IosPageHeader({
  title,
  onBack,
  rightSlot,
}: {
  title: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
}) {
  return (
    <header className="vesper-ios-sticky-header pointer-events-none sticky top-0 z-20 flex h-16 items-center justify-between gap-2 px-0.5 pt-1">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back to Settings"
        className="vesper-ios-back-btn vesper-liquid-btn pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-900 dark:text-white transition-transform active:scale-95"
      >
        <ChevronLeft className="h-5 w-5 -ml-0.5 stroke-[2.2]" aria-hidden="true" />
      </button>
      <div className="vesper-ios-title-pill pointer-events-auto flex h-10 min-w-0 max-w-[68%] items-center justify-center rounded-full px-5">
        <h1 className="truncate text-[16px] font-semibold tracking-[-0.015em] text-slate-900 dark:text-white">
          {title}
        </h1>
      </div>
      <div className="pointer-events-auto flex h-10 min-w-10 shrink-0 items-center justify-end">
        {rightSlot}
      </div>
    </header>
  );
}

/**
 * Quiet section title placed directly above a grouped iOS card.
 */
export function IosSectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="scroll-mt-16 px-4 pb-2 pt-1 text-[14px] font-medium tracking-[-0.01em] text-slate-500 dark:text-[#8e8e93]">
      {children}
    </h2>
  );
}

/**
 * Matte rounded grouped card container (iOS Settings dark #1c1c1e, no harsh white outline).
 */
export function IosGroup({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`vesper-ios-group overflow-hidden rounded-[26px] bg-white dark:bg-white/[0.05] divide-y divide-black/[0.06] dark:divide-white/[0.07] shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-none ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Authentic iOS 26 green pill toggle switch with crisp white capsule thumb.
 */
export function IosSwitch({
  checked,
  label,
  disabled = false,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-[28px] w-[50px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ${
        disabled
          ? 'bg-slate-200 dark:bg-[#2c2c2e] opacity-55 cursor-not-allowed'
          : checked
          ? 'bg-[#30d158]'
          : 'bg-slate-300 dark:bg-[#39393d]'
      }`}
    >
      <span
        className={`inline-block h-[24px] w-[28px] rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.28)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

/**
 * Subtle inline Beta pill badge matching the Mornye/iOS reference screenshots.
 */
export function IosBetaBadge() {
  return (
    <span className="ml-2 inline-flex shrink-0 items-center align-middle whitespace-nowrap rounded-full bg-black/[0.06] dark:bg-[#2c2c2e] px-2 py-0.5 text-[11px] font-medium leading-none text-slate-600 dark:text-[#d1d1d6]">
      Beta
    </span>
  );
}

/**
 * Authentic iOS 26 segmented control inside a dark recessed pill trough.
 */
export function IosSegmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="vesper-ios-segmented grid w-full items-center gap-0.5 rounded-full bg-black/[0.06] dark:bg-[#141416] p-[3px] ring-1 ring-black/[0.04] dark:ring-white/[0.08]"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={String(opt.id)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`min-h-[38px] whitespace-nowrap rounded-full px-1.5 text-[12px] sm:text-[13px] font-medium transition-all duration-150 ${
              active
                ? 'vesper-ios-segmented-active bg-white dark:bg-[#3a3a3c] text-slate-900 dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.22)]'
                : 'text-slate-600 dark:text-[#d1d1d6] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Authentic iOS 26 dotted-track blue slider with wide white capsule pill thumb.
 */
export function IosDottedSlider({
  ariaLabel,
  min,
  max,
  step = 1,
  value,
  dots = 15,
  onChange,
  leftLabel,
  rightLabel,
}: {
  ariaLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  dots?: number;
  onChange: (next: number) => void;
  leftLabel?: string;
  rightLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const ratio = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  const pct = ratio * 100;

  return (
    <div className="space-y-2">
      <div
        ref={trackRef}
        className="relative flex h-8 w-full items-center select-none touch-none"
      >
        {/* Background track */}
        <div className="relative h-[5px] w-full overflow-hidden rounded-full bg-black/[0.12] dark:bg-[#3a3a3c]">
          {/* Active accent track fill */}
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${pct}%`, backgroundColor: 'var(--lg-accent, #0a84ff)' }}
          />
          {/* Subtle discrete dot markers along the track */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-1.5">
            {Array.from({ length: dots }).map((_, i) => {
              const dotPos = dots > 1 ? i / (dots - 1) : 0;
              const filled = dotPos <= ratio;
              return (
                <span
                  key={i}
                  className={`h-[3px] w-[3px] rounded-full ${
                    filled ? 'bg-black/25 dark:bg-black/35' : 'bg-white/35 dark:bg-white/25'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Crisp white pill capsule thumb */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-[20px] w-[30px] -translate-y-1/2 -translate-x-1/2 rounded-full bg-white shadow-[0_2px_7px_rgba(0,0,0,0.42)] ring-1 ring-black/10"
          style={{ left: `calc(15px + (100% - 30px) * ${ratio})` }}
        />

        {/* Accessible native range overlay */}
        <input
          type="range"
          aria-label={ariaLabel}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>

      {(leftLabel || rightLabel) && (
        <div className="flex items-center justify-between text-[12px] text-slate-500 dark:text-[#8e8e93]">
          <span>{leftLabel}</span>
          <span>{rightLabel}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Clean stacked checkmark selection row (iOS blue check on active item).
 */
export function IosCheckRow({
  title,
  subtitle,
  selected,
  onSelect,
}: {
  title: string;
  subtitle?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="flex w-full min-h-[60px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
    >
      <div className="min-w-0">
        <div className="text-[16px] font-medium leading-snug text-slate-900 dark:text-white">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 text-[13px] leading-snug text-slate-500 dark:text-[#8e8e93]">
            {subtitle}
          </div>
        )}
      </div>
      {selected && (
        <Check
          className="h-[18px] w-[18px] shrink-0 stroke-[2.6]"
          style={{ color: 'var(--lg-accent, #0a84ff)' }}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

/**
 * Expandable picker row mimicking iOS drill-down selectors without modal dead-ends.
 */
export function IosPickerRow<T extends string | number>({
  title,
  currentLabel,
  subtitle,
  options,
  value,
  onChange,
}: {
  title: string;
  currentLabel: string;
  subtitle?: string;
  options: { id: T; label: string; desc?: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full min-h-[58px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
      >
        <div className="min-w-0">
          <div className="text-[16px] font-medium leading-snug text-slate-900 dark:text-white">
            {title}
          </div>
          <div className="mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
            {currentLabel}
          </div>
          {subtitle && (
            <div className="mt-1 text-[12px] text-slate-500 dark:text-[#8e8e93]">{subtitle}</div>
          )}
        </div>
        <ChevronRight
          className={`h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366] transition-transform duration-200 ${
            open ? 'rotate-90' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="border-t border-black/[0.05] dark:border-white/[0.06] bg-black/[0.02] dark:bg-black/25 px-2 py-1.5 space-y-0.5">
          {options.map((opt) => {
            const active = value === opt.id;
            return (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => {
                  onChange(opt.id);
                  setOpen(false);
                }}
                className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
              >
                <div className="min-w-0">
                  <div
                    className={`text-[14px] font-medium ${
                      active ? '' : 'text-slate-800 dark:text-[#e5e5ea]'
                    }`}
                    style={active ? { color: 'var(--lg-accent, #0a84ff)' } : undefined}
                  >
                    {opt.label}
                  </div>
                  {opt.desc && (
                    <div className="text-[12px] text-slate-500 dark:text-[#8e8e93]">{opt.desc}</div>
                  )}
                </div>
                {active && (
                  <Check
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--lg-accent, #0a84ff)' }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
