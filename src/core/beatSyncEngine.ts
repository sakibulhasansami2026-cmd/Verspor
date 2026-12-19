export interface BeatSyncSample {
  bass: number;
  bassPeak: number;
  vocal: number;
  highs?: number;
  left: number;
  right: number;
  isLiveTap: boolean;
}

export interface BeatSyncState {
  kickPulse: number; // 0..1 crisp kick transient envelope (fast attack, elastic decay)
  bassSustain: number; // 0..1 continuous sub-bass & bassline warmth
  vocalBloom: number; // 0..1 smooth vocal presence aura (320-3000 Hz)
  highShimmer: number; // 0..1 treble/air presence
  combinedEnergy: number; // 0..1 overall musical energy
  stereoPan: number; // -1..1 stereo balance shift
  kickTriggered: boolean;
}

/**
 * Rolling-history bass kick onset detector + independent vocal presence envelope tracker.
 * Decouples kick transients (via rolling energy contrast & cooldown) from sustained vocals
 * so drum kicks snap sharply while singing passages bloom smoothly even with zero bass.
 */
export class BeatSyncTracker {
  private bassHistory: number[] = [];
  private readonly maxHistoryLen = 28;
  private adaptiveBassCeil = 0.22;
  private adaptiveVocalCeil = 0.16;
  private lastKickMs = -1000;

  private kickPulse = 0;
  private bassSustain = 0;
  private vocalBloom = 0;
  private highShimmer = 0;
  private stereoPan = 0;

  public reset(): void {
    this.bassHistory = [];
    this.adaptiveBassCeil = 0.22;
    this.adaptiveVocalCeil = 0.16;
    this.lastKickMs = -1000;
    this.kickPulse = 0;
    this.bassSustain = 0;
    this.vocalBloom = 0;
    this.highShimmer = 0;
    this.stereoPan = 0;
  }

