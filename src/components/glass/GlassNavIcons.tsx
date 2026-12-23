import type { AppSection } from '../../core/types';

interface GlassNavIconProps {
  section: Extract<AppSection, 'home' | 'library' | 'search' | 'settings'>;
  active: boolean;
  className?: string;
}

/**
 * Apple iOS 26/27 SF-Symbol-proportioned navigation icons for the Liquid Glass dock.
 * Renders crisp solid silhouettes when active and clean pure-white vector strokes at rest.
 */
export function GlassNavIcon({ section, active, className = 'h-[21px] w-[21px]' }: GlassNavIconProps) {
  if (section === 'home') {
    if (active) {
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M11.12 2.86a1.4 1.4 0 0 1 1.76 0l7.7 6.18A1.6 1.6 0 0 1 21.2 10.3v8.45a2.25 2.25 0 0 1-2.25 2.25h-3.65a1.1 1.1 0 0 1-1.1-1.1v-4.55a1.65 1.65 0 0 0-1.65-1.65h-1.1a1.65 1.65 0 0 0-1.65 1.65v4.55a1.1 1.1 0 0 1-1.1 1.1H5.05A2.25 2.25 0 0 1 2.8 18.75V10.3a1.6 1.6 0 0 1 .62-1.26l7.7-6.18Z" />
        </svg>
      );
    }
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M3.5 10.2 11.2 3.8a1.25 1.25 0 0 1 1.6 0l7.7 6.4v8.55a1.75 1.75 0 0 1-1.75 1.75H15v-4.9a1.5 1.5 0 0 0-1.5-1.5h-3a1.5 1.5 0 0 0-1.5 1.5v4.9H5.25a1.75 1.75 0 0 1-1.75-1.75V10.2Z" />
      </svg>
    );
  }

  if (section === 'library') {
    if (active) {
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <rect x="6.5" y="2.6" width="11" height="1.75" rx="0.875" opacity="0.9" />
          <rect x="4.8" y="5.7" width="14.4" height="1.85" rx="0.925" opacity="0.96" />
          <rect x="3.2" y="9" width="17.6" height="12.2" rx="3.1" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M7.2 3.4h9.6M5.2 6.6h13.6"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
        />
        <rect
          x="3.6"
          y="9.6"
          width="16.8"
          height="11.2"
          rx="2.6"
          fill="currentColor"
          fillOpacity="0.95"
        />
      </svg>
    );
  }

  if (section === 'search') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={active ? '2.45' : '2.05'}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <circle
          cx="10.75"
          cy="10.75"
          r="6.5"
          fill={active ? 'currentColor' : 'none'}
          fillOpacity={active ? '0.18' : '0'}
        />
        <path d="m15.6 15.6 4.6 4.6" />
      </svg>
    );
  }

  if (active) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M10.45 2.4a1.55 1.55 0 0 1 3.1 0l.26 1.58a6.9 6.9 0 0 1 1.62.67l1.33-.91a1.55 1.55 0 0 1 2.2 2.2l-.91 1.33c.27.52.5 1.06.67 1.62l1.58.26a1.55 1.55 0 0 1 0 3.1l-1.58.26a6.9 6.9 0 0 1-.67 1.62l.91 1.33a1.55 1.55 0 0 1-2.2 2.2l-1.33-.91c-.52.27-1.06.5-1.62.67l-.26 1.58a1.55 1.55 0 0 1-3.1 0l-.26-1.58a6.9 6.9 0 0 1-1.62-.67l-1.33.91a1.55 1.55 0 0 1-2.2-2.2l.91-1.33a6.9 6.9 0 0 1-.67-1.62l-1.58-.26a1.55 1.55 0 0 1 0-3.1l1.58-.26c.17-.56.4-1.1.67-1.62l-.91-1.33a1.55 1.55 0 0 1 2.2-2.2l1.33.91c.52-.27 1.06-.5 1.62-.67l.26-1.58ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" />
      <circle cx="12" cy="12" r="3.1" />
    </svg>
  );
}
