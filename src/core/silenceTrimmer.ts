export const INTRO_MAX_CHECK_SEC = 12;
export const INTRO_MAX_TARGET_SEC = 10;
export const INTRO_SILENCE_DBFS = -58;
export const INTRO_HOLD_MS = 800;
export const INTRO_SKIP_STEP_SEC = 1.2;
export const INTRO_COOLDOWN_MS = 600;

export const OUTRO_WINDOW_SEC = 18;
export const OUTRO_MIN_REMAINING_SEC = 0.4;
export const OUTRO_SILENCE_DBFS = -54;
export const OUTRO_HOLD_MS = 1200;

export const TRACK_START_GRACE_MS = 250;
export const MIN_TRACK_DURATION_SEC = 15;

export interface SilenceTrimFrame {
  trackId: string | null;
  currentTimeSec: number;
  durationSec: number;
  nowMs: number;
  /** Peak/RMS stereo level in linear scale [0..1]. */
  levelLinear: number;
  /** True only when live audio metering is actually connected and reporting samples. */
  metered: boolean;
  isPlaying: boolean;
}

export type SilenceTrimAction =
  | { type: 'none' }
  | { type: 'seek-intro'; targetSec: number }
  | { type: 'skip-outro' };

export function linearLevelToDbfs(level: number): number {
  if (!Number.isFinite(level) || level <= 0) return -120;
  return Math.max(-120, Math.min(0, 20 * Math.log10(level)));
}

/**
 * Real-time, zero-decode dead-air silence detector for lossless/Hi-Res playback.
 * Never alters PCM/FLAC bytes and never triggers when metering is unavailable.
 */
export class SilenceTrimmerTracker {
  private activeTrackId: string | null = null;
  private trackStartedAtMs = 0;
  private introSilenceStartMs: number | null = null;
  private lastIntroSkipAtMs = -Infinity;
  private outroSilenceStartMs: number | null = null;
  private outroTriggered = false;

  public reset(): void {
    this.activeTrackId = null;
    this.trackStartedAtMs = 0;
    this.introSilenceStartMs = null;
    this.lastIntroSkipAtMs = -Infinity;
    this.outroSilenceStartMs = null;
    this.outroTriggered = false;
  }

  public update(frame: SilenceTrimFrame): SilenceTrimAction {
    if (
      !frame.isPlaying ||
      !frame.trackId ||
      !Number.isFinite(frame.durationSec) ||
      frame.durationSec < MIN_TRACK_DURATION_SEC ||
      !Number.isFinite(frame.currentTimeSec)
    ) {
      this.introSilenceStartMs = null;
      this.outroSilenceStartMs = null;
      return { type: 'none' };
    }

    if (frame.trackId !== this.activeTrackId) {
      this.activeTrackId = frame.trackId;
      this.trackStartedAtMs = frame.nowMs;
      this.introSilenceStartMs = null;
      this.lastIntroSkipAtMs = -Infinity;
      this.outroSilenceStartMs = null;
      this.outroTriggered = false;
    }

    if (frame.nowMs - this.trackStartedAtMs < TRACK_START_GRACE_MS) {
      return { type: 'none' };
    }

    // Safety guard: never skip when live audio levels are un-metered
    if (!frame.metered) {
      this.introSilenceStartMs = null;
      this.outroSilenceStartMs = null;
      return { type: 'none' };
    }

    const dbfs = linearLevelToDbfs(frame.levelLinear);

    // 1. Intro dead-air trimming (within first 12s, capped at 10s)
    if (frame.currentTimeSec <= INTRO_MAX_CHECK_SEC && frame.currentTimeSec < INTRO_MAX_TARGET_SEC) {
      this.outroSilenceStartMs = null;
      if (dbfs < INTRO_SILENCE_DBFS) {
        if (this.introSilenceStartMs === null) {
          this.introSilenceStartMs = frame.nowMs;
        } else if (
          frame.nowMs - this.introSilenceStartMs >= INTRO_HOLD_MS &&
          frame.nowMs - this.lastIntroSkipAtMs >= INTRO_COOLDOWN_MS
        ) {
          this.lastIntroSkipAtMs = frame.nowMs;
          this.introSilenceStartMs = null;
          const targetSec = Math.min(
            INTRO_MAX_TARGET_SEC,
            Math.max(0, frame.durationSec - 1),
            Math.round((frame.currentTimeSec + INTRO_SKIP_STEP_SEC) * 100) / 100
          );
          if (targetSec > frame.currentTimeSec + 0.05) {
            return { type: 'seek-intro', targetSec };
          }
        }
      } else {
        this.introSilenceStartMs = null;
      }
      return { type: 'none' };
    }

    this.introSilenceStartMs = null;

    // 2. Outro dead-air trimming (last 18s of track, preserving reverb tails above -54 dBFS)
    const remainingSec = frame.durationSec - frame.currentTimeSec;
    if (remainingSec <= OUTRO_WINDOW_SEC && remainingSec > OUTRO_MIN_REMAINING_SEC) {
      if (this.outroTriggered) {
        return { type: 'none' };
      }
      if (dbfs < OUTRO_SILENCE_DBFS) {
        if (this.outroSilenceStartMs === null) {
          this.outroSilenceStartMs = frame.nowMs;
        } else if (frame.nowMs - this.outroSilenceStartMs >= OUTRO_HOLD_MS) {
          this.outroTriggered = true;
          this.outroSilenceStartMs = null;
          return { type: 'skip-outro' };
        }
      } else {
        this.outroSilenceStartMs = null;
      }
      return { type: 'none' };
    }

    this.outroSilenceStartMs = null;
    return { type: 'none' };
  }
}
