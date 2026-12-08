import { Volume2 } from 'lucide-react';
import type { DacDeviceProfile } from '../core/types';

interface GlassVolumeOverlayProps {
  visible: boolean;
  dac: DacDeviceProfile;
  accentColor: string;
}

export function GlassVolumeOverlay({ visible, dac, accentColor }: GlassVolumeOverlayProps) {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 md:left-auto md:right-8 top-20 z-50 w-76 -translate-x-1/2 md:translate-x-0 rounded-2xl border border-slate-200 dark:border-white/[0.16] bg-white/95 dark:bg-[#12141e]/94 p-4 backdrop-blur-md shadow-2xl shadow-black/25 dark:shadow-black/60"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-zinc-200">
          <Volume2 className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
          <span className="truncate">
            {dac.hasHardwareVolume ? 'DAC Hardware Volume' : '64-bit Float Volume'}
          </span>
        </div>
        <span className="font-mono text-sm font-semibold tabular-nums" style={{ color: accentColor }}>
          Step {dac.volumeStep}/100
        </span>
      </div>

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.12]">
        <div
          className="h-full rounded-full transition-all duration-150"
          style={{ width: `${dac.volumeStep}%`, backgroundColor: accentColor }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
        <span className="truncate">{dac.name}</span>
        <span className="shrink-0 tabular-nums">{dac.currentDb.toFixed(1)} dB</span>
      </div>
    </div>
  );
}
