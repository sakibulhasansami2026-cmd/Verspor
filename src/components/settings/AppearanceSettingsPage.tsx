import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  Library,
  List,
  Moon,
  Music,
  Palette,
  Play,
  Plus,
  Settings,
  SkipBack,
  SkipForward,
  Smartphone,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { GlassNavIcon } from '../glass/GlassNavIcons';
import { ACCENT_PRESETS, MATERIAL_PALETTES, PLAYER_LAYOUT_OPTIONS } from '../../core/seedLibrary';
import { getAppStyleDescriptor, OTHER_APP_STYLES } from '../../core/themeStyles';
import type {
  AppLanguage,
  AppStyle,
  BackgroundStyle,
  HomeSectionId,
  LibrarySettings,
  PlayerLayout,
  ThemeMode,
  ThemeSettings,
  VisualizerMode,
} from '../../core/types';
import {
  IosDottedSlider,
  IosGroup,
  IosPageHeader,
  IosSectionTitle,
  IosSegmented,
  IosSwitch,
} from './IosSettingsPrimitives';

interface AppearanceSettingsPageProps {
  settings: LibrarySettings;
  accentColor: string;
  onUpdateSettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateTheme: (patch: Partial<ThemeSettings>) => void;
  onBack: () => void;
}

type AppearanceSectionFilter = 'all' | 'style' | 'glass' | 'layout' | 'font';

const APPEARANCE_TABS: { id: AppearanceSectionFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'style', label: 'Style & Color' },
  { id: 'glass', label: 'Glass & Backdrop' },
  { id: 'layout', label: 'Layout & Home' },
  { id: 'font', label: 'Font & Language' },
];

const SECTION_LABELS: Record<HomeSectionId, string> = {
  continue: 'Continue listening',
  topPicks: 'Top Picks for You',
  recent: 'Recently Played',
  recommended: 'Recommended for you',
};



