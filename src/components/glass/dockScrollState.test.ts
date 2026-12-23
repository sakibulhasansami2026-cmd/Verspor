import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_DOCK_SCROLL_STATE,
  expandDockFromCollapsedTap,
  stepDockScrollState,
} from './dockScrollState';

test('dock stays expanded near top and collapses into two circles when scrolling down past 44px', () => {
  let state = INITIAL_DOCK_SCROLL_STATE;
  state = stepDockScrollState(state, 18);
  assert.equal(state.collapsed, false);

  state = stepDockScrollState(state, 36);
  assert.equal(state.collapsed, false);

  state = stepDockScrollState(state, 72);
  assert.equal(state.collapsed, true);
  assert.equal(state.manualExpandedAtScrollY, null);
});

test('tapping collapsed active circle opens full bar, and scrolling again collapses it back', () => {
  let state = stepDockScrollState(INITIAL_DOCK_SCROLL_STATE, 220);
  assert.equal(state.collapsed, true);

  // Tap Home circle while scrolled at 220px -> expands full bar
  state = expandDockFromCollapsedTap(220);
  assert.equal(state.collapsed, false);
  assert.equal(state.manualExpandedAtScrollY, 220);

  // Tiny 4px scroll jitter should NOT prematurely collapse it
  state = stepDockScrollState(state, 224);
  assert.equal(state.collapsed, false);

  // Scrolling >= 18px collapses it right back into the two circles (either down or up while below 24px)
  state = stepDockScrollState(state, 245);
  assert.equal(state.collapsed, true);
  assert.equal(state.manualExpandedAtScrollY, null);

  // Open again at 300px, then scroll up slightly to 275px -> collapses back cleanly
  state = expandDockFromCollapsedTap(300);
  assert.equal(state.collapsed, false);
  state = stepDockScrollState(state, 275);
  assert.equal(state.collapsed, true);
});

test('scrolling back to top (<= 24px) always restores expanded full dock', () => {
  let state = stepDockScrollState(INITIAL_DOCK_SCROLL_STATE, 320);
  assert.equal(state.collapsed, true);

  state = stepDockScrollState(state, 10);
  assert.equal(state.collapsed, false);
  assert.equal(state.manualExpandedAtScrollY, null);
});
