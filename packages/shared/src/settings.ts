import { z } from 'zod';
import { ZoomModeSchema } from './documents.js';
import { HighlightBlendModeSchema } from './highlights.js';
import { CustomSwatchSchema, SwatchIdSchema } from './palette.js';
import { DefineDepthSchema } from './study.js';

export const ZKeyModeSchema = z.enum(['highlight', 'erase', 'toggle']);
export type ZKeyMode = z.infer<typeof ZKeyModeSchema>;

export const EraseGestureSchema = z.enum(['click', 'drag_strike', 'both']);
export type EraseGesture = z.infer<typeof EraseGestureSchema>;

export const ErasePrecisionSchema = z.enum(['segment', 'whole']);
export type ErasePrecision = z.infer<typeof ErasePrecisionSchema>;

export const ThemeModeSchema = z.enum(['paper', 'ink', 'system']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const ScrollModeSchema = z.enum(['continuous', 'single']);
export type ScrollMode = z.infer<typeof ScrollModeSchema>;

export const ExportFormatSchema = z.enum(['markdown', 'json', 'bibtex']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const DEFAULT_KEYBINDINGS = {
  highlight: 'KeyZ',
  erase: 'KeyE',
  define: 'KeyD',
  note: 'KeyN',
  areaSelect: 'KeyA',
  peekColors: 'KeyO',
  toggleInk: 'KeyI',
  drawFreehand: 'KeyP',
  drawArrow: 'KeyA',
  drawLine: 'KeyL',
  drawRect: 'KeyR',
  drawEllipse: 'KeyO',
  drawText: 'KeyT',
  drawEraser: 'KeyE',
  search: 'Mod+KeyF',
  commandPalette: 'Mod+KeyK',
  toc: 'KeyT',
  zenMode: 'KeyF',
  openBoard: 'KeyW',
  nextPage: 'ArrowRight',
  prevPage: 'ArrowLeft',
  zoomIn: 'Equal',
  zoomOut: 'Minus',
  fitWidth: 'Digit0',
  boardSelect: 'KeyV',
  boardPan: 'KeyH',
  boardPen: 'KeyP',
  boardRect: 'KeyR',
  boardEllipse: 'KeyO',
  boardArrow: 'KeyA',
  boardLine: 'KeyL',
  boardText: 'KeyT',
  boardSticky: 'KeyS',
  boardEraser: 'KeyE',
} as const;

export const KeybindingsSchema = z.object({
  highlight: z.string().default(DEFAULT_KEYBINDINGS.highlight),
  erase: z.string().default(DEFAULT_KEYBINDINGS.erase),
  define: z.string().default(DEFAULT_KEYBINDINGS.define),
  note: z.string().default(DEFAULT_KEYBINDINGS.note),
  areaSelect: z.string().default(DEFAULT_KEYBINDINGS.areaSelect),
  peekColors: z.string().default(DEFAULT_KEYBINDINGS.peekColors),
  toggleInk: z.string().default(DEFAULT_KEYBINDINGS.toggleInk),
  drawFreehand: z.string().default(DEFAULT_KEYBINDINGS.drawFreehand),
  drawArrow: z.string().default(DEFAULT_KEYBINDINGS.drawArrow),
  drawLine: z.string().default(DEFAULT_KEYBINDINGS.drawLine),
  drawRect: z.string().default(DEFAULT_KEYBINDINGS.drawRect),
  drawEllipse: z.string().default(DEFAULT_KEYBINDINGS.drawEllipse),
  drawText: z.string().default(DEFAULT_KEYBINDINGS.drawText),
  drawEraser: z.string().default(DEFAULT_KEYBINDINGS.drawEraser),
  search: z.string().default(DEFAULT_KEYBINDINGS.search),
  commandPalette: z.string().default(DEFAULT_KEYBINDINGS.commandPalette),
  toc: z.string().default(DEFAULT_KEYBINDINGS.toc),
  zenMode: z.string().default(DEFAULT_KEYBINDINGS.zenMode),
  openBoard: z.string().default(DEFAULT_KEYBINDINGS.openBoard),
  nextPage: z.string().default(DEFAULT_KEYBINDINGS.nextPage),
  prevPage: z.string().default(DEFAULT_KEYBINDINGS.prevPage),
  zoomIn: z.string().default(DEFAULT_KEYBINDINGS.zoomIn),
  zoomOut: z.string().default(DEFAULT_KEYBINDINGS.zoomOut),
  fitWidth: z.string().default(DEFAULT_KEYBINDINGS.fitWidth),
  boardSelect: z.string().default(DEFAULT_KEYBINDINGS.boardSelect),
  boardPan: z.string().default(DEFAULT_KEYBINDINGS.boardPan),
  boardPen: z.string().default(DEFAULT_KEYBINDINGS.boardPen),
  boardRect: z.string().default(DEFAULT_KEYBINDINGS.boardRect),
  boardEllipse: z.string().default(DEFAULT_KEYBINDINGS.boardEllipse),
  boardArrow: z.string().default(DEFAULT_KEYBINDINGS.boardArrow),
  boardLine: z.string().default(DEFAULT_KEYBINDINGS.boardLine),
  boardText: z.string().default(DEFAULT_KEYBINDINGS.boardText),
  boardSticky: z.string().default(DEFAULT_KEYBINDINGS.boardSticky),
  boardEraser: z.string().default(DEFAULT_KEYBINDINGS.boardEraser),
});

export type Keybindings = z.infer<typeof KeybindingsSchema>;

export const UserSettingsSchema = z.object({
  schemaVersion: z.literal(1),
  reading: z.object({
    defaultZoomMode: ZoomModeSchema,
    defaultZoomScale: z.number().min(0.25).max(4),
    pageGapPx: z.number().int().min(4).max(64),
    scrollMode: ScrollModeSchema,
    showPageNumbers: z.boolean(),
    restoreLastPage: z.boolean(),
    smoothScroll: z.boolean(),
    keepAwake: z.boolean(),
  }),
  highlighting: z.object({
    defaultColorPresetId: SwatchIdSchema,
    customSwatches: z.array(CustomSwatchSchema),
    defaultOpacity: z.number().min(0.1).max(0.9),
    blendMode: HighlightBlendModeSchema,
    zKeyMode: ZKeyModeSchema,
    tapZOnSelection: z.boolean(),
    eraseGesture: EraseGestureSchema,
    erasePrecision: ErasePrecisionSchema,
    autoCreateHighlightNote: z.boolean(),
    instantDefineEnabled: z.boolean(),
    defineDepth: DefineDepthSchema,
    defineAutoTriggerOnHighlight: z.boolean(),
    defineOnlineFallback: z.boolean(),
  }),
  shortcuts: z.object({
    enabled: z.boolean(),
    keybindings: KeybindingsSchema,
  }),
  libraryPerformance: z.object({
    maxCachedPages: z.number().int().min(2).max(32),
    prefetchAdjacentPages: z.number().int().min(0).max(6),
    textLayerMaxScale: z.number().min(1).max(4),
    hardwareAcceleration: z.boolean(),
    showFileSizeInLibrary: z.boolean(),
    confirmBeforeDelete: z.boolean(),
  }),
  appearance: z.object({
    theme: ThemeModeSchema,
    paperWarmth: z.number().min(0).max(1),
    readerFontScale: z.number().min(0.8).max(1.5),
    sidebarPosition: z.enum(['left', 'right']),
    compactDensity: z.boolean(),
    boardSketchyStyle: z.boolean(),
  }),
  syncExport: z.object({
    autoSyncEnabled: z.boolean(),
    syncIntervalSeconds: z.number().int().min(10).max(3600),
    exportIncludeNotes: z.boolean(),
    exportIncludeVocab: z.boolean(),
    exportDefaultFormat: ExportFormatSchema,
    offlineModeOnly: z.boolean(),
  }),
});

export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  schemaVersion: 1,
  reading: {
    defaultZoomMode: 'fit-width',
    defaultZoomScale: 1.0,
    pageGapPx: 20,
    scrollMode: 'continuous',
    showPageNumbers: true,
    restoreLastPage: true,
    smoothScroll: true,
    keepAwake: false,
  },
  highlighting: {
    defaultColorPresetId: 'amber',
    customSwatches: [],
    defaultOpacity: 0.34,
    blendMode: 'auto',
    zKeyMode: 'highlight',
    tapZOnSelection: true,
    eraseGesture: 'both',
    erasePrecision: 'segment',
    autoCreateHighlightNote: false,
    instantDefineEnabled: false,
    defineDepth: 'concise',
    defineAutoTriggerOnHighlight: true,
    defineOnlineFallback: true,
  },
  shortcuts: {
    enabled: true,
    keybindings: { ...DEFAULT_KEYBINDINGS },
  },
  libraryPerformance: {
    maxCachedPages: 8,
    prefetchAdjacentPages: 2,
    textLayerMaxScale: 2.5,
    hardwareAcceleration: true,
    showFileSizeInLibrary: true,
    confirmBeforeDelete: true,
  },
  appearance: {
    theme: 'paper',
    paperWarmth: 0.15,
    readerFontScale: 1.0,
    sidebarPosition: 'right',
    compactDensity: false,
    boardSketchyStyle: true,
  },
  syncExport: {
    autoSyncEnabled: true,
    syncIntervalSeconds: 30,
    exportIncludeNotes: true,
    exportIncludeVocab: true,
    exportDefaultFormat: 'markdown',
    offlineModeOnly: false,
  },
};
