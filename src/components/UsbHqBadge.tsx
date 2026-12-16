import { memo } from 'react';
import { formatSampleRate } from '../core/libraryEngine';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';

interface UsbHqBadgeProps {
  dac: DacDeviceProfile;
  dsp: DspSettings;
  track?: Track | null;
  usbDacConnected?: boolean;
  accentColor: string;
  compact?: boolean;
  onClick?: () => void;
}

/**
 * Premium HiBy-style active USB HQ hardware route emblem.
 * Shown only when a USB DAC is attached/active; taps directly into the USB DAC console.
 */
export const UsbHqBadge = memo(function UsbHqBadge({
  dac,
  dsp,
  track,
  usbDacConnected = false,
  accentColor,
  compact = false,
  onClick,
}: UsbHqBadgeProps) {
  const isUsbActive =
    usbDacConnected || (dac.connectionType === 'USB-C OTG' && dac.isDetectedLive);
  if (!isUsbActive) return null;

  const isBitPerfect = dac.bitPerfectEnabled && dsp.pureMode;
  const activeHz = Math.min(
    track?.sampleRateHz ?? dac.maxSampleRateHz,
    dac.maxSampleRateHz
  );
  const activeBits = Math.min(track?.bitDepth ?? dac.maxBitDepth, dac.maxBitDepth);
  const rateShort = formatSampleRate(activeHz).replace(' ', '');

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`USB DAC active: ${dac.name}${isBitPerfect ? ', Bit-Perfect Direct' : ''}`}
      title={`${dac.name} · ${isBitPerfect ? 'USB Exclusive HQ' : 'UAC2 Studio'} (${activeBits}b/${rateShort})`}
      className={`group inline-flex shrink-0 items-center gap-1.5 border transition-colors hover:opacity-90 active:scale-[0.98] ${
        compact
          ? 'h-8 rounded-lg px-2 text-[10px]'
          : 'h-9 rounded-xl px-2.5 text-[11px]'
      }`}
      style={{
        borderColor: isBitPerfect ? 'rgba(245, 196, 81, 0.55)' : `${accentColor}66`,
        background: isBitPerfect
          ? 'linear-gradient(135deg, rgba(245, 196, 81, 0.16), rgba(180, 120, 20, 0.08))'
          : `${accentColor}16`,
      }}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'}
        fill="none"
      >
        <defs>
          <linearGradient id="vesperUsbGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isBitPerfect ? '#fde68a' : accentColor} />
            <stop offset="55%" stopColor={isBitPerfect ? '#f59e0b' : accentColor} />
            <stop offset="100%" stopColor={isBitPerfect ? '#b45309' : accentColor} />
          </linearGradient>
        </defs>
        {/* Custom precision DAC USB-C plug & twin waveform emblem */}
        <rect
          x="3"
          y="7"
          width="11"
          height="10"
          rx="2.5"
          stroke="url(#vesperUsbGold)"
          strokeWidth="1.75"
        />
        <path
          d="M14 9.5H19.5C20.3284 9.5 21 10.1716 21 11V13C21 13.8284 20.3284 14.5 19.5 14.5H14"
          stroke="url(#vesperUsbGold)"
          strokeWidth="1.75"
        />
        <path
          d="M6.2 12H7.6L8.5 9.8L9.6 14.2L10.7 12H11.8"
          stroke="url(#vesperUsbGold)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17.5" cy="12" r="0.9" fill="url(#vesperUsbGold)" />
      </svg>

      <span
        className="font-mono font-bold tracking-wider"
        style={{ color: isBitPerfect ? '#f5c451' : accentColor }}
      >
        USB HQ
      </span>

      {!compact && (
        <span className="hidden sm:inline font-mono text-[10px] tabular-nums text-slate-700 dark:text-zinc-200/85">
          {activeBits}b/{rateShort}
        </span>
      )}
    </button>
  );
});
