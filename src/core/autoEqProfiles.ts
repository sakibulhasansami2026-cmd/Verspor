import type { ParametricBand } from './types';

export type AutoEqCategory = 'IEM' | 'Over-Ear' | 'TWS';

export interface AutoEqProfile {
  id: string;
  brand: string;
  model: string;
  category: AutoEqCategory;
  targetCurve: 'Harman 2019' | 'Harman Over-Ear 2018' | 'IEF Neutral';
  preampDb: number;
  notes: string;
  bands: Omit<ParametricBand, 'id'>[];
}

export const AUTO_EQ_PROFILES: AutoEqProfile[] = [
  {
    id: 'sony-wh-1000xm5',
    brand: 'Sony',
    model: 'WH-1000XM5',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -5.2,
    notes: 'Tames bloated 125 Hz mid-bass warmth and restores vocal clarity.',
    bands: [
      { freqHz: 32, gainDb: -2.4, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 115, gainDb: -4.8, q: 0.9, type: 'peaking', enabled: true },
      { freqHz: 260, gainDb: -2.1, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 1400, gainDb: 1.8, q: 1.4, type: 'peaking', enabled: true },
      { freqHz: 3100, gainDb: 4.2, q: 1.6, type: 'peaking', enabled: true },
      { freqHz: 6200, gainDb: 2.5, q: 2.1, type: 'peaking', enabled: true },
      { freqHz: 10500, gainDb: 3.1, q: 0.9, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'sony-wf-1000xm5',
    brand: 'Sony',
    model: 'WF-1000XM5',
    category: 'TWS',
    targetCurve: 'Harman 2019',
    preampDb: -4.4,
    notes: 'Lifts upper-mid presence and smooths treble roll-off.',
    bands: [
      { freqHz: 40, gainDb: -1.5, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 210, gainDb: -2.6, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 1800, gainDb: 1.9, q: 1.5, type: 'peaking', enabled: true },
      { freqHz: 3400, gainDb: 3.8, q: 1.8, type: 'peaking', enabled: true },
      { freqHz: 7800, gainDb: 2.4, q: 1.3, type: 'peaking', enabled: true },
      { freqHz: 12000, gainDb: 3.2, q: 0.8, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'sennheiser-hd600',
    brand: 'Sennheiser',
    model: 'HD 600',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -5.6,
    notes: 'Adds authoritative sub-bass extension while taming 3 kHz shout.',
    bands: [
      { freqHz: 60, gainDb: 5.2, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 130, gainDb: -1.4, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 1100, gainDb: 1.2, q: 1.5, type: 'peaking', enabled: true },
      { freqHz: 3200, gainDb: -2.8, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 5600, gainDb: 1.5, q: 1.8, type: 'peaking', enabled: true },
      { freqHz: 11000, gainDb: 2.2, q: 0.9, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'sennheiser-hd650',
    brand: 'Sennheiser',
    model: 'HD 650 / HD 6XX',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -5.8,
    notes: 'Sub-bass shelf + upper treble lift to open up classic Sennheiser veil.',
    bands: [
      { freqHz: 65, gainDb: 5.5, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 220, gainDb: -2.2, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 1850, gainDb: 1.6, q: 1.6, type: 'peaking', enabled: true },
      { freqHz: 3400, gainDb: 2.1, q: 1.8, type: 'peaking', enabled: true },
      { freqHz: 7500, gainDb: 2.8, q: 1.4, type: 'peaking', enabled: true },
      { freqHz: 12000, gainDb: 2.6, q: 0.8, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'sennheiser-ie200',
    brand: 'Sennheiser',
    model: 'IE 200',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -3.6,
    notes: 'Tightens sub-bass punch and tames 7 kHz brightness.',
    bands: [
      { freqHz: 55, gainDb: 2.8, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 180, gainDb: -1.4, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 2700, gainDb: 2.4, q: 1.7, type: 'peaking', enabled: true },
      { freqHz: 6800, gainDb: -3.1, q: 2.8, type: 'peaking', enabled: true },
      { freqHz: 11500, gainDb: 1.4, q: 0.9, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'moondrop-chu-ii',
    brand: 'Moondrop',
    model: 'Chu II',
    category: 'IEM',
    targetCurve: 'IEF Neutral',
    preampDb: -2.8,
    notes: 'Balances V-shape energy for studio-neutral vocals and smooth cymbals.',
    bands: [
      { freqHz: 85, gainDb: -1.6, q: 0.9, type: 'lowshelf', enabled: true },
      { freqHz: 420, gainDb: 1.3, q: 1.3, type: 'peaking', enabled: true },
      { freqHz: 2400, gainDb: 1.9, q: 1.8, type: 'peaking', enabled: true },
      { freqHz: 5200, gainDb: -2.4, q: 2.4, type: 'peaking', enabled: true },
      { freqHz: 8500, gainDb: -1.8, q: 2.5, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'moondrop-blessing-3',
    brand: 'Moondrop',
    model: 'Blessing 3',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -4.2,
    notes: 'Adds richer sub-bass weight without touching crystalline midrange.',
    bands: [
      { freqHz: 70, gainDb: 3.8, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 240, gainDb: 1.1, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 3000, gainDb: -1.8, q: 2.1, type: 'peaking', enabled: true },
      { freqHz: 5800, gainDb: -1.5, q: 2.4, type: 'peaking', enabled: true },
      { freqHz: 11000, gainDb: 1.2, q: 0.85, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'moondrop-aria-2',
    brand: 'Moondrop',
    model: 'Aria 2',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -3.2,
    notes: 'Refines upper midrange glare and adds crisp micro-detail.',
    bands: [
      { freqHz: 55, gainDb: 2.1, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 350, gainDb: -1.1, q: 1.3, type: 'peaking', enabled: true },
      { freqHz: 2900, gainDb: -1.9, q: 2.0, type: 'peaking', enabled: true },
      { freqHz: 7500, gainDb: 1.8, q: 1.6, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'kz-zsn-pro-x',
    brand: 'KZ',
    model: 'ZSN Pro X',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -4.8,
    notes: 'Tames piercing 2.5–6 kHz BA treble spike and tightens mid-bass.',
    bands: [
      { freqHz: 90, gainDb: -2.2, q: 0.8, type: 'lowshelf', enabled: true },
      { freqHz: 600, gainDb: 2.1, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 2500, gainDb: -3.4, q: 1.9, type: 'peaking', enabled: true },
      { freqHz: 5400, gainDb: -4.6, q: 2.5, type: 'peaking', enabled: true },
      { freqHz: 9500, gainDb: -2.5, q: 1.8, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'kz-castor-bass',
    brand: 'KZ',
    model: 'Castor (Harman / Bass)',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -3.8,
    notes: 'Keeps deep sub-bass slam while cleaning lower-mid bleed.',
    bands: [
      { freqHz: 45, gainDb: 1.5, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 190, gainDb: -3.0, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 1500, gainDb: 1.4, q: 1.4, type: 'peaking', enabled: true },
      { freqHz: 4800, gainDb: -2.2, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 11000, gainDb: 1.8, q: 0.85, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: '7hz-salnotes-zero',
    brand: '7Hz',
    model: 'Salnotes Zero',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -3.5,
    notes: 'Adds gentle sub-bass warmth to neutral dynamic driver tuning.',
    bands: [
      { freqHz: 75, gainDb: 3.1, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 320, gainDb: 0.9, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 3200, gainDb: -1.7, q: 2.1, type: 'peaking', enabled: true },
      { freqHz: 8200, gainDb: -1.5, q: 2.4, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'truthear-zero-red',
    brand: 'Truthear',
    model: 'x Crinacle ZERO:RED',
    category: 'IEM',
    targetCurve: 'Harman 2019',
    preampDb: -3.0,
    notes: 'Preserves effortless sub-bass while lifting air above 10 kHz.',
    bands: [
      { freqHz: 55, gainDb: 1.8, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 250, gainDb: 0.8, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 3000, gainDb: 1.4, q: 1.6, type: 'peaking', enabled: true },
      { freqHz: 6200, gainDb: -1.4, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 12000, gainDb: 2.4, q: 0.8, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'tangzu-waner',
    brand: 'Tangzu',
    model: "Wan'er S.G",
    category: 'IEM',
    targetCurve: 'IEF Neutral',
    preampDb: -2.6,
    notes: 'Tightens mid-bass slightly and adds clean upper-treble sparkle.',
    bands: [
      { freqHz: 140, gainDb: -1.8, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 950, gainDb: 1.1, q: 1.3, type: 'peaking', enabled: true },
      { freqHz: 4300, gainDb: -1.6, q: 2.0, type: 'peaking', enabled: true },
      { freqHz: 10500, gainDb: 2.2, q: 0.85, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'apple-airpods-pro-2',
    brand: 'Apple',
    model: 'AirPods Pro 2',
    category: 'TWS',
    targetCurve: 'Harman 2019',
    preampDb: -3.4,
    notes: 'Subtle sub-bass lift and 3 kHz vocal articulation boost.',
    bands: [
      { freqHz: 50, gainDb: 2.2, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 180, gainDb: -1.5, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 2800, gainDb: 2.6, q: 1.6, type: 'peaking', enabled: true },
      { freqHz: 6400, gainDb: -1.6, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 11500, gainDb: 1.9, q: 0.85, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'samsung-buds2-pro',
    brand: 'Samsung',
    model: 'Galaxy Buds2 Pro',
    category: 'TWS',
    targetCurve: 'Harman 2019',
    preampDb: -3.5,
    notes: 'Smooths 6–8 kHz sibilance while keeping tight Samsung Harman bass.',
    bands: [
      { freqHz: 120, gainDb: -1.4, q: 1.0, type: 'peaking', enabled: true },
      { freqHz: 1600, gainDb: 1.2, q: 1.4, type: 'peaking', enabled: true },
      { freqHz: 5900, gainDb: -2.9, q: 2.3, type: 'peaking', enabled: true },
      { freqHz: 8400, gainDb: -2.4, q: 2.5, type: 'peaking', enabled: true },
      { freqHz: 12500, gainDb: 2.0, q: 0.9, type: 'highshelf', enabled: true },
    ],
  },
  {
    id: 'ath-m50x',
    brand: 'Audio-Technica',
    model: 'ATH-M50x',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -4.1,
    notes: 'Recovers recessed midrange and tames harsh 4.5–9 kHz studio glare.',
    bands: [
      { freqHz: 125, gainDb: -2.5, q: 1.0, type: 'peaking', enabled: true },
      { freqHz: 480, gainDb: 2.2, q: 1.2, type: 'peaking', enabled: true },
      { freqHz: 1750, gainDb: 2.6, q: 1.5, type: 'peaking', enabled: true },
      { freqHz: 4600, gainDb: -3.1, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 9400, gainDb: -2.2, q: 1.9, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'beyerdynamic-dt770-80',
    brand: 'Beyerdynamic',
    model: 'DT 770 Pro (80Ω)',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -4.5,
    notes: 'Eliminates famous 8.5 kHz Beyer peak and warms up vocals.',
    bands: [
      { freqHz: 45, gainDb: 2.4, q: 0.71, type: 'lowshelf', enabled: true },
      { freqHz: 210, gainDb: -2.1, q: 1.1, type: 'peaking', enabled: true },
      { freqHz: 1300, gainDb: 2.0, q: 1.4, type: 'peaking', enabled: true },
      { freqHz: 3900, gainDb: 2.5, q: 1.9, type: 'peaking', enabled: true },
      { freqHz: 8400, gainDb: -5.4, q: 2.6, type: 'peaking', enabled: true },
    ],
  },
  {
    id: 'hifiman-sundara',
    brand: 'HiFiMAN',
    model: 'Sundara (2020)',
    category: 'Over-Ear',
    targetCurve: 'Harman Over-Ear 2018',
    preampDb: -5.4,
    notes: 'Unleashes deep planar sub-bass and smooths 2 kHz planar dip.',
    bands: [
      { freqHz: 55, gainDb: 4.8, q: 0.7, type: 'lowshelf', enabled: true },
      { freqHz: 2100, gainDb: 2.8, q: 1.6, type: 'peaking', enabled: true },
      { freqHz: 6300, gainDb: -2.1, q: 2.2, type: 'peaking', enabled: true },
      { freqHz: 9800, gainDb: -1.8, q: 2.4, type: 'peaking', enabled: true },
    ],
  },
];

export function buildAutoEqParametricBands(profile: AutoEqProfile): ParametricBand[] {
  return profile.bands.map((b, idx) => ({
    ...b,
    id: `autoeq-${profile.id}-${idx + 1}`,
  }));
}

export function filterAutoEqProfiles(
  query: string,
  category: AutoEqCategory | 'ALL' = 'ALL'
): AutoEqProfile[] {
  const q = query.trim().toLowerCase();
  return AUTO_EQ_PROFILES.filter((p) => {
    if (category !== 'ALL' && p.category !== category) return false;
    if (!q) return true;
    return `${p.brand} ${p.model} ${p.category} ${p.targetCurve}`.toLowerCase().includes(q);
  });
}

export function parseAutoEqParametricTxt(
  rawText: string
): { preampDb: number; bands: ParametricBand[] } | null {
  const lines = rawText.split(/\r?\n/);
  let preampDb = 0;
  const bands: ParametricBand[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const preampMatch = line.match(/^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
    if (preampMatch) {
      preampDb = Math.max(-12, Math.min(6, Number(preampMatch[1]) || 0));
      continue;
    }

    const filterMatch = line.match(
      /^Filter\s+\d+:\s*(ON|OFF)\s+(PK|LS|LSC|HS|HSC|HP|LP)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB\s+Q\s+(\d+(?:\.\d+)?)/i
    );
    if (filterMatch) {
      const enabled = filterMatch[1].toUpperCase() === 'ON';
      const rawType = filterMatch[2].toUpperCase();
      const freqHz = Math.max(20, Math.min(20000, Number(filterMatch[3]) || 1000));
      const gainDb = Math.max(-15, Math.min(15, Number(filterMatch[4]) || 0));
      const q = Math.max(0.3, Math.min(12, Number(filterMatch[5]) || 1.0));
      const type: ParametricBand['type'] =
        rawType === 'LS' || rawType === 'LSC'
          ? 'lowshelf'
          : rawType === 'HS' || rawType === 'HSC'
          ? 'highshelf'
          : rawType === 'HP'
          ? 'highpass'
          : rawType === 'LP'
          ? 'lowpass'
          : 'peaking';
      bands.push({
        id: `peq-import-${bands.length + 1}`,
        freqHz,
        gainDb,
        q,
        type,
        enabled,
      });
    }
  }

  if (bands.length === 0) return null;
  return { preampDb, bands: bands.slice(0, 12) };
}
