import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSwipeVisualDragPx,
  resolveSwipeNavigationTarget,
  shouldCommitPageSwipe,
} from './pageSwipe.ts';

test('resolveSwipeNavigationTarget moves across primary tabs and handles subpage back swipes', () => {
  assert.deepEqual(
    resolveSwipeNavigationTarget({ activeSection: 'home', deltaStep: 1 }),
    { kind: 'section', nextSection: 'library', direction: 1 }
  );
  assert.equal(resolveSwipeNavigationTarget({ activeSection: 'home', deltaStep: -1 }), null);

  assert.deepEqual(
    resolveSwipeNavigationTarget({ activeSection: 'library', deltaStep: -1 }),
    { kind: 'section', nextSection: 'home', direction: -1 }
  );
  assert.deepEqual(
    resolveSwipeNavigationTarget({ activeSection: 'library', deltaStep: 1 }),
    { kind: 'section', nextSection: 'search', direction: 1 }
  );
  assert.deepEqual(
    resolveSwipeNavigationTarget({ activeSection: 'settings', settingsSubPage: 'playback', deltaStep: -1 }),
    { kind: 'settings-hub', direction: -1 }
  );
  assert.deepEqual(
    resolveSwipeNavigationTarget({
      activeSection: 'equalizer',
      lastSubReturnSection: 'home',
      deltaStep: -1,
    }),
    { kind: 'section', nextSection: 'home', direction: -1 }
  );
  assert.equal(
    resolveSwipeNavigationTarget({ activeSection: 'playing', deltaStep: 1 }),
    null
  );
});

test('computeSwipeVisualDragPx applies edge resistance when blocked and live tab offset when allowed', () => {
  const blocked = computeSwipeVisualDragPx({
    rawDx: 100,
    viewportWidth: 390,
    canGoRightSwipeBack: false,
    canGoLeftSwipeForward: true,
  });
  assert.equal(blocked.tabOffset, 0);
  assert.ok(blocked.visualPx > 0 && blocked.visualPx < 25);

  const forward = computeSwipeVisualDragPx({
    rawDx: -195,
    viewportWidth: 390,
    canGoRightSwipeBack: false,
    canGoLeftSwipeForward: true,
  });
  assert.equal(forward.tabOffset, 0.5);
  assert.ok(forward.visualPx < -80);
});

test('shouldCommitPageSwipe honors distance threshold and fast flick velocity', () => {
  assert.equal(shouldCommitPageSwipe({ dx: 18, durationMs: 30, viewportWidth: 390 }), false);
  assert.equal(shouldCommitPageSwipe({ dx: -40, durationMs: 65, viewportWidth: 390 }), true);
  assert.equal(shouldCommitPageSwipe({ dx: -90, durationMs: 500, viewportWidth: 390 }), true);
});
