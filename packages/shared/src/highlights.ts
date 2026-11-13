import { z } from 'zod';
import { HexColorSchema, SwatchIdSchema } from './palette.js';

export const NormalizedRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

export type NormalizedRect = z.infer<typeof NormalizedRectSchema>;

export const PageSegmentSchema = z.object({
  pageNumber: z.number().int().positive(),
  rects: z.array(NormalizedRectSchema).min(1),
});

export type PageSegment = z.infer<typeof PageSegmentSchema>;

export const TextAnchorSchema = z.object({
  exactQuote: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
  startItemIndex: z.number().int().nonnegative(),
  startCharOffset: z.number().int().nonnegative(),
  endItemIndex: z.number().int().nonnegative(),
  endCharOffset: z.number().int().nonnegative(),
});

export type TextAnchor = z.infer<typeof TextAnchorSchema>;

export const HighlightKindSchema = z.enum([
  'text_highlight',
  'area_highlight',
]);

export type HighlightKind = z.infer<typeof HighlightKindSchema>;

export const HighlightBlendModeSchema = z.enum([
  'auto',
  'multiply',
  'screen',
  'normal',
]);

export type HighlightBlendMode = z.infer<typeof HighlightBlendModeSchema>;

export const HighlightRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().nullable(),
  documentId: z.string().min(1),
  documentFingerprint: z.string().min(1),
  kind: HighlightKindSchema,
  startPage: z.number().int().positive(),
  endPage: z.number().int().positive(),
  pageSegments: z.array(PageSegmentSchema).min(1),
  textAnchor: TextAnchorSchema.nullable(),
  colorPresetId: SwatchIdSchema.nullable(),
  customHex: HexColorSchema.nullable(),
  opacity: z.number().min(0.05).max(1),
  blendMode: HighlightBlendModeSchema,
  semanticLabel: z.string().max(80).nullable(),
  noteMarkdown: z.string().nullable(),
  cropKey: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  syncVersion: z.number().int().nonnegative(),
});

export type HighlightRecord = z.infer<typeof HighlightRecordSchema>;
