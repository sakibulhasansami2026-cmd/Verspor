import type { AppSection } from './types';

export const PRIMARY_SWIPE_SECTIONS: readonly Extract<
  AppSection,
  'home' | 'library' | 'search' | 'settings'
>[] = ['home', 'library', 'search', 'settings'];

export interface PageSwipeTargetResult {
  kind: 'section' | 'settings-hub';
  nextSection?: AppSection;
  direction: 1 | -1;
}

export function getPrimarySectionIndex(section: AppSection): number {
  return PRIMARY_SWIPE_SECTIONS.indexOf(
    section as (typeof PRIMARY_SWIPE_SECTIONS)[number]
  );
}

/**
 * Resolves what a horizontal page swipe should navigate to:
 * - deltaStep = +1 (swiped left / finger right->left): advance to next primary tab
 * - deltaStep = -1 (swiped right / finger left->right): go back to previous primary tab,
 *   or pop out of settings sub-pages / equalizer / dac back to caller.
 */
export function resolveSwipeNavigationTarget(params: {
  activeSection: AppSection;
  settingsSubPage?: string;
  lastSubReturnSection?: AppSection;
  deltaStep: 1 | -1;
}): PageSwipeTargetResult | null {
  const {
    activeSection,
    settingsSubPage = 'hub',
    lastSubReturnSection = 'home',
    deltaStep,
  } = params;

  if (activeSection === 'playing') return null;

  if (activeSection === 'equalizer' || activeSection === 'dac') {
    if (deltaStep === -1) {
      return {
        kind: 'section',
        nextSection:
          lastSubReturnSection === 'equalizer' || lastSubReturnSection === 'dac'
            ? 'home'
            : lastSubReturnSection,
        direction: -1,
      };
    }
    return null;
  }

  if (activeSection === 'settings' && settingsSubPage !== 'hub' && deltaStep === -1) {
    return {
      kind: 'settings-hub',
      direction: -1,
    };
  }

  const idx = getPrimarySectionIndex(activeSection);
  if (idx < 0) return null;

  const nextIdx = idx + deltaStep;
  if (nextIdx < 0 || nextIdx >= PRIMARY_SWIPE_SECTIONS.length) {
    return null;
  }

  return {
    kind: 'section',
    nextSection: PRIMARY_SWIPE_SECTIONS[nextIdx],
    direction: deltaStep,
  };
}

export function computeSwipeVisualDragPx(params: {
  rawDx: number;
  viewportWidth: number;
  canGoRightSwipeBack: boolean;
  canGoLeftSwipeForward: boolean;
}): { visualPx: number; tabOffset: number } {
  const { rawDx, viewportWidth, canGoRightSwipeBack, canGoLeftSwipeForward } = params;
  const width = Math.max(280, viewportWidth);
  const clamped = Math.max(-width * 0.65, Math.min(width * 0.65, rawDx));

  const movingBack = clamped > 0;
  const allowed = movingBack ? canGoRightSwipeBack : canGoLeftSwipeForward;
  const factor = allowed ? 0.58 : 0.18;
  const visualPx = Number((clamped * factor).toFixed(1));
  const rawTabDelta = -clamped / width;
  const tabOffset = allowed
    ? Math.max(-0.92, Math.min(0.92, Number(rawTabDelta.toFixed(3))))
    : 0;

  return { visualPx, tabOffset };
}

export function shouldCommitPageSwipe(params: {
  dx: number;
  durationMs: number;
  viewportWidth: number;
}): boolean {
  const absDx = Math.abs(params.dx);
  if (absDx < 26) return false;
  const distThreshold = Math.min(96, Math.max(52, params.viewportWidth * 0.18));
  if (absDx >= distThreshold) return true;
  const safeMs = Math.max(16, params.durationMs);
  const velocityPxPerMs = absDx / safeMs;
  return velocityPxPerMs >= 0.42 && absDx >= 30;
}

export function shouldBlockPageSwipe(
  target: HTMLElement | null,
  boundaryEl: HTMLElement | null
): boolean {
  if (!target) return true;
  if (
    target.closest(
      'input, textarea, select, option, [role="slider"], [data-no-swipe], [role="dialog"], [aria-modal="true"], canvas'
    )
  ) {
    return true;
  }

  let cursor: HTMLElement | null = target;
  while (cursor && cursor !== boundaryEl) {
    if (cursor.scrollWidth > cursor.clientWidth + 4) {
      const overflowX =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? window.getComputedStyle(cursor).overflowX
          : '';
      if (
        overflowX === 'auto' ||
        overflowX === 'scroll' ||
        cursor.classList.contains('overflow-x-auto') ||
        cursor.classList.contains('overflow-x-scroll')
      ) {
        return true;
      }
    }
    cursor = cursor.parentElement;
  }

  return false;
}
