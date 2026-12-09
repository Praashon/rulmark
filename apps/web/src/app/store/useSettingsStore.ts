import { create } from 'zustand';
import {
  DEFAULT_USER_SETTINGS,
  UserSettingsSchema,
  type ThemeMode,
  type UserSettings,
} from '@rulmark/shared';
import { pdfEngine } from '../engine/pdfEngine.js';
import { ensureSettings, saveSettings } from '../storage/db.js';

export type SurfaceTheme = 'paper' | 'sepia' | 'ink' | 'high_contrast';
export type SelectableTheme = SurfaceTheme | 'system';

const SURFACE_THEME_STORAGE_KEY = 'rulmark:surface_theme';
const SYNC_SERVER_URL_KEY = 'rulmark:sync_server_url';

function resolveSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveSurfaceTheme(
  schemaTheme: ThemeMode,
  override: SurfaceTheme | null,
): SurfaceTheme {
  if (override) {
    return override;
  }
  if (schemaTheme === 'ink') {
    return 'ink';
  }
  if (schemaTheme === 'system') {
    return resolveSystemPrefersDark() ? 'ink' : 'paper';
  }
  return 'paper';
}

function applySettingsToDom(
  settings: UserSettings,
  resolvedTheme: SurfaceTheme,
): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.setAttribute('data-theme', resolvedTheme);
  root.style.setProperty('--rm-font-scale', String(settings.appearance.readerFontScale));
  root.style.setProperty('--rm-page-gap', `${settings.reading.pageGapPx}px`);
  root.style.setProperty('--rm-paper-warmth', String(settings.appearance.paperWarmth));

  if (settings.appearance.compactDensity) {
    root.setAttribute('data-compact', 'true');
  } else {
    root.removeAttribute('data-compact');
  }

  for (const custom of settings.highlighting.customSwatches) {
    root.style.setProperty(`--hl-custom-${custom.id}`, custom.hex);
  }
}

export interface SettingsStoreState {
  settings: UserSettings;
  loaded: boolean;
  surfaceOverride: SurfaceTheme | null;
  resolvedTheme: SurfaceTheme;
  syncServerUrl: string;
  loadSettings: () => Promise<UserSettings>;
  updateSettings: (
    updater: UserSettings | ((prev: UserSettings) => UserSettings),
  ) => Promise<void>;
  setSelectableTheme: (theme: SelectableTheme) => Promise<void>;
  setSyncServerUrl: (url: string) => void;
  resetSection: (
    section: keyof Omit<UserSettings, 'schemaVersion'>,
  ) => Promise<void>;
}

function readStoredSurfaceOverride(): SurfaceTheme | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  const raw = localStorage.getItem(SURFACE_THEME_STORAGE_KEY);
  if (raw === 'paper' || raw === 'sepia' || raw === 'ink' || raw === 'high_contrast') {
    return raw;
  }
  return null;
}

function defaultSyncServerUrl(): string {
  if (typeof window === 'undefined') {
    return 'http://localhost:8787';
  }
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'http://localhost:8787';
  }
  return window.location.origin;
}

function readStoredSyncUrl(): string {
  if (typeof localStorage === 'undefined') {
    return defaultSyncServerUrl();
  }
  return localStorage.getItem(SYNC_SERVER_URL_KEY) || defaultSyncServerUrl();
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: structuredClone(DEFAULT_USER_SETTINGS),
  loaded: false,
  surfaceOverride: readStoredSurfaceOverride(),
  resolvedTheme: resolveSurfaceTheme(
    DEFAULT_USER_SETTINGS.appearance.theme,
    readStoredSurfaceOverride(),
  ),
  syncServerUrl: readStoredSyncUrl(),

  loadSettings: async () => {
    const loaded = await ensureSettings();
    const override = readStoredSurfaceOverride();
    const resolved = resolveSurfaceTheme(loaded.appearance.theme, override);
    applySettingsToDom(loaded, resolved);
    pdfEngine.configureMemoryBudget({
      maxCachedPages: loaded.libraryPerformance.maxCachedPages,
      textLayerMaxScale: loaded.libraryPerformance.textLayerMaxScale,
    });
    set({
      settings: loaded,
      loaded: true,
      surfaceOverride: override,
      resolvedTheme: resolved,
    });
    return loaded;
  },

  updateSettings: async (updater) => {
    const prev = get().settings;
    const candidate = typeof updater === 'function' ? updater(prev) : updater;
    const validated = UserSettingsSchema.parse(candidate);
    const resolved = resolveSurfaceTheme(
      validated.appearance.theme,
      get().surfaceOverride,
    );
    applySettingsToDom(validated, resolved);
    pdfEngine.configureMemoryBudget({
      maxCachedPages: validated.libraryPerformance.maxCachedPages,
      textLayerMaxScale: validated.libraryPerformance.textLayerMaxScale,
    });
    set({ settings: validated, resolvedTheme: resolved });
    await saveSettings(validated);
  },

  setSelectableTheme: async (theme) => {
    let schemaTheme: ThemeMode = 'paper';
    let nextOverride: SurfaceTheme | null = null;

    if (theme === 'system') {
      schemaTheme = 'system';
      nextOverride = null;
    } else if (theme === 'ink') {
      schemaTheme = 'ink';
      nextOverride = 'ink';
    } else if (theme === 'sepia') {
      schemaTheme = 'paper';
      nextOverride = 'sepia';
    } else if (theme === 'high_contrast') {
      schemaTheme = 'ink';
      nextOverride = 'high_contrast';
    } else {
      schemaTheme = 'paper';
      nextOverride = 'paper';
    }

    if (typeof localStorage !== 'undefined') {
      if (nextOverride) {
        localStorage.setItem(SURFACE_THEME_STORAGE_KEY, nextOverride);
      } else {
        localStorage.removeItem(SURFACE_THEME_STORAGE_KEY);
      }
    }

    const prev = get().settings;
    const nextSettings: UserSettings = {
      ...prev,
      appearance: {
        ...prev.appearance,
        theme: schemaTheme,
      },
    };
    const resolved = resolveSurfaceTheme(schemaTheme, nextOverride);
    applySettingsToDom(nextSettings, resolved);
    set({
      settings: nextSettings,
      surfaceOverride: nextOverride,
      resolvedTheme: resolved,
    });
    await saveSettings(nextSettings);
  },

  setSyncServerUrl: (url) => {
    const clean = url.trim();
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_SERVER_URL_KEY, clean);
    }
    set({ syncServerUrl: clean });
  },

  resetSection: async (section) => {
    const prev = get().settings;
    const nextSettings: UserSettings = {
      ...prev,
      [section]: structuredClone(DEFAULT_USER_SETTINGS[section]),
    };
    if (section === 'appearance' && typeof localStorage !== 'undefined') {
      localStorage.removeItem(SURFACE_THEME_STORAGE_KEY);
    }
    const nextOverride = section === 'appearance' ? null : get().surfaceOverride;
    const resolved = resolveSurfaceTheme(nextSettings.appearance.theme, nextOverride);
    applySettingsToDom(nextSettings, resolved);
    pdfEngine.configureMemoryBudget({
      maxCachedPages: nextSettings.libraryPerformance.maxCachedPages,
      textLayerMaxScale: nextSettings.libraryPerformance.textLayerMaxScale,
    });
    set({
      settings: nextSettings,
      surfaceOverride: nextOverride,
      resolvedTheme: resolved,
    });
    await saveSettings(nextSettings);
  },
}));
