export interface DockScrollState {
  collapsed: boolean;
  lastScrollY: number;
  manualExpandedAtScrollY: number | null;
}

export const INITIAL_DOCK_SCROLL_STATE: DockScrollState = {
  collapsed: false,
  lastScrollY: 0,
  manualExpandedAtScrollY: null,
};

/**
 * Computes the next scroll-responsive state for the iOS 26/27 Liquid Glass bottom dock:
 * - Near top of page (<= 24px): always expanded (full 4-tab pill).
 * - Scrolling down (> 44px): collapses into the compact two-circle dock (Active Tab + Search).
 * - Clicking the collapsed active circle sets `manualExpandedAtScrollY` to open the full bar.
 * - Any subsequent scroll (>= 18px away from where it was opened) collapses it right back.
 */
export function stepDockScrollState(prev: DockScrollState, rawScrollY: number): DockScrollState {
  const scrollY = Math.max(0, Number.isFinite(rawScrollY) ? rawScrollY : 0);

  if (scrollY <= 24) {
    if (!prev.collapsed && prev.manualExpandedAtScrollY === null && prev.lastScrollY === scrollY) {
      return prev;
    }
    return {
      collapsed: false,
      lastScrollY: scrollY,
      manualExpandedAtScrollY: null,
    };
  }

  const delta = scrollY - prev.lastScrollY;
  if (Math.abs(delta) < 3) {
    return prev;
  }

  if (prev.manualExpandedAtScrollY !== null) {
    if (Math.abs(scrollY - prev.manualExpandedAtScrollY) >= 18) {
      return {
        collapsed: true,
        lastScrollY: scrollY,
        manualExpandedAtScrollY: null,
      };
    }
    return {
      collapsed: false,
      lastScrollY: scrollY,
      manualExpandedAtScrollY: prev.manualExpandedAtScrollY,
    };
  }

  if (!prev.collapsed && delta > 0 && scrollY > 44) {
    return {
      collapsed: true,
      lastScrollY: scrollY,
      manualExpandedAtScrollY: null,
    };
  }

  return {
    collapsed: prev.collapsed,
    lastScrollY: scrollY,
    manualExpandedAtScrollY: null,
  };
}

/**
 * Opens the full 4-tab Liquid Glass bar when the user taps the collapsed Home/Active circle.
 */
export function expandDockFromCollapsedTap(rawScrollY: number): DockScrollState {
  const scrollY = Math.max(0, Number.isFinite(rawScrollY) ? rawScrollY : 0);
  return {
    collapsed: false,
    lastScrollY: scrollY,
    manualExpandedAtScrollY: scrollY > 24 ? scrollY : null,
  };
}
