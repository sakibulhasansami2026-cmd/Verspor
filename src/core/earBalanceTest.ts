export type EarBalanceStepId =
  | 'L-500'
  | 'R-500'
  | 'L-2000'
  | 'R-2000'
  | 'L-6000'
  | 'R-6000';

export interface EarBalanceStep {
  id: EarBalanceStepId;
  ear: 'left' | 'right';
  freqHz: 500 | 2000 | 6000;
  label: string;
  hint: string;
}

export const EAR_BALANCE_STEPS: EarBalanceStep[] = [
  { id: 'L-500', ear: 'left', freqHz: 500, label: 'Left · 500 Hz', hint: 'Low-mid warmth & body' },
  { id: 'R-500', ear: 'right', freqHz: 500, label: 'Right · 500 Hz', hint: 'Low-mid warmth & body' },
  { id: 'L-2000', ear: 'left', freqHz: 2000, label: 'Left · 2 kHz', hint: 'Vocal clarity & presence' },
  { id: 'R-2000', ear: 'right', freqHz: 2000, label: 'Right · 2 kHz', hint: 'Vocal clarity & presence' },
  { id: 'L-6000', ear: 'left', freqHz: 6000, label: 'Left · 6 kHz', hint: 'Treble air & sparkle' },
  { id: 'R-6000', ear: 'right', freqHz: 6000, label: 'Right · 6 kHz', hint: 'Treble air & sparkle' },
];

export type EarBalanceThresholds = Record<EarBalanceStepId, number>;

export const EAR_BALANCE_MIN_DB = -18;
export const EAR_BALANCE_MAX_DB = 6;

export const DEFAULT_EAR_BALANCE_THRESHOLDS: EarBalanceThresholds = {
  'L-500': 0,
  'R-500': 0,
  'L-2000': 0,
  'R-2000': 0,
  'L-6000': 0,
  'R-6000': 0,
};

export interface EarBalanceCalibrationResult {
  leftAvgDb: number;
  rightAvgDb: number;
  lrDiffDb: number;
  /** Safe DSP balance offset in [-0.60, +0.60]; positive leans Right, negative leans Left. */
  balance: number;
  /** Gentle upper-treble compensation in [-3.0, +4.0] dB based on 6 kHz vs 500Hz/2kHz delta. */
  trebleTiltDb: number;
  symmetryLabel: string;
  trebleLabel: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeEarBalanceCalibration(
  thresholds: EarBalanceThresholds
): EarBalanceCalibrationResult {
  const safe = (id: EarBalanceStepId): number =>
    clamp(Number.isFinite(thresholds[id]) ? thresholds[id] : 0, EAR_BALANCE_MIN_DB, EAR_BALANCE_MAX_DB);

  const l500 = safe('L-500');
  const r500 = safe('R-500');
  const l2k = safe('L-2000');
  const r2k = safe('R-2000');
  const l6k = safe('L-6000');
  const r6k = safe('R-6000');

  const leftAvgDb = round1((l500 + l2k + l6k) / 3);
  const rightAvgDb = round1((r500 + r2k + r6k) / 3);
  const lrDiffDb = round1(rightAvgDb - leftAvgDb);

  // 1 dB asymmetry ≈ 0.083 stereo balance step, capped safely at ±0.60
  const balance = Math.abs(lrDiffDb) < 0.25 ? 0 : round2(clamp(lrDiffDb / 12, -0.6, 0.6));

  const baselineDb = (l500 + r500 + l2k + r2k) / 4;
  const trebleAvgDb = (l6k + r6k) / 2;
  const rawTilt = (trebleAvgDb - baselineDb) * 0.55;
  const trebleTiltDb = Math.abs(rawTilt) < 0.35 ? 0 : round1(clamp(rawTilt, -3.0, 4.0));

  let symmetryLabel = 'Centered L/R balance';
  if (balance > 0) {
    symmetryLabel = `Right +${Math.round(balance * 100)}% compensation`;
  } else if (balance < 0) {
    symmetryLabel = `Left +${Math.round(Math.abs(balance) * 100)}% compensation`;
  }

  let trebleLabel = 'Flat upper treble';
  if (trebleTiltDb > 0) {
    trebleLabel = `Gentle air lift (+${trebleTiltDb.toFixed(1)} dB)`;
  } else if (trebleTiltDb < 0) {
    trebleLabel = `Gentle treble soften (${trebleTiltDb.toFixed(1)} dB)`;
  }

  return {
    leftAvgDb,
    rightAvgDb,
    lrDiffDb,
    balance,
    trebleTiltDb,
    symmetryLabel,
    trebleLabel,
  };
}

/**
 * Applies a subtle 8 kHz / 16 kHz high-shelf tilt onto a 10-band graphic EQ array.
 * Leaves sub-bass through 4 kHz untouched so vocals and imaging stay pure.
 */
export function applyTrebleTiltToBands(bands: number[], trebleTiltDb: number): number[] {
  const next = [...bands];
  if (next.length < 10) return next;
  const tilt = clamp(Number.isFinite(trebleTiltDb) ? trebleTiltDb : 0, -3.0, 4.0);
  next[8] = round1(clamp((next[8] ?? 0) + tilt * 0.7, -12, 12));
  next[9] = round1(clamp((next[9] ?? 0) + tilt, -12, 12));
  return next;
}
