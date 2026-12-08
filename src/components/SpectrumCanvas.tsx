import { useEffect, useRef } from 'react';
import type { VisualizerMode } from '../core/types';
import { vesperAudio } from '../playback/audioEngine';

interface SpectrumCanvasProps {
  isPlaying: boolean;
  currentTimeSec: number;
  accentColor: string;
  accentInkColor: string;
  isBitPerfect: boolean;
  mode: VisualizerMode;
  onChangeMode: (mode: VisualizerMode) => void;
}

const VIZ_MODES: { id: VisualizerMode; label: string }[] = [
  { id: 'bars', label: 'Bars' },
  { id: 'waveform', label: 'Wave' },
  { id: 'halo', label: 'Halo' },
  { id: 'vu', label: 'VU Meter' },
];

export function SpectrumCanvas({
  isPlaying,
  currentTimeSec,
  accentColor,
  accentInkColor,
  isBitPerfect,
  mode,
  onChangeMode,
}: SpectrumCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef(currentTimeSec);
  timeRef.current = currentTimeSec;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fftBuffer = new Uint8Array(128);
    const waveBuffer = new Uint8Array(128);
    const peaks = new Float32Array(40);
    let vuSmoothL = 0.1;
    let vuSmoothR = 0.1;
    let rafId = 0;
    let frameTick = 0;

    const getSampleEnergy = (idx: number, total: number, hasLive: boolean): number => {
      if (!isPlaying) return 0.06;
      if (hasLive) {
        const bin = Math.min(fftBuffer.length - 1, Math.floor((idx / total) * 48));
        return Math.max(0.08, Math.pow(fftBuffer[bin] / 255, 0.72));
      }
      const t = timeRef.current + frameTick;
      const bassTilt = Math.max(0.28, 1 - idx / (total * 1.15));
      const wave1 = Math.abs(Math.sin(t * 2.4 + idx * 0.34));
      const wave2 = Math.abs(Math.cos(t * 1.5 - idx * 0.52));
      return Math.min(0.94, 0.14 + bassTilt * (0.48 * wave1 + 0.36 * wave2));
    };

    const drawBars = (width: number, height: number, hasLive: boolean) => {
      const barCount = 40;
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

      for (let i = 0; i < barCount; i++) {
        const norm = getSampleEnergy(i, barCount, hasLive);
        peaks[i] = Math.max(norm, peaks[i] - 0.015);

        const barHeight = Math.max(3, norm * (height - 10));
        const x = i * (barWidth + gap);
        const y = height - barHeight;

        ctx.fillStyle = isPlaying
          ? i < 12
            ? accentColor
            : 'rgba(244, 244, 245, 0.74)'
          : 'rgba(148, 163, 184, 0.28)';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 2);
        ctx.fill();

        if (isPlaying) {
          const peakY = Math.max(2, height - peaks[i] * (height - 10) - 3);
          ctx.fillStyle = accentColor;
          ctx.fillRect(x, peakY, barWidth, 2);
        }
      }
    };

    const drawWaveform = (width: number, height: number, hasLiveWave: boolean) => {
      const midY = height / 2;
      const points = 96;

      // Center zero line
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Primary stereo trace
      ctx.strokeStyle = isPlaying ? accentColor : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const x = (i / points) * width;
        let amp = 0;
        if (isPlaying) {
          if (hasLiveWave) {
            const idx = Math.min(waveBuffer.length - 1, Math.floor((i / points) * waveBuffer.length));
            amp = ((waveBuffer[idx] - 128) / 128) * (height * 0.42);
          } else {
            const t = timeRef.current + frameTick;
            const env = Math.sin((i / points) * Math.PI);
            amp =
              env *
              (Math.sin(i * 0.35 + t * 5.2) * 0.5 + Math.cos(i * 0.18 - t * 3.4) * 0.4) *
              (height * 0.36);
          }
        }
        const y = midY + amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Complementary mirror harmonic trace
      ctx.strokeStyle = isPlaying ? 'rgba(244, 244, 245, 0.48)' : 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const x = (i / points) * width;
        let amp = 0;
        if (isPlaying) {
          const t = timeRef.current + frameTick;
          const env = Math.sin((i / points) * Math.PI);
          amp = -env * Math.sin(i * 0.24 - t * 4.1) * (height * 0.24);
        }
        const y = midY + amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const drawHalo = (width: number, height: number, hasLive: boolean) => {
      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.max(18, Math.min(width, height) * 0.28);
      const spokes = 48;

      // Inner guide circle
      ctx.strokeStyle = 'rgba(244, 244, 245, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Radial frequency spikes + glow ring
      for (let i = 0; i < spokes; i++) {
        const angle = (i / spokes) * Math.PI * 2 + (isPlaying ? frameTick * 0.25 : 0);
        const norm = getSampleEnergy(i % 24, 24, hasLive);
        const len = isPlaying ? norm * (baseRadius * 0.72) : 3;
        const x1 = cx + Math.cos(angle) * baseRadius;
        const y1 = cy + Math.sin(angle) * baseRadius;
        const x2 = cx + Math.cos(angle) * (baseRadius + len);
        const y2 = cy + Math.sin(angle) * (baseRadius + len);

        ctx.strokeStyle = i % 3 === 0 ? accentColor : 'rgba(244, 244, 245, 0.72)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Center stereo pulse core
      const bassEnergy = getSampleEnergy(1, 24, hasLive);
      ctx.fillStyle = `${accentColor}44`;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * (0.45 + (isPlaying ? bassEnergy * 0.3 : 0)), 0, Math.PI * 2);
      ctx.fill();
    };

    const drawVuMeter = (width: number, height: number) => {
      const levels = vesperAudio.getStereoLevels();
      let targetL = levels.left;
      let targetR = levels.right;

      if (isPlaying && targetL < 0.03 && targetR < 0.03) {
        const t = timeRef.current + frameTick;
        targetL = Math.min(0.92, 0.35 + Math.abs(Math.sin(t * 2.8)) * 0.48);
        targetR = Math.min(0.92, 0.33 + Math.abs(Math.cos(t * 2.5 + 0.4)) * 0.48);
      } else if (!isPlaying) {
        targetL = 0.02;
        targetR = 0.02;
      }

      vuSmoothL += (targetL - vuSmoothL) * 0.22;
      vuSmoothR += (targetR - vuSmoothR) * 0.22;

      const panels = [
        { label: 'L dB', level: vuSmoothL, cx: width * 0.27 },
        { label: 'R dB', level: vuSmoothR, cx: width * 0.73 },
      ];
      const radius = Math.min(width * 0.19, height * 0.64);
      const pivotY = height * 0.78;

      for (const panel of panels) {
        // Calibrated scale arc (-20dB to +3dB)
        const startAng = Math.PI * 1.18;
        const endAng = Math.PI * 1.82;
        ctx.strokeStyle = 'rgba(244, 244, 245, 0.24)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(panel.cx, pivotY, radius, startAng, endAng);
        ctx.stroke();

        // Redline zone (+0dB to +3dB)
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(panel.cx, pivotY, radius, Math.PI * 1.67, endAng);
        ctx.stroke();

        // Scale ticks
        for (let t = 0; t <= 6; t++) {
          const ang = startAng + (t / 6) * (endAng - startAng);
          const x1 = panel.cx + Math.cos(ang) * (radius - 5);
          const y1 = pivotY + Math.sin(ang) * (radius - 5);
          const x2 = panel.cx + Math.cos(ang) * (radius + 2);
          const y2 = pivotY + Math.sin(ang) * (radius + 2);
          ctx.strokeStyle = t >= 5 ? '#ef4444' : 'rgba(244, 244, 245, 0.45)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        // Needle
        const needleAng = startAng + panel.level * (endAng - startAng);
        const nx = panel.cx + Math.cos(needleAng) * (radius - 2);
        const ny = pivotY + Math.sin(needleAng) * (radius - 2);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(panel.cx, pivotY);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        ctx.fillStyle = 'rgba(244, 244, 245, 0.85)';
        ctx.beginPath();
        ctx.arc(panel.cx, pivotY, 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(228, 228, 231, 0.78)';
        ctx.font = '600 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(panel.label, panel.cx, height - 4);
      }
    };

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const hasLiveFreq = vesperAudio.getSpectrumData(fftBuffer);
      const hasLiveWave = mode === 'waveform' ? vesperAudio.getTimeDomainData(waveBuffer) : false;

      frameTick += 0.06;

      if (mode === 'bars') drawBars(width, height, hasLiveFreq);
      else if (mode === 'waveform') drawWaveform(width, height, hasLiveWave);
      else if (mode === 'halo') drawHalo(width, height, hasLiveFreq);
      else drawVuMeter(width, height);

      if (isPlaying) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, accentColor, isBitPerfect, mode]);

  return (
    <div className="w-full space-y-2" data-testid="spectrum-visualizer" data-viz-mode={mode}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-700 dark:text-zinc-300">Visualizer</span>
          <span className="font-mono text-[11px] tabular-nums opacity-75">
            · {isBitPerfect ? 'Direct PCM' : 'DSP'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-black/30 p-0.5 border border-slate-200 dark:border-white/[0.08]">
          {VIZ_MODES.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMode(m.id)}
                aria-pressed={active}
                style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                className={`min-h-[28px] rounded-lg px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active ? '' : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <canvas
        ref={canvasRef}
        aria-label={`Audio visualizer (${mode} mode)`}
        className="h-24 w-full rounded-xl bg-slate-900 dark:bg-black/45 border border-slate-200 dark:border-white/[0.08] px-2 py-1.5"
      />
    </div>
  );
}
