export interface ArtworkPalette {
  primary: string;
  secondary: string;
  tertiary: string;
}

const paletteCache = new Map<string, ArtworkPalette>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));

  if (sn === 0) {
    const v = clampByte(ln * 255);
    return rgbToHex(v, v, v);
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return rgbToHex(
    hue2rgb(p, q, hn + 1 / 3) * 255,
    hue2rgb(p, q, hn) * 255,
    hue2rgb(p, q, hn - 1 / 3) * 255
  );
}

function hashSeedHue(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function ensureReadableAccentHex(
  hex: string,
  mode: 'light' | 'dark' | 'amoled'
): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const sat = hsl.s < 0.22 ? Math.max(0.38, hsl.s * 1.6) : Math.min(0.92, Math.max(0.48, hsl.s));
  const lum =
    mode === 'light'
      ? Math.max(0.30, Math.min(0.45, hsl.l))
      : Math.max(0.60, Math.min(0.75, hsl.l));
  return hslToHex(hsl.h, sat, lum);
}

export function liftLightMeshHex(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const sat = hsl.s < 0.2 ? Math.max(0.42, hsl.s * 1.8) : Math.min(0.84, Math.max(0.50, hsl.s));
  const lum = Math.max(0.64, Math.min(0.78, hsl.l + 0.14));
  return hslToHex(hsl.h, sat, lum);
}

export function deriveHarmonicPalette(baseHex: string, seedKey?: string): ArtworkPalette {
  const rgb = hexToRgb(baseHex);
  const seedHue = seedKey ? hashSeedHue(seedKey) : null;
  const baseHsl = rgb
    ? rgbToHsl(rgb.r, rgb.g, rgb.b)
    : { h: seedHue ?? 215, s: 0.72, l: 0.56 };

  // When tracks share the default #f59e0b placeholder and have a unique seedKey, rotate smoothly
  const isPlaceholderAmber = baseHex.toLowerCase() === '#f59e0b' && seedHue !== null;
  const primaryHue = isPlaceholderAmber ? seedHue : baseHsl.h;
  const sat = Math.max(0.55, Math.min(0.88, baseHsl.s || 0.72));
  const lum = Math.max(0.48, Math.min(0.66, baseHsl.l || 0.56));

  return {
    primary: hslToHex(primaryHue, sat, lum),
    secondary: hslToHex(primaryHue + 52, Math.min(0.9, sat * 0.96), Math.max(0.48, lum - 0.02)),
    tertiary: hslToHex(primaryHue - 48, Math.min(0.86, sat * 0.9), Math.min(0.70, lum + 0.06)),
  };
}

function boostVibrancy(r: number, g: number, b: number): string {
  const hsl = rgbToHsl(r, g, b);
  const sat = hsl.s < 0.25 ? Math.max(0.45, hsl.s * 1.8) : Math.min(0.92, Math.max(0.50, hsl.s * 1.15));
  const lum = Math.max(0.48, Math.min(0.68, hsl.l));
  return hslToHex(hsl.h, sat, lum);
}

export async function extractArtworkPalette(
  artUrl: string | null | undefined,
  fallbackHex: string,
  seedKey?: string
): Promise<ArtworkPalette> {
  const fallback = deriveHarmonicPalette(fallbackHex, seedKey);
  if (!artUrl || typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }

  const cacheKey = `${artUrl}::${fallbackHex}`;
  const cached = paletteCache.get(cacheKey);
  if (cached) return cached;

  try {
    const palette = await new Promise<ArtworkPalette>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => resolve(fallback), 1600);

      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          const size = 24;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(fallback);
            return;
          }
          ctx.drawImage(img, 0, 0, size, size);
          const data = ctx.getImageData(0, 0, size, size).data;

          // Bin colors into 12 hue buckets + measure overall chromatic richness
          const buckets: Array<{ weight: number; rSum: number; gSum: number; bSum: number }> =
            Array.from({ length: 12 }, () => ({ weight: 0, rSum: 0, gSum: 0, bSum: 0 }));
          let validPixels = 0;
          let chromaticPixels = 0;
          let satSum = 0;

          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 120) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const { h, s, l } = rgbToHsl(r, g, b);
            // Skip near-black and near-white background pixels unless saturated
            if ((l < 0.08 || l > 0.93) && s < 0.25) continue;
            validPixels++;
            satSum += s;
            if (s >= 0.16) chromaticPixels++;
            const bucketIdx = Math.floor(((h % 360) / 360) * 12) % 12;
            const weight = (s < 0.12 ? 0.05 : 0.25 + s * 2.0) + (1 - Math.abs(l - 0.5)) * 0.45;
            buckets[bucketIdx].weight += weight;
            buckets[bucketIdx].rSum += r * weight;
            buckets[bucketIdx].gSum += g * weight;
            buckets[bucketIdx].bSum += b * weight;
          }

          const avgSat = validPixels > 0 ? satSum / validPixels : 0;
          const chromaticRatio = validPixels > 0 ? chromaticPixels / validPixels : 0;
          // Pure B&W / grayscale album art (like monochrome photography): avoid magnifying JPEG compression tints
          if (validPixels > 0 && avgSat < 0.11 && chromaticRatio < 0.14) {
            const monoFallback = deriveHarmonicPalette(fallbackHex, seedKey || artUrl);
            resolve(monoFallback);
            return;
          }

          const ranked = buckets
            .map((b, idx) => ({
              idx,
              weight: b.weight,
              hex:
                b.weight > 0
                  ? boostVibrancy(b.rSum / b.weight, b.gSum / b.weight, b.bSum / b.weight)
                  : null,
            }))
            .filter((x): x is { idx: number; weight: number; hex: string } => Boolean(x.hex))
            .sort((a, b) => b.weight - a.weight);

          if (ranked.length === 0) {
            resolve(fallback);
            return;
          }

          const primary = ranked[0].hex;
          const minSecondaryWeight = ranked[0].weight * 0.18;
          // Pick secondary only if meaningfully present in the cover, else derive harmonic complement
          const secCandidate =
            ranked.find((r) => {
              if (r.weight < minSecondaryWeight) return false;
              const dist = Math.abs(r.idx - ranked[0].idx);
              return Math.min(dist, 12 - dist) >= 2;
            }) ?? ranked.find((r) => r.hex !== primary && r.weight >= minSecondaryWeight);
          const tertCandidate =
            ranked.find(
              (r) =>
                r.weight >= minSecondaryWeight * 0.8 &&
                r.hex !== primary &&
                (!secCandidate || r.hex !== secCandidate.hex)
            );

          const harmonic = deriveHarmonicPalette(primary);
          resolve({
            primary,
            secondary: secCandidate?.hex ?? harmonic.secondary,
            tertiary: tertCandidate?.hex ?? harmonic.tertiary,
          });
        } catch {
          resolve(fallback);
        }
      };

      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(fallback);
      };

      img.src = artUrl;
    });

    paletteCache.set(cacheKey, palette);
    return palette;
  } catch {
    return fallback;
  }
}