  public update(params: {
    sample: BeatSyncSample;
    dtSec: number;
    nowMs: number;
    sensitivityPct: number;
  }): BeatSyncState {
    const { sample, dtSec, nowMs, sensitivityPct } = params;
    const clampedDt = Math.min(0.08, Math.max(0.004, dtSec));
    const sens = Math.max(0.1, Math.min(1.0, sensitivityPct / 100));

    if (!sample.isLiveTap) {
      const idleDecay = 1 - Math.exp(-clampedDt / 0.28);
      this.kickPulse += (0 - this.kickPulse) * idleDecay;
      this.bassSustain += (0 - this.bassSustain) * idleDecay;
      this.vocalBloom += (0 - this.vocalBloom) * idleDecay;
      this.highShimmer += (0 - this.highShimmer) * idleDecay;
      this.stereoPan += (0 - this.stereoPan) * idleDecay;
      return {
        kickPulse: this.kickPulse,
        bassSustain: this.bassSustain,
        vocalBloom: this.vocalBloom,
        highShimmer: this.highShimmer,
        combinedEnergy: Math.max(this.kickPulse, this.bassSustain, this.vocalBloom),
        stereoPan: this.stereoPan,
        kickTriggered: false,
      };
    }

    const rawBass = Math.max(0, sample.bass);
    const rawBassPeak = Math.max(rawBass, sample.bassPeak);
    const rawVocal = Math.max(0, sample.vocal);
    const rawHighs = Math.max(0, sample.highs ?? 0);

    // Responsive ceiling adapts quickly to peaks and gently recovers (~1.6s) on quiet sections
    this.adaptiveBassCeil =
      rawBassPeak > this.adaptiveBassCeil
        ? this.adaptiveBassCeil + (rawBassPeak - this.adaptiveBassCeil) * (1 - Math.exp(-clampedDt / 0.08))
        : Math.max(0.075, this.adaptiveBassCeil * Math.exp(-clampedDt / 1.8));

    this.adaptiveVocalCeil =
      rawVocal > this.adaptiveVocalCeil
        ? this.adaptiveVocalCeil + (rawVocal - this.adaptiveVocalCeil) * (1 - Math.exp(-clampedDt / 0.1))
        : Math.max(0.055, this.adaptiveVocalCeil * Math.exp(-clampedDt / 1.7));

    const bassNorm = Math.min(1, rawBass / Math.max(0.075, this.adaptiveBassCeil));
    const bassPeakNorm = Math.min(1.3, rawBassPeak / Math.max(0.075, this.adaptiveBassCeil));
    const vocalNorm = Math.min(1, rawVocal / Math.max(0.055, this.adaptiveVocalCeil));

    // Rolling history of sub-bass energy (~0.45s window at 60fps) for kick onset detection
    let historySum = 0;
    for (let i = 0; i < this.bassHistory.length; i++) {
      historySum += this.bassHistory[i];
    }
    const localAvg = this.bassHistory.length > 0 ? historySum / this.bassHistory.length : bassNorm * 0.7;
    this.bassHistory.push(bassNorm);
    if (this.bassHistory.length > this.maxHistoryLen) {
      this.bassHistory.shift();
    }

    // Kick onset fires when instant sub-bass peak spikes significantly above rolling bass floor
    const thresholdMult = 1.28 - sens * 0.22; // 1.06 (high sens) .. 1.26 (low sens)
    const minKickFloor = 0.09 - sens * 0.035;
    const contrast = bassPeakNorm - localAvg * thresholdMult;
    const cooldownOk = nowMs - this.lastKickMs >= 105;

    let kickTriggered = false;
    let targetKick = Math.max(0, contrast * (1.25 + sens * 0.95));
    if (contrast > 0.035 && rawBassPeak > minKickFloor && cooldownOk) {
      kickTriggered = true;
      this.lastKickMs = nowMs;
      targetKick = Math.max(targetKick, Math.min(1, 0.42 + bassPeakNorm * 0.58));
    }
    targetKick = Math.min(1, targetKick);

    // Crisp 12ms attack -> smooth 175ms decay for punchy kick drum pulse
    const kickAtk = 1 - Math.exp(-clampedDt / 0.012);
    const kickRel = 1 - Math.exp(-clampedDt / 0.175);
    this.kickPulse += (targetKick - this.kickPulse) * (targetKick > this.kickPulse ? kickAtk : kickRel);

    // Continuous bass body sustains during deep 808 drops
    const susAtk = 1 - Math.exp(-clampedDt / 0.038);
    const susRel = 1 - Math.exp(-clampedDt / 0.22);
    this.bassSustain += (bassNorm - this.bassSustain) * (bassNorm > this.bassSustain ? susAtk : susRel);

    // Smooth expressive Vocal Formant Bloom (shines on singing even with zero drums)
    const vocalCurve = Math.min(1, Math.pow(vocalNorm * (0.85 + sens * 0.55), 0.78));
    const vocAtk = 1 - Math.exp(-clampedDt / 0.045);
    const vocRel = 1 - Math.exp(-clampedDt / 0.24);
    this.vocalBloom += (vocalCurve - this.vocalBloom) * (vocalCurve > this.vocalBloom ? vocAtk : vocRel);

    const highCurve = Math.min(1, rawHighs * (1.15 + sens * 0.65));
    const hiCoeff = 1 - Math.exp(-clampedDt / (highCurve > this.highShimmer ? 0.03 : 0.18));
    this.highShimmer += (highCurve - this.highShimmer) * hiCoeff;

    const panTarget = Math.max(-1, Math.min(1, (sample.right - sample.left) * 2.4));
    this.stereoPan += (panTarget - this.stereoPan) * (1 - Math.exp(-clampedDt / 0.085));

    return {
      kickPulse: Math.max(0, Math.min(1, this.kickPulse)),
      bassSustain: Math.max(0, Math.min(1, this.bassSustain)),
      vocalBloom: Math.max(0, Math.min(1, this.vocalBloom)),
      highShimmer: Math.max(0, Math.min(1, this.highShimmer)),
      combinedEnergy: Math.max(this.kickPulse, this.bassSustain * 0.85, this.vocalBloom * 0.9),
      stereoPan: this.stereoPan,
      kickTriggered,
    };
  }
}
