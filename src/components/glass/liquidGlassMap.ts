/**
 * Pure math utilities for Apple iOS 26 / iOS 27 Liquid Glass SDF capsule refraction.
 * Generates pixel-accurate displacement maps where:
 *  - Curved bezel edges (top, bottom, left/right semicircular caps) strongly bend & smear
 *    passing content using a convex Snell-like normal profile.
 *  - The flat interior applies subtle vertical dome curvature while keeping text crisp.
 */

export interface CapsuleDisplacementOptions {
  width: number;
  height: number;
  /** Width of the strong curved optical bevel inward from the outer edge (in map pixels). */
  bevelPx?: number;
  /** Continuous convex water-lens dome refraction across the entire capsule (0..0.6). */
  centerDome?: number;
  /** Subtle full-capsule water-surface ripple wave across width and height (0..0.25). */
  rippleAmp?: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function symmetricRoundDelta(val: number): number {
  const absRounded = Math.round(Math.abs(val));
  return val < 0 ? -absRounded : absRounded;
}

/**
 * Generates an RGBA displacement buffer (R = X offset, G = Y offset, B = 128, A = 255).
 * Neutral zero-displacement encodes as (128, 128).
 * Negative vector pulls samples from inward toward the center, creating a full-body
 * iOS Liquid Glass water lens that refracts across the entire capsule as well as the rims.
 */
export function buildCapsuleDisplacementPixels({
  width,
  height,
  bevelPx = 22,
  centerDome = 0.14,
  rippleAmp = 0,
}: CapsuleDisplacementOptions): Uint8ClampedArray {
  const w = Math.max(2, Math.round(width));
  const h = Math.max(2, Math.round(height));
  const data = new Uint8ClampedArray(w * h * 4);

  const radius = Math.min(w, h) * 0.5;
  const maxBevel = clamp(bevelPx, 2, radius * 0.96);
  const spineLeft = radius;
  const spineRight = Math.max(radius, w - radius);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const halfW = Math.max(1, w * 0.5);
  const activeRipple = centerDome > 0 ? clamp(rippleAmp, 0, 0.28) : 0;

  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    const dyNorm = (py - cy) / Math.max(1, radius);
    const domeY = -dyNorm * (0.62 + 0.38 * Math.abs(dyNorm)) * centerDome;
    const sinY = Math.sin(dyNorm * Math.PI * 0.85);
    const rippleYEnvelope = 1 - 0.32 * dyNorm * dyNorm;

    for (let x = 0; x < w; x++) {
      const px = x + 0.5;

      // Closest point on the capsule's central spine segment
      const sx = clamp(px, spineLeft, spineRight);
      const dx = px - sx;
      const dy = py - cy;
      const dist = Math.hypot(dx, dy);

      // Outward unit normal from capsule spine to rim
      const nx = dist > 1e-4 ? dx / dist : 0;
      const ny = dist > 1e-4 ? dy / dist : py < cy ? -1 : 1;

      // Distance inward from outer rim (>= 0 inside the capsule)
      const depth = radius - dist;

      // Full-width gentle horizontal lens + multi-lobe water ripple (odd-symmetric in X, even in Y)
      const hx = clamp((px - cx) / halfW, -1, 1);
      const domeX = -hx * (0.48 + 0.34 * Math.abs(hx)) * (centerDome * 0.62);
      const waveVx = -Math.sin(hx * Math.PI * 2.0) * rippleYEnvelope * activeRipple * 0.18;
      const waveVy = -sinY * (0.62 + 0.38 * Math.cos(hx * Math.PI * 3.0)) * activeRipple;

      let vx = domeX + waveVx;
      let vy = domeY + waveVy;

      if (depth <= maxBevel) {
        // Clamp depth to 0 outside the pill so edges never pull blank pixels
        const clampedDepth = Math.max(0, depth);
        // t = 0 at bevel boundary, 1 right at the curved rim
        const t = 1 - clampedDepth / maxBevel;
        // Smooth broad optical meniscus profile so refraction carries smoothly into the body
        const smoothT = t * t * (3 - 2 * t);
        const rimCurve = smoothT * (0.48 + 0.52 * t);
        vx = -nx * rimCurve + vx * (1 - smoothT * 0.65);
        vy = -ny * rimCurve + vy * (1 - smoothT * 0.45);
      }

      const idx = (y * w + x) * 4;
      data[idx] = clamp(128 + symmetricRoundDelta(vx * 127), 0, 255);
      data[idx + 1] = clamp(128 + symmetricRoundDelta(vy * 127), 0, 255);
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  return data;
}

const dataUrlCache = new Map<string, string>();

/**
 * Browser-side memoized PNG data URL generator for SVG <feImage>.
 * Using raster PNG inside <feImage> is dramatically more reliable and faster
 * across Chromium & Android System WebView than SVG mix-blend-mode data URLs.
 */
export function createCapsuleDisplacementDataUrl(options: CapsuleDisplacementOptions): string {
  if (typeof document === 'undefined') return '';
  const w = Math.max(2, Math.round(options.width));
  const h = Math.max(2, Math.round(options.height));
  const bevel = options.bevelPx ?? 22;
  const dome = options.centerDome ?? 0.14;
  const ripple = options.rippleAmp ?? 0;
  const key = `${w}x${h}:${bevel}:${dome}:${ripple}`;
  const cached = dataUrlCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const pixels = buildCapsuleDisplacementPixels({
    width: w,
    height: h,
    bevelPx: bevel,
    centerDome: dome,
    rippleAmp: ripple,
  });
  const imgData = new ImageData(new Uint8ClampedArray(pixels), w, h);
  ctx.putImageData(imgData, 0, 0);
  const url = canvas.toDataURL('image/png');
  dataUrlCache.set(key, url);
  return url;
}

/**
 * Detects whether the current browser engine supports SVG url(#id) inside backdrop-filter.
 * True on Chromium / Chrome / Edge / Android System WebView; false on Safari / Firefox.
 */
export function supportsSvgBackdropFilterUrl(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isChromium = /Chrome\/|Chromium\/|Edg\/|wv\)|Android.*Chrome/i.test(ua);
  const isFirefox = /Firefox\//i.test(ua);
  const isIosWebkitOnly = /iP(hone|ad|od)/i.test(ua) && !/CriOS|EdgiOS/i.test(ua);
  if (isFirefox || isIosWebkitOnly) return false;
  return isChromium;
}
