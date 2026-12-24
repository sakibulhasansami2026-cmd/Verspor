import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCapsuleDisplacementPixels } from './liquidGlassMap';

function sampleRG(buf: Uint8ClampedArray, w: number, x: number, y: number) {
  const idx = (y * w + x) * 4;
  return { r: buf[idx], g: buf[idx + 1], b: buf[idx + 2], a: buf[idx + 3] };
}

test('capsule displacement buffer has exact RGBA byte length and opaque alpha', () => {
  const w = 160;
  const h = 40;
  const buf = buildCapsuleDisplacementPixels({ width: w, height: h, bevelPx: 14, centerDome: 0.1 });
  assert.equal(buf.length, w * h * 4);
  const mid = sampleRG(buf, w, 80, 20);
  assert.equal(mid.a, 255);
  assert.equal(mid.b, 128);
});

test('capsule center is neutral zero-displacement when centerDome is 0', () => {
  const w = 160;
  const h = 40;
  const buf = buildCapsuleDisplacementPixels({ width: w, height: h, bevelPx: 12, centerDome: 0 });
  const mid = sampleRG(buf, w, 80, 20);
  assert.equal(mid.r, 128);
  assert.equal(mid.g, 128);
});

test('left/right and top/bottom curved rims refract symmetrically inward', () => {
  const w = 180;
  const h = 60;
  const buf = buildCapsuleDisplacementPixels({ width: w, height: h, bevelPx: 20, centerDome: 0.12 });

  const leftEdge = sampleRG(buf, w, 2, 30);
  const rightEdge = sampleRG(buf, w, w - 3, 30);
  // Left edge pulls inward (+X -> R > 128), right edge pulls inward (-X -> R < 128)
  assert.ok(leftEdge.r > 180, `expected left rim R > 180, got ${leftEdge.r}`);
  assert.ok(rightEdge.r < 76, `expected right rim R < 76, got ${rightEdge.r}`);
  assert.equal(leftEdge.r + rightEdge.r, 256);

  const topEdge = sampleRG(buf, w, 90, 2);
  const bottomEdge = sampleRG(buf, w, 90, h - 3);
  assert.ok(topEdge.g > 180, `expected top rim G > 180, got ${topEdge.g}`);
  assert.ok(bottomEdge.g < 76, `expected bottom rim G < 76, got ${bottomEdge.g}`);
  assert.equal(topEdge.g + bottomEdge.g, 256);
});

test('rim displacement is strictly stronger than interior center displacement', () => {
  const w = 200;
  const h = 62;
  const buf = buildCapsuleDisplacementPixels({ width: w, height: h, bevelPx: 22, centerDome: 0.14 });
  const topRim = sampleRG(buf, w, 100, 1);
  const mid = sampleRG(buf, w, 100, 31);
  assert.ok(Math.abs(topRim.g - 128) > Math.abs(mid.g - 128) + 40);
});

test('full-body dock water lens refracts across interior upper/lower halves with exact symmetry', () => {
  const w = 400;
  const h = 62;
  const buf = buildCapsuleDisplacementPixels({
    width: w,
    height: h,
    bevelPx: 29,
    centerDome: 0.36,
    rippleAmp: 0.14,
  });

  const upperQuarter = sampleRG(buf, w, 140, 16);
  const lowerQuarter = sampleRG(buf, w, 140, h - 17);
  assert.ok(Math.abs(upperQuarter.g - 128) >= 12, `expected active interior Y refraction, got ${upperQuarter.g}`);
  assert.equal(upperQuarter.g + lowerQuarter.g, 256);

  const leftBody = sampleRG(buf, w, 90, 22);
  const rightBody = sampleRG(buf, w, w - 91, 22);
  assert.ok(Math.abs(leftBody.r - 128) >= 4, `expected active interior X refraction, got ${leftBody.r}`);
  assert.equal(leftBody.r + rightBody.r, 256);
});
