import type { AppStyle, ThemeMode } from './types';

export interface AppStyleDescriptor {
  id: AppStyle;
  label: string;
  tagline: string;
  group: 'primary' | 'others';
  defaultAccent: string;
  recommendedMode: ThemeMode;
  displayFont: string;
  bodyFont: string;
  supportsGlassControls: boolean;
  previewSwatches: [string, string, string];
}

export const OTHER_APP_STYLES: AppStyleDescriptor[] = [
  {
    id: 'warm-tube',
    label: 'Warm Tube',
    tagline: 'Vintage walnut hi-fi cabinet, amber tube glow, serif typography & brass accents',
    group: 'others',
    defaultAccent: '#f59e0b',
    recommendedMode: 'dark',
    displayFont: `'Fraunces', Georgia, serif`,
    bodyFont: `'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif`,
    supportsGlassControls: false,
    previewSwatches: ['#19130f', '#261c15', '#f59e0b'],
  },
  {
    id: 'obsidian-studio',
    label: 'Obsidian Studio',
    tagline: 'Pure OLED black mastering console, hairline copper borders & zero-lag tabular grid',
    group: 'others',
    defaultAccent: '#ea7b3c',
    recommendedMode: 'amoled',
    displayFont: `'Archivo', system-ui, sans-serif`,
    bodyFont: `'DM Sans', system-ui, sans-serif`,
    supportsGlassControls: false,
    previewSwatches: ['#000000', '#0c0c0e', '#ea7b3c'],
  },
  {
    id: 'nordic-paper',
    label: 'Nordic Paper',
    tagline: 'Flat architectural matte paper, crisp editorial rules & daylight-first contrast',
    group: 'others',
    defaultAccent: '#2b59c3',
    recommendedMode: 'light',
    displayFont: `'Fraunces', Georgia, serif`,
    bodyFont: `'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif`,
    supportsGlassControls: false,
    previewSwatches: ['#f4f1ea', '#ffffff', '#2b59c3'],
  },
  {
    id: 'midnight-matcha',
    label: 'Midnight Matcha',
    tagline: 'Deep forest emerald glass sanctuary, organic 28px curves & calming sage mist',
    group: 'others',
    defaultAccent: '#34d399',
    recommendedMode: 'dark',
    displayFont: `'Outfit', system-ui, sans-serif`,
    bodyFont: `'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif`,
    supportsGlassControls: true,
    previewSwatches: ['#071411', '#0f241f', '#34d399'],
  },
  {
    id: 'walkman-retro',
    label: 'Walkman Retro',
    tagline: 'Brushed metallic chassis, LCD dot-matrix readout & tactile hardware transport keys',
    group: 'others',
    defaultAccent: '#06b6d4',
    recommendedMode: 'dark',
    displayFont: `'Archivo', system-ui, sans-serif`,
    bodyFont: `'DM Sans', system-ui, sans-serif`,
    supportsGlassControls: false,
    previewSwatches: ['#161a22', '#232934', '#06b6d4'],
  },
];

export const ALL_APP_STYLE_DESCRIPTORS: Record<AppStyle, AppStyleDescriptor> = {
  material: {
    id: 'material',
    label: 'Material',
    tagline: 'Material You tonal surfaces & dynamic seed palettes',
    group: 'primary',
    defaultAccent: '#3b82f6',
    recommendedMode: 'amoled',
    displayFont: `'Outfit', system-ui, -apple-system, sans-serif`,
    bodyFont: `'DM Sans', system-ui, -apple-system, sans-serif`,
    supportsGlassControls: false,
    previewSwatches: ['#111417', '#1a1f24', '#3b82f6'],
  },
  mornye: {
    id: 'mornye',
    label: 'Verspor Glass',
    tagline: 'Frosted crystal liquid glass & floating navigation capsule',
    group: 'primary',
    defaultAccent: '#3b82f6',
    recommendedMode: 'amoled',
    displayFont: `'Outfit', system-ui, -apple-system, sans-serif`,
    bodyFont: `'DM Sans', system-ui, -apple-system, sans-serif`,
    supportsGlassControls: true,
    previewSwatches: ['#090A0F', '#141824', '#3b82f6'],
  },
  'warm-tube': OTHER_APP_STYLES[0],
  'obsidian-studio': OTHER_APP_STYLES[1],
  'nordic-paper': OTHER_APP_STYLES[2],
  'midnight-matcha': OTHER_APP_STYLES[3],
  'walkman-retro': OTHER_APP_STYLES[4],
};