export function AppearanceSettingsPage({
  settings,
  accentColor,
  onUpdateSettings,
  onUpdateTheme,
  onBack,
}: AppearanceSettingsPageProps) {
  const [sectionTab, setSectionTab] = useState<AppearanceSectionFilter>('all');
  const [signatureExpanded, setSignatureExpanded] = useState(() => {
    const s = settings.theme.appStyle;
    return s !== 'material' && s !== 'mornye';
  });
  const [editHomeOpen, setEditHomeOpen] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);
  const [wallpaperError, setWallpaperError] = useState<string | null>(null);

  const theme = settings.theme;
  const isMaterial = theme.appStyle === 'material';
  const styleDescriptor = getAppStyleDescriptor(theme.appStyle);
  const supportsGlass = styleDescriptor.supportsGlassControls;
  const activePalette =
    MATERIAL_PALETTES.find((p) => p.id === theme.materialPaletteId) ?? MATERIAL_PALETTES[0];

  const handleWallpaperUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setWallpaperError('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    setWallpaperError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('read failed'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('decode failed'));
          img.onload = () => {
            const maxDim = 1280;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('canvas unavailable'));
              return;
            }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
      });
      onUpdateTheme({
        customWallpaperDataUrl: dataUrl,
        backgroundStyle: 'wallpaper',
      });
    } catch {
      setWallpaperError('Could not process that image.');
    }
  };

  const handleCustomFontUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setFontError('Font file exceeds 10 MB limit.');
      return;
    }
    setFontError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateTheme({
          customFontName: file.name.replace(/\.(ttf|otf|woff2?)$/i, ''),
          customFontDataUrl: reader.result,
          useSystemFont: false,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const moveHomeSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= settings.homeSectionOrder.length) return;
    const copy = [...settings.homeSectionOrder];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onUpdateSettings({ homeSectionOrder: copy });
  };

  const toggleHomeSectionVisibility = (id: HomeSectionId) => {
    if (id === 'continue') onUpdateSettings({ showContinueListening: !settings.showContinueListening });
    if (id === 'topPicks') onUpdateSettings({ showTopPicks: !settings.showTopPicks });
    if (id === 'recent') onUpdateSettings({ showRecentlyPlayed: !settings.showRecentlyPlayed });
    if (id === 'recommended') onUpdateSettings({ showRecommended: !settings.showRecommended });
  };

  const isSectionVisible = (id: HomeSectionId): boolean => {
    if (id === 'continue') return settings.showContinueListening;
    if (id === 'topPicks') return settings.showTopPicks;
    if (id === 'recent') return settings.showRecentlyPlayed;
    return settings.showRecommended;
  };

  const previewMode: 'light' | 'dark' | 'amoled' =
    supportsGlass
      ? theme.mode === 'dark'
        ? 'dark'
        : 'amoled'
      : theme.mode === 'light'
      ? 'light'
      : theme.mode === 'amoled'
      ? 'amoled'
      : theme.mode === 'dark'
      ? 'dark'
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
  const themeBadgeLabel =
    previewMode === 'amoled'
      ? 'AMOLED'
      : previewMode === 'light'
      ? 'Light'
      : previewMode === 'dark'
      ? 'Dark'
      : 'System';

  const showStyle = sectionTab === 'all' || sectionTab === 'style';
  const showGlass = sectionTab === 'all' || sectionTab === 'glass';
  const showLayout = sectionTab === 'all' || sectionTab === 'layout';
  const showFont = sectionTab === 'all' || sectionTab === 'font';

  return (
    <section className="mx-auto max-w-2xl space-y-5 pb-10 min-w-0">
      <IosPageHeader title="Appearance" onBack={onBack} />

      {/* Category Filter Bar */}
      <div
        role="tablist"
        aria-label="Appearance categories"
        className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
      >
        {APPEARANCE_TABS.map((tab) => {
          const active = sectionTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSectionTab(tab.id)}
              style={
                active
                  ? isMaterial
                    ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                    : { ['--vesper-btn-tint' as string]: accentColor, color: '#ffffff' }
                  : undefined
              }
              className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-3.5 text-[11.5px] font-semibold transition-colors ${
                active
                  ? isMaterial
                    ? 'shadow-sm'
                    : 'vesper-liquid-btn-accent'
                  : isMaterial
                  ? 'vesper-glass text-slate-600 dark:text-zinc-300 hover:bg-white/80 dark:hover:bg-white/[0.08]'
                  : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. STYLE & COLOR */}
      {showStyle && (
        <div className="space-y-5">
          {/* App Style + Live Preview */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                App Style
              </div>
            ) : (
              <IosSectionTitle>App Style</IosSectionTitle>
            )}
            <div
              className={`overflow-hidden divide-y divide-slate-200/70 dark:divide-white/[0.07] ${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              }`}
            >
              {(
                [
                  {
                    id: 'material',
                    label: 'Material',
                    note: 'Material You tonal surfaces & dynamic palettes',
                    icon: Palette,
                  },
                  {
                    id: 'mornye',
                    label: 'Verspor Glass',
                    note: 'Liquid glass blur, ambient depth & floating bar',
                    icon: Music,
                  },
                ] as { id: AppStyle; label: string; note: string; icon: typeof Palette }[]
              ).map((style) => {
                const active = theme.appStyle === style.id;
                const Icon = style.icon;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => onUpdateTheme({ appStyle: style.id })}
                    className="flex w-full min-h-[60px] items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Icon
                        className="h-5 w-5 shrink-0"
                        style={active ? { color: accentColor } : undefined}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div
                          className="font-display text-base font-medium"
                          style={active ? { color: accentColor } : undefined}
                        >
                          {style.label}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                          {style.note}
                        </div>
                      </div>
                    </div>
                    {active && (
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-full shrink-0"
                        style={{
                          backgroundColor: accentColor,
                          color: isMaterial ? activePalette.onAccent : '#ffffff',
                        }}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Collapsible Signature Themes */}
              <div className="px-5 py-3">
                <button
                  type="button"
                  onClick={() => setSignatureExpanded((v) => !v)}
                  aria-expanded={signatureExpanded}
                  className="flex w-full min-h-[44px] items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      More Signature Styles
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                      {OTHER_APP_STYLES.some((s) => s.id === theme.appStyle)
                        ? `Active: ${styleDescriptor.label}`
                        : '5 curated themes: Obsidian Studio, Nordic Paper, Warm Tube & more'}
                    </div>
                  </div>
                  <ChevronRight
                    className={`h-4 w-4 text-slate-400 transition-transform shrink-0 ${
                      signatureExpanded ? 'rotate-90' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {signatureExpanded && (
                  <div className="mt-2 divide-y divide-slate-200/70 dark:divide-white/[0.06] border-t border-slate-200/70 dark:border-white/[0.06]">
                    {OTHER_APP_STYLES.map((style) => {
                      const active = theme.appStyle === style.id;
                      return (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() =>
                            onUpdateTheme({
                              appStyle: style.id,
                              mode: style.recommendedMode,
                              accentColor: style.defaultAccent,
                              dynamicFromArt: false,
                            })
                          }
                          className="flex w-full min-h-[56px] items-center justify-between gap-3 py-3 text-left hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              aria-hidden="true"
                              className="grid h-9 w-9 shrink-0 grid-cols-3 overflow-hidden rounded-xl border border-black/15 dark:border-white/15 shadow-sm"
                            >
                              <span style={{ backgroundColor: style.previewSwatches[0] }} />
                              <span style={{ backgroundColor: style.previewSwatches[1] }} />
                              <span style={{ backgroundColor: style.previewSwatches[2] }} />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className="font-display text-sm font-medium truncate"
                                  style={active ? { color: accentColor } : undefined}
                                >
                                  {style.label}
                                </span>
                                <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 shrink-0">
                                  · {style.recommendedMode}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 dark:text-zinc-400 line-clamp-1">
                                {style.tagline}
                              </div>
                            </div>
                          </div>
                          {active && (
                            <span
                              className="flex h-6 w-6 items-center justify-center rounded-full shrink-0"
                              style={{ backgroundColor: accentColor, color: '#ffffff' }}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Live Style Preview */}
            {isMaterial ? (
              <div
                aria-label="Material You theme preview"
                className="relative overflow-hidden rounded-3xl p-5 sm:p-6 border border-slate-200/70 dark:border-white/[0.06]"
                style={{ backgroundColor: activePalette.quad[2] }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full opacity-80"
                  style={{ backgroundColor: activePalette.primaryContainer }}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-8 -bottom-12 h-40 w-40 rounded-full opacity-55"
                  style={{ backgroundColor: activePalette.quad[0] }}
                />

                <div
                  className="relative z-10 mx-auto max-w-sm rounded-3xl p-4 sm:p-5 shadow-2xl flex items-center gap-4 border border-black/10 dark:border-white/10"
                  style={{
                    backgroundColor:
                      previewMode === 'light' ? activePalette.lightCard : '#141715',
                  }}
                >
                  <div
                    className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: accentColor, color: activePalette.onAccent }}
                  >
                    <Music className="h-8 w-8" aria-hidden="true" />
                  </div>

                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="space-y-2">
                      <div
                        className={`h-2.5 w-full rounded-full ${
                          previewMode === 'light' ? 'bg-slate-800/80' : 'bg-white/85'
                        }`}
                      />
                      <div
                        className="h-2 w-2/3 rounded-full"
                        style={{ backgroundColor: accentColor }}
                      />
                    </div>
                    <div
                      className={`flex items-center gap-4 ${
                        previewMode === 'light' ? 'text-slate-800' : 'text-white/90'
                      }`}
                    >
                      <SkipBack className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full"
                        style={{ backgroundColor: accentColor, color: activePalette.onAccent }}
                      >
                        <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                      </span>
                      <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
                    </div>
                  </div>
                </div>

                <div className="relative z-10 mt-3 flex justify-end">
                  <span className="rounded-lg bg-black/45 px-2.5 py-1 text-[11px] font-medium text-white/90">
                    {themeBadgeLabel}
                  </span>
                </div>
              </div>
            ) : (
              <div className="vesper-glass rounded-3xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="font-display text-xl font-bold text-slate-900 dark:text-zinc-50 truncate">
                      {styleDescriptor.label}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                      <Library className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      <span className="truncate">{styleDescriptor.tagline}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 pt-1">
                    {styleDescriptor.previewSwatches.map((hex) => (
                      <span
                        key={hex}
                        className="h-4 w-4 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div
                  className={`relative grid grid-cols-3 p-1 ${
                    theme.appStyle === 'obsidian-studio' || theme.appStyle === 'walkman-retro'
                      ? 'rounded-lg border'
                      : theme.appStyle === 'nordic-paper' || theme.appStyle === 'warm-tube'
                      ? 'rounded-xl border'
                      : 'vesper-glass vesper-glass-floating rounded-full'
                  }`}
                  style={
                    supportsGlass
                      ? undefined
                      : {
                          backgroundColor: 'var(--theme-surface-alt)',
                          borderColor: 'var(--theme-border)',
                        }
                  }
                >
                  <div className="flex flex-col items-center justify-center py-2 text-[10px] text-slate-500 dark:text-zinc-400">
                    <Home className="h-4 w-4 mb-0.5" aria-hidden="true" />
                    <span>Home</span>
                  </div>
                  <div
                    className={`flex flex-col items-center justify-center py-2 text-[10px] font-semibold ${
                      supportsGlass ? 'vesper-nav-active-lens' : 'bg-slate-900/10 dark:bg-white/[0.12]'
                    } ${
                      theme.appStyle === 'obsidian-studio' || theme.appStyle === 'walkman-retro'
                        ? 'rounded-md'
                        : theme.appStyle === 'nordic-paper' || theme.appStyle === 'warm-tube'
                        ? 'rounded-lg'
                        : 'rounded-full'
                    }`}
                    style={{ color: accentColor }}
                  >
                    <Library className="h-4 w-4 mb-0.5" aria-hidden="true" />
                    <span>Library</span>
                  </div>
                  <div className="flex flex-col items-center justify-center py-2 text-[10px] text-slate-500 dark:text-zinc-400">
                    <Settings className="h-4 w-4 mb-0.5" aria-hidden="true" />
                    <span>Settings</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Theme Mode (System / Light / Dark / AMOLED) */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Theme Mode
              </div>
            ) : (
              <IosSectionTitle>Theme Mode</IosSectionTitle>
            )}
            {isMaterial ? (
              <div className="space-y-2.5">
                <div className="vesper-glass overflow-hidden rounded-full p-1">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'system', label: 'System', icon: Smartphone },
                        { id: 'light', label: 'Light', icon: Sun },
                        { id: 'dark', label: 'Dark', icon: Moon },
                      ] as { id: ThemeMode; label: string; icon: typeof Sun }[]
                    ).map((m) => {
                      const Icon = m.icon;
                      const active =
                        m.id === 'dark'
                          ? theme.mode === 'dark' || theme.mode === 'amoled'
                          : theme.mode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateTheme({ mode: m.id })}
                          style={
                            active
                              ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                              : undefined
                          }
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                            active
                              ? ''
                              : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vesper-glass rounded-3xl px-5 py-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">AMOLED Dark</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Pure #000000 black background for OLED screens
                    </div>
                  </div>
                  <IosSwitch
                    checked={theme.mode === 'amoled'}
                    label="AMOLED Dark"
                    onToggle={() =>
                      onUpdateTheme({ mode: theme.mode === 'amoled' ? 'dark' : 'amoled' })
                    }
                  />
                </div>
              </div>
            ) : supportsGlass ? (
              <IosGroup className="p-3 space-y-2">
                <IosSegmented<'dark' | 'amoled'>
                  ariaLabel="Glass theme mode"
                  value={theme.mode === 'dark' ? 'dark' : 'amoled'}
                  onChange={(next) => onUpdateTheme({ mode: next })}
                  options={[
                    { id: 'dark', label: 'Dark' },
                    { id: 'amoled', label: 'AMOLED' },
                  ]}
                />
                <p className="px-2 pb-0.5 text-[11px] text-slate-500 dark:text-[#8e8e93]">
                  Glass theme is locked to dark mode for optical contrast and legibility.
                </p>
              </IosGroup>
            ) : (
              <IosGroup className="p-2">
                <IosSegmented<ThemeMode>
                  ariaLabel="Theme mode"
                  value={theme.mode}
                  onChange={(next) => onUpdateTheme({ mode: next })}
                  options={[
                    { id: 'system', label: 'System' },
                    { id: 'light', label: 'Light' },
                    { id: 'dark', label: 'Dark' },
                    { id: 'amoled', label: 'AMOLED' },
                  ]}
                />
              </IosGroup>
            )}
          </div>

          {/* Color & Accent */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Color &amp; Accent
              </div>
            ) : (
              <IosSectionTitle>Color &amp; Accent</IosSectionTitle>
            )}
            {isMaterial ? (
              <div className="vesper-glass rounded-3xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Dynamic Color</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Adapt accent color automatically from active album artwork
                    </div>
                  </div>
                  <IosSwitch
                    checked={theme.dynamicFromArt}
                    label="Dynamic Color"
                    onToggle={() => onUpdateTheme({ dynamicFromArt: !theme.dynamicFromArt })}
                  />
                </div>

                <div className="border-t border-slate-200/70 dark:border-white/[0.06] pt-4">
                  <div className="text-xs font-medium text-slate-600 dark:text-zinc-300 mb-2.5">
                    Material You Palettes
                  </div>
                  <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-1">
                    {MATERIAL_PALETTES.map((palette) => {
                      const selected = !theme.dynamicFromArt && theme.materialPaletteId === palette.id;
                      return (
                        <button
                          key={palette.id}
                          type="button"
                          aria-label={`Select ${palette.name} Material palette`}
                          title={palette.name}
                          onClick={() =>
                            onUpdateTheme({
                              materialPaletteId: palette.id,
                              accentColor: palette.accent,
                              dynamicFromArt: false,
                            })
                          }
                          className={`relative grid h-14 w-14 shrink-0 grid-cols-2 grid-rows-2 overflow-hidden rounded-2xl transition-transform hover:scale-105 ${
                            selected ? 'ring-2 ring-slate-900 dark:ring-white shadow-md' : 'opacity-90 hover:opacity-100'
                          }`}
                        >
                          <span style={{ backgroundColor: palette.quad[0] }} />
                          <span style={{ backgroundColor: palette.quad[1] }} />
                          <span style={{ backgroundColor: palette.quad[2] }} />
                          <span style={{ backgroundColor: palette.quad[3] }} />
                          {selected && (
                            <span
                              className="absolute inset-0 m-auto flex h-6 w-6 items-center justify-center rounded-full bg-white shadow"
                              style={{ color: palette.quad[0] }}
                            >
                              <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="vesper-glass rounded-[26px] p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  {ACCENT_PRESETS.slice(0, 7).map((preset) => {
                    const selected =
                      !theme.dynamicFromArt && theme.accentColor.toLowerCase() === preset.hex.toLowerCase();
                    return (
                      <button
                        key={preset.hex}
                        type="button"
                        title={preset.name}
                        aria-label={`Select ${preset.name} accent`}
                        onClick={() => onUpdateTheme({ accentColor: preset.hex, dynamicFromArt: false })}
                        className={`flex h-11 w-11 items-center justify-center rounded-full border-2 transition-transform hover:scale-105 ${
                          selected ? 'border-white scale-105' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      >
                        {selected && <Check className="h-4 w-4 text-white drop-shadow" aria-hidden="true" />}
                      </button>
                    );
                  })}
                  <label
                    title="Custom hex accent color"
                    className="vesper-liquid-pill inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-3.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                  >
                    <input
                      type="color"
                      aria-label="Custom accent color picker"
                      value={theme.accentColor}
                      onChange={(e) => onUpdateTheme({ accentColor: e.target.value, dynamicFromArt: false })}
                      className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span>Custom</span>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.07] pt-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Dynamic Art Accent</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Adapt accent color to active album artwork
                    </div>
                  </div>
                  <IosSwitch
                    checked={theme.dynamicFromArt}
                    label="Dynamic art accent"
                    onToggle={() => onUpdateTheme({ dynamicFromArt: !theme.dynamicFromArt })}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. GLASS & BACKDROP */}
      {showGlass && (
        <div className="space-y-5">
          {supportsGlass && (
            <div className="space-y-1.5">
              <IosSectionTitle>Glass Surface</IosSectionTitle>
              <IosGroup>
                {/* Live Interactive Liquid Glass Preview */}
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="text-[13px] font-medium text-white/80 whitespace-nowrap">
                      Live Glass Preview
                    </span>
                    <span
                      className="font-mono text-[10.5px] font-semibold tabular-nums whitespace-nowrap"
                      style={{ color: `var(--lg-accent, ${accentColor})` }}
                    >
                      {theme.glassClarityPct}% · {theme.alwaysUseBlur ? 'Liquid ON' : 'Tinted'} · {theme.glassOutlines ? 'Rim ON' : 'Rim OFF'}
                    </span>
                  </div>

                  <div
                    aria-label="Live Liquid Glass Mini Player and Bottom Navigation preview"
                    className="relative overflow-hidden rounded-[22px] bg-[#0a0a0c] p-3 space-y-2 border border-white/[0.08]"
                    style={{
                      backgroundImage: `
                        radial-gradient(ellipse 52% 95% at 16% 52%, rgba(220, 68, 42, 0.72), transparent 72%),
                        radial-gradient(ellipse 46% 90% at 48% 58%, rgba(235, 142, 36, 0.64), transparent 72%),
                        radial-gradient(ellipse 50% 92% at 84% 46%, rgba(168, 52, 48, 0.58), transparent 74%),
                        linear-gradient(125deg, #1b241d 0%, #2a1812 50%, #1c1a24 100%)
                      `,
                    }}
                  >
                    {/* Preview Mini Player Popup */}
                    <div className="vesper-glass vesper-glass-floating vesper-glass-dock vesper-miniplayer-dock relative overflow-hidden rounded-full pl-2 pr-2 py-1.5 flex items-center justify-between gap-2">
                      <div aria-hidden="true" className="vesper-miniplayer-scrim pointer-events-none absolute inset-0 z-0" />
                      <div className="relative z-10 flex items-center gap-2 min-w-0">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] shadow ring-1 ring-white/20"
                          style={{
                            background: `linear-gradient(135deg, var(--lg-accent, ${accentColor}) 0%, #111827 100%)`,
                          }}
                        >
                          <Music className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[12px] font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">
                            Midnight Reverie (24-bit)
                          </div>
                          <div className="truncate text-[10px] text-white/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.50)]">
                            Verspor Studio · FLAC 96kHz
                          </div>
                        </div>
                      </div>
                      <div className="relative z-10 flex items-center gap-1 shrink-0">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.50)]">
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-full text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.50)]">
                          <svg viewBox="0 0 28 18" fill="currentColor" className="h-[11px] w-[16px]" aria-hidden="true">
                            <path d="M1.5 2.2c0-1 1.1-1.6 1.9-1l10 6.8c.7.5.7 1.5 0 2l-10 6.8c-.8.6-1.9 0-1.9-1V2.2z" />
                            <path d="M13.5 2.2c0-1 1.1-1.6 1.9-1l10 6.8c.7.5.7 1.5 0 2l-10 6.8c-.8.6-1.9 0-1.9-1V2.2z" />
                          </svg>
                        </span>
                      </div>
                    </div>

                    {/* Preview 4-tab Bottom Navigation Bar */}
                    <div className="vesper-glass vesper-glass-floating vesper-glass-dock relative grid h-[54px] grid-cols-4 items-center rounded-full p-[4px]">
                      <div aria-hidden="true" className="pointer-events-none absolute inset-[4px] z-0">
                        <div className="h-full w-1/4">
                          <div className="vesper-nav-sliding-thumb h-full w-full rounded-full" />
                        </div>
                      </div>
                      {(
                        [
                          { id: 'home', label: 'Home', active: true },
                          { id: 'library', label: 'Library', active: false },
                          { id: 'search', label: 'Search', active: false },
                          { id: 'settings', label: 'Settings', active: false },
                        ] as const
                      ).map((tab) => (
                        <div
                          key={tab.id}
                          style={
                            tab.active
                              ? { color: `var(--lg-accent, ${accentColor})` }
                              : undefined
                          }
                          className={`relative z-10 flex h-full flex-col items-center justify-center gap-0.5 rounded-full text-[9.5px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] ${
                            tab.active
                              ? 'font-semibold'
                              : 'font-medium text-white/95'
                          }`}
                        >
                          <GlassNavIcon
                            section={tab.id}
                            active={tab.active}
                            className="h-[15px] w-[15px]"
                          />
                          <span className="leading-none">{tab.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Glass Accent Swatches */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[15px] font-medium text-white">Glass Accent Color</div>
                    <span className="font-mono text-[11px] uppercase text-white/55">
                      {theme.accentColor}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {ACCENT_PRESETS.slice(0, 7).map((preset) => {
                      const selected =
                        !theme.dynamicFromArt &&
                        theme.accentColor.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.name}
                          aria-label={`Select ${preset.name} glass accent`}
                          onClick={() =>
                            onUpdateTheme({ accentColor: preset.hex, dynamicFromArt: false })
                          }
                          className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-transform hover:scale-105 ${
                            selected ? 'border-white scale-105' : 'border-transparent'
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        >
                          {selected && (
                            <Check className="h-3.5 w-3.5 text-white drop-shadow" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                    <label
                      title="Custom hex glass accent"
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.16] bg-white/[0.08] px-3 text-xs font-medium text-white/90"
                    >
                      <input
                        type="color"
                        aria-label="Custom glass accent color picker"
                        value={theme.accentColor}
                        onChange={(e) =>
                          onUpdateTheme({ accentColor: e.target.value, dynamicFromArt: false })
                        }
                        className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span>Custom</span>
                    </label>
                  </div>
                </div>

                {/* Glass Clarity Slider */}
                <div className="p-4 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                        Glass clarity
                      </div>
                      <p className="vesper-minimal-hide mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                        Adjust transparency in Verspor menus and navigation. Text contrast is preserved.
                      </p>
                    </div>
                    <span
                      className="shrink-0 font-mono text-[13px] font-semibold tabular-nums"
                      style={{ color: `var(--lg-accent, ${accentColor})` }}
                    >
                      {theme.glassClarityPct}%
                    </span>
                  </div>

                  <div className="space-y-1">
                    <IosDottedSlider
                      ariaLabel="Glass transparency"
                      min={0}
                      max={100}
                      step={2}
                      value={theme.glassClarityPct}
                      dots={17}
                      leftLabel="Tinted"
                      rightLabel="Clear"
                      onChange={(val) => onUpdateTheme({ glassClarityPct: val })}
                    />
                    <p className="vesper-minimal-hide pt-1 text-[12px] text-slate-500 dark:text-[#8e8e93]">
                      Very clear glass may use more power and feel less smooth on older devices. Lower clarity if needed.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                      Full Liquid Glass
                    </div>
                    <div className="vesper-minimal-hide mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                      Refract the backdrop behind the navigation bar and mini player on supported renderers.
                    </div>
                  </div>
                  <IosSwitch
                    checked={theme.alwaysUseBlur}
                    label="Full Liquid Glass"
                    onToggle={() => onUpdateTheme({ alwaysUseBlur: !theme.alwaysUseBlur })}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                      Glass outlines
                    </div>
                    <div className="vesper-minimal-hide mt-0.5 text-[13px] text-slate-500 dark:text-[#8e8e93]">
                      Show decorative edges around Verspor glass. Turning this off keeps blur and refraction.
                    </div>
                  </div>
                  <IosSwitch
                    checked={theme.glassOutlines}
                    label="Glass outlines"
                    onToggle={() => onUpdateTheme({ glassOutlines: !theme.glassOutlines })}
                  />
                </div>
              </IosGroup>
            </div>
          )}

          {/* Backdrop & Custom Wallpaper */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Backdrop &amp; Wallpaper
              </div>
            ) : (
              <IosSectionTitle>Backdrop &amp; Wallpaper</IosSectionTitle>
            )}
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              } p-5 space-y-4`}
            >
              {isMaterial ? (
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'ambient', label: 'Ambient Glow' },
                      { id: 'mesh-wave', label: 'Live Mesh' },
                      { id: 'wallpaper', label: 'Wallpaper' },
                    ] as { id: BackgroundStyle; label: string }[]
                  ).map((bg) => {
                    const effectiveBg: BackgroundStyle =
                      theme.backgroundStyle === 'wallpaper'
                        ? 'wallpaper'
                        : theme.backgroundStyle === 'mesh-wave'
                        ? 'mesh-wave'
                        : 'ambient';
                    const active = effectiveBg === bg.id;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => onUpdateTheme({ backgroundStyle: bg.id })}
                        style={
                          active
                            ? { backgroundColor: `${accentColor}26`, borderColor: accentColor, color: accentColor }
                            : undefined
                        }
                        className={`min-h-[44px] rounded-2xl border px-2 text-xs font-semibold transition-colors ${
                          active
                            ? ''
                            : 'border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        {bg.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <IosSegmented<BackgroundStyle>
                  ariaLabel="Backdrop style"
                  value={
                    theme.backgroundStyle === 'wallpaper'
                      ? 'wallpaper'
                      : theme.backgroundStyle === 'mesh-wave'
                      ? 'mesh-wave'
                      : 'ambient'
                  }
                  onChange={(next) => onUpdateTheme({ backgroundStyle: next })}
                  options={[
                    { id: 'ambient', label: 'Ambient Glow' },
                    { id: 'mesh-wave', label: 'Live Mesh' },
                    { id: 'wallpaper', label: 'Wallpaper' },
                  ]}
                />
              )}

              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {theme.backgroundStyle === 'wallpaper'
                  ? 'Wallpaper: Displays your custom background photo behind crystal glass surfaces.'
                  : theme.backgroundStyle === 'mesh-wave'
                  ? 'Live Mesh: Seamless feathered artwork glow synced to bass kicks and vocals without altering FLAC/PCM audio.'
                  : 'Ambient Glow: Soft atmospheric halo tinted cleanly from the active album artwork.'}
              </p>

              {theme.backgroundStyle === 'mesh-wave' && (
                <div className="space-y-4 border-t border-slate-200/70 dark:border-white/[0.07] pt-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        Beat &amp; Vocal Pulse
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        React smoothly to drum kicks &amp; sustained vocals (passive tap)
                      </div>
                    </div>
                    <IosSwitch
                      checked={theme.meshBeatPulse !== false}
                      label="Beat & Vocal Pulse"
                      onToggle={() => onUpdateTheme({ meshBeatPulse: theme.meshBeatPulse === false })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        Vivid Mesh Palette
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        Boost rich aurora color saturation while keeping monochrome covers clean
                      </div>
                    </div>
                    <IosSwitch
                      checked={theme.meshVividColors !== false}
                      label="Vivid Mesh Palette"
                      onToggle={() => onUpdateTheme({ meshVividColors: theme.meshVividColors === false })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 dark:text-zinc-100">Mesh Brightness</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {theme.meshBrightnessPct ?? 100}%
                      </span>
                    </div>
                    {isMaterial ? (
                      <input
                        type="range"
                        aria-label="Live Mesh brightness"
                        min={20}
                        max={160}
                        step={5}
                        value={theme.meshBrightnessPct ?? 100}
                        onChange={(e) => onUpdateTheme({ meshBrightnessPct: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                    ) : (
                      <IosDottedSlider
                        ariaLabel="Live Mesh brightness"
                        min={20}
                        max={160}
                        step={5}
                        dots={15}
                        value={theme.meshBrightnessPct ?? 100}
                        onChange={(val) => onUpdateTheme({ meshBrightnessPct: val })}
                      />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 dark:text-zinc-100">Sensitivity</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {theme.meshSensitivityPct ?? 55}%
                      </span>
                    </div>
                    {isMaterial ? (
                      <input
                        type="range"
                        aria-label="Live Mesh sensitivity"
                        min={10}
                        max={100}
                        step={5}
                        value={theme.meshSensitivityPct ?? 55}
                        onChange={(e) => onUpdateTheme({ meshSensitivityPct: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                    ) : (
                      <IosDottedSlider
                        ariaLabel="Live Mesh sensitivity"
                        min={10}
                        max={100}
                        step={5}
                        dots={13}
                        value={theme.meshSensitivityPct ?? 55}
                        onChange={(val) => onUpdateTheme({ meshSensitivityPct: val })}
                      />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 dark:text-zinc-100">Sync Timing Offset</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        {(theme.meshSyncOffsetMs ?? 0) >= 0 ? `+${theme.meshSyncOffsetMs ?? 0}` : theme.meshSyncOffsetMs} ms
                      </span>
                    </div>
                    {isMaterial ? (
                      <input
                        type="range"
                        aria-label="Live Mesh sync timing offset"
                        min={-150}
                        max={350}
                        step={10}
                        value={theme.meshSyncOffsetMs ?? 0}
                        onChange={(e) => onUpdateTheme({ meshSyncOffsetMs: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                    ) : (
                      <IosDottedSlider
                        ariaLabel="Live Mesh sync timing offset"
                        min={-150}
                        max={350}
                        step={10}
                        dots={15}
                        value={theme.meshSyncOffsetMs ?? 0}
                        onChange={(val) => onUpdateTheme({ meshSyncOffsetMs: val })}
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.07] pt-3.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Minimal UI mode
                  </div>
                  <div className="vesper-minimal-hide text-xs text-slate-500 dark:text-zinc-400">
                    Streamline Home &amp; Player into a calmer flat minimalist layout
                  </div>
                </div>
                <IosSwitch
                  checked={Boolean(theme.minimalUi)}
                  label="Minimal UI mode"
                  onToggle={() => onUpdateTheme({ minimalUi: !theme.minimalUi })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.07] pt-3.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Flat borderless layout
                  </div>
                  <div className="vesper-minimal-hide text-xs text-slate-500 dark:text-zinc-400">
                    Remove outer box cards around settings &amp; lists for a clean flat look
                  </div>
                </div>
                <IosSwitch
                  checked={Boolean(theme.flatLayout)}
                  label="Flat borderless layout"
                  onToggle={() => onUpdateTheme({ flatLayout: !theme.flatLayout })}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.07] pt-3.5">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Custom Background Wallpaper
                  </div>
                  <div className="vesper-minimal-hide text-xs text-slate-500 dark:text-zinc-400">
                    {theme.customWallpaperDataUrl
                      ? 'Saved offline in app storage'
                      : 'Upload a custom image behind your glass UI'}
                  </div>
                  {wallpaperError && <div className="mt-1 text-xs text-red-500">{wallpaperError}</div>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {theme.customWallpaperDataUrl && (
                    <button
                      type="button"
                      aria-label="Remove custom wallpaper"
                      onClick={() =>
                        onUpdateTheme({ customWallpaperDataUrl: null, backgroundStyle: 'ambient' })
                      }
                      className={
                        isMaterial
                          ? 'inline-flex min-h-[40px] items-center gap-1 rounded-full border border-slate-200 dark:border-white/[0.1] px-3 text-xs font-medium text-red-500 hover:bg-red-500/10'
                          : 'vesper-liquid-btn inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 text-xs font-medium text-red-500'
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                  <label
                    style={
                      isMaterial
                        ? { backgroundColor: `${accentColor}20`, color: accentColor }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentColor }
                    }
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold hover:opacity-90'
                        : 'vesper-liquid-pill inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold'
                    }
                  >
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{theme.customWallpaperDataUrl ? 'Change Image' : 'Choose Image'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => void handleWallpaperUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {(theme.backgroundStyle === 'wallpaper' || Boolean(theme.customWallpaperDataUrl)) && (
                <div className="space-y-2 border-t border-slate-200/70 dark:border-white/[0.07] pt-3.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-900 dark:text-zinc-100">Wallpaper Dimmer</span>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                      {theme.wallpaperDimPct ?? 45}%
                    </span>
                  </div>
                  {isMaterial ? (
                    <input
                      type="range"
                      aria-label="Wallpaper dimmer"
                      min={0}
                      max={85}
                      step={5}
                      value={theme.wallpaperDimPct ?? 45}
                      onChange={(e) => onUpdateTheme({ wallpaperDimPct: Number(e.target.value) })}
                      className="vesper-slider w-full"
                    />
                  ) : (
                    <IosDottedSlider
                      ariaLabel="Wallpaper dimmer"
                      min={0}
                      max={85}
                      step={5}
                      dots={17}
                      value={theme.wallpaperDimPct ?? 45}
                      onChange={(val) => onUpdateTheme({ wallpaperDimPct: val })}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. LAYOUT & HOME */}
      {showLayout && (
        <div className="space-y-5">
          {/* Now Playing Interface & Visualizer */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Now Playing Screen
              </div>
            ) : (
              <IosSectionTitle>Now Playing Screen</IosSectionTitle>
            )}
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              } p-5 space-y-5`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-zinc-100">
                      <LayoutGrid className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Player Interface Style</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Choose from 7 full-screen layouts tailored for Glass &amp; Material UI
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PLAYER_LAYOUT_OPTIONS.map((opt) => {
                    const active = (theme.playerLayout ?? 'immersive-blur') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateTheme({ playerLayout: opt.id as PlayerLayout })}
                        style={
                          active
                            ? isMaterial
                              ? {
                                  backgroundColor: 'var(--mat-container)',
                                  color: 'var(--mat-on-container)',
                                  borderColor: 'var(--mat-border-strong)',
                                }
                              : {
                                  backgroundColor: `${accentColor}22`,
                                  borderColor: accentColor,
                                }
                            : undefined
                        }
                        className={`flex min-h-[56px] items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? ''
                            : isMaterial
                            ? 'border-slate-200/80 dark:border-white/[0.08] bg-white/50 dark:bg-white/[0.03] hover:bg-slate-50 dark:hover:bg-white/[0.06]'
                            : 'vesper-glass-inset border-transparent hover:brightness-110'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-xs font-semibold truncate text-slate-900 dark:text-white"
                            style={active && !isMaterial ? { color: accentColor } : undefined}
                          >
                            {opt.name}
                          </div>
                          <div className="text-[11px] opacity-75 truncate text-slate-600 dark:text-zinc-300">
                            {opt.tagline}
                          </div>
                        </div>
                        {active && <Check className="h-4 w-4 shrink-0" style={!isMaterial ? { color: accentColor } : undefined} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.07] pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Show quick layout button on player
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Show the 4-dot layout switcher inside the Now Playing header
                  </div>
                </div>
                <IosSwitch
                  checked={Boolean(settings.showPlayerLayoutButton)}
                  label="Show quick layout button on player"
                  onToggle={() =>
                    onUpdateSettings({ showPlayerLayoutButton: !settings.showPlayerLayoutButton })
                  }
                />
              </div>

              <div className="space-y-2.5 border-t border-slate-200/70 dark:border-white/[0.07] pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Visualizer style
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Audio spectrum overlay shown when DSP visualizer is active
                  </div>
                </div>
                {isMaterial ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-2xl bg-slate-100 dark:bg-black/35 p-1.5">
                    {(
                      [
                        { id: 'bars', label: 'Bars' },
                        { id: 'waveform', label: 'Waveform' },
                        { id: 'halo', label: 'Wave Halo' },
                        { id: 'vu', label: 'VU Meter' },
                      ] as { id: VisualizerMode; label: string }[]
                    ).map((viz) => {
                      const active = settings.visualizerMode === viz.id;
                      return (
                        <button
                          key={viz.id}
                          type="button"
                          onClick={() => onUpdateSettings({ visualizerMode: viz.id })}
                          aria-pressed={active}
                          className={`min-h-[44px] rounded-xl px-2 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-slate-900/10 dark:bg-white/[0.16] text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                          }`}
                          style={active ? { color: accentColor } : undefined}
                        >
                          {viz.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <IosSegmented<VisualizerMode>
                    ariaLabel="Visualizer style"
                    value={settings.visualizerMode}
                    onChange={(next) => onUpdateSettings({ visualizerMode: next })}
                    options={[
                      { id: 'bars', label: 'Bars' },
                      { id: 'waveform', label: 'Waveform' },
                      { id: 'halo', label: 'Wave Halo' },
                      { id: 'vu', label: 'VU Meter' },
                    ]}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Interface Size, Home Sections & History View */}
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Home &amp; Display Scale
              </div>
            ) : (
              <IosSectionTitle>Home &amp; Display Scale</IosSectionTitle>
            )}
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              } p-5 space-y-5 divide-y divide-slate-200/70 dark:divide-white/[0.07]`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-900 dark:text-zinc-100">Interface size</span>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                    {theme.interfaceScalePct}%
                  </span>
                </div>
                {isMaterial ? (
                  <>
                    <input
                      type="range"
                      aria-label="Interface size"
                      min={85}
                      max={110}
                      step={5}
                      value={theme.interfaceScalePct}
                      onChange={(e) => onUpdateTheme({ interfaceScalePct: Number(e.target.value) })}
                      className="vesper-slider w-full"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                      <span>Smaller</span>
                      <span>Larger</span>
                    </div>
                  </>
                ) : (
                  <IosDottedSlider
                    ariaLabel="Interface size"
                    min={85}
                    max={110}
                    step={5}
                    dots={6}
                    leftLabel="Smaller"
                    rightLabel="Larger"
                    value={theme.interfaceScalePct}
                    onChange={(val) => onUpdateTheme({ interfaceScalePct: val })}
                  />
                )}
              </div>

              <div className="space-y-2 pt-4">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">History View</div>
                {isMaterial ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ historyViewMode: 'list' })}
                      className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-medium transition-colors ${
                        settings.historyViewMode === 'list'
                          ? 'bg-slate-900/10 dark:bg-white/[0.12] border-white/25'
                          : 'border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-zinc-400'
                      }`}
                      style={settings.historyViewMode === 'list' ? { color: accentColor } : undefined}
                    >
                      <List className="h-4 w-4" aria-hidden="true" />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ historyViewMode: 'grid' })}
                      className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-medium transition-colors ${
                        settings.historyViewMode === 'grid'
                          ? 'bg-slate-900/10 dark:bg-white/[0.12] border-white/25'
                          : 'border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-zinc-400'
                      }`}
                      style={settings.historyViewMode === 'grid' ? { color: accentColor } : undefined}
                    >
                      <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                      <span>Grid</span>
                    </button>
                  </div>
                ) : (
                  <div className="vesper-ios-segmented grid grid-cols-2 gap-1 rounded-2xl p-1">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ historyViewMode: 'list' })}
                      className={`flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] text-xs font-semibold transition-all ${
                        settings.historyViewMode === 'list'
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      <List className="h-4 w-4" aria-hidden="true" />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ historyViewMode: 'grid' })}
                      className={`flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] text-xs font-semibold transition-all ${
                        settings.historyViewMode === 'grid'
                          ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                      <span>Grid</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Continue listening</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Show the active track card on Home
                  </div>
                </div>
                <IosSwitch
                  checked={settings.showContinueListening}
                  label="Show Continue listening"
                  onToggle={() =>
                    onUpdateSettings({ showContinueListening: !settings.showContinueListening })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Recommended for you</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Show lossless picks similar to tracks you play on Home
                  </div>
                </div>
                <IosSwitch
                  checked={settings.showRecommended}
                  label="Show Recommended for you"
                  onToggle={() => onUpdateSettings({ showRecommended: !settings.showRecommended })}
                />
              </div>

              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => setEditHomeOpen((o) => !o)}
                  aria-expanded={editHomeOpen}
                  className="flex w-full min-h-[46px] items-center justify-between text-left"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Edit Home</div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Choose which sections appear and customize their order
                    </div>
                  </div>
                  <ChevronRight
                    className={`h-4 w-4 text-slate-400 transition-transform ${editHomeOpen ? 'rotate-90' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {editHomeOpen && (
                  <div
                    className={
                      isMaterial
                        ? 'mt-3 space-y-2 rounded-2xl border border-slate-200/70 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/30 p-3'
                        : 'vesper-glass-inset mt-3 space-y-2 rounded-2xl p-3'
                    }
                  >
                    {settings.homeSectionOrder.map((secId, idx) => {
                      const visible = isSectionVisible(secId);
                      return (
                        <div
                          key={secId}
                          className={
                            isMaterial
                              ? 'flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 bg-white/80 dark:bg-white/[0.04]'
                              : 'vesper-glass-inset flex items-center justify-between gap-2 rounded-xl px-2.5 py-2'
                          }
                        >
                          <label className="flex min-w-0 flex-1 items-center gap-2.5 cursor-pointer text-xs font-medium text-slate-800 dark:text-zinc-100">
                            <input
                              type="checkbox"
                              checked={visible}
                              onChange={() => toggleHomeSectionVisibility(secId)}
                              className="h-4 w-4"
                              style={{ accentColor }}
                            />
                            <span className="truncate">{SECTION_LABELS[secId]}</span>
                          </label>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveHomeSection(idx, -1)}
                              aria-label={`Move ${SECTION_LABELS[secId]} up`}
                              className={
                                isMaterial
                                  ? 'flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] disabled:opacity-30'
                                  : 'vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-slate-600 dark:text-zinc-200 disabled:opacity-30'
                              }
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === settings.homeSectionOrder.length - 1}
                              onClick={() => moveHomeSection(idx, 1)}
                              aria-label={`Move ${SECTION_LABELS[secId]} down`}
                              className={
                                isMaterial
                                  ? 'flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] disabled:opacity-30'
                                  : 'vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-slate-600 dark:text-zinc-200 disabled:opacity-30'
                              }
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. FONT & LANGUAGE */}
      {showFont && (
        <div className="space-y-5">
          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Typography &amp; Motion
              </div>
            ) : (
              <IosSectionTitle>Typography &amp; Motion</IosSectionTitle>
            )}
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              } p-5 space-y-4 divide-y divide-slate-200/70 dark:divide-white/[0.07]`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Use system font</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Use your device’s default typeface for app text
                  </div>
                </div>
                <IosSwitch
                  checked={theme.useSystemFont}
                  label="Use system font"
                  onToggle={() => onUpdateTheme({ useSystemFont: !theme.useSystemFont })}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Custom font</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {theme.customFontName
                      ? `Loaded: ${theme.customFontName}`
                      : 'Import a TTF or OTF file (up to 10 MB)'}
                  </div>
                  {fontError && <div className="mt-1 text-xs text-red-500">{fontError}</div>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {theme.customFontName && (
                    <button
                      type="button"
                      aria-label="Remove custom font"
                      onClick={() => onUpdateTheme({ customFontName: null, customFontDataUrl: null })}
                      className={
                        isMaterial
                          ? 'flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-500 hover:text-red-500'
                          : 'vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-slate-500 dark:text-zinc-300 hover:text-red-500'
                      }
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <label
                    aria-label="Import custom TTF or OTF font"
                    className={
                      isMaterial
                        ? 'flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] hover:opacity-80'
                        : 'vesper-liquid-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-full'
                    }
                    style={{ color: accentColor }}
                  >
                    <Plus className="h-5 w-5" aria-hidden="true" />
                    <input
                      type="file"
                      accept=".ttf,.otf,.woff,.woff2"
                      className="sr-only"
                      onChange={(e) => void handleCustomFontUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Hero animations</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Smoothly animate covers and player surfaces when opening Now Playing
                  </div>
                </div>
                <IosSwitch
                  checked={theme.heroAnimations}
                  label="Hero animations"
                  onToggle={() => onUpdateTheme({ heroAnimations: !theme.heroAnimations })}
                />
              </div>

              <div className="pt-4 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-900 dark:text-zinc-100">Animation speed</span>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                    {theme.animationSpeedPct}%
                  </span>
                </div>
                {isMaterial ? (
                  <>
                    <input
                      type="range"
                      aria-label="Animation speed"
                      min={50}
                      max={150}
                      step={10}
                      value={theme.animationSpeedPct}
                      onChange={(e) => onUpdateTheme({ animationSpeedPct: Number(e.target.value) })}
                      className="vesper-slider w-full"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                      <span>Slower</span>
                      <span>Faster</span>
                    </div>
                  </>
                ) : (
                  <IosDottedSlider
                    ariaLabel="Animation speed"
                    min={50}
                    max={150}
                    step={10}
                    dots={11}
                    leftLabel="Slower"
                    rightLabel="Faster"
                    value={theme.animationSpeedPct}
                    onChange={(val) => onUpdateTheme({ animationSpeedPct: val })}
                  />
                )}
              </div>
            </div>
          </div>

          <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
            {isMaterial ? (
              <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
                Language
              </div>
            ) : (
              <IosSectionTitle>Language</IosSectionTitle>
            )}
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
              } p-5 flex items-center justify-between gap-3`}
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">App Language</div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {settings.language === 'bn'
                    ? 'বাংলা'
                    : settings.language === 'en'
                    ? 'English'
                    : 'System Default'}
                </div>
              </div>
              <select
                aria-label="App Language"
                value={settings.language}
                onChange={(e) => onUpdateSettings({ language: e.target.value as AppLanguage })}
                className={
                  isMaterial
                    ? 'h-11 rounded-full border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-zinc-900 px-4 text-xs font-medium text-slate-900 dark:text-zinc-100'
                    : 'vesper-glass-input h-11 rounded-full px-4 text-xs font-medium text-slate-900 dark:text-zinc-100'
                }
              >
                <option value="system">System Default</option>
                <option value="en">English</option>
                <option value="bn">বাংলা</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