export function isOtherAppStyle(style: AppStyle): boolean {
  return (
    style === 'warm-tube' ||
    style === 'obsidian-studio' ||
    style === 'nordic-paper' ||
    style === 'midnight-matcha' ||
    style === 'walkman-retro'
  );
}

export function getAppStyleDescriptor(style: AppStyle | undefined): AppStyleDescriptor {
  if (style && style in ALL_APP_STYLE_DESCRIPTORS) {
    return ALL_APP_STYLE_DESCRIPTORS[style];
  }
  return ALL_APP_STYLE_DESCRIPTORS.mornye;
}

export function resolveRootSurfacePalette(
  appStyle: AppStyle,
  effectiveMode: 'light' | 'dark' | 'amoled'
): {
  bg: string;
  card: string;
  cardAlt: string;
  border: string;
  borderStrong: string;
} | null {
  const isLight = effectiveMode === 'light';
  const isAmoled = effectiveMode === 'amoled';

  switch (appStyle) {
    case 'warm-tube':
      return isLight
        ? {
            bg: '#f4ece1',
            card: '#fbf6ee',
            cardAlt: '#efe3d2',
            border: 'rgba(120, 74, 28, 0.16)',
            borderStrong: 'rgba(180, 105, 24, 0.34)',
          }
        : {
            bg: isAmoled ? '#0b0705' : '#17110d',
            card: isAmoled ? '#150f0b' : '#221914',
            cardAlt: isAmoled ? '#1f1610' : '#2d211a',
            border: 'rgba(245, 179, 86, 0.16)',
            borderStrong: 'rgba(245, 158, 11, 0.36)',
          };
    case 'obsidian-studio':
      return isLight
        ? {
            bg: '#f2f2f4',
            card: '#ffffff',
            cardAlt: '#e8e8ec',
            border: 'rgba(24, 24, 27, 0.14)',
            borderStrong: 'rgba(234, 123, 60, 0.42)',
          }
        : {
            bg: '#000000',
            card: '#09090b',
            cardAlt: '#121216',
            border: 'rgba(234, 123, 60, 0.20)',
            borderStrong: 'rgba(234, 123, 60, 0.45)',
          };
    case 'nordic-paper':
      return isLight
        ? {
            bg: '#f4f1ea',
            card: '#fcfaf6',
            cardAlt: '#ebe6dc',
            border: 'rgba(28, 25, 23, 0.12)',
            borderStrong: 'rgba(28, 25, 23, 0.24)',
          }
        : {
            bg: isAmoled ? '#0c0c0b' : '#181816',
            card: isAmoled ? '#151513' : '#22211f',
            cardAlt: isAmoled ? '#1e1e1b' : '#2b2a27',
            border: 'rgba(231, 229, 224, 0.12)',
            borderStrong: 'rgba(231, 229, 224, 0.24)',
          };
    case 'midnight-matcha':
      return isLight
        ? {
            bg: '#eaf3ee',
            card: 'rgba(255, 255, 255, 0.68)',
            cardAlt: 'rgba(225, 241, 233, 0.78)',
            border: 'rgba(16, 120, 88, 0.16)',
            borderStrong: 'rgba(16, 185, 129, 0.34)',
          }
        : {
            bg: isAmoled ? '#020b09' : '#071512',
            card: isAmoled ? 'rgba(8, 24, 20, 0.56)' : 'rgba(14, 34, 28, 0.52)',
            cardAlt: isAmoled ? 'rgba(12, 34, 28, 0.64)' : 'rgba(18, 44, 36, 0.62)',
            border: 'rgba(52, 211, 153, 0.17)',
            borderStrong: 'rgba(52, 211, 153, 0.35)',
          };
    case 'walkman-retro':
      return isLight
        ? {
            bg: '#dde2ea',
            card: '#eef1f6',
            cardAlt: '#cfd6e1',
            border: 'rgba(30, 41, 59, 0.18)',
            borderStrong: 'rgba(6, 182, 212, 0.42)',
          }
        : {
            bg: isAmoled ? '#090b10' : '#131720',
            card: isAmoled ? '#121620' : '#1c222e',
            cardAlt: isAmoled ? '#191f2c' : '#252d3c',
            border: 'rgba(148, 163, 184, 0.22)',
            borderStrong: 'rgba(6, 182, 212, 0.45)',
          };
    default:
      return null;
  }
}
